// Cross-check the clean snow.js pure classes against the original claude.ai
// chunk.
//
//   node tests/snow.cross.mjs
//
// Only the two numeric, DOM-free classes can be verified in Node: ClumpShed
// (original _e) and GroundBounce (original be). The rest of snow.js (the V
// engine: canvas, rAF, pointers, WebGL) is visual and is checked against
// prova.html. The original _e/be are not exported from the bundle, so their
// source is pasted verbatim below and fed the original smoothstep (j) loaded
// from neve/drift.js. "snow: OK" means the ports are behaviour-identical.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { ClumpShed, GroundBounce } from '../src/engine/snow.js'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const read = f => readFileSync(join(root, 'neve', f), 'utf8')

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
globalThis.self = globalThis

// —— load original drift to get smoothstep (j, export index 5) ————————————
let driftBundle
self.$lk$ = { push: (_n, _s, f) => (driftBundle = f({ e: (...x) => x }, clamp, lerp)) }
;(0, eval)(read('drift.js'))
const j = driftBundle[5] // smoothstep

// —— original classes, pasted verbatim from neve/snow.js ——————————————————
var R = [1, 0.7, 0.5, 0.4],
  z = 2.4,
  Orig_e = class {
    constructor() {
      this.all = []
    }
    shed(e, t) {
      var n = e < 0 ? 14 : t.length - 1 - 14,
        t = t.at(n) ?? 0
      if (!(t < 0.5))
        for (var [r, i] of R.entries())
          this.all.push({
            x: n + e * (8 - r * 5 - Math.random() * 2),
            z: -1 / 0,
            vx: e * (54 - r * 4 + Math.random() * 10),
            vz: 0,
            radius: i * (1.8 + 1.4 * j(0, 10, t)),
            angle: Math.random() * 6,
            secondsLeft: 1.2 + r * 0.1,
          })
    }
    step(e, t, n) {
      this.all = this.all.filter((r) => {
        var i = Math.round(r.x)
        return (
          (r.vz -= (300 + r.vz * z) * e),
          (r.x += r.vx * e),
          (r.z += r.vz * e),
          (r.angle += (r.vx * e) / 6),
          i >= 0 && i < n.length
            ? (r.z = Math.max(r.z, t[i] + n[i] + r.radius / 2))
            : (r.vx -= r.vx * z * e),
          (r.secondsLeft -= e),
          r.secondsLeft > 0
        )
      })
    }
    draw(e, t) {
      e.fillStyle = t.clump
      for (var { x: t, z: n, radius: r, angle: i, secondsLeft: a } of this.all) {
        r = r * j(0, 0.5, a)
        e.beginPath()
        for (a = 0; a < 2 * Math.PI; a += 0.4) {
          var o = a + i,
            o = r * (1 + 0.14 * Math.sin(2 * o) + 0.1 * Math.sin(3 * o + 1))
          e.lineTo(t + Math.cos(a) * o, n + Math.sin(a) * o)
        }
        e.fill()
      }
    }
  }
var B = Math.sqrt(10800),
  Orig_be = class {
    constructor() {
      ;(this.height = 0), (this.speed = 0), (this.squashLeft = 0)
    }
    moveGround(e) {
      ;(this.height -= e), (this.speed = Math.min(this.speed, B))
    }
    isMoving() {
      return this.height !== 0 || this.squashLeft > 0
    }
    heightScale() {
      return 1 - 0.06 * Math.sin(this.squashLeft ** 2 * Math.PI)
    }
    step(e) {
      this.squashLeft = Math.max(0, this.squashLeft - e / 0.26)
      var t = Math.ceil(e * 240),
        e = e / t
      for (var n = 0; n < t && this.height !== 0; n++)
        if (
          ((this.speed =
            this.height < 0 ? B - this.height / 0.04 : this.speed - 900 * e),
          (this.height += this.speed * e),
          this.speed < 0 && this.height <= 0)
        )
          return (
            (this.height = 0), (this.speed = 0), (this.squashLeft = 1), !0
          )
      return !1
    }
  }

// —— deterministic RNG so Math.random()-driven paths stay in lockstep ———————
function mulberry32(seed) {
  return function () {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const EPS = 1e-9
let failures = 0
function near(label, a, b) {
  if (a === b) return // exact equality, incl. ±Infinity
  if (!(Math.abs(a - b) <= EPS)) {
    failures++
    if (failures <= 20) console.error(`MISMATCH ${label}: clean=${a} orig=${b}`)
  }
}
function sameParticles(label, a, b) {
  near(`${label}.length`, a.length, b.length)
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    for (const k of Object.keys(b[i]))
      near(`${label}[${i}].${k}`, a[i][k], b[i][k])
}

// —— ClumpShed vs _e ——————————————————————————————————————————————————————
{
  const clean = new ClumpShed()
  const orig = new Orig_e()
  // identical depth fields and floor
  const n = 300
  const depths = Float64Array.from({ length: n }, (_, i) =>
    4 + 3 * Math.sin(i / 11),
  )
  const floor = Float64Array.from({ length: n }, (_, i) => 10 + (i % 7))

  const rc = mulberry32(12345)
  const ro = mulberry32(12345)
  // one RNG feeding both, swapped in before each matching call
  for (let frame = 0; frame < 400; frame++) {
    if (frame % 25 === 0) {
      const dir = frame % 50 === 0 ? -1 : 1
      Math.random = rc
      clean.shed(dir, depths)
      Math.random = ro
      orig.shed(dir, depths)
    }
    const dt = 0.016
    clean.step(dt, floor, depths)
    orig.step(dt, floor, depths)
    sameParticles(`clumps.f${frame}`, clean.all, orig.all)
  }
  // draw: record the lineTo/fill path op sequence and compare
  const recorder = () => {
    const ops = []
    return {
      ops,
      fillStyle: '',
      beginPath() {
        ops.push(['begin'])
      },
      lineTo(x, y) {
        ops.push(['line', x, y])
      },
      fill() {
        ops.push(['fill'])
      },
    }
  }
  // seed a few live particles for a non-empty draw
  Math.random = mulberry32(777)
  clean.shed(1, depths)
  Math.random = mulberry32(777)
  orig.shed(1, depths)
  const rcDraw = recorder()
  const roDraw = recorder()
  clean.draw(rcDraw, { clump: '#fff' })
  orig.draw(roDraw, { clump: '#fff' })
  near('clumps.draw.ops', rcDraw.ops.length, roDraw.ops.length)
  for (let i = 0; i < Math.min(rcDraw.ops.length, roDraw.ops.length); i++) {
    const a = rcDraw.ops[i]
    const b = roDraw.ops[i]
    near(`clumps.draw[${i}].op`, a.length, b.length)
    if (a[0] === 'line') {
      near(`clumps.draw[${i}].x`, a[1], b[1])
      near(`clumps.draw[${i}].y`, a[2], b[2])
    }
  }
}

// —— GroundBounce vs be ———————————————————————————————————————————————————
{
  const clean = new GroundBounce()
  const orig = new Orig_be()
  // kick off a drop, then simulate; occasionally nudge the ground
  clean.moveGround(120)
  orig.moveGround(120)
  for (let frame = 0; frame < 2000; frame++) {
    const dt = 0.004 + (frame % 5) * 0.003
    if (frame === 500) {
      clean.moveGround(40)
      orig.moveGround(40)
    }
    const a = clean.step(dt)
    const b = orig.step(dt)
    near(`bounce.f${frame}.return`, a ? 1 : 0, b ? 1 : 0)
    near(`bounce.f${frame}.height`, clean.height, orig.height)
    near(`bounce.f${frame}.speed`, clean.speed, orig.speed)
    near(`bounce.f${frame}.squashLeft`, clean.squashLeft, orig.squashLeft)
    near(`bounce.f${frame}.heightScale`, clean.heightScale(), orig.heightScale())
    near(`bounce.f${frame}.isMoving`, clean.isMoving() ? 1 : 0, orig.isMoving() ? 1 : 0)
  }
}

if (failures) {
  console.error(`snow: FAIL (${failures} mismatches)`)
  process.exit(1)
}
console.log('snow: OK')
