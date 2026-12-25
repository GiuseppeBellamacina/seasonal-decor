// Cross-check the clean balls port against the original claude.ai chunk.
//
//   node tests/balls.cross.mjs
//
// Loads neve/drift.js and neve/balls.js (originals) via $lk$ shims, then
// compares the clean port: pure helpers, Snowfall physics (seeded RNG), and a
// full scripted Hand simulation (identical pointer input + seeded RNG, so any
// behavioural drift desyncs and shows up). "balls: OK" means identical.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import * as cleanDrift from '../src/engine/drift.js'
import * as clean from '../src/engine/balls.js'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const read = f => readFileSync(join(root, 'neve', f), 'utf8')

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
globalThis.self = globalThis

// —— load original drift, then original balls fed with drift's exports ————
let driftBundle
self.$lk$ = { push: (_n, _s, f) => (driftBundle = f({ e: (...x) => x }, clamp, lerp)) }
;(0, eval)(read('drift.js'))
// drift exports: [S,v,s,c,i,r,w,f,n,D,g,a,T,_,O,d]
const dBoxProfile = driftBundle[0]
const dDrawCrumb = driftBundle[2]
const dDrawClump = driftBundle[3]
const dNoise1d = driftBundle[4]
const dSmoothstep = driftBundle[5]
const dAddRidges = driftBundle[6]
const OrigBank = driftBundle[7]
const dHash = driftBundle[8]
const OrigDepthField = driftBundle[9]
const dNoise2d = driftBundle[11]
const dMaxOf = driftBundle[12]
const dEaseOut = driftBundle[15]

let ballsBundle
self.$lk$ = {
  push: (_n, _s, f) => (ballsBundle = f({ e: (...x) => x }, clamp, lerp, dDrawCrumb, dDrawClump, dNoise1d, dSmoothstep, dAddRidges, dHash, dNoise2d, dMaxOf, dEaseOut)),
}
;(0, eval)(read('balls.js'))
// balls exports: [d,F,v,O,N,m,h,re,b,M,me,y,ee,ue,_,he,j]
const radius = ballsBundle[0]
const palette = ballsBundle[1]
const nearTop = ballsBundle[7]
const OrigHand = ballsBundle[13]
const Snowfall = ballsBundle[15]
const boxShadowDepths = ballsBundle[16]

// —— assertions —————————————————————————————————————————————————————————
let failures = 0
const near = (a, b) => Math.abs(a - b) <= 1e-9 + 1e-9 * Math.max(Math.abs(a), Math.abs(b))
function check(label, got, want) {
  if (typeof got === 'number' && Number.isNaN(got) && Number.isNaN(want)) return
  const ok = typeof got === 'number' ? near(got, want) : got === want
  if (!ok) {
    failures++
    if (failures <= 25) console.error(`  MISMATCH ${label}: clean=${got} orig=${want}`)
  }
}
const realRandom = Math.random
function seeded(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

// 1) radius / palette / nearTop
for (let n = 0; n < 2000; n++) {
  const mass = realRandom() * 6000 + 0.01
  check('radius', clean.radius({ mass }), radius({ mass }))
  const a = (realRandom() - 0.5) * 100
  const b = (realRandom() - 0.5) * 100
  check('nearTop', clean.nearTop(a, b), nearTop(a, b))
}
for (const mode of ['dark', 'light']) {
  const c = clean.palette(mode)
  const o = palette(mode)
  check(`palette(${mode}).body`, c.body, o.body)
  check(`palette(${mode}).inkAlpha`, c.inkAlpha, o.inkAlpha)
  check(`palette(${mode}).ink0`, c.ink[0], o.ink[0])
}

// 2) boxShadowDepths — needs a drift Bank, a plow bank, an onBox field
{
  const mkDrift = (Bank, DepthField) => {
    const drift = new Bank(606, 26, 0.6)
    const onBox = new DepthField(120, (c, s) => 14 * s)
    const bank = { depth: new Float64Array(drift.width) }
    for (let i = 0; i < bank.depth.length; i++) bank.depth[i] = 5 * Math.sin(i / 11) ** 2
    return { drift, onBox, bank }
  }
  const c = mkDrift(cleanDrift.Bank, cleanDrift.DepthField)
  const o = mkDrift(OrigBank, OrigDepthField)
  const cg = clean.boxShadowDepths({ drift: c.drift, bank: c.bank }, c.onBox)
  const og = boxShadowDepths({ drift: o.drift, bank: o.bank }, o.onBox)
  check('boxShadowDepths.len', cg.length, og.length)
  for (let i = 0; i < Math.min(cg.length, og.length); i++) check(`boxShadowDepths[${i}]`, cg[i], og[i])
}

// 3) Snowfall physics (seeded)
{
  const depths = Array.from({ length: 120 }, (_, i) => 20 + 18 * Math.sin(i / 9) + 6 * Math.cos(i / 3))
  const run = (Fall, seed) => {
    Math.random = seeded(seed)
    const f = new Fall()
    let time = 0
    for (let step = 0; step < 300; step++) {
      time += 0.016
      f.step(depths, 0.016, time)
    }
    return f.all
  }
  const c = run(clean.Snowfall, 7)
  const o = run(Snowfall, 7)
  check('Snowfall.len', c.length, o.length)
  for (let i = 0; i < Math.min(c.length, o.length); i++)
    for (const k of ['x', 'z', 'vx', 'vz', 'secondsLeft', 'seed']) check(`Snowfall[${i}].${k}`, c[i][k], o[i][k])
  Math.random = realRandom
}

// 4) full Hand simulation — identical scripted pointer input + seeded RNG
{
  // deterministic pointer walk (separate PRNG so both runs share the same path)
  const walk = (() => {
    const rnd = seeded(99)
    const path = []
    let x = 300
    let z = 2
    for (let i = 0; i < 360; i++) {
      x = clamp(x + (rnd() - 0.5) * 60, 20, 580)
      z = clamp(z + (rnd() - 0.5) * 18 - 1, -140, 30)
      // every so often drift up to carry/stack, then back to the floor
      if (i % 60 < 12) z = clamp(z - 30, -140, 30)
      path.push({ x, z, grab: i % 90 === 20, drop: i % 90 === 55 })
    }
    return path
  })()

  const build = (Bank, DepthField, Hand) => {
    const drift = new Bank(606, 26, 1)
    const pile = new DepthField(600, (c, s) => 40 * s)
    for (let i = 0; i < 20; i++) pile.grow(1) // build up some floor snow
    return new Hand(drift, pile)
  }

  const run = (Bank, DepthField, Hand, seed) => {
    Math.random = seeded(seed)
    const hand = build(Bank, DepthField, Hand)
    hand.point({ x: walk[0].x, z: walk[0].z }, true)
    for (const p of walk) {
      hand.point({ x: p.x, z: p.z }, false)
      if (p.grab && hand.canGrab()) hand.grab()
      if (p.drop) hand.balls.drop()
      hand.step(0.016, 200)
    }
    return hand
  }

  const c = run(cleanDrift.Bank, cleanDrift.DepthField, clean.Hand, 1234)
  const o = run(OrigBank, OrigDepthField, OrigHand, 1234)

  check('Hand.balls.len', c.balls.all.length, o.balls.all.length)
  check('Hand.speed', c.speed, o.speed)
  check('Hand.bank.mass', c.bank.mass, o.bank.mass)
  check('Hand.plops.len', c.balls.plops.length, o.balls.plops.length)
  check('Hand.drift.crumbs', c.drift.crumbs.length, o.drift.crumbs.length)
  const ci = c.balls.all
  const oi = o.balls.all
  for (let i = 0; i < Math.min(ci.length, oi.length); i++)
    for (const k of ['x', 'z', 'vx', 'vz', 'mass', 'angle', 'flatness', 'secondsAsHead', 'grounded']) check(`Hand.ball[${i}].${k}`, ci[i][k] ?? 0, oi[i][k] ?? 0)
  // compare on-stacking by index
  for (let i = 0; i < Math.min(ci.length, oi.length); i++) check(`Hand.ball[${i}].on`, ci.indexOf(ci[i].on), oi.indexOf(oi[i].on))
  // snow fields
  const sum = a => a.reduce((s, v) => s + v, 0)
  check('Hand.drift.depthSum', sum(c.drift.depth), sum(o.drift.depth))
  check('Hand.pile.depthSum', sum(c.pile.depth), sum(o.pile.depth))
  for (let i = 0; i < c.drift.depth.length; i += 7) check(`Hand.drift.depth[${i}]`, c.drift.depth[i], o.drift.depth[i])
  Math.random = realRandom
}

Math.random = realRandom
if (failures) {
  console.error(`balls: FAILED (${failures} mismatches)`)
  process.exit(1)
}
console.log('balls: OK')
