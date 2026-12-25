// Summer for web pages: the Claude Code summer scene (hooks/summer.ts) on a 2D
// canvas, seen from the side. A beach on the left slopes down to a sea on the
// right; waves roll in from the right, rise near the shore, break and run up
// the sand. Near the sand the cursor becomes a beach spade: press to take a
// spadeful, let go over the beach to pour it. Pour it on a castle and the
// castle grows a level, bigger and more elaborate each time; pour it on bare
// sand and a new castle starts. A wave that reaches a castle slumps it into a
// heap that sinks back into the beach. Physics run in CSS pixels, y up.

const COLS = 256;
const CASTLES = 6;
const MAX_LEVEL = 9;
const SLUMP = 1.4; // seconds a broken castle takes to sink into a heap
const PERIOD = 6.5; // seconds from one wave to the next
const INTERACTIVE =
  'a, button, input, textarea, select, label, summary, [role=button], [contenteditable], [tabindex]:not([tabindex="-1"])';

const LOOKS = {
  light: {
    sand: [234, 217, 181], shade: [205, 178, 130], deep: [96, 168, 190], near: [158, 212, 222],
    foam: [255, 255, 255], dark: [120, 98, 66], pole: '#6b5c45', drop: '#ffffff',
  },
  dark: {
    sand: [150, 128, 92], shade: [112, 94, 66], deep: [22, 58, 74], near: [44, 96, 112],
    foam: [214, 230, 236], dark: [64, 52, 36], pole: '#4d402e', drop: '#cfe2ea',
  },
};
const FLAG = '#d97757';
const SHELLS = ['#f3c7c0', '#fff4e6', '#e9b8a6'];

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

// a castle's size grows with its level
export const unit = level => 9 + level * 2.4;
export const halfSpan = level => unit(level) * (level >= 7 ? 4.6 : level >= 4 ? 3.3 : 1.25);

// the beach spade, as a cursor; its hotspot is the tip of the blade
const spade = load => {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'><g transform='rotate(45 16 16)'>
<rect x='14.5' y='1' width='3' height='15' rx='1.5' fill='#c66146'/><rect x='11' y='1' width='10' height='3' rx='1.5' fill='#c66146'/>
<path d='M10 15h12v7c0 5-3 9-6 9s-6-4-6-9z' fill='#d97757' stroke='#a3492f'/>
${load ? "<ellipse cx='16' cy='17' rx='7' ry='4' fill='#e3cc9b' stroke='#b89a62'/>" : ''}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 5 27, pointer`;
};
const SPADE = spade(false);
const SPADE_FULL = spade(true);

/**
 * Mount the summer scene on a container.
 * @param {HTMLElement} container  Positioned; the scene fills it.
 * @param {{ box?: Element | null, theme: () => string }} options  `box`: presses on it are left to the page.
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
  const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)');

  let W = 0;
  let H = 0;
  const delta = new Float32Array(COLS); // sand taken or added, over the base beach
  const castles = []; // { x, level, grown, slump, seed }
  const grains = [];
  const ptr = { x: -1e4, y: -1e4, inside: false, carrying: false };
  let time = 0;

  // —— the shore ————————————————————————————————————————————————————————

  const sea = () => clamp(H * 0.2, 30, 140); // the sea's surface, from the bottom
  const shore = () => W * 0.5;
  const berm = () => sea() + clamp(H * 0.12, 20, 90); // the beach's height at the left edge

  // the beach before anyone touches it: a flat top that steepens to the water, then the sea bed
  const baseAt = x => {
    const xs = shore();
    if (x >= xs) return Math.max(0, sea() - (x - xs) * 0.3);
    const s = (xs - x) / xs;
    return sea() + (berm() - sea()) * (1 - (1 - s) ** 2);
  };
  const deltaAt = x => {
    const f = clamp((x / W) * COLS - 0.5, 0, COLS - 1);
    const i = Math.floor(f);
    return mix(delta[i], delta[Math.min(i + 1, COLS - 1)], f - i);
  };
  const sandAt = x => Math.max(0, baseAt(x) + deltaAt(x));
  const reshape = fn => {
    for (let i = 0; i < COLS; i++) delta[i] = clamp(fn(delta[i], ((i + 0.5) / COLS) * W), -24, 80);
  };

  // the wave this moment: where its crest is, how far its swash has run up the beach
  const wave = () => {
    const k = time / PERIOD;
    const n = Math.floor(k);
    const ph = k - n;
    const strength = n2 => (hash(n2 * 3.7) > 0.62 ? 1 : 0.3 + 0.3 * hash(n2 * 1.3));
    const a = strength(n);
    const xs = shore();
    const reach = xs * mix(0.08, 0.42, a); // how far up the beach it can run: the left half stays dry
    const w = { n, a, ph, crestX: Infinity, crestH: 0, breaking: 0, run: 0, rushing: false, wet: 0 };
    if (ph < 0.45) {
      const u = ph / 0.45;
      w.crestX = mix(W + 60, xs, u);
      w.crestH = a * (8 + 26 * u * u) * (1 - smoothstep(0.9, 1, u) * 0.7); // it rises as the water shallows
      w.breaking = smoothstep(0.62, 0.95, u);
      w.wet = xs * mix(0.08, 0.42, strength(n - 1)) * (1 - u) * 0.6; // the last swash drying
    } else {
      const q = (ph - 0.45) / 0.55;
      w.rushing = q < 0.35;
      w.run = reach * (w.rushing ? smoothstep(0, 0.35, q) : 1 - smoothstep(0.35, 1, q));
      w.wet = w.rushing ? w.run : reach * (1 - smoothstep(0.35, 1, q) * 0.4);
    }
    return w;
  };

  const surfaceAt = (x, w) => {
    let y = sea() + 1.2 * Math.sin(x * 0.035 - time * 1.4) + 0.8 * Math.sin(x * 0.013 + time * 0.7);
    if (w.crestH > 0) {
      const g = (x - w.crestX) / (30 + 22 * w.a);
      y += w.crestH * Math.exp(-((g < 0 ? g * (1.4 + w.breaking) : g) ** 2));
    }
    return y;
  };

  const nearSand = (x, y) => x < shore() && y < sandAt(x) + 24;
  const overSea = (x, y) => x > shore() && y < sea() + 30;

  const spray = (x, y, n, force, drop = false) => {
    for (let i = 0; i < n; i++) {
      const turn = Math.random() * Math.PI;
      const f = force * (0.4 + Math.random() * 0.6);
      grains.push({ x, y, vx: Math.cos(turn) * f * 0.6, vy: Math.abs(Math.sin(turn)) * f + 40, age: 0, size: 1.5 + Math.random() * 2.5, drop });
    }
  };

  // —— the spade ————————————————————————————————————————————————————————

  const scoop = x => {
    ptr.carrying = true;
    reshape((d, cx) => d - 5 * Math.max(0, 1 - ((cx - x) / 16) ** 2));
    spray(x, sandAt(x), 8, 80);
  };

  const pour = (x, y) => {
    ptr.carrying = false;
    if (x >= shore()) {
      spray(x, surfaceAt(x, wave()), 18, 120, true); // into the sea
      return;
    }
    const ground = sandAt(x);
    spray(x, Math.min(y, ground + 30), 10, 70);
    const standing = castles.filter(c => c.slump === 0);
    const near = standing
      .filter(c => Math.abs(x - c.x) < halfSpan(c.level) + 16)
      .sort((a, b) => Math.abs(x - a.x) - Math.abs(x - b.x))[0];
    if (near) {
      if (near.level < MAX_LEVEL) {
        near.level += 1;
        near.grown = 0;
      }
      return;
    }
    const roomy = castles.every(c => Math.abs(x - c.x) > halfSpan(c.level) + halfSpan(1) + 6);
    if (castles.length < CASTLES && roomy) castles.push({ x, ground, level: 1, grown: 0, slump: 0 });
    else reshape((d, cx) => d + 6 * Math.max(0, 1 - ((cx - x) / 18) ** 2)); // no room: a little heap
  };

  // —— a frame of the world ————————————————————————————————————————————

  let sprayed = -1;
  const step = dt => {
    const w = wave();
    const xs = shore();
    if (w.breaking > 0.5 && sprayed !== w.n) {
      sprayed = w.n;
      spray(w.crestX, surfaceAt(w.crestX, w), Math.round(10 + 16 * w.a), 120 + 90 * w.a, true);
    }
    const front = xs - w.run;

    // sand slides a little; the swash smooths what it covers
    const prev = delta.slice();
    for (let i = 0; i < COLS; i++) {
      const x = ((i + 0.5) / COLS) * W;
      let d = prev[i] + ((prev[Math.max(i - 1, 0)] + prev[Math.min(i + 1, COLS - 1)]) / 2 - prev[i]) * Math.min(1, 1.2 * dt);
      if (x > front && x < xs + 40) d *= Math.exp(-1.2 * dt);
      delta[i] = d;
    }

    for (const c of [...castles]) {
      c.grown += dt;
      // the sand under a standing castle is patted flat to its foot
      if (c.slump === 0) {
        const span = halfSpan(c.level);
        reshape((d, x) => (Math.abs(x - c.x) < span ? d + (c.ground - baseAt(x) - d) * Math.min(1, 8 * dt) : d));
      }
      if (c.slump === 0 && w.rushing && w.run > 4 && front < c.x + halfSpan(c.level) * 0.3) {
        c.slump = 1e-4; // the wave has it
        spray(c.x, sandAt(c.x) + unit(c.level), 26, 110 + c.level * 10);
        spray(c.x + halfSpan(c.level), sandAt(c.x) + 6, 12, 120, true);
      }
      if (c.slump > 0) {
        c.slump += dt;
        if (c.slump >= SLUMP) {
          // the heap sinks into the beach
          const h = 4 + c.level * 1.8;
          const r = halfSpan(c.level) * 1.4;
          reshape((d, cx) => d + h * Math.max(0, 1 - ((cx - c.x) / r) ** 2));
          castles.splice(castles.indexOf(c), 1);
        }
      }
    }

    for (const g of grains) {
      g.age += dt;
      g.vy -= 840 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
    }
    for (let i = grains.length - 1; i >= 0; i--) if (grains[i].age > 0.9) grains.splice(i, 1);
  };

  // —— drawing ——————————————————————————————————————————————————————————

  const sandPath = (x0, x1, top) => {
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    for (let x = x0; x <= x1 + 3; x += 3) ctx.lineTo(Math.min(x, x1), top(Math.min(x, x1)));
    ctx.lineTo(x1, 0);
    ctx.closePath();
  };

  const drawBeach = (look, w) => {
    const fill = ctx.createLinearGradient(0, 0, 0, berm());
    fill.addColorStop(0, rgb(mixRgb(look.sand, look.shade, 0.6)));
    fill.addColorStop(1, rgb(look.sand));
    sandPath(0, W, sandAt);
    ctx.fillStyle = fill;
    ctx.fill();
    // the sand the swash left wet, darker toward the water
    const xs = shore();
    if (w.wet > 1) {
      ctx.beginPath();
      for (let x = xs - w.wet; x <= xs + 3; x += 3) ctx.lineTo(x, sandAt(x) + 0.5);
      for (let x = xs; x >= xs - w.wet; x -= 3) ctx.lineTo(x, sandAt(x) - 7);
      ctx.closePath();
      const wet = ctx.createLinearGradient(xs - w.wet, 0, xs, 0);
      wet.addColorStop(0, rgb(look.shade, 0.85, 0));
      wet.addColorStop(0.3, rgb(look.shade, 0.85, 0.45));
      wet.addColorStop(1, rgb(look.shade, 0.8, 0.6));
      ctx.fillStyle = wet;
      ctx.fill();
    }
  };

  const drawSea = (look, w) => {
    const xs = shore();
    const top = sea() + 20;
    // the water lies on the sea bed: its surface above, the sand below
    ctx.beginPath();
    for (let x = xs - 6; x <= W + 3; x += 3) ctx.lineTo(Math.min(x, W), Math.max(surfaceAt(x, w), sandAt(x)));
    for (let x = W; x >= xs - 6; x -= 3) ctx.lineTo(x, sandAt(x));
    ctx.closePath();
    const water = ctx.createLinearGradient(0, 0, 0, top);
    water.addColorStop(0, rgb(look.deep, 1, 0.95));
    water.addColorStop(1, rgb(look.near, 1, 0.8));
    ctx.fillStyle = water;
    ctx.fill();
    // a lighter line along the surface, and foam where the crest breaks
    ctx.beginPath();
    for (let x = xs - 6; x <= W + 3; x += 3) ctx.lineTo(x, surfaceAt(x, w) - 1);
    ctx.strokeStyle = rgb(look.foam, 1, 0.35);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (w.breaking > 0) {
      // whitewater down the face that tips over toward the shore, a cap of foam on top
      const x0 = Math.max(xs - 6, w.crestX - (40 + 30 * w.a));
      ctx.beginPath();
      for (let x = x0; x <= w.crestX + 6; x += 2) ctx.lineTo(x, surfaceAt(x, w));
      const taper = x => Math.sin(Math.PI * clamp((x - x0) / (w.crestX + 6 - x0), 0, 1)); // thin at both ends
      for (let x = w.crestX + 6; x >= x0; x -= 2) ctx.lineTo(x, mix(surfaceAt(x, w), sea() - 2, w.breaking * 0.85 * taper(x)));
      ctx.closePath();
      ctx.fillStyle = rgb(look.foam, 1, 0.75 * w.breaking);
      ctx.fill();
      ctx.beginPath();
      for (let x = x0 + 10; x <= w.crestX + 14; x += 2) ctx.lineTo(x, surfaceAt(x, w) + 1);
      ctx.strokeStyle = rgb(look.foam, 1, 0.95 * w.breaking);
      ctx.lineWidth = 2 + 5 * w.breaking * w.a;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    // a few glints of sun that come and go slowly
    ctx.fillStyle = '#ffffff';
    for (let k = 0; k < 24; k++) {
      const g = hash(k * 13.7 + 1.3);
      const x = mix(xs + 20, W, hash(k * 3.1 + 7));
      const y = surfaceAt(x, w) - 4 - hash(k * 5.9 + 2) * (sea() * 0.5);
      const a = smoothstep(0.6, 1, Math.sin(time * (0.7 + g) + g * 40)) * 0.6;
      if (a <= 0.01 || y < 2) continue;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.ellipse(x, y, 2.2, 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  // the swash: a thin sheet of water running up the sand, foam at its edge
  const drawSwash = (look, w) => {
    if (w.run < 1) return;
    const xs = shore();
    const front = xs - w.run;
    ctx.beginPath();
    for (let x = front; x <= xs + 3; x += 3) ctx.lineTo(x, sandAt(x) - 0.5);
    for (let x = xs; x >= front; x -= 3) ctx.lineTo(x, sandAt(x) + 1.5 + 4 * ((x - front) / w.run));
    ctx.closePath();
    ctx.fillStyle = rgb(look.near, 1, 0.6);
    ctx.fill();
    ctx.beginPath();
    for (let x = front; x <= front + Math.min(26, w.run); x += 2) ctx.lineTo(x, sandAt(x) + 1.5 + 4 * ((x - front) / w.run));
    ctx.strokeStyle = rgb(look.foam, 1, w.rushing ? 0.95 : 0.5);
    ctx.lineWidth = w.rushing ? 3.5 : 2;
    ctx.lineCap = 'round';
    ctx.stroke();
  };

  // one tower: a turned-out bucket, ridged, with battlements or a cone on top
  const tower = (x, halfW, h, top, look, u) => {
    ctx.beginPath();
    ctx.moveTo(x - halfW, 0);
    ctx.lineTo(x + halfW, 0);
    ctx.lineTo(x + halfW * 0.88, h);
    ctx.lineTo(x - halfW * 0.88, h);
    ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = rgb(look.shade, 0.85, 0.45);
    ctx.lineWidth = 1;
    for (let y = u * 0.6; y < h - 2; y += u * 0.6) {
      const half = halfW * (1 - 0.12 * (y / h));
      ctx.beginPath();
      ctx.moveTo(x - half, y);
      ctx.lineTo(x + half, y);
      ctx.stroke();
    }
    ctx.restore();
    const tw = halfW * 0.88;
    if (top === 'merlons') merlons(x - tw, x + tw, h, u * 0.36);
    if (top === 'cone') {
      ctx.beginPath();
      ctx.moveTo(x - tw - 1, h);
      ctx.lineTo(x + tw + 1, h);
      ctx.lineTo(x, h + u * 1.1);
      ctx.closePath();
      ctx.fill();
    }
  };

  const merlons = (x0, x1, y, h) => {
    const n = Math.max(2, Math.round((x1 - x0) / (h * 1.6)) | 1);
    const w = (x1 - x0) / (n * 2 - 1);
    for (let i = 0; i < n; i++) ctx.fillRect(x0 + i * 2 * w, y - 0.5, w, h + 0.5);
  };

  const flag = (x, y, len, look, size = 1) => {
    ctx.fillStyle = look.pole;
    ctx.fillRect(x - 0.8, y, 1.6, len);
    const top = y + len;
    const fl = 7 * size;
    ctx.fillStyle = FLAG;
    ctx.beginPath();
    for (let a = 0; a <= fl; a++) ctx.lineTo(x - a, top - 3 * size + Math.sin(time * 6 - a * 0.5) * (a / fl) * 1.2 + 3 * size * (1 - a / fl));
    for (let a = fl; a >= 0; a--) ctx.lineTo(x - a, top - 3 * size + Math.sin(time * 6 - a * 0.5) * (a / fl) * 1.2 - 3 * size * (1 - a / fl));
    ctx.fill();
  };

  const opening = (x, y, halfW, h, look) => {
    ctx.fillStyle = rgb(look.dark, 1, 0.85);
    ctx.beginPath();
    ctx.moveTo(x - halfW, y);
    ctx.lineTo(x - halfW, y + h - halfW);
    ctx.arc(x, y + h - halfW, halfW, Math.PI, 0, true);
    ctx.lineTo(x + halfW, y);
    ctx.fill();
  };

  // a castle by its level: each level adds to it, and each is bigger
  const drawCastle = (c, look) => {
    const L = c.level;
    const u = unit(L);
    const span = halfSpan(L);
    const ground = (c.slump > 0 ? sandAt(c.x) : c.ground) - 1;
    const e = smoothstep(0, SLUMP, c.slump);
    const pop = 1 - 0.14 * Math.exp(-5 * c.grown) * Math.cos(14 * c.grown);
    ctx.save();
    ctx.translate(c.x, ground);

    // the heap it slumps into
    if (e > 0) {
      const mh = (4 + L * 1.8) * e;
      const mr = span * (1 + 0.4 * e);
      ctx.beginPath();
      ctx.moveTo(-mr, 0);
      for (let x = -mr; x <= mr; x += 2) ctx.lineTo(x, mh * Math.max(0, 1 - (x / mr) ** 2));
      ctx.closePath();
      ctx.fillStyle = rgb(mixRgb(look.sand, look.shade, 0.3));
      ctx.fill();
    }
    if (e > 0.97) return ctx.restore();
    ctx.scale(1 + 0.5 * e, (1 - 0.92 * e) * pop);
    ctx.globalAlpha = 1 - smoothstep(0.7, 0.97, e);

    const body = ctx.createLinearGradient(-span, 0, span, 0);
    body.addColorStop(0, rgb(look.sand));
    body.addColorStop(1, rgb(mixRgb(look.sand, look.shade, 0.6)));
    ctx.fillStyle = body;

    const mainH = L >= 4 ? 2.7 * u : (1.6 + 0.2 * L) * u;
    const mainW = 1.1 * u;
    // outer towers and the outer wall
    if (L >= 7) {
      ctx.fillRect(-3.9 * u, 0, 7.8 * u, 0.9 * u);
      merlons(-3.9 * u, 3.9 * u, 0.9 * u, u * 0.3);
      for (const s of [-1, 1]) tower(s * 4.05 * u, 0.52 * u, 1.55 * u, 'merlons', look, u);
    }
    // the wall and the side towers
    if (L >= 4) {
      ctx.fillRect(-2.5 * u, 0, 5 * u, 1.25 * u);
      merlons(-2.5 * u, 2.5 * u, 1.25 * u, u * 0.34);
      for (const s of [-1, 1]) tower(s * 2.65 * u, 0.62 * u, 1.95 * u, L >= 6 ? 'cone' : 'merlons', look, u);
    }
    // the main tower, and the keep on it
    tower(0, mainW, mainH, L >= 2 ? 'merlons' : 'none', look, u);
    if (L >= 8) tower(0, 0.66 * u, mainH + 0.95 * u, 'merlons', look, u);

    // doors and windows
    if (L >= 5) {
      opening(0, 0, 0.27 * u, 0.95 * u, look);
      for (const s of [-1, 1]) opening(s * 0.45 * u, mainH * 0.55, 0.12 * u, 0.42 * u, look);
      for (const s of [-1, 1]) opening(s * 2.65 * u, 0.9 * u, 0.08 * u, 0.4 * u, look);
    } else if (L >= 3) opening(0, mainH * 0.45, 0.1 * u, 0.5 * u, look);
    if (L >= 7) for (const s of [-1, 1]) opening(s * 4.05 * u, 0.6 * u, 0.07 * u, 0.35 * u, look);

    // shells pressed into the walls
    if (L >= 9) {
      for (let i = 0; i < 7; i++) {
        const x = (-2.2 + i * 0.73) * u;
        if (Math.abs(x) < mainW * 0.9) continue;
        ctx.fillStyle = SHELLS[i % 3];
        ctx.beginPath();
        ctx.arc(x, 0.6 * u, 0.13 * u, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // flags, flying inland
    const tip = L >= 8 ? mainH + 0.95 * u + 0.36 * u : mainH + 0.36 * u;
    if (L >= 3) flag(0, tip, u * (L >= 8 ? 1.7 : 1.3), look, L >= 9 ? 1.4 : 1);
    if (L >= 6) for (const s of [-1, 1]) flag(s * 2.65 * u, 1.95 * u + 1.1 * u - 1, u * 0.7, look, 0.75);
    ctx.restore();
  };

  const draw = () => {
    const look = LOOKS[theme() === 'dark' ? 'dark' : 'light'];
    const w = wave();
    ctx.clearRect(0, 0, W, H);
    drawBeach(look, w);
    drawSea(look, w);
    for (const c of castles) drawCastle(c, look);
    drawSwash(look, w);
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

  const measure = () => {
    const r = container.getBoundingClientRect();
    const w = Math.round(r.width);
    const h = Math.round(r.height);
    const dpr = Math.min(2, win.devicePixelRatio || 1);
    if (w !== W || h !== H) {
      if (W) for (const c of castles) c.x *= w / W;
      W = w;
      H = h;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, -dpr, 0, H * dpr); // y up from the bottom edge
  };

  let frame = 0;
  let last = 0;
  let visible = true;
  const loop = now => {
    frame = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
    last = now;
    measure();
    // under Reduce Motion the sea holds still; what the pointer does still happens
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
  const leftToPage = e => e.target.closest?.(INTERACTIVE) || box?.contains(e.target);
  const onMove = e => {
    const p = toLocal(e);
    ptr.x = p.x;
    ptr.y = p.y;
    ptr.inside = true;
    container.style.cursor = ptr.carrying ? SPADE_FULL : !leftToPage(e) && nearSand(p.x, p.y) ? SPADE : cursor;
  };
  const onDown = e => {
    if (e.button !== 0 || leftToPage(e)) return;
    onMove(e);
    if (nearSand(ptr.x, ptr.y)) {
      e.preventDefault(); // no text selection while digging
      scoop(ptr.x);
      container.style.cursor = SPADE_FULL;
    } else if (overSea(ptr.x, ptr.y)) spray(ptr.x, surfaceAt(ptr.x, wave()), 18, 120, true);
  };
  const onUp = () => {
    if (!ptr.carrying) return;
    pour(ptr.x, ptr.y);
    container.style.cursor = ptr.inside && nearSand(ptr.x, ptr.y) ? SPADE : cursor;
  };
  const onLeave = () => {
    ptr.inside = false;
    if (!ptr.carrying) container.style.cursor = cursor;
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
