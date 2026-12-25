// Deterministic driver for the snow engine, shared by orig.html and clean.html.
//
// Headless virtual-time does not drive the engine's rAF loop, and the snow is a
// slow easter-egg anyway, so we replace Math.random, performance.now,
// requestAnimationFrame and setTimeout with a controllable fake clock and step
// a fixed number of accelerated frames synchronously. With the same seed and
// the same harness, the original chunk and the clean port must paint
// pixel-identical canvases; any difference is a behavioural drift to fix.

(() => {
  // —— seeded RNG (mulberry32) ————————————————————————————————————————————
  let s = 0x1234abcd;
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // —— fake clock + scheduler ————————————————————————————————————————————
  let clock = 1000;
  performance.now = () => clock;
  Date.now = () => clock;

  let rafQ = [];
  window.requestAnimationFrame = (cb) => rafQ.push(cb);
  window.cancelAnimationFrame = (cb) => {
    const i = rafQ.indexOf(cb);
    if (i >= 0) rafQ.splice(i, 1);
  };

  let timers = [];
  window.setTimeout = (cb, ms = 0) => {
    const h = { cb, at: clock + ms };
    timers.push(h);
    return h;
  };
  window.clearTimeout = (h) => {
    const i = timers.indexOf(h);
    if (i >= 0) timers.splice(i, 1);
  };

  // Advance the clock in dt steps, firing due timers and one rAF generation
  // per step. Pure functions driven by the clock stay in lockstep across pages.
  window.__drive = (frames, dt) => {
    for (let f = 0; f < frames; f++) {
      clock += dt;
      const due = timers.filter((t) => t.at <= clock);
      timers = timers.filter((t) => t.at > clock);
      for (const t of due) t.cb();
      const gen = rafQ;
      rafQ = [];
      for (const cb of gen) cb(clock);
    }
  };
})();
