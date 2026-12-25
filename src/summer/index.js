// Summer for web pages: the Claude Code summer scene (hooks/summer.ts) on a 2D
// canvas. A sea along the foot of the container with waves that wash up a
// beach, wet it and smooth it back; a dune on the `box` element. Dig the sand,
// press on it to fill a bucket, drag the bucket through the sand to fill it
// more, let go to turn it out as a tower; stack towers into a castle. The
// pointer ripples the sea, a press splashes it, a fling raises the wind.
// Physics run in CSS pixels with y up from the container's bottom edge.

const COLS = 256;
const TOWERS = 10;
const MAX_R = 32.5;
const CASTLE_R = 10.5;
const CASTLE_DELAY = 0.25;
const BURST_SPEED = 470;
const TALL = 0.75; // a tower's half-height, in half-widths
const CELL = 4; // sea and ripple grid, in pixels
const INTERACTIVE =
  'a, button, input, textarea, select, label, summary, [role=button], [contenteditable], [tabindex]:not([tabindex="-1"])';

const LOOKS = {
  light: {
    sand: [234, 217, 181], shade: [199, 171, 122], deep: [158, 204, 217], far: [199, 227, 235],
    water: [184, 222, 235], foam: [255, 255, 255], pole: '#6b5c45', drop: '#ffffff',
  },
  dark: {
    sand: [138, 117, 83], shade: [97, 81, 56], deep: [36, 71, 84], far: [46, 79, 92],
    water: [51, 92, 107], foam: [209, 224, 230], pole: '#4d402e', drop: '#bfd9e6',
  },
};
const FLAG = '#d97757';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const hash = n => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const rgb = (c, k = 1, a = 1) => `rgb(${c[0] * k} ${c[1] * k} ${c[2] * k} / ${a})`;
const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

const beachAt = x => 30 + 6 * Math.sin(x * 0.013 + 1) + 3 * Math.sin(x * 0.041 + 2);
const duneAt = (x, w) => (13 + 4 * Math.sin(x * 0.029 + 0.6)) * smoothstep(2, 40, Math.min(x, w - x));

/**
 * Mount the summer scene on a container.
 * @param {HTMLElement} container  Positioned; the scene fills it.
 * @param {{ box?: Element | null, theme: () => string }} options
 * @returns {() => void} Tear-down function.
 */
export function mountSummer(container, { box, theme }) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const canvas = doc.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none';
  container.append(canvas);
  const ctx = canvas.getContext('2d');
  const sea = doc.createElement('canvas');
  const seaCtx = sea.getContext('2d');
  const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)');

  let W = 0;
  let H = 0;
  let boxW = 0;
  let floor = new Float32Array(COLS);
  let dune = new Float32Array(COLS);
  let ripH = new Float32Array(0);
  let ripV = new Float32Array(0);
  let ripCols = 0;
  let ripRows = 0;
  let ripClock = 0;
  const c = { x: 0, y: 0, z: 0, w: 0, on: false }; // box: left, bottom, right, top
  const towers = [];
  const grains = [];
  const wind = { x: 30 };
  const ptr = { x: -1e4, y: -1e4, px: -1e4, py: -1e4, down: false, fresh: false, inside: false, held: null };
  let time = 0;
  let digging = 0;

  // —— the world ———————————————————————————————————————————————————————

  const horizon = () => Math.min(H * 0.3, 320);

  const depthAt = (x, onBox) => {
    const u = onBox ? (x - c.x) / Math.max(1, c.z - c.x) : x / W;
    if (onBox && (!c.on || u < 0 || u > 1)) return 0;
    const f = clamp(u * COLS - 0.5, 0, COLS - 1);
    const i = Math.floor(f);
    const row = onBox ? dune : floor;
    return mix(row[i], row[Math.min(i + 1, COLS - 1)], f - i);
  };

  // what something at x, y stands on: the box top while above it, else the floor
  const groundAt = (x, y) =>
    c.on && x > c.x && x < c.z && y > c.w - 6 ? { base: c.w, h: depthAt(x, true), box: true } : { base: 0, h: depthAt(x, false), box: false };

  // how far the surf runs down over the sand at x, and how wet it leaves it
  const surf = x => {
    const k = time / 7 + x * 0.00025;
    const wave = Math.floor(k);
    const ph = k - wave;
    const big = 0.35 + 0.65 * (hash(wave * 3.7) >= 0.62 ? 1 : 0);
    const amp = (5 + 13 * big) * (1 + Math.min(1.2, Math.abs(wind.x) / 500));
    const run = smoothstep(0, 0.16, ph) * (1 - smoothstep(0.16, 0.55, ph));
    // both start and end at 0, so one wave hands over to the next without a step
    return { run: amp * run * (0.85 + 0.15 * Math.sin(x * 0.02 + wave)), wet: smoothstep(0, 0.16, ph) * (1 - smoothstep(0.16, 0.95, ph)) * amp * 0.9 };
  };

  const onSea = (x, y) => {
    const inBox = c.on && x > c.x && x < c.z && y > c.y && y < c.w + depthAt(x, true);
    return !inBox && y > depthAt(x, false) + 2 && y < horizon();
  };

  const scoop = (x, y) => {
    const g = groundAt(x, y);
    if (g.h < 4 || y < g.base - 8 || y > g.base + g.h + 8) return 0;
    return clamp(6 + g.h * 0.15, 7, 11);
  };

  const hits = (t, x, y) => Math.abs(x - t.x) <= t.r + 6 && Math.abs(y - t.y) <= t.r * TALL + 6;
  const topAt = (x, y) => towers.filter(t => hits(t, x, y)).sort((a, b) => b.y - a.y)[0];
  const carries = t => towers.some(o => o.on === t);
  const depthOf = t => {
    let n = 0;
    for (let k = t.on; k && n < 4; k = k.on) n++;
    return n;
  };

  // add or take sand around x on the row under it
  const reshape = (onBox, x, fn) => {
    const row = onBox ? dune : floor;
    const x0 = onBox ? c.x : 0;
    const w = onBox ? c.z - c.x : W;
    for (let i = 0; i < COLS; i++) {
      const cx = x0 + ((i + 0.5) / COLS) * w;
      row[i] = clamp(fn(row[i], Math.abs(cx - x), cx), 0, onBox ? 50 : 80);
    }
  };

  const throwGrains = (x, y, n, force, drop = false) => {
    for (let i = 0; i < n; i++) {
      const turn = Math.random() * Math.PI;
      const f = force * (0.4 + Math.random() * 0.6);
      grains.push({ x, y, vx: Math.cos(turn) * f * 0.6, vy: Math.abs(Math.sin(turn)) * f + 40, age: 0, size: 1.5 + Math.random() * 2.5, drop });
    }
  };

  const crumble = t => {
    towers.splice(towers.indexOf(t), 1);
    if (ptr.held === t) ptr.held = null;
    const g = groundAt(t.x, t.y - t.r * TALL);
    reshape(g.box, t.x, (h, d) => h + t.r * 0.8 * Math.max(0, 1 - (d / (t.r * 2.2)) ** 2));
    throwGrains(t.x, t.y - t.r * TALL * 0.5, 24, 60 + t.r * 4);
  };

  // —— measuring ————————————————————————————————————————————————————————

  const measure = () => {
    const r = container.getBoundingClientRect();
    const w = Math.round(r.width);
    const h = Math.round(r.height);
    const dpr = Math.min(2, win.devicePixelRatio || 1);
    if (w !== W || h !== H) {
      if (w !== W) for (let i = 0; i < COLS; i++) floor[i] = beachAt(((i + 0.5) / COLS) * w);
      W = w;
      H = h;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ripCols = Math.ceil(W / CELL);
      ripRows = Math.ceil(horizon() / CELL);
      ripH = new Float32Array(ripCols * ripRows);
      ripV = new Float32Array(ripCols * ripRows);
      sea.width = Math.max(1, ripCols);
      sea.height = Math.max(1, ripRows);
      for (const t of towers) t.x = clamp(t.x, t.r, W - t.r);
    }
    ctx.setTransform(dpr, 0, 0, -dpr, 0, H * dpr); // y up from the bottom edge
    const b = box?.isConnected ? box.getBoundingClientRect() : null;
    c.on = !!b && b.width > 0;
    if (c.on) {
      c.x = b.left - r.left;
      c.z = b.right - r.left;
      c.w = r.bottom - b.top;
      c.y = r.bottom - b.bottom;
      if (Math.round(b.width) !== boxW) {
        boxW = Math.round(b.width);
        for (let i = 0; i < COLS; i++) dune[i] = duneAt(((i + 0.5) / COLS) * b.width, b.width);
      }
    }
    return r;
  };

  // —— a frame of the world ————————————————————————————————————————————

  const step = dt => {
    const vx = (ptr.x - ptr.px) / Math.max(dt, 0.008);
    const vy = (ptr.y - ptr.py) / Math.max(dt, 0.008);
    const moved = Math.hypot(ptr.x - ptr.px, ptr.y - ptr.py);

    // the wind: a fling through the air raises it, then it drops
    const gust = ptr.inside && Math.hypot(vx, vy) > 220;
    const target = gust ? clamp(vx * 0.55, -650, 650) : 30 + 20 * Math.sin(time * 0.04);
    wind.x += (target - wind.x) * (1 - Math.exp(-(gust ? 3 : 0.4) * dt));

    // sand: it slides a little, the surf smooths the beach, the pointer digs it
    for (const onBox of [false, true]) {
      if (onBox && !c.on) continue;
      const row = onBox ? dune : floor;
      const prev = row.slice();
      const x0 = onBox ? c.x : 0;
      const w = onBox ? c.z - c.x : W;
      const base = onBox ? c.w : 0;
      for (let i = 0; i < COLS; i++) {
        const x = x0 + ((i + 0.5) / COLS) * w;
        let h = prev[i];
        h += ((prev[Math.max(i - 1, 0)] + prev[Math.min(i + 1, COLS - 1)]) / 2 - h) * Math.min(1, 1.5 * dt);
        if (!onBox) h += (beachAt(x) - h) * Math.min(1, (0.015 + surf(x).run * 0.03) * dt);
        const d = Math.abs(x - ptr.x);
        if (ptr.inside && d < 22 && moved > 0.5 && ptr.y > base - 10 && ptr.y < base + h + 6) {
          const dug = Math.max(0, ptr.y - base) + (d * d) / 26;
          if (dug < h) digging = Math.min(1, moved / 12);
          h = Math.min(h, dug);
        }
        row[i] = clamp(h, 0, onBox ? 50 : 80);
      }
    }
    if (digging > 0) {
      if (Math.random() < 44 * dt * digging) throwGrains(ptr.x, ptr.y, 1, 40 + 110 * digging);
      digging = 0;
    }

    // a fresh press: pick up a tower, fill a bucket from the sand, or splash
    if (ptr.fresh) {
      ptr.fresh = false;
      const picked = topAt(ptr.x, ptr.y);
      const made = scoop(ptr.x, ptr.y);
      if (picked) {
        ptr.held = picked;
        picked.on = null;
      } else if (made > 0 && towers.length < TOWERS) {
        const t = { x: ptr.x, y: ptr.y, vx: 0, vy: 0, r: made, on: null, top: 0, id: Math.random() * 100 };
        towers.push(t);
        ptr.held = t;
        const g = groundAt(ptr.x, ptr.y);
        reshape(g.box, ptr.x, (h, d) => (d < 14 ? h - 6 * (1 - d / 14) : h));
      } else if (onSea(ptr.x, ptr.y)) {
        throwGrains(ptr.x, ptr.y, 18, 110, true);
        poke(ptr.x, ptr.y, 0.5);
      }
    }
    if (!ptr.down) ptr.held = null;

    for (const t of [...towers]) {
      if (!towers.includes(t)) continue;
      const was = { x: t.x, y: t.y, vx: t.vx, vy: t.vy };
      if (t === ptr.held) {
        t.vx = clamp(vx, -1200, 1200);
        t.vy = clamp(vy, -1200, 1200);
        t.x = ptr.x;
        t.y = ptr.y;
        // the bucket fills as it is dragged through the sand
        const g = groundAt(t.x, t.y - t.r * TALL);
        const under = t.y - t.r * TALL - g.base - g.h;
        const speed = Math.abs(t.vx) + Math.abs(t.vy);
        if (under < 3 && g.h > 2 && speed > 10) {
          t.r = Math.min(MAX_R + 1, t.r + Math.hypot(t.vx, t.vy) * dt * 0.06);
          if (under > -t.r) reshape(g.box, t.x, (h, d) => (d < t.r ? h - Math.min(h, speed * dt * (1 - d / t.r)) : h));
        }
        t.top = 0;
        continue;
      }
      if (t.on && !towers.includes(t.on)) t.on = null;
      if (t.on) continue; // placed after the loose ones move

      t.vy -= 1500 * dt;
      // a pointer walking into a tower shoves it along
      if (!ptr.down && ptr.inside && Math.abs(ptr.y - t.y) < t.r * TALL && Math.abs(ptr.x - t.x) < t.r + 4 && vx * (t.x - ptr.x) > 0) {
        t.vx = clamp(vx * 0.8, -400, 400);
      }
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      const g = groundAt(t.x, was.y - t.r * TALL);
      let landed = false;
      if (t.y - t.r * TALL < g.base + g.h) {
        t.y = g.base + g.h + t.r * TALL;
        t.vy = 0;
        t.vx *= Math.exp(-9 * dt);
        landed = true;
      }
      if (t.x < t.r) [t.x, t.vx] = [t.r, 0];
      if (t.x > W - t.r) [t.x, t.vx] = [W - t.r, 0];
      if (landed && was.vy < -BURST_SPEED) {
        crumble(t);
        continue;
      }
      let gone = false;
      for (const o of towers) {
        if (o === t || Math.abs(t.x - o.x) >= t.r + o.r || Math.abs(t.y - o.y) >= (t.r + o.r) * TALL) continue;
        if (Math.hypot(was.vx - o.vx, was.vy - o.vy) > BURST_SPEED) {
          gone = true;
          break;
        }
        // turned out on top of another tower: it stacks
        if (Math.abs(t.x - o.x) < o.r && was.y - t.r * TALL >= o.y + o.r * TALL - 6 && o !== ptr.held && !carries(o)) {
          if (t.r > o.r * 1.2 || depthOf(o) >= 2) gone = true;
          else t.on = o;
          break;
        }
        // side by side, they shove each other apart
        if (Math.abs(t.y - o.y) < (t.r + o.r) * TALL * 0.9) {
          const dx = t.x - o.x;
          t.x += (dx >= 0 ? 1 : -1) * (t.r + o.r - Math.abs(dx)) * 0.5;
          t.vx = mix(t.vx, o.vx, 0.5);
        }
      }
      if (gone || (t.r >= MAX_R && !t.on)) {
        crumble(t);
        continue;
      }
      // the surf wears away a tower standing on the beach
      if (!t.on && !g.box && surf(t.x).run > 3) {
        t.r -= 2.5 * dt;
        if (t.r < 4) crumble(t);
      }
    }

    // stacked towers ride the one under them; the top of a big enough stack is a castle
    const placed = new Set();
    const place = t => {
      if (!t.on || placed.has(t)) return;
      place(t.on);
      placed.add(t);
      t.x = t.on.x;
      t.y = t.on.y + (t.on.r + t.r) * TALL;
      t.vx = t.on.vx;
      t.vy = t.on.vy;
    };
    for (const t of towers) place(t);
    for (const t of towers) {
      let base = t;
      while (base.on) base = base.on;
      const isTop = t.on && t !== ptr.held && !carries(t) && (t.top > 0 || base.r >= CASTLE_R);
      t.top = isTop ? Math.min(2.2, t.top + dt) : 0;
    }

    for (const g of grains) {
      g.age += dt;
      g.vy -= 840 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
    }
    for (let i = grains.length - 1; i >= 0; i--) if (grains[i].age > 0.9) grains.splice(i, 1);

    // ripples, stepped at 30 a second like the shader
    ripClock += dt;
    while (ripClock > 1 / 30) {
      ripClock -= 1 / 30;
      if (ptr.inside && moved > 0) poke(ptr.x, ptr.y, Math.min(moved, 30) * 0.012);
      stepRipples();
    }
    ptr.px = ptr.x;
    ptr.py = ptr.y;
  };

  const poke = (x, y, amount) => {
    const r = 14 / CELL;
    const cx = x / CELL;
    const cy = y / CELL;
    for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(ripRows - 1, Math.ceil(cy + r)); j++)
      for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(ripCols - 1, Math.ceil(cx + r)); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / r;
        if (d < 1 && onSea((i + 0.5) * CELL, (j + 0.5) * CELL)) ripV[j * ripCols + i] += amount * (1 - d);
      }
  };

  const stepRipples = () => {
    const h = ripH.slice();
    for (let j = 0; j < ripRows; j++)
      for (let i = 0; i < ripCols; i++) {
        const k = j * ripCols + i;
        if (!onSea((i + 0.5) * CELL, (j + 0.5) * CELL)) {
          ripH[k] = ripV[k] = 0;
          continue;
        }
        const around = (h[k - (i > 0)] + h[k + (i < ripCols - 1)] + h[k - (j > 0) * ripCols] + h[k + (j < ripRows - 1) * ripCols]) / 4;
        ripV[k] = (ripV[k] + (around - h[k]) * 1.4) * 0.9;
        ripH[k] = clamp(h[k] + ripV[k], -1, 1);
      }
  };

  // —— drawing ——————————————————————————————————————————————————————————

  const drawSea = look => {
    const hz = horizon();
    if (!ripCols || !ripRows) return;
    const img = seaCtx.createImageData(ripCols, ripRows);
    for (let j = 0; j < ripRows; j++) {
      const y = (j + 0.5) * CELL;
      const t = clamp(y / hz, 0, 1);
      const haze = 1 - smoothstep(hz - 26, hz + 1, y) * 0.85 - smoothstep(hz - 4, hz + 1, y) * 0.15;
      for (let i = 0; i < ripCols; i++) {
        const x = (i + 0.5) * CELL;
        const k = j * ripCols + i;
        const swell = Math.sin(y * 0.16 - time * 0.7 + Math.sin(x * 0.008 + time * 0.25) * 2.2) * (1 - t) * 0.025;
        const slope = (ripH[Math.min(k + ripCols, ripH.length - 1)] - ripH[Math.max(k - ripCols, 0)]) || 0;
        const lift = (swell + slope * 0.09) * 255;
        // image rows run top down: flip so row 0 is the water line
        const o = ((ripRows - 1 - j) * ripCols + i) * 4;
        img.data[o] = mix(look.deep[0], look.far[0], t) + lift;
        img.data[o + 1] = mix(look.deep[1], look.far[1], t) + lift;
        img.data[o + 2] = mix(look.deep[2], look.far[2], t) + lift;
        img.data[o + 3] = 255 * haze;
      }
    }
    seaCtx.putImageData(img, 0, 0);
    ctx.save();
    ctx.scale(1, -1); // draw the image the right way up in the flipped space
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sea, 0, -ripRows * CELL, ripCols * CELL, ripRows * CELL);
    ctx.restore();
    // a few glints of sun that come and go slowly
    ctx.fillStyle = '#ffffff';
    for (let k = 0; k < 40; k++) {
      const g = hash(k * 13.7 + 1.3);
      const x = hash(k * 3.1 + 7) * W;
      const y = depthAt(x, false) + 6 + hash(k * 5.9 + 2) * (hz - 36);
      const a = smoothstep(0.6, 1, Math.sin(time * (0.7 + g) + g * 40)) * (1 - y / hz * 0.5) * 0.7;
      if (a <= 0.01 || y > hz - 20) continue;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.ellipse(x, y, 2.2, 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const sandPath = (onBox, lift = 0) => {
    const x0 = onBox ? c.x : 0;
    const w = onBox ? c.z - c.x : W;
    const base = onBox ? c.w : 0;
    const row = onBox ? dune : floor;
    ctx.beginPath();
    ctx.moveTo(x0, base);
    for (let i = 0; i < COLS; i++) ctx.lineTo(x0 + ((i + 0.5) / COLS) * w, base + row[i] + lift);
    ctx.lineTo(x0 + w, base);
    ctx.closePath();
  };

  const drawSand = (look, onBox) => {
    const base = onBox ? c.w : 0;
    const top = base + Math.max(...(onBox ? dune : floor));
    const fill = ctx.createLinearGradient(0, base, 0, top);
    fill.addColorStop(0, rgb(mixRgb(look.sand, look.shade, onBox ? 0.35 : 0.5)));
    fill.addColorStop(1, rgb(look.sand));
    sandPath(onBox);
    ctx.fillStyle = fill;
    ctx.fill();
    if (onBox) return;
    // the band the surf left wet
    ctx.beginPath();
    for (let x = 0; x <= W; x += CELL) ctx.lineTo(x, depthAt(x, false));
    for (let x = W; x >= 0; x -= CELL) ctx.lineTo(x, depthAt(x, false) - surf(x).wet);
    ctx.closePath();
    ctx.fillStyle = rgb(look.shade, 0.85, 0.5);
    ctx.fill();
  };

  const drawSurf = look => {
    ctx.beginPath();
    for (let x = 0; x <= W; x += CELL) ctx.lineTo(x, depthAt(x, false) + 1);
    for (let x = W; x >= 0; x -= CELL) ctx.lineTo(x, depthAt(x, false) - surf(x).run);
    ctx.closePath();
    ctx.fillStyle = rgb(look.water, 1, 0.45);
    ctx.fill();
    ctx.beginPath();
    let on = false;
    for (let x = 0; x <= W; x += CELL) {
      const run = surf(x).run;
      if (run < 0.3) {
        on = false;
        continue;
      }
      const y = depthAt(x, false) - run;
      if (on) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      on = true;
    }
    ctx.strokeStyle = rgb(look.foam, 1, 0.9);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  };

  const drawTower = (look, t) => {
    const hh = t.r * TALL;
    const foot = t.y - hh;
    const head = t.y + hh;
    const narrow = t.r * 0.86;
    const body = ctx.createLinearGradient(t.x - t.r, 0, t.x + t.r, 0);
    body.addColorStop(0, rgb(look.sand));
    body.addColorStop(1, rgb(mixRgb(look.sand, look.shade, 0.55)));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(t.x - t.r, foot);
    ctx.lineTo(t.x + t.r, foot);
    ctx.lineTo(t.x + narrow, head);
    ctx.lineTo(t.x - narrow, head);
    ctx.closePath();
    ctx.fill();
    // a turned-out bucket's ridges
    ctx.strokeStyle = rgb(look.shade, 0.8, 0.35);
    ctx.lineWidth = 1;
    for (const u of [1 / 3, 2 / 3]) {
      const y = foot + u * 2 * hh;
      const half = t.r * (1 - 0.14 * u);
      ctx.beginPath();
      ctx.moveTo(t.x - half, y);
      ctx.lineTo(t.x + half, y);
      ctx.stroke();
    }
    const dark = rgb(look.shade, 0.4);
    if (carries(t) && !t.on) {
      // an arched door at the foot
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(t.x - t.r * 0.28, foot);
      ctx.lineTo(t.x - t.r * 0.28, foot + hh * 0.76);
      ctx.arc(t.x, foot + hh * 0.76, t.r * 0.28, Math.PI, 0, true);
      ctx.lineTo(t.x + t.r * 0.28, foot);
      ctx.fill();
    } else if (carries(t)) {
      ctx.fillStyle = dark; // two windows
      for (const s of [-1, 1]) ctx.fillRect(t.x + s * t.r * 0.42 - t.r * 0.1, t.y + hh * 0.1 - hh * 0.28, t.r * 0.2, hh * 0.56);
    }
    if (t.top <= CASTLE_DELAY) return;
    const age = t.top - CASTLE_DELAY;
    const rise = smoothstep(0, 0.35, age);
    ctx.fillStyle = dark; // a slit window
    ctx.fillRect(t.x - t.r * 0.09, foot + hh * 0.58, t.r * 0.18, hh * 0.64);
    // battlements
    const merlon = t.r * 0.38 * rise;
    ctx.fillStyle = rgb(mixRgb(look.sand, look.shade, 0.25));
    for (let k = 0; k < 3; k++) {
      const x = t.x - narrow + (k / 2) * (2 * narrow - narrow * 0.44);
      ctx.fillRect(x, head - 0.5, narrow * 0.44, merlon + 0.5);
    }
    // a flag that flies with the wind
    const poleTop = head + merlon + t.r * 1.6 * rise + 6;
    ctx.fillStyle = look.pole;
    ctx.fillRect(t.x - 0.8, head, 1.6, poleTop - head);
    const dir = wind.x >= 0 ? 1 : -1;
    const len = (6 + t.r * 0.55) * rise;
    const speed = 5 + Math.min(Math.abs(wind.x), 600) / 80;
    ctx.fillStyle = FLAG;
    ctx.beginPath();
    for (let a = 0; a <= len; a += 1) {
      const flap = Math.sin(time * speed - a * 0.5) * 1.2 * (a / Math.max(len, 1));
      ctx.lineTo(t.x + dir * a, poleTop - 3.5 + flap + 3.2 * (1 - a / Math.max(len, 1)));
    }
    for (let a = len; a >= 0; a -= 1) {
      const flap = Math.sin(time * speed - a * 0.5) * 1.2 * (a / Math.max(len, 1));
      ctx.lineTo(t.x + dir * a, poleTop - 3.5 + flap - 3.2 * (1 - a / Math.max(len, 1)));
    }
    ctx.fill();
  };

  const draw = () => {
    const look = LOOKS[theme() === 'dark' ? 'dark' : 'light'];
    ctx.clearRect(0, 0, W, H);
    drawSea(look);
    drawSand(look, false);
    if (c.on) drawSand(look, true);
    for (const t of [...towers].sort((a, b) => a.y - b.y)) drawTower(look, t);
    drawSurf(look);
    for (const g of grains) {
      ctx.fillStyle = g.drop ? look.drop : rgb(look.sand);
      ctx.globalAlpha = 1 - g.age / 0.9;
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.size / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  // —— the loop and the pointer ————————————————————————————————————————

  let frame = 0;
  let last = 0;
  let visible = true;
  const loop = now => {
    frame = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
    last = now;
    measure();
    // under Reduce Motion the sea and the surf hold still; what the pointer does still moves
    if (!reduced?.matches) time += dt;
    step(dt);
    draw();
    if (visible && !doc.hidden) frame = win.requestAnimationFrame(loop);
  };
  const wake = () => {
    if (!frame && visible && !doc.hidden) {
      last = 0;
      frame = win.requestAnimationFrame(loop);
    }
  };

  const toLocal = e => {
    const r = container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: r.bottom - e.clientY };
  };
  const cursor = container.style.cursor;
  const onMove = e => {
    const p = toLocal(e);
    if (!ptr.inside) [ptr.px, ptr.py] = [p.x, p.y];
    ptr.x = p.x;
    ptr.y = p.y;
    ptr.inside = true;
    const over = e.target.closest?.(INTERACTIVE) || box?.contains(e.target);
    container.style.cursor = ptr.held ? 'grabbing' : !over && (topAt(p.x, p.y) || scoop(p.x, p.y)) ? 'grab' : cursor;
  };
  const onDown = e => {
    if (e.button !== 0 || e.target.closest?.(INTERACTIVE) || box?.contains(e.target)) return;
    onMove(e);
    ptr.down = true;
    ptr.fresh = true;
    if (topAt(ptr.x, ptr.y) || scoop(ptr.x, ptr.y)) e.preventDefault(); // no text selection while building
  };
  const onUp = () => {
    ptr.down = false;
  };
  const onLeave = () => {
    ptr.inside = false;
    ptr.down = false;
    container.style.cursor = cursor;
  };
  container.addEventListener('pointermove', onMove);
  container.addEventListener('pointerdown', onDown);
  container.addEventListener('pointerleave', onLeave);
  win.addEventListener('pointerup', onUp);
  win.addEventListener('pointercancel', onUp);
  doc.addEventListener('visibilitychange', wake);
  const seen = new win.IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  seen.observe(container);
  wake();

  return () => {
    if (frame) win.cancelAnimationFrame(frame);
    frame = -1; // stays non-zero so wake() does nothing
    visible = false;
    seen.disconnect();
    container.removeEventListener('pointermove', onMove);
    container.removeEventListener('pointerdown', onDown);
    container.removeEventListener('pointerleave', onLeave);
    win.removeEventListener('pointerup', onUp);
    win.removeEventListener('pointercancel', onUp);
    doc.removeEventListener('visibilitychange', wake);
    container.style.cursor = cursor;
    canvas.remove();
  };
}
