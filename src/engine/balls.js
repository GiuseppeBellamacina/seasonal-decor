// Snowballs and snowmen: rolling, stacking, carrying, slumping, and their look.
//
// A faithful, un-minified port of claude.ai's balls chunk
// (cc7822a1...CjzdrZ19.js). Every arithmetic expression is preserved exactly;
// only identifiers, structure and comments are new, and the `$lk$` bundler
// indirection is replaced with plain ES imports. The physics (Hand, Balls,
// Plow, Plop, Tug) and geometry are cross-checked in tests/balls.cross.mjs.

import { clamp, lerp } from './math.js'
import { drawCrumb, drawClump, noise1d, smoothstep, addRidges, hash, noise2d, maxOf, easeOut } from './drift.js'

// —— constants (were bare `var` literals near the bottom of the chunk) ——————
const FACE_DELAY = 0.25 // `x`: seconds on top before a head grows a face
const FACE_COLORS = { a: '#3d3d3a', b: '#d97757', c: '#3d3d3a' } // coal, carrot, coal
const EYE_L = [[-1, 0.35], [-0.25, 1.1], [0.85, 0.75], [1, -0.45], [0.1, -1.05], [-0.85, -0.7]] // `_`
const EYE_R = [[-0.85, 0.85], [0.5, 1.05], [1.1, -0.1], [0.4, -1.05], [-0.95, -0.55]] // `v`
const NOSE = [[28.8, 3.3], [22.4, 3.4], [19.6, 3.5], [12.8, 4.3], [0.2, 4.7], [-3.1, 3], [-5, 0.6], [-4.7, -1.5], [0.4, -4.6], [7.2, -3.8], [23.2, -1.8], [28.6, -1]] // `y`
const SCARF = [
  { color: '#c66146', rounding: 0.28, corners: [[0.14, -0.95], [0.66, -0.9], [0.93, -2.08], [0.33, -2.21]] },
  { color: '#d97757', rounding: 0.47, corners: [[-0.85, -0.57], [0, -0.72], [0.86, -0.54], [0.9, -1], [0.05, -1.21], [-0.88, -1.04]] },
] // `b`
const TILT = { a: 0.55, b: -0.35, c: 1.35, d: 0.7 } // `S`: feature tilt while a head slumps
const TUG = { a: 2, b: 2 } // `V`: drag thresholds when pulling a ball off a stack
const PLOP_MASS = 5300 // `U`: a ball this heavy topples into a pile
const SHADOW_EPS = 0.15 // `K`: smallest shadow depth worth drawing
const shadeCache = new WeakMap() // ball → its memoised shaded canvas (`w`)

// ——————————————————————————————————————————————————————————————————————
// Pure helpers
// ——————————————————————————————————————————————————————————————————————

/** A ball's radius from its mass (constant density). */
export function radius(ball) {
  return Math.sqrt(ball.mass / 1.6 / Math.PI)
}

/** Outline-bump scale for a clump of radius `r` (`Z`). */
function bumpScale(r) {
  return 0.55 * smoothstep(2.5, 12, r) + 0.45 * smoothstep(10, 30, r)
}

/** A ball's silhouette wobble at angle `a` (`D`). */
function ballWobble(a) {
  return 1 + 0.025 * Math.sin(3 * a) + 0.018 * Math.sin(5 * a + 1)
}

/** Total lift of a stack from base to this ball (`R`). */
function stackLift(ball) {
  return stackOf(ball).reduce((s, b) => s + (b.on ? gap(b, b.on) : 0), 0)
}

/** Whether any depth is worth a shadow (`Q`). */
function anyShadow(depths) {
  return depths.some(v => v > SHADOW_EPS)
}

/** A free ball moving sideways fast enough to roll and grow (`G`). */
function isRolling(ball) {
  return !ball.carrying && Math.abs(ball.vx) > 25
}

/** `re`: used by the snow engine to test how close a value sits to a limit. */
export function nearTop(a, b) {
  return a < b + 2.25
}

/** Noise lookup for a ball's shading (`p`). */
function shadeNoise(x, y) {
  const n = 158 / 256
  return smoothstep(0.12, 0.88, noise2d(x * n, y * n, 158))
}

/** Centre distance when `a` rests on `b`: shrinks as the lower one settles (`f`). */
function gap(a, b) {
  const { settled = 0 } = a.z > b.z ? a : b
  return (radius(a) + radius(b)) * lerp(0.88, 0.81, settled)
}

/** Stroke a shape with the look's edge and outline (`m`). */
export function strokeLook(ctx, { edge, outline }) {
  if (edge) {
    ctx.strokeStyle = edge
    ctx.lineJoin = 'round'
    for (const w of [13, 7]) {
      ctx.lineWidth = w
      ctx.stroke()
    }
  }
  if (outline) {
    ctx.strokeStyle = outline
    ctx.lineWidth = 1.6
    ctx.stroke()
  }
}

/**
 * Build the look's flake sprite sheet and the stipple lookup (`h`). A generator
 * that yields a few times so the engine can spread the work over frames.
 */
export function* makeStamp(look) {
  for (let s = 2; s--; ) {
    if (s) continue
    const size = look.flakeScale?.size ?? 1
    const cell = Math.ceil(10 * size)
    const flakeR = 2.4 * size
    const sheet = new OffscreenCanvas(48 * cell, 12 * cell).getContext('2d')
    if (!sheet) return
    sheet.fillStyle = look.flake
    for (let row = 0; row < 12; row++) {
      for (let col = 0; col < 48; col++) drawClump(sheet, (col + 0.5) * cell, (row + 0.5) * cell, flakeR, row, (col / 48) * 2 * Math.PI, 1)
      if ((row + 1) % 3 === 0) yield
    }
    const stampFlake = (ctx, x, y, r, i, a) => {
      a = a / (2 * Math.PI)
      r = (cell * r) / flakeR
      ctx.drawImage(sheet.canvas, Math.floor((a - Math.floor(a)) * 48) * cell, Math.floor(i * 12) * cell, cell, cell, x - r / 2, y - r / 2, r, r)
    }
    const { shadeSpread = 3, grain = 1 } = look
    const shade = (t, n) => {
      t = Math.min(1, t * shadeSpread)
      n = clamp((t - n) * 5 + 0.2, 0, 1)
      return grain * n + (1 - grain) * t
    }
    const noiseLut = new Uint8Array(65536)
    for (let i = 0; i < noiseLut.length; i++) {
      noiseLut[i] = shadeNoise(i % 256, Math.floor(i / 256)) * 127
      if (i % 8192 === 0) yield
    }
    const inkLut = new Uint8ClampedArray(65536)
    for (let i = 0; i < 16384; i++) {
      inkLut.set(look.ink, i * 4)
      inkLut[i * 4 + 3] = 255 * look.inkAlpha * shade(Math.floor(i / 128) / 128, (i % 128) / 128)
    }
    const ink32 = new Uint32Array(inkLut.buffer)
    return {
      look,
      stampFlake,
      stipple: (x, y, s) => ink32[Math.min(127, Math.floor(s * 128)) * 128 + noiseLut[(y & 255) * 256 + (x & 255)]],
    }
  }
}

/** Fill a smoothed closed polygon through `points` mapped by `map` (`C`). */
function fillSmooth(ctx, points, round, map) {
  const pts = points.map(([a, b]) => map(a, b))
  ctx.beginPath()
  for (const [i, [px, py]] of pts.entries()) {
    const toward = d => {
      const [qx, qy] = pts[(i + d + pts.length) % pts.length]
      return [px + (qx - px) * round / 2, py + (qy - py) * round / 2]
    }
    ctx.lineTo(...toward(-1))
    ctx.quadraticCurveTo(px, py, ...toward(1))
  }
  ctx.fill()
}

/** Where to clip a ball so its head seems to sink into it (`T`). */
function stackCut(under, ball) {
  if (!under?.settled || !ball) return { at: -2, a: 1 }
  const ru = radius(under)
  const between = (ru + radius(ball)) * 0.87
  const at = (radius(ball) ** 2 - between ** 2 - ru ** 2) / (2 * between * ru)
  return { at: Math.min(-0.3, at), a: 1 - 0.5 * under.settled }
}

/** The memoised shaded texture for a ball sitting on `under` (`E`). */
function ballShade(ball, under, { stipple, look }) {
  const rad = Math.max(1, Math.ceil(radius(ball)))
  const ru = under ? Math.round(radius(under)) : 0
  const lift = under ? Math.round(gap(under, ball)) : 0
  const cut = stackCut(under, ball)
  const key = `${rad} ${ru} ${lift} ${Math.round(cut.a * 20)} ${look.body}`
  const cached = shadeCache.get(ball)
  if (cached?.key === key) return cached.canvas
  const size = rad * 4 + 16
  const img = new ImageData(size, size)
  const px = new Uint32Array(img.data.buffer)
  for (let p = 0; p < px.length; p++) {
    const mx = ((p % size) - size / 2) / 2
    const my = (Math.floor(p / size) - size / 2) / 2
    const h0 = Math.hypot(mx / rad + 0.36, my / rad - 0.27)
    const round = 0.22 * smoothstep(0.92, 1.14, h0) + 0.16 * smoothstep(1.05, 1.4, h0)
    let s = (my - lift + 2.5 * (1 - cut.a)) / ru
    s = Math.min(s, cut.at + (s - cut.at) / cut.a)
    s = Math.hypot(mx - ru * 0.2, s * ru)
    const seam = ru ? 0.42 * (1 - smoothstep(1.12, 1.34, s / ru)) : 0
    px[p] = stipple(mx * 2, my * 2, 0.012 + Math.max(round, seam))
  }
  const canvas = new OffscreenCanvas(size, size)
  canvas.getContext('2d')?.putImageData(img, 0, 0)
  shadeCache.set(ball, { key, canvas })
  return canvas
}

/** Put a ball on `under` at `angle`, at rest (`I`). */
function placeOn(ball, under, angle) {
  const g = gap(ball, under)
  ball.x = under.x + Math.sin(angle) * g
  ball.z = under.z + Math.cos(angle) * g
  ball.vx = 0
  ball.vz = 0
}

/** The stack a ball belongs to, base first (`L`). */
function stackOf(ball) {
  const chain = [ball]
  for (let b = ball.on; b && !chain.includes(b); b = b.on) chain.unshift(b)
  return chain
}

/** Settle each stack's lift toward its target, shifting z to match (`ae`). */
function settleStacks(dt, balls) {
  const before = balls.map(stackLift)
  for (const b of balls) {
    const settled = b.settled ?? 0
    b.settled = settled + ((b.on ?? b.carrying ? 1 : 0) - settled) * 14 * dt
  }
  const after = balls.map(stackLift)
  for (const [i, b] of balls.entries()) b.z += after[i] - before[i]
}

/** A freshly nudged head wobbles atop its base, then settles (`oe`). */
function rideWobble(dt, balls, held) {
  for (const b of balls) {
    const ride = b.riding
    const under = b.on
    if (ride && under?.mass && b !== held && ride.seconds < 1.3) {
      ride.seconds += dt
      placeOn(b, under, ride.lean * Math.exp(-2.6 * ride.seconds) * Math.cos(12 * ride.seconds ** 2))
    } else {
      b.riding = undefined
    }
  }
}

/** Keep a carried ball leaning with the one beneath it (`se`). */
function carryAlong(ball, under, lean, dt) {
  ball.carried ??= { lean: Math.atan2(ball.x - under.x, ball.z - under.z), spin: 0 }
  const carried = ball.carried
  lean = lean + (under.carried?.lean ?? 0) * 0.55
  carried.spin += ((lean - carried.lean) * 170 - carried.spin * 8) * dt
  carried.lean = clamp(carried.lean + carried.spin * dt, -0.55, 0.55)
  placeOn(ball, under, carried.lean)
  ball.vx = under.vx * 0.9
  ball.vz = under.vz
}

/** Propagate carrying up every stack the hand is moving (`z`). */
function updateCarrying(dt, balls, held, lean = 0) {
  const ridersOf = ball => balls.filter(b => b.on === ball && b !== held)
  if (held && ridersOf(held).length) held.carrying = { held: true, secondsDown: 0 }
  const done = new Set()
  const spread = (ball, carryLean) => {
    for (const rider of ridersOf(ball).filter(b => !done.has(b))) {
      done.add(rider)
      carryAlong(rider, ball, carryLean, dt)
      spread(rider, carryLean)
    }
  }
  for (const b of balls) {
    const carrying = b.carrying
    if (!carrying) continue
    const isHeld = b === held
    const flung = carrying.held && !isHeld && Math.hypot(b.vx, b.vz) > 1e3
    const planted = !isHeld && (!!(b.on ?? b.wedged) || b.grounded)
    carrying.held = isHeld
    carrying.secondsDown = planted ? carrying.secondsDown + dt : 0
    if (planted) b.vx *= Math.exp(-22 * dt)
    if (flung || carrying.secondsDown > 0.7 || !ridersOf(b).length || b.riding) b.carrying = undefined
    else spread(b, clamp(-b.vx / 900, -0.2, 0.2) + (isHeld ? lean : 0))
  }
  for (const b of balls) if (!done.has(b)) b.carried = undefined
}

/** Pour one ball's mass into another it is merging into (`ce`). */
function mergeInto(from, to, dt) {
  const moved = from.mass < 30 ? from.mass : from.mass * 11 * dt
  from.mass -= moved
  to.mass += moved
  from.x += (to.vx * 0.6 + (to.x - from.x) * 2) * dt
}

/** Clamped linear sample of an array at fractional index `t` (`q`). */
function sampleAt(arr, t) {
  const last = arr.length - 1
  if (t <= 0 || t >= last) return arr[t <= 0 ? 0 : last]
  const i = t | 0
  return arr[i] + (arr[i + 1] - arr[i]) * (t - i)
}

/** Box-blur an array twice with half-window `n` (`J`). */
function smoothTwice(arr, n) {
  const blur = a =>
    a.map((_, i) => {
      let sum = 0
      for (let j = i - n; j <= i + n; j++) sum += a[clamp(j, 0, a.length - 1)]
      return sum / (2 * n + 1)
    })
  return blur(blur(arr))
}

/** Add ridges, waves and grain to a depth profile for the outline (`Y`). */
function ridgeProfile(depths, scale) {
  const wobble = smoothTwice(
    depths.map((_, idx) => {
      const p = idx / scale + 0.42 * noise1d(idx / scale / 1.5, 3) + 5
      const floor = Math.floor(p)
      return (0.4 + 0.6 * hash(floor, 11)) * Math.sin((p - floor) * Math.PI) ** 0.8 - 0.42
    }),
    2,
  )
  return depths.map((d, idx) => {
    const grain = 0.7 * noise1d(idx / 13, 21) + 0.3 * noise1d(idx / 5.5, 22)
    return (
      d +
      Math.sin(idx / 19 + 1.4 * Math.sin(idx / 53)) * smoothstep(2, 24, d) * (2 - 1.5 * smoothstep(40, 70, d)) +
      wobble[idx] * 0.6 * Math.tanh(d / 9) +
      grain * 0.34 * smoothstep(0, 12, d)
    )
  })
}

/** Add a midpoint (or two) between each pair of outline points (`X`). */
function subdivide(points) {
  return points.flatMap((p, i) => {
    const next = points[(i + 1) % points.length]
    const fracs = Math.hypot(next.x - p.x, next.z - p.z) > 3 ? [0.25, 0.75] : [0.5]
    return fracs.map(f => ({ x: p.x + (next.x - p.x) * f, z: p.z + (next.z - p.z) * f }))
  })
}

/** The closed outline of a snow bank: front lip and back, smoothed (`de`). */
function outlinePoints(depths, boxFloor) {
  const last = depths.length - 1
  const smooth = smoothTwice(depths, 9)
  const on = +!!boxFloor
  const front = []
  const back = []
  for (let col = 0; col <= last; col += Math.min(col, last - col) < 24 ? 1 : 2) {
    const edge = Math.min(col, last - col)
    const side = col < last / 2 ? -1 : 1
    const base = boxFloor?.[col] ?? 0
    const mid = smooth[clamp(side < 0 ? 34 : last - 34, 0, last)]
    const wave = Math.sin(clamp(depths[col] / (mid * 1.15 + 1), 0, 1) ** 0.62 * Math.PI)
    const lean = side * on * (1 - smoothstep(0, 90, edge)) * (3 * smoothstep(3, 20, mid) + mid * 0.11 * wave)
    const bump = on * bumpScale(mid)
    const x = col + side * 5.5 * bump * (1 - smoothstep(0, 46, edge))
    const lip = 9.5 * bump * easeOut(edge, 14)
    const overhang =
      lip +
      (on * bumpScale(Math.max(smooth[col], mid * (1 - smoothstep(0, 20, edge)))) * (5.46 + 1.76 * Math.sin(col / 21 + 1.3 * Math.sin(col / 67) + 1.9) + 1.1 * Math.sin(col / 47 + 2.4)) - lip) *
        smoothstep(8, 62, edge)
    front.push({ x: x + lean * 0.26, z: base + depths[col] })
    back.push({ x: x + lean * 0.06, z: base - Math.min(1, depths[col] / 2) - overhang })
  }
  const loop = [...front, ...back.toReversed().slice(1, -1)]
  return boxFloor ? subdivide(subdivide(loop)) : loop
}

/** Per-column grain strength from the profile's steepness (`fe`). */
function grainMask(depths, threshold) {
  const last = depths.length - 1
  let run = 0
  let value = 0
  return depths.map((_, i) => {
    let slope = (depths[Math.max(0, i - 2)] - depths[Math.min(last, i + 2)]) / 4
    slope = smoothstep(-0.02, 0.1, slope - threshold)
    run = slope > 0.5 ? run + 1 : run * 0.9
    value = Math.max(value * 0.972, slope * (0.45 + 0.55 * Math.exp(-run / 40)))
    return value
  })
}

/** Paint the stippled shade into the shadow image data (`pe`). */
function paintShade(imageData, { stipple }, depths, { boxFloor, pageHeight }) {
  const width = imageData.width
  const height = imageData.height
  const px = new Uint32Array(imageData.data.buffer).fill(0)
  const last = depths.length - 1
  const smooth = smoothTwice(depths, 7)
  const grain = grainMask(smooth, boxFloor ? 0 : 0.8)
  const ceiling = boxFloor ? smooth.map((v, i) => Math.max(v, smooth[clamp(i, Math.min(26, last), last - 26)])) : smooth
  const fade = Float64Array.from({ length: height / 2 }, (_, t) => t * 0.7 + t * t * 0.009 - 17 * Math.sin(t / 13) * Math.exp(-t / 60))
  const ridges = new Float64Array(depths.length)
  const noiseRow = new Float64Array(Math.ceil(width / 2 / 23) + 1)
  const jitter = Float64Array.from({ length: width / 2 }, (_, t) => {
    const u = t / 23
    return Math.floor(u) + smoothstep(0, 1, u % 1)
  })
  for (let y = -18; y < height / 2 - 30; y++) {
    if (pageHeight) addRidges(ridges.fill(0), y, smooth, pageHeight)
    const row = (y + 30) * 2
    for (let i = 0; i < noiseRow.length; i++) noiseRow[i] = 0.54 * (noise2d(i, (y + 99) / 13, 4096) - 0.5)
    for (let x = 0; x < width; x += 2) {
      const col = clamp(x / 2 - 30, 0, last)
      const top = ceiling[col]
      if (y > Math.max(top, depths[col]) + 8) continue
      const depthUp = Math.max(0, top - y)
      const n = sampleAt(noiseRow, jitter[x / 2])
      const lit = sampleAt(grain, col + (sampleAt(fade, depthUp) + n * 46)) / (1 + (depthUp * depthUp) / 4500)
      const edge = 1 - smoothstep(-10, 4 + top * (boxFloor ? 0.42 : 0.8), y + n * 12)
      const shade = smoothstep(3, 26, top) * (0.54 * Math.max(ridges[col], lit) + 0.16 * edge) + 0.012
      for (let cy = row; cy < row + 2; cy++) for (let cx = x; cx < x + 2; cx++) px[cy * width + cx] = stipple(cx, cy, shade)
    }
  }
}

/** Push ball `a` out to `minDist` from `b`, returning the impact speed (`W`). */
function separate(a, b, minDist) {
  const dist = Math.hypot(a.x - b.x, a.z - b.z)
  if (!dist || dist >= minDist) return 0
  const nx = (a.x - b.x) / dist
  const nz = (a.z - b.z) / dist
  const push = Math.max(0, -a.vx * nx - a.vz * nz)
  a.x = b.x + nx * minDist
  a.z = b.z + nz * minDist
  a.vx += push * nx
  a.vz += push * nz
  return push
}

/** The depths a snowman's shadow falls across on the box (`j`). */
export function boxShadowDepths({ drift, bank }, onBox) {
  return onBox.depth.map((d, i) => {
    const base = Math.max(drift.depth[i], bank.depth[i])
    return base + (7 * easeOut(Math.min(i, drift.width - 1 - i), 26) - base) * Math.min(1, d / 30) + d
  })
}

/** Draw the flying crumbs of kicked-up snow (`ee`). */
export function drawCrumbs(ctx, color, { drift }) {
  ctx.fillStyle = color
  for (const c of drift.crumbs) {
    const scale = 0.95 * Math.min(1, 1 + c.z / 110)
    drawCrumb(ctx, c.x, c.z, scale, c)
  }
}

// ——————————————————————————————————————————————————————————————————————
// Plow — the wedge of snow a rolling ball pushes ahead of it (`ie`)
// ——————————————————————————————————————————————————————————————————————

class Plow {
  constructor(drift) {
    this.mass = 0
    this.way = 1
    this.back = 0
    this.halfWidth = 0
    this.height = 0
    this.depthAhead = 0
    this.lumpShift = 0
    this.strain = 0
    this.jolt = 0
    this.squash = 0
    this.drift = drift
    this.depth = new Float64Array(drift.width)
  }

  clear() {
    this.depth.fill(0)
    this.mass = 0
    this.height = 0
    this.halfWidth = 0
  }

  /** Give the plowed snow back to the drift and reset. */
  letGo() {
    if (this.mass) {
      for (const [c, d] of this.depth.entries()) this.drift.add(c, Math.max(0, d - this.drift.depth[c]), 1.2)
      this.clear()
    }
  }

  /** The hand touches the floor at `point`; plow, dent, or let go. */
  touch(point, delta, speed) {
    const big = this.mass > 40
    if (point.z < (big ? -20 : -9) || point.z > 38) {
      this.letGo()
      return
    }
    if (!big && -delta.z > Math.abs(delta.x) * 1.5) {
      this.dent(point)
      return
    }
    if ((point.x - this.back) * this.way < -5) this.letGo()
    if (!this.mass) {
      this.way = delta.x < 0 ? -1 : 1
      this.back = point.x - delta.x
      this.depthAhead = Math.min(8, this.drift.depthAt(point.x + this.way * 8))
    }
    const advance = (point.x - this.back) * this.way
    if (advance > 0) this.plow(point, advance, Math.min(1100, speed))
  }

  /** Press a dimple straight down into the snow. */
  dent({ x, z }) {
    const drift = this.drift
    drift.around(x, 11, c => {
      this.strain += 2.5 * drift.pack(c, z + ((c - x) / 5.6) ** 4 - drift.floor[c])
    })
    if (this.strain > 80) {
      this.strain = 0
      drift.spray(7, { x, z: z + 7, vx: 0, vz: 70 }, 6, 40)
    }
  }

  /** Scoop snow forward by `advance`, shedding some as spray. */
  plow({ x, z }, advance, speed) {
    const drift = this.drift
    const way = this.way
    const half = this.halfWidth
    const height = this.height
    const to = Math.max(0, Math.min(z - 7, 30 - this.mass * 0.4))
    let cut = 0
    drift.around(x, 12, c => {
      cut += drift.cut(c, Math.max(0.9, to - drift.floor[c]) + (c - x) ** 2 * 0.22)
    })
    this.back = x
    this.lumpShift += advance * 0.16
    this.mass += cut * Math.max(0, 1 - this.mass / 1100)
    if (!this.mass) return
    let ahead = x + way * half * 1.8
    this.depthAhead += (Math.min(8, drift.depthAt(ahead + way * 4)) - this.depthAhead) * advance * 0.03
    let shed = this.mass * advance * 0.035 * clamp((speed - 450) / 650, 0, 1) ** 2
    this.mass -= shed
    drift.spray(shed, { x: x + way * half, z: height, vx: way * speed * 0.6, vz: 70 + speed * 0.2 }, 4, 40)
    if (way > 0 ? ahead > drift.width : ahead < 0) {
      ahead = way > 0 ? drift.width : 0
      shed = Math.min(this.mass, advance * (3 + this.mass / Math.max(8, (ahead - x) * way)))
      this.mass -= shed
      drift.spray(shed, { x: ahead + way * 10, z: height * 0.35, vx: way * Math.min(150, 30 + speed / 2), vz: 0 }, 6, 14)
    }
    this.strain += cut + (advance * this.mass) / 250
    if (this.strain > 80) {
      const big = 0.3 + Math.min(0.7, this.mass / 900)
      this.strain = Math.random() * 45
      this.jolt = 1
      drift.spray(5 + big * 12, { x: x + way * half * 1.4, z: height * 0.9 + 1, vx: way * (speed * 1.15 + 30), vz: 75 }, 3, 25)
    }
    if (this.mass < 0.01) this.clear()
  }

  /** Shape the plowed wedge into per-column depths; returns if still squashing. */
  shape(dt) {
    this.jolt *= Math.exp(-14 * dt)
    this.squash += (this.jolt - this.squash) * (1 - Math.exp(-30 * dt))
    if (!this.mass) return false
    const drift = this.drift
    const way = this.way
    const fill = Math.min(1, this.mass / 30)
    const r = Math.sqrt(this.mass * 0.2)
    this.height = (this.depthAhead * 0.75 * fill + r) * (1 - 0.1 * this.squash)
    this.halfWidth = (4 * fill + r * 1.25) * (1 + 0.08 * this.squash)
    const centre = this.back + way * (2 + this.halfWidth)
    this.depth.fill(0)
    drift.around(centre, this.halfWidth, c => {
      const a = Math.max(0, 1 - Math.abs((c - centre) / this.halfWidth) ** 2.3) ** 0.6
      const o = (c - centre) * way - this.lumpShift
      const s = Math.abs(Math.sin(o / 3.7 + Math.sin(o / 7.3)))
      const o2 = Math.abs(Math.sin(o / 1.45 + 1.7 * Math.sin(o / 4.1)))
      const bump = (1.9 * s + 0.8 * o2 - 1.5) * Math.min(1, r / 7)
      this.depth[c] = (this.height * a + bump * Math.sqrt(a)) * easeOut(Math.min(c, drift.width - 1 - c), 12)
    })
    return this.squash > 0.01
  }
}

// ——————————————————————————————————————————————————————————————————————
// Plop — a toppled stack melting into a mound (`B`)
// ——————————————————————————————————————————————————————————————————————

class Plop {
  constructor(balls, drift, pile) {
    this.slumped = 0
    this.secondsLanded = 0
    this.fallSpeed = 0
    const span = balls[balls.length - 1].x - balls[0].x
    const drift0 = clamp(balls[0].vx, -300, 300) / 9
    this.balls = balls.map(b => ({ ...b }))
    this.middle = clamp(balls[0].x + span + drift0, 44, drift.width - 44)
    this.radius = Math.max(...balls.map(radius))
    this.reach = this.radius * 3.2
    this.drift = drift
    this.pile = pile
    this.ground = this.topAt(this.middle)
  }

  topAt(x) {
    const p = this.pile.depth[Math.round(x)] || 0
    return p + lerp(this.drift.depthAt(x), 7, Math.min(1, p / 30))
  }

  step(dt) {
    const balls = this.balls
    if (!this.secondsLanded) {
      if (balls[0].z - radius(balls[0]) > this.topAt(balls[0].x) + 2) {
        this.fallSpeed += 1100 * dt
        for (const b of balls) b.z -= this.fallSpeed * dt
        return true
      }
      this.splash()
    }
    this.secondsLanded += dt
    const t = this.secondsLanded
    const slump = 1 - (1 + 7.8 * t) * Math.exp(-9 * t)
    const sink = balls.reduce((s, b, i) => s + radius(b) * 0.85 ** i, 0)
    this.heap(sink * (slump - this.slumped))
    this.slumped = slump
    return t < 1
  }

  splash() {
    const mid = this.middle
    const r = this.radius
    for (const dir of [-1, 1]) {
      const from = { x: mid + dir * r * 1.3, z: this.topAt(mid) + r * 0.8, vx: dir * 520, vz: 560 }
      this.drift.spray(r * 26, from, 8, 170)
    }
  }

  heap(amount) {
    const drift = this.drift
    const pile = this.pile
    const mid = this.middle
    const reach = this.reach
    drift.around(mid, reach, c => {
      const s = amount * (1 - ((c - mid) / reach) ** 2) ** 2 * easeOut(Math.min(c, drift.width - 1 - c), 40)
      const packed = s * smoothstep(8, 22, pile.depth[c])
      const loose = 1 - smoothstep(38, 60, drift.depth[c])
      pile.add(c, packed)
      drift.add(c, (s - packed) * loose, 0.6)
    })
  }
}

// ——————————————————————————————————————————————————————————————————————
// Tug — dragging a ball off the top of a snowman (`H`)
// ——————————————————————————————————————————————————————————————————————

class Tug {
  constructor(stack, ball) {
    this.seconds = 0
    this.lean = 0
    this.atEnd = false
    this.stack = stack
    this.from = { x: ball.x, z: ball.z }
    this.giveX = Math.min(TUG.a * 0.75, radius(ball) / 2)
  }

  isOver() {
    return this.atEnd || this.seconds > 0.06
  }

  step(dt, pointer, width) {
    const from = this.from
    this.pointerFrom ??= pointer
    const dx = pointer.x - this.pointerFrom.x
    const dz = pointer.z - this.pointerFrom.z
    if (this.seconds || Math.abs(dx) > TUG.a || Math.abs(dz) > TUG.b) this.seconds += dt
    const t = Math.tanh(dx / TUG.a)
    const x = from.x + t * this.giveX
    this.lean = -t * 0.26
    this.atEnd = this.seconds > 0 && Math.min(x, width - x) < 70
    return { x, z: from.z + clamp(dz, -TUG.b, TUG.b) }
  }
}

// ——————————————————————————————————————————————————————————————————————
// Balls — every snowball, their stacking, collisions and plops (`le`)
// ——————————————————————————————————————————————————————————————————————

class Balls {
  constructor(drift, pile) {
    this.all = []
    this.plops = []
    this.ploppedInHand = false
    this.pushWay = 1
    this.drift = drift
    this.pile = pile
  }

  /** Adopt another Balls' set, nudging x to the wider drift. */
  takeFrom(prev) {
    this.all = prev.all
    const grow = this.drift.width - prev.drift.width
    const span = Math.max(1, prev.drift.width - 80)
    for (const b of this.all) b.x += grow * clamp((b.x - 40) / span, 0, 1)
  }

  make(at, mass, flatness) {
    const ball = { ...at, mass, angle: Math.random() * 6, flatness, secondsAsHead: 0, gaze: { x: 0, z: 0 } }
    if (this.all.push(ball) > 12) this.burst(this.all[0], 0)
    return ball
  }

  near({ x, z }, slack) {
    return this.all.findLast(b => Math.hypot(b.x - x, b.z - z) < radius(b) + slack)
  }

  isSlumpingAt(x) {
    return this.plops.some(p => Math.abs(p.middle - x) < p.radius * 4)
  }

  push(ball, way) {
    this.pushed = ball
    this.pushWay = way
  }

  hold(ball) {
    this.tug = this.tugOn(ball)
    this.held = ball
    updateCarrying(0, this.all, ball)
  }

  isPlanted(ball) {
    return ball !== this.held && this.carries(ball)
  }

  drop() {
    this.ploppedInHand = false
    if (this.held && this.held.mass < 20) this.burst(this.held, 0)
    this.held = undefined
  }

  /** Lower balls that rest on ground as the pile beneath them sinks. */
  sinkWithPile(pileDepth) {
    const sink = this.all.map(b => {
      const [base] = stackOf(b)
      const col = Math.round(base.x)
      if (!base.grounded || !this.drift.has(col)) return 0
      const to = Math.min(base.z - radius(base), pileDepth[col])
      return Math.max(0, to - this.pile.depth[col])
    })
    for (const [i, b] of this.all.entries()) b.z -= sink[i]
  }

  wobbleHeads(nudge) {
    for (const b of this.all) if (b.secondsAsHead && !b.carried && !b.riding) b.riding = { lean: nudge * 0.1, seconds: -0.36 }
  }

  /** Pick a ground ball ahead of the hand to push. */
  followHand(pointer, hand, delta) {
    let pushed = this.pushed
    if (pushed) {
      const r = radius(pushed)
      const inZ = pointer.z > -20 && pointer.z < pushed.z + r + 40
      const inX = Math.abs((pushed.x - pointer.x) * this.pushWay + 10) < r + 32
      if (!this.held && pushed.mass && pushed.z > -6 && inZ && inX) return
      this.pushed = undefined
    }
    if (this.held || Math.abs(delta.x) <= Math.abs(delta.z) || pointer.z < -9) return
    const way = Math.sign(delta.x)
    const found = this.all.find(b => {
      const r = radius(b)
      const ahead = (b.x - hand.x) * way
      return !b.on && !this.carries(b) && b.grounded && pointer.z > b.z - r - 20 && pointer.z < b.z + r && ahead > 0 && ahead < r + 3 + Math.abs(delta.x)
    })
    this.push(found, way)
  }

  step(dt, pointer, boxTop) {
    const before = this.all.map(({ x, z }) => ({ x, z }))
    if (!this.held && !this.tug?.seconds) this.tug = undefined
    this.tug ??= this.held && this.tugOn(this.held)
    const target = this.tug?.step(dt, pointer, this.drift.width) ?? pointer
    const sub = Math.ceil(dt * 240)
    for (let s = 0; s < sub; s++)
      for (const b of this.all)
        if (b.mergingInto?.mass) mergeInto(b, b.mergingInto, dt / sub)
        else if (b.mass && (b === this.held || !(b.carried ?? b.riding))) {
          b.mergingInto = undefined
          this.move(b, dt / sub, target, boxTop)
        }
    this.stepPlops(dt)
    let changed = this.all.some((b, i) => b.flatness > 0.01 || !!(b.mergingInto ?? b.carrying ?? b.riding) || Math.hypot(b.x - before[i].x, b.z - before[i].z) > dt)
    this.all = this.all.filter(b => b.mass && (b.z > -1200 || stackOf(b)[0] === this.held))
    settleStacks(dt, this.all)
    rideWobble(dt, this.all, this.held)
    updateCarrying(dt, this.all, this.held, this.tug?.lean)
    for (const b of this.all) if (b.grounded && this.isPlanted(b)) this.pile.spare(b.x, radius(b) + 8, b.z - radius(b) - 1)
    for (const b of this.all) {
      const onTop = b.on && !this.carries(b)
      const asHead = onTop && (b.secondsAsHead > 0 || radius(stackOf(b)[0]) >= 10.5) ? Math.min(2.2, b.secondsAsHead + dt) : 0
      changed ||= asHead !== b.secondsAsHead
      b.secondsAsHead = asHead
      b.secondsFaceless = (b.wedged && Math.hypot(b.vx, b.vz) < 25) || (onTop && !asHead) ? (b.secondsFaceless ?? 0) + dt : 0
      b.hasScarf = asHead > 0 && (!!b.on?.on || b.hasScarf)
      if (asHead && b.on) {
        b.mass += Math.max(0, b.on.mass * 0.45 - b.mass) * 7 * dt
        const eyeY = b.z + radius(b) / 4
        const gx = clamp((pointer.x - b.x) / 60, -1, 1) - b.gaze.x
        const gz = clamp((pointer.z - eyeY) / 70, -1, 1) - b.gaze.z
        changed ||= Math.hypot(gx, gz) > 0.02
        b.gaze.x += gx * 9 * dt
        b.gaze.z += gz * 9 * dt
      }
    }
    return changed || this.plops.length > 0
  }

  /** Mark and count a snowman the first time it is complete. */
  countNewSnowman() {
    const stack = this.all.filter(b => b.secondsAsHead > 0.5).map(stackOf).find(s => !s.some(b => b.counted))
    for (const b of stack ?? []) b.counted = true
    return !!stack
  }

  snowmen() {
    return this.all.filter(b => b.on && b.secondsAsHead).map(stackOf)
  }

  tugOn(ball) {
    const stack = this.snowmen().find(s => s.slice(0, -1).includes(ball))
    return stack && new Tug(stack, ball)
  }

  stepPlops(dt) {
    if (this.tug?.isOver()) {
      this.plop(this.tug.stack)
      this.tug = undefined
    }
    for (const b of this.all.filter(x => !this.carries(x))) {
      const stack = stackOf(b)
      const heavyHead = b.on && b.on !== this.held && radius(b) > radius(b.on) * 1.2 && b.on.mass > 0
      const faceless = (b.secondsFaceless ?? 0) > 0.1
      if (stack.length > 3 || heavyHead || faceless) this.plop(stack)
    }
    for (const stack of this.snowmen()) if (!this.drift.has(Math.round(stack[0].x))) this.plop(stack)
    for (const b of this.all.filter(x => x.mass >= PLOP_MASS)) {
      b.mass = PLOP_MASS
      if (b.grounded && !this.carries(b)) this.plop([b])
    }
    this.plops = this.plops.filter(p => p.step(dt))
  }

  plop(group) {
    group = group.filter(b => b.mass)
    if (group.length) this.plops.push(new Plop(group, this.drift, this.pile))
    for (const b of group) {
      b.mass = 0
      if (b === this.held) {
        this.held = undefined
        this.ploppedInHand = true
      }
    }
  }

  carries(ball) {
    return this.all.some(b => b.on === ball)
  }

  reachAbove(ball) {
    const rider = this.all.find(b => b.carried && b.on === ball)
    return rider ? gap(ball, rider) + this.reachAbove(rider) : radius(ball)
  }

  move(ball, dt, target, boxTop) {
    const drift = this.drift
    const { x: x0, z: z0 } = ball
    const r = radius(ball)
    const held = ball === this.held
    ball.grounded = false
    if (held) {
      const k = 1700 / (1 + ball.mass / 600)
      const damp = 1.7 * Math.sqrt(k)
      ball.vx += ((target.x - ball.x) * k - ball.vx * damp) * dt
      ball.vz += ((target.z - ball.z) * k - ball.vz * damp) * dt
    } else if (ball === this.pushed) {
      const k = 1500 / (1 + ball.mass / 1500)
      const push = Math.max(0, (target.x - ball.x) * this.pushWay + r + 3)
      ball.vx += (this.pushWay * push * k - ball.vx * 1.8 * Math.sqrt(k)) * dt
    } else {
      ball.vx -= ball.vx * 0.5 * dt
    }
    ball.vz -= 1500 * dt
    ball.x += ball.vx * dt
    ball.z += ball.vz * dt
    ball.flatness *= 1 - 7 * dt
    if (held && ball.mass < 230 && Math.abs(ball.z) < 26)
      drift.around(ball.x, 22, c => {
        ball.mass += drift.cut(c, drift.depth[c] - 60 * dt * (1 - ((c - ball.x) / 22) ** 2), 0.4)
      })
    const col = Math.round(ball.x)
    if (drift.has(col) && z0 > drift.floor[col] - 3) this.meetDrift(ball, col, dt, { x: x0, z: z0 })
    else {
      const lift = this.reachAbove(ball) - r
      const confine = ({ x, z }) => ({ x: clamp(x, 11, drift.width - 12), z: clamp(z, 14 - boxTop - lift, -14) })
      const inside = p => confine(p).x === p.x && confine(p).z === p.z
      if (held && inside(ball) && !inside({ x: x0, z: z0 })) Object.assign(ball, { x: x0, z: z0, vx: 0, vz: 0 })
      if (separate(ball, confine(ball), r + 13) > 470 && !held && !ball.carrying) this.burst(ball, 0)
    }
    this.meetOthers(ball, x0, dt)
    if (!ball.carrying) ball.angle += ((ball.x - x0) / Math.max(r, 6)) * (ball.grounded ? 1 : 0.15)
  }

  meetDrift(ball, col, dt, prev) {
    const drift = this.drift
    const r = radius(ball)
    const loose = ball !== this.held
    const travel = Math.abs(ball.x - prev.x)
    const floor = drift.floor[col] + drift.packedDepth(col) + r - 1
    const sink = Math.min(this.pile.depth[col], Math.max(0, prev.z - floor) + travel * 1.2)
    const rest = floor + (ball.on ? 0 : sink)
    if (ball === this.pushed) {
      const packed = Math.min(1, drift.depthAt(ball.x + this.pushWay * (r + 2)) / 7)
      ball.mass += travel * (3 - 2.2 * packed) * Math.max(0, 1 - ball.mass / 2500)
    }
    if (ball.z < rest) {
      ball.z = rest
      ball.grounded = true
      if (isRolling(ball)) {
        const take = ((travel * 4) / r) * Math.max(0, 1 - ball.mass / 6e3)
        drift.around(ball.x, r, c => {
          ball.mass += this.pile.take(c, take * (1 - ((c - ball.x) / r) ** 2))
        })
      }
      if (loose && !ball.carrying && ball.vz < -470) {
        this.burst(ball, 0.45)
        return
      }
      ball.vz = 0
      if (loose) {
        const slope = drift.floor[Math.min(drift.width - 1, col + 1)] - drift.floor[Math.max(0, col - 1)]
        ball.vx -= clamp(ball.vx, -90 * dt, 90 * dt) + slope * 400 * dt
      }
    }
    const rolling = isRolling(ball)
    let gained = 0
    drift.around(ball.x, r, c => {
      const over = ball.z - Math.sqrt(Math.max(0, r ** 2 - (c - ball.x) ** 2)) - drift.floor[c]
      if (rolling) gained += drift.cut(c, Math.max(0.25, over - 1), 0.5)
      else drift.pack(c, over + 1.5)
    })
    ball.vx *= ball.mass / (ball.mass + gained)
    ball.mass += gained
  }

  meetOthers(ball, x0, dt) {
    const loose = ball !== this.held
    const dropped = ball.on && ball.on !== this.held ? this.held : undefined
    ball.on = undefined
    let wedged = false
    for (const other of this.all) {
      const dx = ball.x - other.x
      const dz = ball.z - other.z
      const dist = Math.hypot(dx, dz)
      const need = gap(ball, other)
      if (other === ball || other === dropped || !ball.mass || !other.mass || other.carried || other.carrying?.held || other.mergingInto || dist >= need || dz < -dist / 2) continue
      if (loose && other !== this.held && !ball.carrying && !other.carrying && Math.hypot(ball.vx - other.vx, ball.vz - other.vz) > 470) {
        this.burst(other, 0)
        this.burst(ball, 0)
        return
      }
      if (!this.shove(ball, other, need - dist)) {
        separate(ball, other, need)
        wedged ||= loose && dz > 0
        if (loose && dz > 0.6 * dist && !this.carries(other) && !other.wedged) {
          ball.x = x0 - dx * 6 * dt
          ball.vx = 0
          ball.vz = 0
          ball.on = other
        }
      }
    }
    ball.wedged = wedged && !ball.on && !ball.grounded
  }

  shove(a, b, overlap) {
    const gapZ = a.z - radius(a) - (b.z - radius(b))
    // shove only side by side (bottoms level) and with at least one on the ground
    if (!(Math.abs(gapZ) < Math.min(radius(a), radius(b)) * 0.9) || (!a.grounded && !b.grounded)) return false
    const way = a.x < b.x ? -1 : 1
    const aBig = a.mass > b.mass * 3
    const active = a === this.held || a === this.pushed
    const planted = this.isPlanted(b)
    if (planted && a === this.pushed) this.pushed = undefined
    if (aBig && !a.carrying && !planted && b !== this.held && a.vx * way < (active ? -20 : -90)) {
      b.mergingInto = a
      b.on = undefined
      this.drift.spray(14, { x: b.x, z: b.z + 4, vx: a.vx * 0.6, vz: 80 }, 4, 45)
      return true
    }
    let share = b.mass > a.mass * 3 ? 1 : b.mass / (a.mass + b.mass)
    share = aBig ? 0 : share
    share = planted === this.isPlanted(a) ? share : Number(planted)
    const vshare = Math.min(0, (a.vx - b.vx) * way)
    a.x += way * overlap * share
    b.x -= way * overlap * (1 - share)
    a.vx -= way * vshare * share
    b.vx += way * vshare * (1 - share)
    return true
  }

  burst(ball, keep) {
    const r = radius(ball)
    if (keep) this.drift.heap(ball.mass * keep, ball.x, r * 2.1, 1.2)
    this.drift.spray(ball.mass * (1 - keep), { x: ball.x, z: ball.z + 2, vx: ball.vx / 2, vz: 110 }, r, 170)
    ball.mass = 0
  }
}

// ——————————————————————————————————————————————————————————————————————
// Hand — the pointer: plows snow, rolls and grabs balls (`ue`)
// ——————————————————————————————————————————————————————————————————————

export class Hand {
  constructor(drift, pile) {
    this.pointer = { x: 0, z: 1e3 }
    this.lastPointer = this.pointer
    this.hand = this.pointer
    this.speed = 0
    this.gathered = 0
    this.drift = drift
    this.pile = pile
    this.bank = new Plow(drift)
    this.balls = new Balls(drift, pile)
  }

  point(p, reset) {
    this.pointer = p
    if (reset) {
      this.bank.letGo()
      this.balls.pushed = undefined
      this.hand = p
      this.lastPointer = p
    }
  }

  isOverBall() {
    return !!this.balls.near(this.pointer, 0)
  }

  ballUnderFinger() {
    const { x, z } = this.pointer
    const dist = b => Math.max(0, Math.hypot(b.x - x, b.z - z) - radius(b))
    return this.balls.all.toSorted((a, c) => dist(a) - dist(c) || c.z - a.z).find(b => dist(b) < 14)
  }

  canGrab() {
    const { pointer, balls, drift } = this
    const nearFloor = [-20, 0, 20].some(dx => drift.depthAt(pointer.x + dx) > Math.max(1.5, pointer.z - 12))
    return !!(balls.near(pointer, 5) ?? balls.pushed) || (pointer.z > -4 && nearFloor)
  }

  grab() {
    const { pointer, balls } = this
    this.bank.letGo()
    balls.hold((balls.near(pointer, 5) && this.ballUnderFinger()) ?? balls.pushed ?? balls.make({ ...pointer, vx: 0, vz: 0 }, 0.01, 0))
  }

  step(dt, boxTop) {
    const { pointer, lastPointer, hand, drift, bank, balls } = this
    dt = clamp(dt, 0.002, 1 / 30)
    const dx = pointer.x - hand.x
    const move = { x: dx * (bank.mass && dx * bank.way > 0 ? 1 - Math.exp(-dt / (0.008 + bank.mass / 16e3)) : 1), z: pointer.z - hand.z }
    const rawSpeed = Math.hypot(pointer.x - lastPointer.x, pointer.z - lastPointer.z) / dt
    this.speed += (Math.min(1500, rawSpeed) - this.speed) * 20 * dt
    this.lastPointer = pointer
    balls.followHand(pointer, hand, move)
    if (balls.held ?? balls.pushed ?? (balls.ploppedInHand || balls.isSlumpingAt(pointer.x))) bank.letGo()
    else if (!balls.near(pointer, 8)) {
      const steps = Math.ceil(Math.hypot(move.x, move.z) / 2)
      for (let i = 1; i <= steps; i++) {
        const unit = { x: move.x / steps, z: move.z / steps }
        bank.touch({ x: hand.x + unit.x * i, z: hand.z + unit.z * i }, unit, this.speed)
      }
    }
    this.gather(move)
    this.hand = { x: hand.x + move.x, z: pointer.z }
    if (bank.mass > 300 && this.speed < 600) this.curl()
    const changed = balls.step(dt, pointer, boxTop)
    drift.stepCrumbs(dt, { ...this.hand, vx: clamp(move.x / dt, -900, 900), vz: clamp(move.z / dt, -900, 900) })
    const shaped = bank.shape(dt)
    const rounded = drift.round(dt)
    const banking = bank.mass > 0 && Math.abs(dx) > 0.05
    return changed || shaped || rounded || banking || drift.crumbs.length > 0
  }

  /** Gather pushed snow along the floor into the start of a snowball. */
  gather(move) {
    if (Math.abs(move.x) < 0.05) return
    const { pointer, drift, pile, bank, balls } = this
    const way = Math.sign(move.x)
    const depthAt = d => pile.depth[clamp(Math.round(pointer.x + way * d), 0, pile.width - 1)]
    const onFloor = drift.has(pointer.x) && pointer.z > -10 && Math.max(depthAt(12), depthAt(40)) > pointer.z - 22
    const busy = balls.pushed ?? balls.held ?? balls.near(pointer, 30)
    const blocked = balls.all.some(b => {
      const ahead = (b.x - pointer.x) * way
      return ahead > 0 && ahead < 110 && balls.isPlanted(b)
    })
    if (busy || balls.ploppedInHand || balls.isSlumpingAt(pointer.x) || blocked || !onFloor || this.speed > 600 || this.gathered * way < 0) this.gathered = 0
    else {
      if (Math.abs(move.z) <= Math.abs(move.x) * 1.5) this.gathered += move.x
      if (Math.abs(this.gathered) >= 44) {
        const mass = Math.max(bank.mass + 40, 90 + Math.min(110, depthAt(40) * 10))
        const at = { x: pointer.x + way * 10, z: depthAt(10) + radius({ mass }) + 1, vx: way * this.speed, vz: 0 }
        balls.push(balls.make(at, mass, 1), way)
        bank.clear()
        this.gathered = 0
      }
    }
  }

  /** Roll the plowed wedge up into a ball once it is big enough. */
  curl() {
    const { drift, bank, balls } = this
    const r = 2 + bank.halfWidth
    const at = { x: bank.back + bank.way * r, z: 7.5, vx: bank.way * this.speed, vz: 0 }
    balls.push(balls.make(at, bank.mass + 90, 1), bank.way)
    drift.around(bank.back + (bank.way * (r - 6)) / 2, (r + 6) / 2, c => drift.cut(c, 0.9))
    bank.clear()
  }
}

// ——————————————————————————————————————————————————————————————————————
// Shadow — the soft shade a snow bank casts, painted to an offscreen sheet (`me`)
// ——————————————————————————————————————————————————————————————————————

export class Shadow {
  constructor() {
    this.sheet = new OffscreenCanvas(1, 1).getContext('2d')
    this.shadow = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
    this.shade = new ImageData(1, 1)
    this.painted = new Float64Array()
    this.showing = false
  }

  hasChanged(depths, opts) {
    return anyShadow(depths) ? !this.showing || this.isStale(depths, opts) : this.showing
  }

  draw(ctx, stamp, depths, opts) {
    const sheet = this.sheet
    this.showing = anyShadow(depths)
    if (sheet && this.showing) {
      if (this.isStale(depths, opts)) {
        this.painted = depths.slice()
        this.repaint(stamp, depths, opts)
      }
      ctx.imageSmoothingEnabled = ctx.getTransform().a !== 2
      ctx.drawImage(sheet.canvas, -30, -30, sheet.canvas.width / 2, sheet.canvas.height / 2)
    }
  }

  isStale(depths, opts) {
    const painted = this.painted
    const tol = opts.boxFloor ? SHADOW_EPS : 0.75
    return depths.length !== painted.length || depths.some((v, i) => Math.abs(v - painted[i]) > tol)
  }

  repaint(stamp, depths, opts) {
    const sheet = this.sheet
    const shadow = this.shadow
    if (!sheet || !shadow) return
    const w = depths.length + 60
    const h = (Math.ceil((Math.max(...depths) + 8) / 30) + 1) * 30
    if (this.shade.width !== w * 2 || this.shade.height !== h * 2) {
      this.shade = new ImageData(w * 2, h * 2)
      for (const { canvas } of [sheet, shadow]) {
        canvas.width = w * 2
        canvas.height = h * 2
      }
    }
    paintShade(this.shade, stamp, depths, opts)
    shadow.putImageData(this.shade, 0, 0)
    const outline = outlinePoints(ridgeProfile(depths, opts.boxFloor ? 38 : 68.4), opts.boxFloor)
    sheet.setTransform(2, 0, 0, 2, 60, 60)
    sheet.globalCompositeOperation = 'source-over'
    sheet.clearRect(-30, -30, w, h)
    sheet.beginPath()
    for (const { x, z } of outline) sheet.lineTo(x, z)
    sheet.fillStyle = stamp.look.body
    sheet.fill()
    sheet.globalCompositeOperation = 'source-atop'
    sheet.drawImage(shadow.canvas, -30, -30, w, h)
    strokeLook(sheet, stamp.look)
  }
}

// ——————————————————————————————————————————————————————————————————————
// Snowfall — sparkles kicked off a tall bank (`he`)
// ——————————————————————————————————————————————————————————————————————

export class Snowfall {
  constructor() {
    this.all = []
  }

  step(depths, dt, time) {
    const h = Math.min(dt, 0.05)
    const peak = maxOf(depths)
    let rate = peak > 28 ? smoothstep(-0.3, 1, Math.sin(time * 0.9)) : 0
    for (rate = h * 18 * rate; Math.random() < rate; rate--) {
      const i = Math.max(0, Math.floor(depths.indexOf(peak) - Math.random() * 16))
      this.all.push({ x: i, z: depths[i] + 1, vx: 22 + Math.random() * 36, vz: 2 + Math.random() * 12, secondsLeft: 0.6 + Math.random() * 1.7, seed: Math.random() })
    }
    this.all = this.all.filter(s => {
      s.vz -= 13 * h
      s.x += s.vx * h
      s.z += s.vz * h
      s.secondsLeft -= h
      return s.secondsLeft > 0
    })
  }

  draw(ctx, color, alpha) {
    ctx.fillStyle = color
    for (const { x, z, secondsLeft, seed } of this.all) {
      ctx.globalAlpha = Math.min(0.9, secondsLeft) * alpha
      drawClump(ctx, x, z, 0.54 * 2 ** (1.6 * seed), seed * 7, secondsLeft * (seed - 0.5) * 8.4, 1.3)
    }
    ctx.globalAlpha = 1
  }
}

// ——————————————————————————————————————————————————————————————————————
// Drawing a ball and a snowman's face (`O`, `k`, `A`)
// ——————————————————————————————————————————————————————————————————————

/** Draw one ball, clipping in its shaded texture and seam (`O`). */
export function drawBall(ctx, stamp, ball, rider, under = ball.on) {
  const r = radius(ball)
  const cut = stackCut(ball, under)
  const rim = []
  ctx.beginPath()
  for (let a = 0; a < 2 * Math.PI; a += 0.15) {
    const rr = r * ballWobble(a + ball.angle)
    const sinA = Math.sin(a)
    const s = cut.at * r - sinA * rr
    const bulge = Math.max(0, s) * (1 - cut.a)
    const px = ball.x + Math.cos(a) * rr * (1 + ball.flatness * 0.35 * (1 - sinA))
    const py = ball.z + sinA * rr + bulge - ball.flatness * 2.4 * (1 + sinA)
    ctx.lineTo(px, py)
    if (s > -0.1 * r) rim.push({ a: px, b: py })
  }
  ctx.closePath()
  ctx.fillStyle = stamp.look.body
  ctx.fill()
  const shade = ballShade(ball, rider, stamp)
  const half = shade.width / 2
  ctx.save()
  ctx.clip()
  strokeLook(ctx, stamp.look)
  ctx.globalAlpha = 0.82
  ctx.imageSmoothingEnabled = ctx.getTransform().a !== 2
  ctx.drawImage(shade, ball.x - half / 2, ball.z - half / 2, half, half)
  const { ink, inkAlpha } = stamp.look
  ctx.beginPath()
  for (const { a, b } of rim) ctx.lineTo(a, b)
  ctx.strokeStyle = `rgb(${ink.join(' ')} / ${(0.25 + inkAlpha) * (1 - cut.a)})`
  ctx.lineWidth = 1.6
  ctx.stroke()
  ctx.restore()
}

/** Tilt the canvas around a slumping snowman's pivot (`k`). */
function tiltAround(ctx, plop, pivot, dir) {
  const { middle, radius: rad, ground, secondsLanded: t } = plop
  const sign = Math.sign(dir)
  ctx.beginPath()
  ctx.rect(middle - 2e3, ground + 2, 4e3, 2e3)
  ctx.clip()
  ctx.translate(pivot.a + (sign * 70 + dir * Math.min(rad, 22)) * t, pivot.b - 210 * t - 40 * t ** 2)
  ctx.rotate(-sign * 8 * t)
  ctx.translate(-pivot.a, -pivot.b)
}

/** Draw a head's eyes, nose, scarf and stick arms (`A`). */
function drawFace(ctx, head, under, plop) {
  ctx.save()
  const place = (x, y, dir) => {
    ctx.restore()
    ctx.save()
    if (plop) tiltAround(ctx, plop, { a: x, b: y }, dir)
  }
  const age = head.secondsAsHead - FACE_DELAY
  const pop = 1 - Math.exp(-7 * age) * Math.cos(14 * age)
  const r = radius(head)
  const gaze = { a: 0.6 + (head.gaze.x - 0.6) * 0.79, b: head.gaze.z * 0.79 }
  const cx = head.x + gaze.a * r * 0.25
  const eye = Math.min(r, 6 + r * 0.45) * pop
  const eyeR = eye * 0.125 * (1 - smoothstep(0, 0.12, plop?.slumped ?? 0))
  const eyeY = head.z + r * (0.34 + 0.11 * gaze.b)
  for (const side of [-1, 1]) {
    place(cx + side * r * 0.32, eyeY, side * TILT.d)
    ctx.fillStyle = FACE_COLORS.a
    fillSmooth(ctx, side < 0 ? EYE_L : EYE_R, 0.7, (a, b) => [cx + side * r * 0.32 + a * eyeR, eyeY + b * eyeR])
  }
  const noseR = eye * 0.03
  const noseY = head.z + r * (0.12 * gaze.b + 0.02)
  const noseDir = gaze.a < 0 ? -1 : 1
  const noseLen = Math.max(0.14, Math.abs(gaze.a), plop?.slumped ?? 0)
  place(cx, noseY, TILT.a)
  ctx.fillStyle = FACE_COLORS.b
  fillSmooth(ctx, NOSE, 0.7, (a, b) => [cx + noseDir * a * (a > 0 ? noseLen : 1) * noseR, noseY + (b + a * (0.07 + 0.16 * gaze.b)) * noseR])
  place(head.x, head.z - r, TILT.b)
  ctx.globalAlpha = Math.min(1, 2 * smoothstep(0.3, 0.6, head.secondsAsHead))
  for (const { color, corners, rounding } of head.hasScarf ? SCARF : []) {
    ctx.fillStyle = color
    fillSmooth(ctx, corners, rounding, (a, b) => [head.x + a * r, head.z + b * r])
  }
  const ru = radius(under)
  const armLen = (4.05 + ru * 0.37) * pop
  const swing = Math.sin(Math.min(1, age / 1.9) * Math.PI) * (0.3 + 0.27 * Math.sin(age * 15))
  for (const side of [-1, 1]) {
    const base = 0.52 + (side > 0 ? swing : 0)
    const armPt = (t, extra = 0) => {
      const bend = 0.145 * (t - 0.8) + 0.038 * Math.sin(t * 9 + side)
      const ang = base + extra + bend
      return [under.x + side * (ru * 0.85 + Math.cos(ang) * armLen * t), under.z + ru * 0.24 + Math.sin(ang) * armLen * t]
    }
    place(...armPt(0), side * TILT.c)
    ctx.beginPath()
    ctx.moveTo(...armPt(0))
    for (let i = 1; i <= 12; i++) ctx.lineTo(...armPt(i / 12))
    ctx.moveTo(...armPt(0.65))
    ctx.lineTo(...armPt(0.9, 0.28))
    ctx.strokeStyle = FACE_COLORS.c
    ctx.lineWidth = 1.75
    ctx.lineCap = 'round'
    ctx.stroke()
  }
  ctx.restore()
}

/** Draw a slumped stack as one melting silhouette (`te`). */
function drawSlumpedPile(ctx, stamp, plop, width) {
  const { balls, middle, radius: rad, reach, slumped } = plop
  const bottom = Math.min(...balls.map(b => b.z - radius(b)))
  const topZ = Math.max(...balls.map(b => b.z + radius(b)))
  const t = smoothstep(0, 0.5, slumped)
  const spread = lerp(rad * 2.2, reach * 0.95, t)
  const soften = (v, k) => v / (1 + (v / k) ** 4) ** 0.25
  const lowZ = lerp(bottom, Math.min(bottom, plop.topAt(middle - spread), plop.topAt(middle + spread)) - 6, t)
  const highZ = lerp(topZ, plop.topAt(middle) - 3, slumped ** 0.8)
  const left = []
  const right = []
  for (let i = 0; i <= 80; i++) {
    const frac = smoothstep(0, 80, i)
    const z = lerp(bottom + 0.01, topZ - 0.01, frac)
    const spans = balls.flatMap(b => {
      const d2 = radius(b) ** 2 - (z - b.z) ** 2
      return d2 > 0 ? [b.x - Math.sqrt(d2), b.x + Math.sqrt(d2)] : []
    })
    if (spans.length) {
      const w = spread * Math.sqrt(1 - frac ** 0.75)
      const zz = lerp(lowZ, highZ, frac)
      left.push({ a: lerp(Math.min(...spans), middle - soften(w, Math.max(1, middle - 4)), t), b: zz })
      right.unshift({ a: lerp(Math.max(...spans), middle + soften(w, Math.max(1, width - middle - 4)), t), b: zz })
    }
  }
  ctx.beginPath()
  for (const { a, b } of [...left, ...right]) ctx.lineTo(a, b)
  ctx.fillStyle = stamp.look.body
  ctx.fill()
  ctx.clip()
  strokeLook(ctx, stamp.look)
  const { ink, inkAlpha } = stamp.look
  const grad = ctx.createLinearGradient(middle - spread * 0.2, 0, middle + spread * 0.3, 0)
  grad.addColorStop(0, `rgb(${ink.join(' ')} / 0.02)`)
  grad.addColorStop(1, `rgb(${ink.join(' ')} / ${inkAlpha})`)
  ctx.globalAlpha = 0.7
  ctx.fillStyle = grad
  ctx.fill()
}

/** Draw one plop: its balls, or a slumped silhouette once it has fallen (`ne`). */
function drawPlop(ctx, stamp, plop, width) {
  const { balls, middle } = plop
  ctx.save()
  ctx.beginPath()
  ctx.rect(middle - 2e3, 0, 4e3, 4e3)
  ctx.clip()
  if (plop.slumped) drawSlumpedPile(ctx, stamp, plop, width)
  else for (const [i, b] of balls.entries()) drawBall(ctx, stamp, b, balls.at(i + 1), balls[i - 1])
  ctx.restore()
}

/** Draw the faces on every fallen snowman (`M`). */
export function drawPlopHeads(ctx, plops) {
  for (const plop of plops) {
    const balls = plop.balls
    const i = balls.findIndex(b => b.secondsAsHead > FACE_DELAY)
    if (i > 0) drawFace(ctx, balls[i], balls[i - 1], plop)
  }
}

/** Draw every live ball and face, back to front (`N`). */
export function drawBalls(ctx, stamp, { balls, drift }) {
  for (const plop of balls.plops) drawPlop(ctx, stamp, plop, drift.width)
  for (const b of balls.all.toSorted((a, c) => a.z - c.z)) drawBall(ctx, stamp, b, balls.all.find(x => x.on === b))
  for (const b of balls.all) if (b.on && b.secondsAsHead > FACE_DELAY) drawFace(ctx, b, b.on)
}

// ——————————————————————————————————————————————————————————————————————
// Palettes (`P`, `F`)
// ——————————————————————————————————————————————————————————————————————

function basePalette(mode) {
  return mode === 'dark'
    ? { flake: '#ffffff', farAlpha: 0.4, nearAlpha: 0.67, spray: '#e9e9e8', wisp: '#e9e9e8', clump: '#e7e7e7', body: '#e9e9e8', ink: [139, 140, 142], inkAlpha: 0.11 }
    : { flake: '#afbfd2', farAlpha: 1, nearAlpha: 1, spray: '#eff3f7', wisp: '#eff3f7', clump: '#dde4ee', body: '#f9fbfc', edge: 'rgb(179 196 218 / 0.015)', ink: [179, 196, 218], inkAlpha: 0.2 }
}

/** The winter look for a colour mode (`F`). */
export function palette(mode) {
  return mode === 'dark'
    ? basePalette(mode)
    : {
        ...basePalette(mode),
        flake: '#aac5e6',
        flakeScale: { size: 1.26, speed: 1.66, amount: 2.2 },
        spray: '#ddeaf9',
        wisp: '#ddeaf9',
        clump: '#d8e5f7',
        body: '#ffffff',
        outline: 'rgb(135 176 229 / 0.05)',
        ink: [170, 201, 240],
        inkAlpha: 0.3,
        shadeSpread: 2.37,
        grain: 0.55,
      }
}

// The exported eye and nose polygons the snow engine re-exports unchanged.
export { EYE_L, EYE_R, NOSE, SCARF }




