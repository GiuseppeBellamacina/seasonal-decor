// Snow that settles: the ground drift and the bank on the prompt box.
//
// A faithful, un-minified port of claude.ai's drift chunk
// (22dbccbc...BlUH9p4b.js). Every arithmetic expression is preserved exactly;
// only identifiers, structure and comments are new, and the `$lk$` bundler
// indirection is replaced with plain ES imports. Cross-checked against the
// original in tests/drift.cross.mjs.
//
// Coordinates are in points. On the drift fields x is a column index and the
// stored value is a snow depth; in the Bank/Snowpile, z is height (up).

import { clamp, lerp } from './math.js'

// —— tunables kept as named constants (were bare literals) ——————————————
const CLUSTER_MASS = 1.3 // `l`: mass worth one crumb cluster
const DRAG = 1.6 // `u`: how hard the air tugs a crumb toward the hand

// ——————————————————————————————————————————————————————————————————————
// Pure helpers
// ——————————————————————————————————————————————————————————————————————

/** Deterministic hash of two integers → [0, 1). (xxHash-style finaliser.) */
export function hash(x, y) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 0x4bf19f61)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}

/** smoothstep(from, to, x): 0 below `from`, 1 above `to`, smooth between. */
export function smoothstep(from, to, x) {
  const t = clamp((x - from) / (to - from), 0, 1)
  return t * t * (3 - 2 * t)
}

/** 1-D value noise in [-1, 1]; `seed` selects an independent lane. */
export function noise1d(x, seed) {
  const i = Math.floor(x)
  const a = hash(i, seed)
  return (a + (hash(i + 1, seed) - a) * smoothstep(0, 1, x - i)) * 2 - 1
}

/** 2-D value noise that tiles with period `period`. */
export function noise2d(x, y, period) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const tx = smoothstep(0, 1, x - ix)
  const col = yy => hash(ix % period, yy % period) * (1 - tx) + hash((ix + 1) % period, yy % period) * tx
  const c = col(iy)
  return c + (col(iy + 1) - c) * smoothstep(0, 1, y - iy)
}

/** Ease-out in [0, 1], reaching 1 at x = span (a quarter-circle shoulder). */
export function easeOut(x, span) {
  const t = Math.min(1, x / span)
  return Math.sqrt(t * (2 - t))
}

/** A crumb's look for a given mass, or undefined when too small. Random. */
export function crumbShape(mass) {
  if (mass < 2) return undefined
  return { shape: Math.floor(Math.random() * 12), size: Math.sqrt(mass) * 1.55 * 2 ** (0.35 * (2 * Math.random() - 1)) }
}

/** Draw one crumb at (x, y). `scale` multiplies the crumb's own size. */
export function drawCrumb(ctx, x, y, scale, { shape, size }) {
  const r = scale * size
  if (r < 1.5) {
    ctx.fillRect(x, y, r, r)
    return
  }
  ctx.beginPath()
  for (let a = 0; a < 2 * Math.PI; a += 0.3) {
    let rr = 1
    for (const k of [2, 3, 5]) rr += 0.2 / k * Math.sin(k * a + hash(shape, k) * 7)
    rr *= r * 0.56
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
  }
  ctx.fill()
}

/** Draw a lobed clump (a snowball silhouette) of `radius` at (x, y). */
export function drawClump(ctx, x, y, radius, seed, angle, wobble) {
  ctx.beginPath()
  for (let i = 0; i < 14; i++) {
    const t = (i / 14) * 2 * Math.PI
    const r = radius * (1 + wobble * (0.26 * Math.sin(2 * t + seed * 9) + 0.2 * Math.sin(seed * 31) * Math.sin(3 * t + seed * 17)))
    ctx.lineTo(x + Math.cos(t + angle) * r, y + Math.sin(t + angle) * r)
  }
  ctx.fill()
}

/** Largest value in an array (reverse scan, as the original). */
export function maxOf(arr) {
  let m = -Infinity
  for (let i = arr.length - 1; i >= 0; i--) m = Math.max(m, arr[i])
  return m
}

/** Smooth maximum of `values` with softness `k` (log-sum-exp). */
export function softMax(values, k) {
  return k * Math.log(values.reduce((s, v) => s + Math.exp(v / k), 0))
}

// Lobe/ridge specs that shape the snow banks. `y` → GROUND_SPEC, `b` → BOX_SPEC.
const GROUND_SPEC = [
  { at: 0.04, a: 0.155, b: 0.22, c: 0.135, d: -0.2, e: 0.026, f: 0.034, g: 0.22, h: 0.95, i: 0.2, j: 0.006 },
  { at: 0.335, a: 0.062, b: 0.13, c: 0.075, d: 0.9, e: 0.016, f: 0.012, g: 0.11, h: 0.95, i: 0.1, j: 0.007 },
  { at: 0.425, a: 0.037, b: 0.06, c: 0.05, d: 0.3, e: 0.008, f: 0.008, g: 0.17, h: 0.8, i: 0.045, j: 0.005 },
  { at: 0.56, a: 0.006, b: 0.1, c: 0.1, d: 3, e: 0, f: 1, g: 0.24, h: 0.45, i: 0.08, j: 0.07 },
  { at: 0.795, a: 0.128, b: 0.115, c: 0.2, d: 0.72, e: 0.03, f: 0.027, g: 0.19, h: 1.05, i: 0.26, j: 0.005 },
  { at: 0.972, a: 0.19, b: 0.14, c: 0.16, d: 0.12, e: -0.017, f: 0.03, g: 0.13, h: 0.85, i: 0.16, j: 0.009 },
]
const BOX_SPEC = [
  { at: 0.13, a: 0.27, b: 50 },
  { at: 0.43, a: 0.28, b: 68 },
  { at: 0.79, a: 0.33, b: 82 },
]

/** Resting snow height on the prompt box at column `x` of a box `width` wide. */
export function boxProfile(x, width, n) {
  const r = softMax(BOX_SPEC.map(({ at, a, b }) => b * (1 - ((x / width - at) / a) ** 2)), 15)
  const h = (r + (44 + 4 * Math.sin(x / 41 + 0.4) + 4 * Math.sin(x / 97 + 2.6) - r) * 0.55 * (1 - n)) * n ** 0.8
  return h * easeOut(Math.min(x, width - 1 - x), 12 + h * 1.1)
}

/** Resting snow height on the floor at column `x` of a floor `width` wide. */
export function groundProfile(x, width) {
  const s = softMax(
    GROUND_SPEC.map(({ at, a, b, c }) => {
      const d = x / width - at
      const spread = d < 0 ? b : c
      return 0.85 * a * Math.exp(-((d / spread) ** 2))
    }),
    0.011,
  )
  return (1.39 * (0.032 + s)) / 0.23
}

/** Add the ground's big lobes to the per-column depth array `out`, in place. */
export function addRidges(out, t, depths, r) {
  const n = depths.length
  for (const spec of GROUND_SPEC) {
    const o = Math.max(0, depths[Math.floor(spec.at * n)] - t) / r
    const start = n * (spec.at + spec.e * Math.sin(o / spec.f) - spec.d * o)
    const peak = spec.h / (1 + (o / spec.i) ** 3)
    const half = n * spec.g
    const ramp = n * spec.j * (1 + o * 9)
    const end = Math.min(n, start + half)
    for (let u = Math.max(0, Math.ceil(start)); u < end; u++) {
      const d = 1 - (u - start) / half
      out[u] += peak * d * (0.6 + 0.4 * d) * Math.min(1, (u - start) / ramp)
    }
  }
}

/**
 * Pull a profile `values` down onto its lower convex hull, biased by `rates`
 * (the "rounding" of freshly dug snow). Mutates `values` in place. Was `E`.
 */
export function roundProfile(values, rates) {
  const n = values.length
  const bias = new Float64Array(n)
  for (let i = 2; i < n; i++) bias[i] = 2 * bias[i - 1] - bias[i - 2] + rates[i - 1]
  const lifted = values.map((v, i) => v + bias[i])
  const slope = (a, b) => (lifted[b] - lifted[a]) / (b - a)
  const prev = new Int32Array(n)
  for (let a = 1; a < n; a++) {
    let o = a - 1
    while (o > 0 && slope(prev[o], o) > slope(o, a)) o = prev[o]
    prev[a] = o
  }
  for (let a = n - 1; a > 0; a = prev[a]) {
    const o = prev[a]
    for (let s = o + 1; s < a; s++) values[s] = lifted[o] + slope(o, a) * (s - o) - bias[s]
  }
}

// ——————————————————————————————————————————————————————————————————————
// Bank — loose snow the hand can shove: the drift physics (`f`)
// ——————————————————————————————————————————————————————————————————————

export class Bank {
  constructor(widthSrc, radius, scale) {
    this.crumbs = []
    this.unthrownMass = 0
    this.clusterSize = 6
    this.seconds = 0
    this.width = Math.max(0, Math.floor(widthSrc) - 6 + 1)
    const edge = Float64Array.from({ length: this.width }, (_, i) => Math.min(i, this.width - 1 - i))
    this.floor = edge.map(e => 1 - radius + Math.sqrt(radius ** 2 - Math.max(0, radius - 3 - e) ** 2))
    this.fullDepth = edge.map((e, i) => 10 * (0.72 + (0.16 * Math.sin(i / 31) + 0.09 * Math.sin(i / 13 + 2) + 0.03 * Math.sin(i / 5.3))) * easeOut(e, 26))
    this.depth = this.fullDepth.map(d => d * scale)
    this.mass = this.depth.slice()
    this.loose = new Float64Array(this.width)
  }

  /** How full the bank is, 0 to 1. */
  fill() {
    const sum = a => a.reduce((s, v) => s + v, 0)
    return Math.min(1, sum(this.depth) / (sum(this.fullDepth) || 1))
  }

  has(col) {
    return col >= 0 && col < this.width
  }

  depthAt(x) {
    return this.has(Math.round(x)) ? this.depth[Math.round(x)] : 0
  }

  packedDepth(col) {
    return Math.min(this.depth[col], this.mass[col] / 3.4)
  }

  /** Run `fn(col)` over every column within `half` of `center`. */
  around(center, half, fn) {
    const end = Math.min(this.width, center + half)
    for (let i = Math.max(0, Math.ceil(center - half)); i < end; i++) fn(i)
  }

  /** Cut the column down to depth `to`; returns the mass removed. */
  cut(col, to, loose = 0) {
    const amount = this.depth[col] - Math.max(0, to)
    if (amount <= 0) return 0
    const massCut = (this.mass[col] * amount) / this.depth[col]
    this.depth[col] -= amount
    this.mass[col] -= massCut
    this.loose[col] = Math.max(this.loose[col], loose)
    return massCut
  }

  /** Press the column no deeper than its packed depth; returns depth removed. */
  pack(col, to) {
    const amount = Math.max(0, this.depth[col] - Math.max(to, this.packedDepth(col)))
    this.depth[col] -= amount
    return amount
  }

  add(col, depth, density) {
    this.depth[col] += depth
    this.mass[col] += depth * density
  }

  /** Drop `mass` of snow as a parabolic mound of half-width `half`. */
  heap(mass, center, half, density) {
    const unit = (mass * 15) / (16 * half * density)
    this.around(center, half, col => this.add(col, unit * (1 - ((col - center) / half) ** 2) ** 2, density))
  }

  /** Throw `mass` of snow off as flying crumbs from `from`. Random. */
  spray(mass, from, spread, speed) {
    this.unthrownMass += mass * 0.14
    while (this.unthrownMass >= this.clusterSize * CLUSTER_MASS) {
      const ang = Math.random() * 2 * Math.PI
      const rad = Math.sqrt(Math.random())
      const ax = Math.cos(ang) * rad
      const az = Math.sin(ang) * rad
      const vx = from.vx * (0.5 + Math.random() * 0.6) + ax * speed
      const vz = from.vz * (0.4 + Math.random() * 0.8) + az * speed
      const shape = crumbShape(Math.min(this.clusterSize, 2500 - this.crumbs.length))
      if (shape) this.crumbs.push({ ...shape, x: from.x + ax * spread, z: from.z + az * spread, vx: vx * 0.32, vz: vz * 0.32 })
      this.unthrownMass -= this.clusterSize * CLUSTER_MASS
      this.clusterSize = Math.floor(2 + Math.random() ** 2 * 13)
    }
  }

  /** Advance the flying crumbs by `dt`, tugged toward the `hand`. */
  stepCrumbs(dt, hand) {
    this.seconds += dt
    this.crumbs = this.crumbs.filter(c => {
      const z0 = c.z
      const pull = Math.max(0, 1 - ((c.x - hand.x) ** 2 + (z0 - hand.z) ** 2) / 3600) / 2
      const swirl = DRAG * Math.sin(this.seconds * 2.4)
      c.vx += (hand.vx * pull + swirl - c.vx) * DRAG * dt
      c.vz += ((hand.vz * pull - c.vz) * DRAG - 780) * dt
      c.x += c.vx * dt
      c.z += c.vz * dt
      const col = Math.round(c.x)
      if (this.has(col) && z0 < this.floor[col] - 8) {
        c.x = col < this.width / 2 ? -4 : this.width + 3
        c.vx *= -0.2
      } else if (this.has(col) && c.vz < 0 && c.z < this.floor[col] + this.depth[col]) {
        this.heap(CLUSTER_MASS * 0.6, clamp(col, 11, this.width - 12), 9, 1)
        return false
      }
      return c.z > -110
    })
  }

  /** Let loose snow slump sideways toward the lower neighbour. */
  round(dt) {
    const loose = this.loose
    const depth = this.depth
    const mass = this.mass
    const first = loose.findIndex(v => v > 0)
    if (first < 0) return false
    const last = loose.findLastIndex(v => v > 0)
    for (let i = first; i <= last; i++) loose[i] = Math.max(0, loose[i] - dt * 4)
    for (let step = Math.round(dt * 240); step > 0; step--)
      for (let i = Math.max(1, first - 1); i <= Math.min(last, this.width - 3); i++) {
        const s = Math.max(loose[i], loose[i + 1])
        const hi = depth[i] > depth[i + 1] ? i : i + 1
        const lo = 2 * i + 1 - hi
        const flow = (depth[hi] - depth[lo]) * 0.2 * s
        if (flow > 0.05) loose[lo] = Math.max(loose[lo], s * 0.9)
        mass[lo] += this.cut(hi, depth[hi] - flow)
        depth[lo] += flow
      }
    return true
  }

  /** Let the bank fill back toward its full depth over time. */
  buildUp(dt) {
    const k = 1 - Math.exp(-dt / 38)
    for (let i = 0; i < this.width; i++) this.add(i, Math.max(0, this.fullDepth[i] - this.depth[i]) * k, 1)
  }
}

// ——————————————————————————————————————————————————————————————————————
// DepthField — a smoothly growing snow surface, dug by the hand (`D`)
// ——————————————————————————————————————————————————————————————————————

export class DepthField {
  /**
   * @param width columns
   * @param depthFn (col, stageFraction) → the depth this column reaches at that stage
   * @param prev   an earlier field to carry snow over from, resampled to the new width
   */
  constructor(width, depthFn, prev) {
    this.width = width
    this.depth = new Float64Array(width)
    this.fallSpeed = new Float64Array(width)
    this.cutTo = this.depth.map(() => Infinity)
    const toOld = col => (col * (prev?.width ?? 0)) / width
    this.stage = this.depth.map((_, col) => {
      const at = toOld(col)
      const lo = prev?.stage.at(at) ?? 0
      return lerp(lo, prev?.stage.at(at + 1) ?? lo, at % 1)
    })
    this.scale = this.depth.map((_, col) => prev?.scale.at(toOld(col)) ?? 1)
    this.depthByStage = Array.from({ length: width }, (_, col) => {
      const steps = new Float64Array(33)
      for (let r = 1; r <= 32; r++) steps[r] = Math.max(steps[r - 1] + 1e-4, depthFn(col, r / 32))
      return steps
    })
    this.fullDepth = this.depth.map((_, col) => this.depthByStage[col][32])
    this.roundDugSnow()
    this.grow(0)
  }

  /** Tallest full depth over [from, to). */
  peak(from = 0, to = this.width) {
    return Math.max(1, maxOf(this.fullDepth.subarray(Math.max(0, from), Math.max(0, to))))
  }

  /** Ease the per-column scale toward target(col); fast to shrink, slow (`tau`) to grow. */
  scaleToward(target, dt, tau) {
    const fast = 1 - Math.exp(-dt / 0.04)
    const slow = 1 - Math.exp(-dt / tau)
    let changed = false
    for (let col = 0; col < this.width; col++) {
      const d = clamp(target(col), 1e-4, 1) - this.scale[col]
      changed ||= d > this.scale[col] * 0.02
      this.scale[col] += d * (d < 0 ? fast : slow)
    }
    if (changed) this.roundDugSnow()
  }

  /** Grow every column `rate` of the way toward its full stage. */
  grow(rate) {
    for (let col = 0; col < this.width; col++) {
      const byStage = this.depthByStage[col]
      this.stage[col] += (32 - this.stage[col]) * rate
      const s = Math.min(31, Math.floor(this.stage[col]))
      this.depth[col] = this.scale[col] * (byStage[s] + (byStage[s + 1] - byStage[s]) * (this.stage[col] - s))
    }
  }

  /** Carve a trough between columns `left` and `right` down to `depth`. */
  dig(left, right, depth) {
    const span = this.depth.subarray(Math.max(0, left - 14), Math.max(0, right + 14))
    if (depth < -14 || !span.some(d => d > Math.max(0.5, depth - 12))) return
    for (let col = 0; col < this.width; col++) {
      const out = Math.max(left - 10 - col, col - right - 10, 0)
      const to = Math.max(0, depth - 26) + 1.5 * (Math.hypot(out, 9) - 9)
      if (to < this.depth[col]) this.cutTo[col] = Math.min(this.cutTo[col], to)
    }
  }

  /** Protect a mound around `center` from caving in (a ball planted on it). */
  spare(center, half, depth) {
    for (let col = 0; col < this.width; col++) {
      const out = Math.max(0, Math.abs(col - center) - half)
      this.cutTo[col] = Math.max(this.cutTo[col], depth - 0.9 * out)
    }
  }

  /** Let the dug troughs fall in, throwing the displaced snow via `onFall`. */
  caveIn(dt, onFall) {
    const depth = this.depth
    const cutTo = this.cutTo
    const fallSpeed = this.fallSpeed
    const first = cutTo.findIndex(Number.isFinite)
    if (first < 0) return
    const last = cutTo.findLastIndex(Number.isFinite)
    for (let col = first; col <= last; col++) {
      const gap = depth[col] - cutTo[col]
      fallSpeed[col] += 4200 * dt
      const drop = Math.min(gap, (170 + fallSpeed[col]) * dt)
      if (drop > 0) {
        onFall(col, drop, depth[col], gap * 0.7)
        depth[col] -= drop
      }
      if (drop >= gap) {
        cutTo[col] = Infinity
        fallSpeed[col] = 0
      }
    }
    const end = Math.min(this.width - 1, last + 50)
    for (let pass = 0; pass < 144; pass++)
      for (let col = Math.max(1, first - 50); col < end; col++)
        depth[col] = Math.min(depth[col], (depth[col - 1] + depth[col + 1]) / 2 + 0.012)
    for (let col = 0; col < this.width; col++) this.lower(col, depth[col])
  }

  /** Take up to `amount` of depth from a column; returns how much was taken. */
  take(col, amount) {
    amount = Math.min(amount, this.depth[col])
    if (amount <= 0) return 0
    this.lower(col, this.depth[col] - amount)
    return amount
  }

  /** Add snow to a column, up to the room left, resetting its stage to full. */
  add(col, amount) {
    const room = this.fullDepth[col] * this.scale[col] - this.depth[col]
    this.stage[col] = 32
    this.lower(col, this.depth[col] + Math.min(room, amount * Math.min(1, room / 20)))
  }

  roundDugSnow() {
    roundProfile(this.stage, this.fullDepth.map((d, col) => 32 / (d * this.scale[col] * 24)))
  }

  /** Set a column's depth, keeping its stage consistent with the new depth. */
  lower(col, depth) {
    const byStage = this.depthByStage[col]
    const scaled = depth / this.scale[col]
    let s = Math.min(31, Math.floor(this.stage[col]))
    while (s > 0 && byStage[s] > scaled) s--
    this.stage[col] = s + Math.max(0, scaled - byStage[s]) / (byStage[s + 1] - byStage[s])
    this.depth[col] = depth
  }
}

// ——————————————————————————————————————————————————————————————————————
// Snowpile — the bank on the box, the ground drift, and flying grains (`O`)
// ——————————————————————————————————————————————————————————————————————

export class Snowpile {
  constructor() {
    this.onBox = new DepthField(0, () => 0)
    this.ground = new DepthField(0, () => 0)
    this.grains = []
    this.groundDepth = 0
    this.hand = { x: 0, y: 0, vx: 0, vy: 0, at: 0 }
    this.unthrownArea = 0
  }

  fitBox(width) {
    this.onBox = new DepthField(width, (col, stage) => boxProfile(col, width, stage), this.onBox)
  }

  fitGround(width, pageHeight) {
    const depth = Math.round(pageHeight * 0.23)
    if (width !== this.ground.width || depth !== this.groundDepth) {
      this.groundDepth = depth
      const profile = Array.from({ length: width }, (_, col) => groundProfile(col, width))
      this.ground = new DepthField(width, (col, stage) => depth * profile[col] * stage, this.ground)
    }
  }

  /** Keep both drifts within the room the layout leaves them. */
  keepWithin({ aboveBox, belowContent, recents }, dt, settling) {
    const onBox = this.onBox
    const ground = this.ground
    const boxTarget = (aboveBox - 20) / onBox.peak()
    onBox.scaleToward(() => boxTarget, dt, 10)
    const cap = belowContent < 24 ? 0 : Math.min(1, (belowContent - 12) / ground.peak())
    const left = (recents?.left ?? 0) * ground.width
    const right = (recents?.right ?? 0) * ground.width
    const below = recents?.below ?? Infinity
    const near = clamp((below - 12) / ground.peak(left, right), 0, cap)
    ground.scaleToward(col => near + (cap - near) * smoothstep(0, 220, Math.max(left - col, col - right)), dt, settling ? Infinity : 20)
  }

  grow(dt, elapsed) {
    elapsed = clamp(elapsed - 600, 0, dt)
    this.onBox.grow(1 - Math.exp(-dt / 360))
    this.ground.grow(1 - Math.exp(-elapsed / 1080))
  }

  /**
   * Register a dig stroke from `fromX` to `point` (canvas coords) into both
   * drifts. `pushedX` is the box-relative x of a ball being pushed, if any.
   */
  dig(fromX, point, at, boxTop, pageHeight, pushedX) {
    const prev = this.hand
    const span = Math.max(4, at - prev.at)
    const ease = (was, delta) => (span > 200 ? 0 : was + (clamp((delta / span) * 1e3, -1500, 1500) - was) * (1 - Math.exp(-span / 30)))
    this.hand = { ...point, at, vx: ease(prev.vx, point.x - prev.x), vy: ease(prev.vy, point.y - prev.y) }
    const lo = Math.min(fromX, point.x)
    const hi = Math.max(fromX, point.x)
    this.onBox.dig(
      Math.min(lo - boxTop.x, pushedX ?? Infinity),
      Math.max(hi - boxTop.x, pushedX ?? -Infinity),
      boxTop.y - point.y + (pushedX === undefined ? 0 : 14),
    )
    this.ground.dig(lo, hi, pageHeight - point.y)
  }

  step(dt, now, box, pageHeight, overBox) {
    const h = Math.min(dt, 1 / 30)
    this.onBox.caveIn(h, (col, amount, depth, spread) => this.throw(amount, { x: box.x + col, y: box.y - 7 - depth }, spread))
    this.ground.caveIn(h, (col, amount, depth, spread) => this.throw(amount, { x: col, y: pageHeight - depth }, spread))
    this.grains = this.grains.filter(g => {
      g.vx += (34 * Math.sin(g.y / 37 + now * 1.7) - g.vx) * g.drag * h
      g.vy += ((26 * Math.sin(g.x / 43 - now) - g.vy) * g.drag + 430) * h
      g.x += g.vx * h
      g.y += g.vy * h
      g.secondsLeft -= h
      return g.secondsLeft > 0 && !overBox(g.x, g.y)
    })
  }

  /** Throw `area` of snow off as flying grains from `from`. Random. */
  throw(area, from, spread) {
    const hand = this.hand
    const grains = this.grains
    const speed = Math.hypot(hand.vx, hand.vy)
    this.unthrownArea += area * 0.14
    while (this.unthrownArea > 0 && grains.length < 7e3) {
      const mass = Math.floor(1 + Math.random() ** 3 * 12)
      const lead = 0.2 + Math.random() * 0.6
      const y = from.y + Math.random() * spread
      const vx = hand.vx * lead + (from.x - hand.x) * 1.1 + (Math.random() - 0.5) * 70
      const vy = Math.min(0, hand.vy) * lead - (50 + speed * 0.36) * (0.25 + Math.random() * 0.75)
      const shape = crumbShape(mass)
      if (shape)
        grains.push({
          ...shape,
          x: from.x,
          y,
          vx: vx * 0.32,
          vy: vy * 0.32,
          drag: mass < 3 ? 4 + Math.random() * 4 : 2.2 + Math.random() * 0.5,
          secondsLeft: 0.32 + Math.random() * 0.4 + Math.random() * 0.11,
        })
      this.unthrownArea -= mass * 5
    }
    this.unthrownArea = Math.min(this.unthrownArea, 0)
  }
}

// ——————————————————————————————————————————————————————————————————————
// Reading the page: where the greeting, prompt box and content sit (DOM)
// ——————————————————————————————————————————————————————————————————————

const BELOW_CUE = '[class$="-below-cue"] button'

/** Visible rects of `selector` within `root`, offset by `origin`. */
function collectRects(root, selector, origin) {
  return Array.from(root.querySelectorAll(selector)).flatMap(el => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return width > 1 && height > 1 && getComputedStyle(el).visibility === 'visible' ? new DOMRect(x - origin.x, y - origin.y, width, height) : []
  })
}

/** An element's height minus any dock that is on its way out. */
function liveHeight(el) {
  return el.clientHeight - (el.querySelector('[data-cds-dock-leaving]')?.clientHeight ?? 0)
}

/** The prompt box rect, grown up over any notices stacked above it. */
export function measureBox(root, box) {
  const r = box.getBoundingClientRect()
  const tops = Array.from(root.querySelectorAll('[data-chat-input-container] > [data-notices], [data-chat-input-container] > [data-notices] [data-composer-banner-layer]'))
    .filter(el => el.textContent && liveHeight(el) > 1)
    .map(el => el.getBoundingClientRect().top)
  const top = Math.min(r.top, ...tops)
  return new DOMRect(r.x, top, r.width, r.bottom - top)
}

/** Measure the page content around the box: rects, room above and below. */
export function measureContent(root, box, boxRect, belowCue = BELOW_CUE) {
  const content = collectRects(
    root,
    `:is(form, a, button, [role=button], li, p, [data-cds=Banner], [data-cds=Card]):not([data-cds-part=composer-card] *, [data-chat-input-container] > [data-notices] *):not(${belowCue}, ${belowCue} *)`,
    box,
  )
  const above = content.filter(r => r.y + r.height / 2 < boxRect.y && r.right > boxRect.x && r.left < boxRect.x + boxRect.width)
  const bottomOf = rects => Math.max(0, ...rects.map(r => r.bottom))
  const scrolls = root.scrollHeight > root.clientHeight + 1
  return {
    content,
    aboveBox: boxRect.y - bottomOf(above),
    belowContent: scrolls ? 0 : box.height - bottomOf(content),
    recents: undefined,
  }
}

/** Full layout measurement, including where the recents list sits. */
export function measureLayout(root, box, boxRect, belowCue = BELOW_CUE) {
  const recent = collectRects(root.ownerDocument, belowCue, box).at(0)
  return {
    ...measureContent(root, box, boxRect, belowCue),
    recents: recent && { left: recent.left / box.width, right: recent.right / box.width, below: box.height - recent.bottom },
  }
}
