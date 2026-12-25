// Cross-check the clean drift port against the original claude.ai chunk.
//
// Loads neve/drift.js (the minified original) with a tiny $lk$ shim that feeds
// it the two helpers it imports (clamp, lerp) and captures its exports, then
// compares every pure function and the class machinery against src/engine.
//
//   node tests/drift.cross.mjs
//
// Exit 0 and "drift: OK" means byte-for-behaviour identical within 1e-9.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import * as clean from '../src/engine/drift.js'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

// —— load the original chunk ————————————————————————————————————————————
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
let bundle
globalThis.self = globalThis
self.$lk$ = {
  push(_name, _spec, factory) {
    bundle = factory({ e: (...x) => x }, clamp, lerp)
  },
}
;(0, eval)(readFileSync(join(root, 'neve', 'drift.js'), 'utf8'))

// Export order is $lk$.e(S,v,s,c,i,r,w,f,n,D,g,a,T,_,O,d).
const [boxProfile, , , , noise1d, smoothstep, addRidges, Bank, hash, DepthField, , noise2d, maxOf, , Snowpile, easeOut] = bundle

// —— assertions —————————————————————————————————————————————————————————
let failures = 0
const EPS = 1e-9
const near = (a, b) => Math.abs(a - b) <= EPS + 1e-9 * Math.max(Math.abs(a), Math.abs(b))

function check(label, got, want) {
  if (Number.isNaN(got) && Number.isNaN(want)) return
  if (!near(got, want)) {
    failures++
    if (failures <= 20) console.error(`  MISMATCH ${label}: clean=${got} orig=${want} Δ=${got - want}`)
  }
}

function checkArray(label, got, want) {
  if (got.length !== want.length) {
    failures++
    console.error(`  LENGTH ${label}: clean=${got.length} orig=${want.length}`)
    return
  }
  for (let i = 0; i < got.length; i++) check(`${label}[${i}]`, got[i], want[i])
}

// Deterministic PRNG so the two implementations draw the same randoms.
function seedRandom(seed) {
  let s = seed >>> 0
  Math.random = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}
const realRandom = Math.random

// 1) pure scalar functions over random inputs
for (let n = 0; n < 4000; n++) {
  const x = (realRandom() - 0.5) * 400
  const y = Math.floor((realRandom() - 0.5) * 400)
  const seed = Math.floor(realRandom() * 50)
  const period = 1 + Math.floor(realRandom() * 40)
  const w = 20 + realRandom() * 600
  const span = 1 + realRandom() * 60
  check('hash', clean.hash(y, seed), hash(y, seed))
  check('smoothstep', clean.smoothstep(0, 1, x), smoothstep(0, 1, x))
  check('smoothstep2', clean.smoothstep(x, x + w, y), smoothstep(x, x + w, y))
  check('noise1d', clean.noise1d(x, seed), noise1d(x, seed))
  check('noise2d', clean.noise2d(x, y, period), noise2d(x, y, period))
  check('easeOut', clean.easeOut(Math.abs(x), span), easeOut(Math.abs(x), span))
}
for (let n = 0; n < 2000; n++) {
  const w = 40 + realRandom() * 600
  const x = realRandom() * w
  const stage = realRandom()
  check('boxProfile', clean.boxProfile(x, w, stage), boxProfile(x, w, stage))
}

// maxOf / addRidges over random arrays
for (let n = 0; n < 500; n++) {
  const len = 8 + Math.floor(realRandom() * 120)
  const arr = Array.from({ length: len }, () => (realRandom() - 0.3) * 50)
  check('maxOf', clean.maxOf(arr), maxOf(arr))
  const depths = Array.from({ length: len }, () => realRandom() * 40)
  const outA = new Float64Array(len)
  const outB = new Float64Array(len)
  const t = realRandom() * 10
  const r = 0.5 + realRandom() * 4
  clean.addRidges(outA, t, depths, r)
  addRidges(outB, t, depths, r)
  checkArray('addRidges', outA, outB)
}

// 2) DepthField machinery (no randomness) — identical op sequence
{
  const W = 80
  const depthFn = (col, stage) => 12 * stage * (1 + 0.3 * Math.sin(col / 7) + 0.1 * Math.cos(col / 3))
  const a = new clean.DepthField(W, depthFn)
  const b = new DepthField(W, depthFn)
  const cmp = tag => {
    checkArray(`D.depth@${tag}`, a.depth, b.depth)
    checkArray(`D.stage@${tag}`, a.stage, b.stage)
    checkArray(`D.scale@${tag}`, a.scale, b.scale)
  }
  cmp('init')
  a.grow(0.3); b.grow(0.3); cmp('grow')
  a.dig(20, 55, 4); b.dig(20, 55, 4); cmp('dig')
  const throwsA = []; const throwsB = []
  a.caveIn(0.016, (...x) => throwsA.push(x)); b.caveIn(0.016, (...x) => throwsB.push(x)); cmp('caveIn')
  checkArray('D.caveIn.throws', throwsA.flat(), throwsB.flat())
  a.scaleToward(c => 0.3 + 0.5 * Math.sin(c / 9), 0.02, 12); b.scaleToward(c => 0.3 + 0.5 * Math.sin(c / 9), 0.02, 12); cmp('scaleToward')
  a.add(40, 30); b.add(40, 30); cmp('add')
  check('D.take', a.take(40, 5), b.take(40, 5)); cmp('take')
  check('D.peak', a.peak(10, 70), b.peak(10, 70))
}

// 3) Bank machinery (seed random for spray/stepCrumbs)
{
  const W = 90
  const a = new clean.Bank(W + 6, 26, 0.5)
  const b = new Bank(W + 6, 26, 0.5)
  const cmp = tag => {
    checkArray(`Bank.depth@${tag}`, a.depth, b.depth)
    checkArray(`Bank.mass@${tag}`, a.mass, b.mass)
    checkArray(`Bank.loose@${tag}`, a.loose, b.loose)
  }
  checkArray('Bank.floor', a.floor, b.floor)
  checkArray('Bank.fullDepth', a.fullDepth, b.fullDepth)
  cmp('init')
  check('Bank.cut', a.cut(30, 2, 0.4), b.cut(30, 2, 0.4)); cmp('cut')
  a.heap(60, 44, 10, 1); b.heap(60, 44, 10, 1); cmp('heap')
  a.round(0.02); b.round(0.02); cmp('round')
  a.buildUp(0.05); b.buildUp(0.05); cmp('buildUp')
  check('Bank.pack', a.pack(44, 3), b.pack(44, 3)); cmp('pack')

  seedRandom(12345); a.spray(50, { x: 40, z: 5, vx: 60, vy: 0, vz: 0 }, 8, 120)
  seedRandom(12345); b.spray(50, { x: 40, z: 5, vx: 60, vy: 0, vz: 0 }, 8, 120)
  check('Bank.crumbs.len', a.crumbs.length, b.crumbs.length)
  for (let i = 0; i < Math.min(a.crumbs.length, b.crumbs.length); i++)
    for (const k of ['x', 'z', 'vx', 'vz', 'shape', 'size']) check(`Bank.crumb[${i}].${k}`, a.crumbs[i][k], b.crumbs[i][k])
  a.stepCrumbs(0.016, { x: 45, z: 6, vx: 50, vz: 0 }); b.stepCrumbs(0.016, { x: 45, z: 6, vx: 50, vz: 0 })
  check('Bank.crumbs.len2', a.crumbs.length, b.crumbs.length)
  Math.random = realRandom
}

// 4) Snowpile.fitGround/fitBox exercise groundProfile/boxProfile + DepthField
{
  const a = new clean.Snowpile()
  const b = new Snowpile()
  a.fitBox(400); b.fitBox(400)
  checkArray('Snowpile.onBox.depth', a.onBox.depth, b.onBox.depth)
  a.fitGround(600, 900); b.fitGround(600, 900)
  checkArray('Snowpile.ground.depth', a.ground.depth, b.ground.depth)
  const layout = { aboveBox: 120, belowContent: 60, recents: { left: 0.2, right: 0.6, below: 80 } }
  a.keepWithin(layout, 0.02, false); b.keepWithin(layout, 0.02, false)
  checkArray('Snowpile.ground.depth2', a.ground.depth, b.ground.depth)
  checkArray('Snowpile.onBox.depth2', a.onBox.depth, b.onBox.depth)
  a.grow(0.02, 700); b.grow(0.02, 700)
  checkArray('Snowpile.ground.depth3', a.ground.depth, b.ground.depth)
}

Math.random = realRandom
if (failures) {
  console.error(`drift: FAILED (${failures} mismatches)`)
  process.exit(1)
}
console.log('drift: OK')
