// Step-by-step differential trace of the snow physics: original chunks vs the
// clean port, driven by the same gestures as the browser session in
// tests/visual/harness.js (build-up, dig the box, roll balls into each other,
// stack them, drag across the ground). After every tick the full internal
// state of both worlds (Hand, its balls/bank/drift, the Snowpile) is
// deep-compared; the first differing field is printed with the tick and the
// gesture. "trace: OK" means the two never diverged.
//
//   node tests/hand.trace.mjs

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import * as cleanDrift from '../src/engine/drift.js'
import * as cleanBalls from '../src/engine/balls.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = f => readFileSync(join(root, 'neve', f), 'utf8')
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
globalThis.self = globalThis

let d
self.$lk$ = { push: (_n, _s, f) => (d = f({ e: (...x) => x }, clamp, lerp)) }
;(0, eval)(read('drift.js'))
let b
self.$lk$ = { push: (_n, _s, f) => (b = f({ e: (...x) => x }, clamp, lerp, d[2], d[3], d[4], d[5], d[6], d[8], d[11], d[12], d[15])) }
;(0, eval)(read('balls.js'))

const ORIG = { Bank: d[7], Snowpile: d[14], Hand: b[13] }
const CLEAN = { Bank: cleanDrift.Bank, Snowpile: cleanDrift.Snowpile, Hand: cleanBalls.Hand }

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Mirrors the parts of snow.js mountSnow that drive the physics.
function world(mod) {
  const rng = seeded(0x1234abcd)
  const pile = new mod.Snowpile()
  let hand = new mod.Hand(new mod.Bank(0, 0, 0), pile.onBox)
  const bank = new mod.Bank(877.796875, 20, hand.drift.fill())
  pile.fitBox(bank.width)
  const prev = hand.balls
  hand = new mod.Hand(bank, pile.onBox)
  hand.balls.takeFrom(prev)
  const w = { mod, rng, pile, hand, digX: undefined, clock: 0, t: 1000 }
  w.box = { x: 188.09375, y: 339.359375, height: 120 }
  w.boxTop = { x: w.box.x + 3, y: w.box.y }
  w.pageHeight = 707
  return w
}
const ops = {
  frame(w, dt) {
    w.clock += dt
    w.t += dt * 1000
    w.hand.drift.buildUp(dt)
    const before = w.pile.onBox.depth.slice()
    w.pile.grow(dt, w.clock)
    w.hand.balls.sinkWithPile(before)
    w.hand.step(dt, w.box.height)
    w.pile.step(dt, w.clock, w.boxTop, w.pageHeight, () => false)
  },
  move(w, x, y) {
    w.hand.point({ x: x - w.box.x - 3, z: w.box.y - y }, w.digX === undefined)
    w.pile.dig(w.digX ?? x, { x, y }, w.t, w.boxTop, w.pageHeight, w.hand.balls.pushed?.x)
    w.digX = x
  },
  press(w) {
    if (w.digX !== undefined && w.hand.canGrab()) {
      w.hand.balls.drop()
      w.hand.grab()
    }
  },
  release(w) {
    w.hand.balls.drop()
  },
  leave(w) {
    w.digX = undefined
  },
}

// —— the gesture script (same shape as harness.js) ———————————————————
const script = []
const tick = (label, n = 1, dt = 0.016) => { for (let i = 0; i < n; i++) script.push([label, 'frame', dt]) }
const move = (label, x, y) => { script.push([label, 'move', x, y]); tick(label) }
const sweep = (label, y, x0, x1, step = 6) => { const s = Math.sign(x1 - x0); for (let x = x0; s > 0 ? x <= x1 : x >= x1; x += step * s) move(label, x, y) }
const drag = (label, y, x0, x1) => { move(label, x0 - 30, y); move(label, x0, y); script.push([label, 'press']); tick(label); sweep(label, y, x0, x1, 5); script.push([label, 'release']); tick(label) }
const B = { left: 188.09375, right: 1065.890625, top: 339.359375 }
tick('rest', 1500)
sweep('dig-box-1', B.top - 10, B.left + 10, B.right - 10)
sweep('dig-box-2', B.top - 4, B.right - 10, B.left + 10)
tick('dig-settle', 120)
drag('roll-1', B.top - 6, B.left + 100, B.left + 420); tick('roll-1', 120)
drag('roll-2', B.top - 6, B.right - 120, B.left + 440); tick('roll-2', 120)
drag('roll-3', B.top - 6, B.left + 600, B.left + 450); tick('roll-3', 120)
move('hover', B.left + 430, B.top - 40); move('hover', B.left + 445, B.top - 60); tick('hover', 60)
script.push(['leave', 'leave'])
for (let i = 0; i < 20; i++) tick('pile', 600, 0.05)
sweep('dig-ground', 702, 40, 1240)
drag('roll-ground', 702, 300, 700); tick('roll-ground', 120)

// —— deep diff ——————————————————————————————————————————————————————————
const near = (a, c) => a === c || (Number.isNaN(a) && Number.isNaN(c)) || Math.abs(a - c) <= 1e-9 * Math.max(1, Math.abs(a))
function diff(a, c, path, seen) {
  if (typeof a === 'number' && typeof c === 'number') return near(a, c) ? null : `${path}: orig=${a} clean=${c}`
  if (typeof a !== typeof c) return `${path}: orig ${typeof a} (${a}) vs clean ${typeof c} (${c})`
  if (a === null || c === null || typeof a !== 'object') return a === c ? null : `${path}: orig=${a} clean=${c}`
  if (seen.has(a)) return null
  seen.add(a)
  if (Array.isArray(a) || ArrayBuffer.isView(a)) {
    if (a.length !== c.length) return `${path}.length: orig=${a.length} clean=${c.length}`
    for (let i = 0; i < a.length; i++) { const r = diff(a[i], c[i], `${path}[${i}]`, seen); if (r) return r }
    return null
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(c)])) {
    if (typeof a[k] === 'function' || typeof c[k] === 'function') continue
    const r = diff(a[k], c[k], `${path}.${k}`, seen)
    if (r) return r
  }
  return null
}

const o = world(ORIG)
const c = world(CLEAN)
const realRandom = Math.random
let last = ''
for (let i = 0; i < script.length; i++) {
  const [label, op, ...args] = script[i]
  for (const w of [o, c]) {
    Math.random = w.rng
    ops[op](w, ...args)
  }
  Math.random = realRandom
  const r = diff({ hand: o.hand, pile: o.pile }, { hand: c.hand, pile: c.pile }, '', new WeakSet())
  if (r) {
    console.log(`trace: DIVERGED at step ${i} (${label} / ${op} ${args.join(',')})`)
    console.log(`  ${r}`)
    console.log(`  previous ops: ${script.slice(Math.max(0, i - 4), i).map(s => s.slice(1).join(' ')).join(' | ')}`)
    process.exit(1)
  }
  if (label !== last) { if (process.env.V) console.log(`${last} -> balls=${o.hand.balls.all.length} plops=${o.hand.balls.plops.length} stacked=${o.hand.balls.all.filter(x => x.on).length}`); last = label }
}
console.log(`trace: OK (${script.length} steps, balls=${o.hand.balls.all.length}, grains=${o.pile.grains.length})`)
