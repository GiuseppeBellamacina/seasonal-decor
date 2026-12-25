// Main snow engine: the falling-flake simulation, the drift that piles on the
// ground and on the prompt box, and the pointer wiring that lets you dig and
// roll snowballs. Faithful un-minified port of neve/snow.js (chunk "Snow").
//
// Only `mountSnow` (the bundle's exported `V`) is reachable standalone; the
// chunk's React components (greeting text, decoration host) are claude.ai app
// glue that referenced bundle-internal imports and are intentionally omitted.
// Behaviour of the simulation itself is preserved exactly — the structure and
// arithmetic match the original; verify visually against prova.html.

import { clamp } from './math.js';
import {
  smoothstep,
  drawCrumb,
  measureBox,
  measureContent,
  measureLayout,
  Bank,
  Snowpile,
} from './drift.js';
import {
  palette,
  makeStamp,
  nearTop,
  Shadow,
  Snowfall,
  Hand,
  drawBalls,
  drawPlopHeads,
  drawCrumbs,
  boxShadowDepths,
} from './balls.js';

const SPARK_SELECTOR = '[data-new-page-greeting-spark]'; // original Se
const MAX_FLAKES = 4000; // original Ce
const INTERACTIVE_SELECTOR =
  '[data-cds-part=composer-card], [data-chat-input-container] > [data-notices], a, button, input, textarea, label, [role=button], [tabindex="0"]';

// ---------------------------------------------------------------------------
// App-integration points. In claude.ai these came from the app bundle; running
// the engine standalone we supply behaviour-equivalent shims.
// ---------------------------------------------------------------------------

// original import `t`: fire `fn` `count` times at `interval` spacing; the
// returned function cancels any still-pending calls.
function schedule(count, fn, interval) {
  const ids = Array.from({ length: count }, (_, i) =>
    setTimeout(fn, interval * (i + 1)),
  );
  return () => ids.forEach(clearTimeout);
}

// original import `n`: analytics event (snowman built) — no-op standalone.
const recordBuilt = () => {};

// original import `ee`: grab-cursor controller. The real app drew a custom
// cursor; standalone we toggle the document cursor.
const grabCursor = () => ({
  set: (cursor) => {
    document.documentElement.style.cursor = cursor;
  },
  clear: () => {
    document.documentElement.style.cursor = '';
  },
});

// original import `x`: the app's "switch layer" root, used to keep a copy of
// the canvas pinned during page transitions. There is no such layer
// standalone, so this is null and the copy mechanism stays inert.
const switchRoot = () => null;

// ---------------------------------------------------------------------------
// Local helpers (original ve / we / Te)
// ---------------------------------------------------------------------------

// original ve
function hasUAData() {
  return 'userAgentData' in navigator;
}

// original we: copy `rect` into `out`, relative to `origin`.
function copyRect(out, rect, origin) {
  out.x = rect.x - origin.x;
  out.y = rect.y - origin.y;
  out.width = rect.width;
  out.height = rect.height;
}

// original Te: accumulated wind force at (x, y) from recent pointer drags.
function windForce(drags, x, y) {
  const force = { a: 0, b: 0 };
  for (const drag of drags) {
    const dx = x - drag.x;
    const dy = y - drag.y;
    if (Math.abs(dx) > 315 || Math.abs(dy) > 315) continue;
    const falloff =
      drag.strength * Math.exp(-(dx * dx + dy * dy) / (2 * 105 ** 2));
    const spin = (drag.vx * dy - drag.vy * dx) / 105 ** 2;
    force.a += falloff * (drag.vx - spin * dy);
    force.b += falloff * (drag.vy + spin * dx);
  }
  const norm = Math.hypot(1, Math.hypot(force.a, force.b) / 340) / 0.4;
  return { a: force.a / norm, b: force.b / norm };
}

// ---------------------------------------------------------------------------
// Loose clumps shed off the pile edges when the box grows (original _e)
// ---------------------------------------------------------------------------

const SHED_RADII = [1, 0.7, 0.5, 0.4]; // original R
const SHED_DRAG = 2.4; // original z

export class ClumpShed {
  constructor() {
    this.all = [];
  }

  shed(dir, depths) {
    const edge = dir < 0 ? 14 : depths.length - 1 - 14;
    const depth = depths.at(edge) ?? 0;
    if (depth < 0.5) return;
    for (const [i, unit] of SHED_RADII.entries())
      this.all.push({
        x: edge + dir * (8 - i * 5 - Math.random() * 2),
        z: -Infinity,
        vx: dir * (54 - i * 4 + Math.random() * 10),
        vz: 0,
        radius: unit * (1.8 + 1.4 * smoothstep(0, 10, depth)),
        angle: Math.random() * 6,
        secondsLeft: 1.2 + i * 0.1,
      });
  }

  step(dt, floor, depths) {
    this.all = this.all.filter((c) => {
      const i = Math.round(c.x);
      c.vz -= (300 + c.vz * SHED_DRAG) * dt;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      c.angle += (c.vx * dt) / 6;
      if (i >= 0 && i < depths.length)
        c.z = Math.max(c.z, floor[i] + depths[i] + c.radius / 2);
      else c.vx -= c.vx * SHED_DRAG * dt;
      c.secondsLeft -= dt;
      return c.secondsLeft > 0;
    });
  }

  draw(ctx, colors) {
    ctx.fillStyle = colors.clump;
    for (const { x, z, radius, angle, secondsLeft } of this.all) {
      const r = radius * smoothstep(0, 0.5, secondsLeft);
      ctx.beginPath();
      for (let a = 0; a < 2 * Math.PI; a += 0.4) {
        const o = a + angle;
        const rr = r * (1 + 0.14 * Math.sin(2 * o) + 0.1 * Math.sin(3 * o + 1));
        ctx.lineTo(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
      }
      ctx.fill();
    }
  }
}

// ---------------------------------------------------------------------------
// WebGL2 flake compositor: batches flake stamps into one instanced draw and
// blits them onto the 2D context (original ye). Masquerades as a 2D context
// for the stamp's `stampFlake`, collecting instances via `drawImage`.
// ---------------------------------------------------------------------------

class FlakeCompositor {
  constructor() {
    this.globalAlpha = 1;
    this.canvas = new OffscreenCanvas(1, 1);
    this.gl = this.canvas.getContext('webgl2', {
      antialias: false,
      depth: false,
      failIfMajorPerformanceCaveat: true,
      powerPreference: 'low-power',
    });
    this.sizes = null;
    this.flakes = new Float32Array(9);
    this.used = 0;

    const gl = this.gl;
    const program = gl?.createProgram();
    if (gl && program) {
      for (const type of [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER]) {
        const shader = gl.createShader(type);
        if (!shader) continue;
        gl.shaderSource(
          shader,
          type === gl.VERTEX_SHADER
            ? `#version 300 es
layout(location=0)in vec4 from;layout(location=1)in vec4 to;layout(location=2)in float alpha;uniform vec4 sizes;out vec3 spot;void main(){vec2 corner=vec2(gl_VertexID & 1,gl_VertexID >> 1);vec2 at=(to.xy + corner * to.zw)/ sizes.zw * 2. - 1.;gl_Position=vec4(at.x,-at.y,0,1);spot=vec3((from.xy + corner * from.zw)/ sizes.xy,alpha);}`
            : `#version 300 es
precision highp float;uniform sampler2D sheet;in vec3 spot;out vec4 color;void main(){color=texture(sheet,spot.xy)* spot.z;}`,
        );
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      gl.useProgram(program);
      this.sizes = gl.getUniformLocation(program, 'sizes');
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      for (const [index, size] of [4, 4, 1].entries()) {
        gl.enableVertexAttribArray(index);
        gl.vertexAttribPointer(index, size, gl.FLOAT, false, 36, index * 16);
        gl.vertexAttribDivisor(index, 1);
      }
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
  }

  works() {
    return !!this.sizes && !this.gl?.isContextLost();
  }

  drawImage(sheet, ...instance) {
    const { gl, flakes } = this;
    if (gl && sheet !== this.sheet) {
      this.sheet = sheet;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    }
    if (this.used === flakes.length) {
      this.flakes = new Float32Array(2 * flakes.length);
      this.flakes.set(flakes);
    }
    for (const value of instance) this.flakes[this.used++] = value;
    this.flakes[this.used++] = this.globalAlpha;
  }

  copyTo(ctx) {
    const { gl, canvas, sheet, used } = this;
    if (!gl || !sheet || !used) return;
    this.used = 0;
    const { width, height } = ctx.canvas;
    if (canvas.width !== width || canvas.height !== height) {
      Object.assign(canvas, { width, height });
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    }
    const dpr = ctx.getTransform().a;
    const target = [width / dpr, height / dpr];
    gl.uniform4f(this.sizes, sheet.width, sheet.height, ...target);
    gl.bufferData(gl.ARRAY_BUFFER, this.flakes, gl.DYNAMIC_DRAW, 0, used);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, used / 9);
    try {
      const bitmap = canvas.transferToImageBitmap();
      ctx.drawImage(bitmap, 0, 0, ...target);
      bitmap.close();
    } catch {
      this.free();
    }
  }

  free() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

// ---------------------------------------------------------------------------
// Ground bounce: the whole snow mass drops and bounces when the box shrinks
// (original be). Spring toward height 0, then a brief squash.
// ---------------------------------------------------------------------------

const BOUNCE_SPEED = Math.sqrt(10800); // original B

export class GroundBounce {
  constructor() {
    this.height = 0;
    this.speed = 0;
    this.squashLeft = 0;
  }

  moveGround(delta) {
    this.height -= delta;
    this.speed = Math.min(this.speed, BOUNCE_SPEED);
  }

  isMoving() {
    return this.height !== 0 || this.squashLeft > 0;
  }

  heightScale() {
    return 1 - 0.06 * Math.sin(this.squashLeft ** 2 * Math.PI);
  }

  step(dt) {
    this.squashLeft = Math.max(0, this.squashLeft - dt / 0.26);
    const steps = Math.ceil(dt * 240);
    const h = dt / steps;
    for (let i = 0; i < steps && this.height !== 0; i++) {
      this.speed =
        this.height < 0
          ? BOUNCE_SPEED - this.height / 0.04
          : this.speed - 900 * h;
      this.height += this.speed * h;
      if (this.speed < 0 && this.height <= 0) {
        this.height = 0;
        this.speed = 0;
        this.squashLeft = 1;
        return true;
      }
    }
    return false;
  }
}

// ---------------------------------------------------------------------------
// Switch layer: during an app page transition, keeps a pinned copy of the
// canvas in the app's switch-layer root (original xe). Inert standalone
// because `switchRoot` returns null.
// ---------------------------------------------------------------------------

class SwitchLayer {
  constructor(canvas, front) {
    this.frame = new DOMRect();
    this.canvas = canvas;
    this.front = front;
  }

  follow(frame, instant) {
    this.frame = frame;
    this.show(+!instant, 1);
  }

  fadeOut() {
    this.show(1, 0);
  }

  remove() {
    if (!this.copy) return;
    this.copy.remove();
    this.copy.width = 0;
    this.copy = undefined;
    this.canvas.style.opacity = '';
    this.front.style.opacity = '';
  }

  show(fromOpacity, toOpacity) {
    const { canvas, front, frame } = this;
    const doc = canvas.ownerDocument;
    const root = switchRoot(doc)?.querySelector(
      ':scope > [data-switch-layer]',
    );
    if (!root || !canvas.width || !canvas.height) {
      this.remove();
      return;
    }
    if (!this.copy) {
      this.copy = doc.createElement('canvas');
      this.copy.ariaHidden = 'true';
      this.copy.style.cssText = `position:fixed;pointer-events:none;opacity:${fromOpacity};transition:opacity 200ms ease-in-out`;
      canvas.style.opacity = '0';
      front.style.opacity = '0';
    }
    const { copy } = this;
    if (root.nextSibling !== copy) {
      root.after(copy);
      getComputedStyle(copy).opacity; // force a style flush so the transition runs
    }
    if (copy.width !== canvas.width || copy.height !== canvas.height) {
      copy.width = canvas.width;
      copy.height = canvas.height;
    }
    const ctx = copy.getContext('2d');
    ctx?.clearRect(0, 0, copy.width, copy.height);
    ctx?.drawImage(canvas, 0, 0);
    Object.assign(copy.style, {
      left: `${frame.x}px`,
      top: `${frame.y}px`,
      width: `${frame.width}px`,
      height: `${frame.height}px`,
      opacity: toOpacity,
    });
  }
}

// ---------------------------------------------------------------------------
// The engine (original V). Mounts on a back canvas, a front canvas (drawn over
// the prompt box) and a container; `theme()` returns the current look key.
// Returns a cleanup function.
// ---------------------------------------------------------------------------

export function mountSnow(backCanvas, frontCanvas, container, theme) {
  const doc = backCanvas.ownerDocument;
  const win = doc.defaultView;
  const backCtx = backCanvas.getContext('2d');
  const frontCtx = frontCanvas.getContext('2d');
  if (!win || !backCtx || !frontCtx) return;

  let look = theme();
  let colors = palette(look);
  const greetRect = { x: 0, y: 0, width: 0, height: 0 };
  const boxRect = { ...greetRect, shape: '' };
  const flakes = [];
  let stamp = makeStamp(colors);
  let boxShade = new Shadow();
  let groundShade = new Shadow();
  const snowfall = new Snowfall();
  let clumps = new ClumpShed();
  let bounce = new GroundBounce();
  let boxBands = { a: 0, card: 0, b: 0 };
  let clumpEvent = { at: -Infinity, a: -1 };
  let stampSheet;
  let boxDepths = new Float64Array();
  let intro = 0;
  let compositor;
  let groundFitAt = 0;
  let drags = [];
  let canvasRect = new DOMRect();
  let digX;
  let lastPointer;
  let idleSince = win.performance.now();
  let lastFrame = idleSince;
  let lastInput = -Infinity;
  let frameBudgets = [0];
  let clock = 0;
  let reveal = 0;
  let staticKey;
  let frontKey;
  let active;
  let timer = 0;
  let raf = 0;
  let grab;
  const switchLayer = new SwitchLayer(backCanvas, frontCanvas);
  const pile = new Snowpile();
  let hand = new Hand(new Bank(0, 0, 0), pile.onBox);

  const boxTop = () => ({ x: boxRect.x + 3, y: boxRect.y });

  const shedClumps = (dirs) => {
    for (const dir of dirs) clumps.shed(dir, boxDepths);
    hand.balls.wobbleHeads(dirs[0]);
  };

  const updateBands = (cardHeight) => {
    const prev = boxBands;
    boxBands = {
      a: boxRect.y,
      card: cardHeight,
      b: boxRect.height - cardHeight,
    };
    if (
      !active ||
      !reveal ||
      boxRect.shape !== `${Math.round(boxRect.width)}`
    ) {
      bounce = new GroundBounce();
    } else {
      if (bounce.height || Math.abs(boxBands.b - prev.b) > 4)
        bounce.moveGround(Math.round(prev.a - boxBands.a));
      if (
        boxBands.card - prev.card > 4 &&
        lastFrame - clumpEvent.at > 400
      ) {
        clumpEvent = { at: lastFrame, a: -clumpEvent.a };
        shedClumps([clumpEvent.a]);
      }
    }
  };

  const measure = () => {
    const greeting = container.querySelector(
      '[data-new-page-greeting-text]',
    );
    const card = container.querySelector('[data-cds-part=composer-card]');
    if (!greeting || !card) return false;
    canvasRect = backCanvas.getBoundingClientRect();
    copyRect(greetRect, greeting.getBoundingClientRect(), canvasRect);
    copyRect(boxRect, measureBox(container, card), canvasRect);
    if (!canvasRect.width || !greetRect.width || !boxRect.width) return false;
    updateBands(card.getBoundingClientRect().height);
    const shape = `${Math.round(boxRect.width)}`;
    if (shape !== boxRect.shape) {
      boxRect.shape = shape;
      const corner =
        parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
      const bank = new Bank(boxRect.width, corner, hand.drift.fill());
      pile.fitBox(bank.width);
      const prevBalls = hand.balls;
      hand = new Hand(bank, pile.onBox);
      hand.balls.takeFrom(prevBalls);
    }
    return true;
  };

  const sizeBack = () => {
    staticKey = undefined;
    const dpr = Math.min(2, win.devicePixelRatio);
    const w = active ? Math.round(canvasRect.width * dpr) : 0;
    const h = Math.round(canvasRect.height * dpr);
    if (backCanvas.width !== w || backCanvas.height !== h) {
      backCanvas.width = w;
      backCanvas.height = h;
    }
    backCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    backCtx.clearRect(0, 0, canvasRect.width, canvasRect.height);
  };

  const sizeFront = () => {
    frontKey = undefined;
    const dpr = Math.min(2, win.devicePixelRatio);
    frontCanvas.hidden = !active;
    const top = Math.max(1, Math.ceil(boxRect.y - greetRect.y + 10));
    const w = Math.round(boxRect.width * dpr);
    const h = Math.round((top + 11) * dpr);
    if (frontCanvas.width !== w || frontCanvas.height !== h) {
      frontCanvas.width = w;
      frontCanvas.height = h;
      frontCanvas.style.width = `${boxRect.width}px`;
    }
    frontCanvas.style.translate = `${boxRect.x}px ${boxRect.y - top}px`;
    frontCtx.setTransform(dpr, 0, 0, -dpr, 3 * dpr, top * dpr);
    frontCtx.clearRect(-3, -11, boxRect.width, top + 11);
  };

  const clipFront = ({ aboveBox }) => {
    let top = Math.max(greetRect.y - 10, boxRect.y - aboveBox);
    top = Math.max(1, boxRect.y - top);
    frontCtx.beginPath();
    frontCtx.rect(-3, -11, boxRect.width, top + 11);
    frontCtx.clip();
  };

  const overBox = (x, y) =>
    x > boxRect.x &&
    x < boxRect.x + boxRect.width &&
    y > boxRect.y &&
    y < boxRect.y + boxRect.height + 34;

  const stepFlakes = (dt) => {
    const { width, height } = canvasRect;
    const { size = 1, speed = 1, amount = 1 } = colors.flakeScale ?? {};
    const area = (width * height) / 11000;
    const cap = Math.min(area * amount, MAX_FLAKES);
    const ratio = Math.min(60 / amount, MAX_FLAKES / cap);
    const count = Math.round(cap * ratio ** intro);
    const gust = intro ** 2 * (62 + 24 * Math.sin(clock / 2.3));
    const fade = clamp((clock - 600) / 5, 0, 1);
    while (flakes.length < count)
      flakes.push({
        baseX: Math.random() * width,
        y: Math.random() * height,
        vx: 0,
        vy: 0,
        depth: Math.random() ** 1.6,
        phase: Math.random() * 7,
      });
    flakes.length = count;
    const target = compositor?.works() ? compositor : backCtx;
    for (const flake of flakes) {
      const { depth, phase, y: prevY } = flake;
      const x =
        flake.baseX +
        Math.sin(clock * (0.3 + phase * 0.04) + phase) * (7 + depth * 12);
      const wind = windForce(drags, x, prevY);
      const ease = Math.min(1, (3.5 + depth * 2.5) * dt);
      flake.vx += (wind.a + gust * (0.6 + depth) - flake.vx) * ease;
      flake.vy += (wind.b + 30 * intro - flake.vy) * ease;
      flake.baseX = (flake.baseX + flake.vx * dt + width) % width;
      const fall = (15 + depth * 20) * speed;
      flake.y = Math.max(-20, prevY + (fall + flake.vy) * dt);
      const scale = (0.92 + depth * 0.63) * size;
      if (flake.y > height || (prevY <= boxRect.y && overBox(x, flake.y))) {
        flake.baseX = Math.random() * width;
        flake.y = -4;
      } else if (!overBox(x, flake.y)) {
        let alpha =
          colors.farAlpha + depth * (colors.nearAlpha - colors.farAlpha);
        const heightFactor = fade + (height - flake.y) / (height * 0.4);
        alpha *= Math.min(reveal, heightFactor, (flake.y - 44) / 60);
        if (alpha > 0) {
          target.globalAlpha = alpha;
          stampSheet?.stampFlake(
            target,
            x,
            flake.y,
            scale,
            phase / 7,
            clock * (phase - 3.5) * 0.2,
          );
        }
      }
    }
  };

  const clearContent = (rects) => {
    for (const rect of rects) {
      const left = clamp(rect.left, boxRect.x, boxRect.x + boxRect.width);
      const right = clamp(rect.right, boxRect.x, boxRect.x + boxRect.width);
      backCtx.clearRect(left, rect.y, right - left, rect.height);
    }
  };

  const advanceStamp = () => {
    if (look !== theme()) {
      look = theme();
      colors = palette(look);
      stamp = makeStamp(colors);
    }
    let next = stamp.next();
    const skipToEnd = stampSheet && reveal === 0;
    while (skipToEnd && !next.done) next = stamp.next();
    if (next.value) {
      stampSheet = next.value;
      boxShade = new Shadow();
      groundShade = new Shadow();
    }
  };

  const minSide = () => Math.min(canvasRect.width, canvasRect.height);

  const drawGrains = (ctx) => {
    ctx.fillStyle = colors.spray;
    for (const grain of pile.grains) {
      const scale = Math.min(1.25, grain.secondsLeft * 3);
      drawCrumb(ctx, grain.x, grain.y, scale, grain);
    }
  };

  const render = (dt, layout, key) => {
    stepFlakes(dt);
    backCtx.globalAlpha = 1;
    compositor?.copyTo(backCtx);
    clearContent(layout.content);
    snowfall.step(boxDepths, dt, clock);
    clumps.step(dt, hand.drift.floor, boxDepths);
    advanceStamp();
    if (stampSheet) {
      const shadeOpts = { boxFloor: hand.drift.floor };
      const redrawFront =
        !key ||
        key !== frontKey ||
        boxShade.hasChanged(boxDepths, shadeOpts);
      backCtx.save();
      backCtx.transform(1, 0, 0, -1, boxRect.x + 3, boxRect.y);
      drawCrumbs(backCtx, colors.spray, hand);
      clumps.draw(backCtx, colors);
      backCtx.scale(1, bounce.heightScale());
      drawBalls(backCtx, stampSheet, hand);
      boxShade.draw(backCtx, stampSheet, boxDepths, shadeOpts);
      drawPlopHeads(backCtx, hand.balls.plops);
      snowfall.draw(backCtx, colors.wisp, reveal);
      backCtx.restore();
      if (redrawFront) {
        sizeFront();
        frontKey = key;
        frontCtx.save();
        clipFront(layout);
        frontCtx.save();
        frontCtx.scale(1, bounce.heightScale());
        drawBalls(frontCtx, stampSheet, hand);
        boxShade.draw(frontCtx, stampSheet, boxDepths, shadeOpts);
        drawPlopHeads(frontCtx, hand.balls.plops);
        frontCtx.restore();
        frontCtx.transform(1, 0, 0, -1, -boxRect.x - 3, boxRect.y);
        drawGrains(frontCtx);
        frontCtx.restore();
      }
      backCtx.save();
      backCtx.transform(1, 0, 0, -1, -1, canvasRect.height);
      groundShade.draw(backCtx, stampSheet, pile.ground.depth, {
        pageHeight: minSide(),
      });
      backCtx.restore();
    }
    drawGrains(backCtx);
  };

  // A string that is stable while nothing is animating; when it is unchanged
  // and no shadow has shifted, the frame can be skipped. Returns undefined
  // (never stable) while anything is in motion.
  const staticSig = ({ aboveBox }) => {
    const { balls, drift } = hand;
    const moving =
      bounce.isMoving() ||
      [balls.all, balls.plops, drift.crumbs, pile.grains, clumps.all].some(
        (list) => list.length,
      );
    const size = [canvasRect.width, canvasRect.height, win.devicePixelRatio];
    const introStr = intro.toFixed(2);
    return moving
      ? undefined
      : JSON.stringify([size, boxRect, greetRect, aboveBox, theme(), introStr]);
  };

  const maybeRender = (dt, layout) => {
    const key = staticSig(layout);
    const dirty =
      reveal ||
      !key ||
      key !== staticKey ||
      boxShade.hasChanged(boxDepths, { boxFloor: hand.drift.floor }) ||
      groundShade.hasChanged(pile.ground.depth, { pageHeight: minSide() });
    if (dirty) {
      sizeBack();
      render(dt, layout, key);
      staticKey = reveal ? undefined : key;
    }
  };

  const updatePointer = () => {
    const grabbable = active && digX !== undefined && hand.canGrab();
    backCanvas.style.pointerEvents = grabbable ? 'auto' : '';
  };

  const grow = (step, layout) => {
    clock += step;
    if (clock > 600 && clock - groundFitAt > 0.5) {
      groundFitAt = clock;
      pile.fitGround(Math.ceil(canvasRect.width) + 3, minSide());
    }
    hand.drift.buildUp(step);
    const before = pile.onBox.depth.slice();
    pile.keepWithin(layout, step, lastFrame - lastInput < 600);
    pile.grow(step, clock);
    hand.balls.sinkWithPile(before);
  };

  const settleProgress = (ts) =>
    clamp((ts - idleSince - 3e5) / 33e5, 0, 1);

  const frame = (now) => {
    const started = win.performance.now();
    const elapsed = Math.max(0, (now - lastFrame) / 1000);
    const clamped = Math.min(0.25, elapsed);
    lastFrame = now;
    if (bounce.step(clamped)) shedClumps([-1, 1]);
    const wasActive = active;
    active = measure();
    if (active !== wasActive) idleSince = now;
    const dt = wasActive ? elapsed : clamped;
    const measureFn = clock + dt > 600 ? measureLayout : measureContent;
    const layout = active
      ? measureFn(container, canvasRect, boxRect)
      : undefined;
    if (active) {
      boxRect.y -= bounce.height;
      boxRect.height += bounce.height;
    }
    const shrinking = !active && !backCanvas.clientWidth;
    const wasShrinking = wasActive && shrinking;
    if (!active && backCanvas.width && !wasShrinking) {
      sizeBack();
      sizeFront();
      switchLayer.remove();
    }
    const idle = now - idleSince > (doc.hasFocus() ? 72e5 : 18e4);
    intro = active ? Math.max(settleProgress(now), intro - clamped / 4) : 0;
    reveal = stampSheet
      ? clamp(reveal + (idle ? -clamped : clamped) / 1.5, 0, 1)
      : 0;
    if (!reveal || intro < 0.4) {
      compositor?.free();
      compositor = undefined;
    } else if (!idle && settleProgress(now) && hasUAData()) {
      compositor ??= new FlakeCompositor();
    }
    for (const drag of drags) drag.strength *= Math.exp(-clamped / 1.05);
    drags = drags.filter((d) => d.strength > 0.03).slice(-160);
    const stepped = active && hand.step(clamped, boxRect.height);
    if (hand.balls.countNewSnowman())
      recordBuilt({ event_key: 'claudeai.meandering_orbit.built', version: 1 });
    if (layout) {
      grow(stampSheet ? dt : dt - clamped, layout);
      pile.step(clamped, clock, boxTop(), canvasRect.height, overBox);
      boxDepths = boxShadowDepths(hand, pile.onBox);
      if (stampSheet) {
        maybeRender(clamped, layout);
        switchLayer.follow(canvasRect, !wasActive);
      } else if (now - lastInput > 1500) {
        advanceStamp();
      }
    }
    updatePointer();
    syncTouchStart();
    const settled = !drags.length && (!stampSheet || reveal === 1);
    if (shrinking && !wasShrinking && settled) return;
    const offscreen = canvasRect.bottom <= 1;
    if (!active || offscreen || (idle && reveal === 0)) {
      timer = win.setTimeout(resume, 500);
    } else if (now - lastInput < 600 && minBudget() * 6 > 26) {
      scheduleIdle(started, 6);
    } else if (
      drags.length ||
      pile.grains.length ||
      clumps.all.length ||
      bounce.isMoving() ||
      (stepped && now - idleSince < 5e3)
    ) {
      restart();
    } else {
      scheduleIdle(started, 2);
    }
  };

  const minBudget = () => Math.min(...frameBudgets);

  // Wait out a cheap idle period, tracking how long the last frame took so the
  // next wake-up lands on a quiet moment rather than contending for a frame.
  const scheduleIdle = (since, factor) => {
    timer = win.setTimeout(() => {
      const spent = win.performance.now() - since;
      frameBudgets = [...frameBudgets.slice(-4), spent];
      const delay = clamp(minBudget() * factor, 26 - spent, 200);
      const nextBudget = Math.max(26, minBudget() + delay);
      timer = win.setTimeout(() => scheduleFrame(nextBudget), delay);
    });
  };

  const scheduleFrame = (budget) => {
    raf = win.requestAnimationFrame((ts) => {
      nearTop(ts - lastFrame, budget) ? scheduleFrame(budget) : frame(ts);
    });
  };

  const stopTimers = () => {
    win.clearTimeout(timer);
    win.cancelAnimationFrame(raf);
  };

  const restart = () => {
    stopTimers();
    raf = win.requestAnimationFrame(frame);
  };

  const resume = () => {
    active && !doc.hidden ? frame(win.performance.now()) : restart();
  };

  const resizeObs = new win.ResizeObserver(() => {
    backCanvas.clientWidth
      ? active === false && (stopTimers(), frame(win.performance.now()))
      : switchLayer.fadeOut();
  });

  const recordDrag = (point, now) => {
    if (lastPointer && now - lastPointer.at <= 250) {
      const dx = point.x - lastPointer.x;
      const dy = point.y - lastPointer.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 14) return; // too small a move; keep the previous reference point
      const speed = dist / (now - lastPointer.at + 1);
      const gain =
        Math.min(1.25, 0.45 + 0.6 * speed) * Math.min(1, 90 / dist);
      drags.push({ ...point, vx: dx * gain, vy: dy * gain, strength: 1 });
    }
    lastPointer = { ...point, at: now };
  };

  const onActivity = (e) => {
    if (active && settleProgress(e.timeStamp)) {
      intro = settleProgress(e.timeStamp);
      reveal = 1;
      restart();
    }
    idleSince = e.timeStamp;
    if (e.type === 'input') lastInput = idleSince;
  };

  const onPointerMove = (e) => {
    if (!active || !stampSheet) return;
    const local = { x: e.clientX - canvasRect.x, y: e.clientY - canvasRect.y };
    hand.point(
      { x: local.x - boxRect.x - 3, z: boxRect.y - local.y },
      digX === undefined,
    );
    pile.dig(
      digX ?? local.x,
      local,
      e.timeStamp,
      boxTop(),
      canvasRect.height,
      hand.balls.pushed?.x,
    );
    recordDrag(local, e.timeStamp);
    digX = local.x;
    updatePointer();
    restart();
  };

  const onTouchMove = ({ touches, timeStamp }) => {
    if (touches.length === 1) {
      const { clientX, clientY } = touches[0];
      onPointerMove({ clientX, clientY, timeStamp });
    }
  };

  const isInteractive = ({ target }) =>
    target instanceof win.Element &&
    !!(
      target.closest(INTERACTIVE_SELECTOR) ??
      (!hand.isOverBall() && target.closest(SPARK_SELECTOR))
    );

  const onMouseDown = (e) => {
    if (
      active &&
      e.button === 0 &&
      digX !== undefined &&
      !isInteractive(e) &&
      hand.canGrab()
    ) {
      e.preventDefault();
      dropBall();
      hand.grab();
      grab = grabCursor({ c: e });
      grab.set('grabbing');
      restart();
    }
  };

  const onTouchStart = (e) => {
    dropBall();
    onTouchMove(e);
    const ball = hand.ballUnderFinger();
    if (
      active &&
      ball &&
      !isInteractive(e) &&
      e.cancelable &&
      e.touches.length === 1
    ) {
      e.preventDefault();
      hand.balls.hold(ball);
    }
  };

  const onTouchEnd = () => {
    dropBall();
    clearDig();
    updatePointer();
  };

  const syncTouchStart = () => {
    active && hand.balls.all.length
      ? container.addEventListener('touchstart', onTouchStart, {
          passive: false,
        })
      : container.removeEventListener('touchstart', onTouchStart);
  };

  const dropBall = () => {
    grab?.clear();
    grab = undefined;
    hand.balls.drop();
  };

  const onWindowPointerMove = (e) => {
    if (grab) e.buttons ? onPointerMove(e) : dropBall();
  };

  const clearDig = () => {
    if (!grab) digX = undefined;
  };

  const onScroll = () => {
    clearDig();
    if (active) restart();
  };

  const onPointerEnter = (e) => {
    clearDig();
    onPointerMove(e);
  };

  const onGreetingClick = (e) => {
    const spark = container.querySelector(SPARK_SELECTOR);
    if (!active || !spark || !e.composedPath().includes(spark)) return;
    const box = spark.getBoundingClientRect();
    const inner = (spark.firstElementChild ?? spark).getBoundingClientRect();
    const origin = `${inner.x + inner.width / 2 - box.x}px 50%`;
    spark.animate(
      {
        rotate: ['0deg', '-18deg', '15deg', '-11deg', '6deg', '0deg'],
        transformOrigin: [origin, origin],
      },
      { duration: 600, easing: 'ease-in-out' },
    );
  };

  const abort = new AbortController();
  const opts = { passive: true, signal: abort.signal };
  container.addEventListener('pointermove', onPointerMove, opts);
  container.addEventListener('pointerenter', onPointerEnter, opts);
  container.addEventListener('pointerleave', clearDig, opts);
  container.addEventListener('touchmove', onTouchMove, opts);
  container.addEventListener('touchend', onTouchEnd, opts);
  container.addEventListener('touchcancel', onTouchEnd, opts);
  container.addEventListener('input', onActivity, opts);
  container.addEventListener('click', onGreetingClick, opts);
  container.addEventListener('mousedown', onMouseDown, { signal: abort.signal });
  container.addEventListener('scroll', onScroll, opts);
  win.addEventListener('pointermove', onWindowPointerMove, opts);
  win.addEventListener('blur', dropBall, opts);
  win.addEventListener('mouseup', dropBall, opts);
  win.addEventListener('pointerup', dropBall, opts);
  for (const eventName of ['focus', 'keyup', 'pointerdown', 'pointermove', 'wheel'])
    win.addEventListener(eventName, onActivity, opts);
  resizeObs.observe(backCanvas);
  const cancelInitial = schedule(2, restart, 1000);

  return () => {
    cancelInitial();
    abort.abort();
    resizeObs.disconnect();
    compositor?.free();
    switchLayer.remove();
    container.removeEventListener('touchstart', onTouchStart);
    dropBall();
    backCanvas.style.pointerEvents = '';
    stopTimers();
  };
}
