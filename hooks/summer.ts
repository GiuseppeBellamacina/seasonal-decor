// Summer, seen from the side: a beach on the left slopes down to a sea on the
// right. Waves roll in from the right, rise near the shore, break and run up
// the sand. Near the sand a beach spade follows the pointer: press to take a
// spadeful, let go over the beach to pour it. Pour it on a castle and the
// castle grows a level, bigger and more elaborate each time (up to nine); pour
// it on bare sand and a new castle starts. A wave that reaches a castle slumps
// it into a heap that sinks back into the beach. src/summer/ is the same scene
// for web pages. Everything is in points, y up.
import {
  abs, buffer, clamp, composer, cos, dot, dt, exp, first, floor, fract, length, max, min, mix,
  picture, pointers, scene, shader, shapes, sin, size, smoothstep, sqrt, time, vec2, vec3, vec4,
  type Buffer,
} from 'claude-code/shader'

const COLS = 256
const CASTLES = 6
const MAX_LEVEL = 9
const SLUMP = 1.4
const PERIOD = 6.5
const GRAINS = 24 // per puff
const SPADE = CASTLES // the carry texel in row 2 and the spade's puff in row 3
const WAVE = CASTLES + 1 // the breaking wave's spray, row 3
const SPLASH = CASTLES + 2 // a press on the sea, row 3

const hash = (n: number) => fract(sin(n * 127.1 + 311.7) * 43758.5453)
const unit = (level: number) => 9 + level * 2.4
const halfSpan = (level: number) => unit(level) * (level >= 7 ? 4.6 : level >= 4 ? 3.3 : 1.25)

// The shore: the sea stands above the prompt box so its waves show.
const boxTop = () => (composer.z > composer.x ? composer.w * size.y : 0)
const sea = () => min(max(min(size.y * 0.18, 150), boxTop() + 14), size.y * 0.4)
const shore = () => size.x * 0.5
const berm = () => sea() + min(size.y * 0.12, 100)
const inBox = (x: number, y: number) =>
  composer.z > composer.x && x > composer.x * size.x && x < composer.z * size.x && y > composer.y * size.y && y < composer.w * size.y

// The beach before anyone touches it: a flat top that steepens to the water, then the sea bed.
function baseAt(x: number) {
  const xs = shore()
  if (x >= xs) return max(0, sea() - (x - xs) * 0.3)
  const s = (xs - x) / xs
  return sea() + (berm() - sea()) * (1 - (1 - s) * (1 - s))
}
function deltaAt(x: number) {
  const f = clamp((x / size.x) * COLS - 0.5, 0, COLS - 1)
  return mix(world.at(vec2(f, 0)).x, world.at(vec2(min(f + 1, COLS - 1), 0)).x, fract(f))
}
const sandAt = (x: number) => max(0, baseAt(x) + deltaAt(x))

// The wave this moment: a = strength, its crest, how far its swash has run up the beach.
const strength = (n: number) => (hash(n * 3.7) > 0.62 ? 1 : 0.3 + 0.3 * hash(n * 1.3))
function crest() {
  const k = time / PERIOD
  const n = floor(k)
  const ph = fract(k)
  const a = strength(n)
  const u = ph / 0.45
  const on = ph < 0.45 ? 1 : 0
  // x, height, how far it has broken, the wave's number
  return vec4(mix(size.x + 60, shore(), u), on * a * (8 + 26 * u * u) * (1 - smoothstep(0.9, 1, u) * 0.7), on * smoothstep(0.62, 0.95, u), n)
}
function swash() {
  const k = time / PERIOD
  const n = floor(k)
  const ph = fract(k)
  const xs = shore()
  const reach = xs * mix(0.08, 0.42, strength(n)) // the left half of the beach stays dry
  const q = (ph - 0.45) / 0.55
  if (ph < 0.45) return vec4(0, 0, xs * mix(0.08, 0.42, strength(n - 1)) * (1 - ph / 0.45) * 0.6, 0)
  const rushing = q < 0.35 ? 1 : 0
  const run = reach * (rushing > 0.5 ? smoothstep(0, 0.35, q) : 1 - smoothstep(0.35, 1, q))
  // how far it has run, rushing in or not, how far the sand is wet
  return vec4(run, rushing, rushing > 0.5 ? run : reach * (1 - smoothstep(0.35, 1, q) * 0.4), 0)
}
function surfaceAt(x: number) {
  const c = crest()
  let y = sea() + 1.2 * sin(x * 0.035 - time * 1.4) + 0.8 * sin(x * 0.013 + time * 0.7)
  if (c.y > 0) {
    const g = (x - c.x) / (30 + 22 * strength(c.w))
    const lead = g < 0 ? g * (1.4 + c.z) : g // steeper on the shore side as it tips over
    y += c.y * exp(-lead * lead)
  }
  return y
}

const nearSand = (x: number, y: number) => x < shore() && y < sandAt(x) + 24 && !inBox(x, y)
const overSea = (x: number, y: number) => x > shore() && y < sea() + 30 && !inBox(x, y)

/* world, one texel per value:
   row 0: sand taken or added over the base beach, per column across the window
   row 1: castle x, level (0 free), slump (0 standing, seconds slumping, -1 heaped now), seconds since it grew
   row 2: castle ground          col SPADE: carrying, x, y (where the spade last was)
   row 3: castle i's break puff, SPADE: spade puff, WAVE: wave spray, SPLASH: sea splash; each x, y, age, kind */
const world: Buffer = buffer({ size: [COLS, 4], float: 32, filter: 'nearest' }, p => {
  const col = p.cell.x
  const row = p.cell.y
  if (first) return vec4(0)
  if (row < 0.5) return vec4(sand(col), 0, 0, 0)
  if (row < 1.5) return col < CASTLES ? castle(col) : vec4(0)
  if (row < 2.5) return col < CASTLES ? footing(col) : col === SPADE ? spade() : vec4(0)
  return col <= SPLASH ? puff(col) : vec4(0)
})

// A fresh press anywhere, and where.
function press() {
  for (const q of pointers) if (q.down > 0.5 && q.age <= 0 && q.gone <= 0) return vec4(q.at, 1, 0)
  return vec4(0)
}
function holding() {
  for (const q of pointers) if (q.down > 0.5 && q.gone <= 0) return vec4(q.at, 1, 0)
  return vec4(0)
}
const carry = () => world.at(vec2(SPADE, 2))
const scooping = () => {
  const p = press()
  return p.z > 0.5 && carry().x < 0.5 && nearSand(p.x, p.y)
}
// The spade was full and nothing holds it now: it is poured where it last was.
const pouring = () => carry().x > 0.5 && holding().z < 0.5

const standing = (i: number) => {
  const c = world.at(vec2(i, 1))
  return c.y > 0.5 && c.z === 0
}
function freeSlot() {
  for (let j = 0; j < CASTLES; j++) if (world.at(vec2(j, 1)).y < 0.5) return j
  return -1
}
// Where a spadeful poured at x goes: a castle's index, -1 a new castle, -2 a heap, -3 the sea.
function pourTarget(x: number) {
  if (x >= shore()) return -3
  let best = -2
  let bestD = 1e9
  let roomy = true
  for (let j = 0; j < CASTLES; j++) {
    const c = world.at(vec2(j, 1))
    const d = abs(x - c.x)
    if (c.y > 0.5 && d <= halfSpan(c.y) + halfSpan(1) + 6) roomy = false
    if (standing(j) && d < halfSpan(c.y) + 16 && d < bestD) {
      best = j
      bestD = d
    }
  }
  if (best >= 0) return best
  return roomy && freeSlot() >= 0 ? -1 : -2
}
// Does the swash reach standing castle i now?
function swamped(i: number) {
  const c = world.at(vec2(i, 1))
  const s = swash()
  return standing(i) && s.y > 0.5 && s.x > 4 && shore() - s.x < c.x + halfSpan(c.y) * 0.3
}

function sand(col: number) {
  const x = ((col + 0.5) / COLS) * size.x
  const prev = world.at(vec2(col, 0)).x
  const l = world.at(vec2(max(col - 1, 0), 0)).x
  const r = world.at(vec2(min(col + 1, COLS - 1), 0)).x
  let d = prev + ((l + r) / 2 - prev) * min(1, 1.2 * dt)
  const s = swash()
  if (x > shore() - s.x && x < shore() + 40) d *= exp(-1.2 * dt) // the swash smooths what it covers

  const p = press()
  if (scooping()) d -= 5 * max(0, 1 - ((x - p.x) / 16) * ((x - p.x) / 16))
  const c0 = carry()
  if (pouring() && pourTarget(c0.y) === -2) d += 6 * max(0, 1 - ((x - c0.y) / 18) * ((x - c0.y) / 18))

  for (let j = 0; j < CASTLES; j++) {
    const c = world.at(vec2(j, 1))
    const span = halfSpan(c.y)
    // the sand under a standing castle is patted flat to its foot
    if (standing(j) && abs(x - c.x) < span) d += (world.at(vec2(j, 2)).x - baseAt(x) - d) * min(1, 8 * dt)
    // a slumped castle's heap sinks into the beach
    if (c.z < 0) {
      const rr = span * 1.4
      d += (4 + c.y * 1.8) * max(0, 1 - ((x - c.x) / rr) * ((x - c.x) / rr))
    }
  }
  return clamp(d, -24, 80)
}

function castle(i: number) {
  const c = world.at(vec2(i, 1))
  if (c.y < 0.5 || c.z < 0) {
    // a free slot: the lowest one takes a castle poured on bare sand
    const c0 = carry()
    if (pouring() && pourTarget(c0.y) === -1 && freeSlot() === i) return vec4(c0.y, 1, 0, 0)
    return vec4(0)
  }
  if (c.z > 0) {
    const t = c.z + dt
    return t >= SLUMP ? vec4(c.x, c.y, -1, c.w) : vec4(c.x, c.y, t, c.w)
  }
  if (swamped(i)) return vec4(c.x, c.y, 1e-4, c.w)
  const c0 = carry()
  if (pouring() && pourTarget(c0.y) === i && c.y < MAX_LEVEL) return vec4(c.x, c.y + 1, 0, 0)
  return vec4(c.x, c.y, 0, c.w + dt)
}

function footing(i: number) {
  const c = world.at(vec2(i, 1))
  const c0 = carry()
  if ((c.y < 0.5 || c.z < 0) && pouring() && pourTarget(c0.y) === -1 && freeSlot() === i) return vec4(sandAt(c0.y), 0, 0, 0)
  return world.at(vec2(i, 2))
}

function spade() {
  const c0 = carry()
  const h = holding()
  if (scooping()) return vec4(1, press().x, press().y, 0)
  if (c0.x > 0.5 && h.z > 0.5) return vec4(1, h.x, h.y, 0)
  return vec4(0)
}

function puff(col: number) {
  const was = world.at(vec2(col, 3))
  const aged = was.w > 0 && was.z < 0.9 ? vec4(was.x, was.y, was.z + dt, was.w) : vec4(0)
  if (col < CASTLES) {
    const c = world.at(vec2(col, 1))
    return swamped(col) ? vec4(c.x, world.at(vec2(col, 2)).x + unit(c.y), 0, 1) : aged
  }
  if (col === SPADE) {
    const p = press()
    const c0 = carry()
    if (scooping()) return vec4(p.x, sandAt(p.x), 0, 1)
    if (pouring()) return c0.y >= shore() ? vec4(c0.y, surfaceAt(c0.y), 0, 2) : vec4(c0.y, min(c0.z, sandAt(c0.y) + 30), 0, 1)
    return aged
  }
  if (col === WAVE) {
    const c = crest()
    // once a wave, as it breaks
    if (c.z > 0.5 && abs(was.w - (c.w + 1)) > 0.5) return vec4(c.x, surfaceAt(c.x), 0, c.w + 1)
    return was.w > 0 ? vec4(was.x, was.y, was.z + dt, was.w) : vec4(0)
  }
  const p = press()
  if (p.z > 0.5 && overSea(p.x, p.y)) return vec4(p.x, surfaceAt(p.x), 0, 2)
  return aged
}

// The page colour, read from the still scene's sky (always sky at its middle).
const sky = () => vec3(scene.sample(vec2(0.5, 0.5)).rgb)
const lightness = () => smoothstep(0.35, 0.65, dot(sky(), vec3(0.299, 0.587, 0.114)))
const sandCol = (light: number) => vec3(mix(vec3(0.588, 0.502, 0.361), vec3(0.918, 0.851, 0.71), light))
const shadeCol = (light: number) => vec3(mix(vec3(0.439, 0.369, 0.259), vec3(0.804, 0.698, 0.51), light))
const deepCol = (light: number) => vec3(mix(vec3(0.086, 0.227, 0.29), vec3(0.376, 0.659, 0.745), light))
const nearCol = (light: number) => vec3(mix(vec3(0.173, 0.376, 0.439), vec3(0.62, 0.831, 0.871), light))
const foamCol = (light: number) => vec3(mix(vec3(0.84, 0.9, 0.925), vec3(1), light))

// Sky, beach and sea, drawn whole over the still scene so the two always agree.
const shoreline = picture(p => {
  const light = lightness()
  const x = p.point.x
  const y = p.point.y
  const xs = shore()
  const ground = sandAt(x)
  const s = swash()
  const grain = (hash(floor(x * 1.7) * 13.1 + floor(y * 1.7)) - 0.5) * 0.035

  if (y < ground + 0.5) {
    let col = vec3(mix(vec3(mix(sandCol(light), shadeCol(light), 0.6)), sandCol(light), clamp(y / berm(), 0, 1)) + grain)
    // the sand the swash left wet, darker toward the water
    if (x > xs - s.z && x < xs + 3 && y > ground - 7) col = vec3(mix(col, shadeCol(light) * 0.82, 0.55 * smoothstep(xs - s.z, xs - s.z * 0.7, x)))
    return vec4(mix(sky(), col, smoothstep(-0.6, 0.6, ground - y)), 1)
  }
  const top = surfaceAt(x)
  if (x > xs - 6 && y < top + 1) {
    const t = clamp(y / (sea() + 20), 0, 1)
    let col = vec3(mix(deepCol(light), nearCol(light), t))
    col = vec3(mix(col, foamCol(light), 0.35 * smoothstep(2, 0, abs(top - 1 - y)))) // the bright surface line
    // whitewater on the face that tips over, thin at both ends
    const c = crest()
    if (c.z > 0) {
      const x0 = max(xs - 6, c.x - (40 + 30 * strength(c.w)))
      const along = clamp((x - x0) / max(c.x + 6 - x0, 1), 0, 1)
      const low = mix(top, sea() - 2, c.z * 0.85 * sin(3.1416 * along))
      if (x > x0 && x < c.x + 6 && y > low) col = vec3(mix(col, foamCol(light), 0.75 * c.z))
      if (x > x0 + 10 && x < c.x + 14 && abs(y - top - 1) < 1 + 2.5 * c.z * strength(c.w)) col = vec3(mix(col, foamCol(light), 0.95 * c.z))
    }
    // a few glints of sun that come and go slowly
    const cell = vec2(floor(x / 9), floor(y / 5))
    const g = hash(cell.x * 7.3 + cell.y * 31.7)
    const glint = (g > 0.996 ? 1 : 0) * smoothstep(0.6, 1, sin(time * (0.7 + g) + g * 40)) * 0.35
    col = vec3(col + glint)
    return vec4(mix(sky(), col, smoothstep(-0.6, 0.6, top - y)), 1)
  }
  return vec4(sky(), 1)
})

// Castles, by level: each adds to it, and each is bigger. Pieces are tested in
// local points from the castle's foot; the answer is a colour, or nothing.
function trapezoid(lx: number, ly: number, cx: number, hw: number, h: number) {
  return ly >= 0 && ly <= h && abs(lx - cx) <= hw * (1 - 0.12 * (ly / h))
}
function merlons(lx: number, ly: number, x0: number, x1: number, y: number, h: number) {
  if (ly < y - 0.5 || ly > y + h || lx < x0 || lx > x1) return false
  const n = max(3, floor((x1 - x0) / (h * 1.6) / 2) * 2 + 1)
  const w = (x1 - x0) / (n * 2 - 1)
  return fract((lx - x0) / (2 * w)) < 0.5
}
function arch(lx: number, ly: number, cx: number, y: number, hw: number, h: number) {
  if (abs(lx - cx) >= hw || ly < y) return false
  return ly < y + h - hw || length(vec2(lx - cx, ly - (y + h - hw))) < hw
}
function flag(lx: number, ly: number, px: number, py: number, len: number, s: number) {
  if (abs(lx - px) < 0.8 && ly > py && ly < py + len) return 1 // the pole
  const fl = 7 * s
  const a = px - lx // it flies inland, to the left
  const top = py + len - 3 * s + sin(time * 6 - a * 0.5) * (a / fl) * 1.2
  if (a > 0 && a < fl && abs(ly - top) < 3 * s * (1 - a / fl)) return 2
  return 0
}
function piece(lx: number, ly: number, level: number, light: number) {
  const L = level
  const u = unit(L)
  const span = halfSpan(L)
  const mainH = L >= 4 ? 2.7 * u : (1.6 + 0.2 * L) * u
  const mainW = 1.1 * u
  const keepH = mainH + 0.95 * u
  const dark = vec4(vec3(mix(vec3(0.251, 0.204, 0.141), vec3(0.471, 0.384, 0.259), light)) * 0.85, 0.85)
  const pole = vec4(vec3(mix(vec3(0.302, 0.251, 0.18), vec3(0.42, 0.361, 0.271), light)), 1)
  const red = vec4(0.851, 0.467, 0.341, 1)

  // flags
  const tip = (L >= 8 ? keepH : mainH) + 0.36 * u
  if (L >= 3) {
    const f = flag(lx, ly, 0, tip, u * (L >= 8 ? 1.7 : 1.3), L >= 9 ? 1.4 : 1)
    if (f > 1.5) return red
    if (f > 0.5) return pole
  }
  if (L >= 6) {
    for (let k = 0; k < 2; k++) {
      const f = flag(lx, ly, (k * 2 - 1) * 2.65 * u, 1.95 * u + 1.1 * u - 1, u * 0.7, 0.75)
      if (f > 1.5) return red
      if (f > 0.5) return pole
    }
  }
  // shells pressed into the wall
  if (L >= 9) {
    for (let i = 0; i < 7; i++) {
      const sx = (-2.2 + i * 0.73) * u
      if (abs(sx) >= mainW * 0.9 && length(vec2(lx - sx, ly - 0.6 * u)) < 0.13 * u) {
        return vec4(i % 3 === 0 ? vec3(0.953, 0.78, 0.753) : i % 3 === 1 ? vec3(1, 0.957, 0.902) : vec3(0.914, 0.722, 0.651), 1)
      }
    }
  }
  // doors and windows
  if (L >= 5) {
    if (arch(lx, ly, 0, 0, 0.27 * u, 0.95 * u)) return dark
    for (let k = 0; k < 2; k++) {
      const s = k * 2 - 1
      if (arch(lx, ly, s * 0.45 * u, mainH * 0.55, 0.12 * u, 0.42 * u)) return dark
      if (arch(lx, ly, s * 2.65 * u, 0.9 * u, 0.08 * u, 0.4 * u)) return dark
      if (L >= 7 && arch(lx, ly, s * 4.05 * u, 0.6 * u, 0.07 * u, 0.35 * u)) return dark
    }
  } else if (L >= 3 && arch(lx, ly, 0, mainH * 0.45, 0.1 * u, 0.5 * u)) return dark

  // the sand itself: towers ridged like turned-out buckets
  let ridged = false
  let body = trapezoid(lx, ly, 0, mainW, mainH) || (L >= 2 && merlons(lx, ly, -mainW * 0.88, mainW * 0.88, mainH, u * 0.36))
  ridged = trapezoid(lx, ly, 0, mainW, mainH)
  if (L >= 8 && (trapezoid(lx, ly, 0, 0.66 * u, keepH) || merlons(lx, ly, -0.58 * u, 0.58 * u, keepH, u * 0.36))) {
    body = true
    ridged = true
  }
  if (L >= 4) {
    if (abs(lx) < 2.5 * u && ly >= 0 && ly < 1.25 * u) body = true
    if (merlons(lx, ly, -2.5 * u, 2.5 * u, 1.25 * u, u * 0.34)) body = true
    for (let k = 0; k < 2; k++) {
      const cx = (k * 2 - 1) * 2.65 * u
      const tw = 0.62 * u * 0.88
      if (trapezoid(lx, ly, cx, 0.62 * u, 1.95 * u)) {
        body = true
        ridged = true
      }
      if (L >= 6 && ly >= 1.95 * u && ly <= 3.05 * u && abs(lx - cx) <= (tw + 1) * (1 - (ly - 1.95 * u) / (1.1 * u))) body = true
      if (L < 6 && merlons(lx, ly, cx - tw, cx + tw, 1.95 * u, u * 0.36)) body = true
    }
  }
  if (L >= 7) {
    if (abs(lx) < 3.9 * u && ly >= 0 && ly < 0.9 * u) body = true
    if (merlons(lx, ly, -3.9 * u, 3.9 * u, 0.9 * u, u * 0.3)) body = true
    for (let k = 0; k < 2; k++) {
      const cx = (k * 2 - 1) * 4.05 * u
      if (trapezoid(lx, ly, cx, 0.52 * u, 1.55 * u)) {
        body = true
        ridged = true
      }
      if (merlons(lx, ly, cx - 0.46 * u, cx + 0.46 * u, 1.55 * u, u * 0.36)) body = true
    }
  }
  if (!body) return vec4(0)
  let col = vec3(mix(sandCol(light), vec3(mix(sandCol(light), shadeCol(light), 0.6)), clamp((lx + span) / (2 * span), 0, 1)))
  if (ridged && ly > 2 && fract(ly / (0.6 * u)) < 0.06) col = vec3(mix(col, shadeCol(light) * 0.85, 0.45))
  return vec4(col, 1)
}

const QUAD = (v: number) => vec2(v === 1 || v === 3 || v === 4 ? 1 : -1, v === 2 || v === 4 || v === 5 ? 1 : -1)

const castles = shapes(
  { count: 6, instances: CASTLES, cover: 1 },
  (v, i) => {
    const c = world.at(vec2(i, 1))
    if (c.y < 0.5 || c.z < 0) return { hide: true }
    const ground = c.z > 0 ? sandAt(c.x) : world.at(vec2(i, 2)).x
    const q = QUAD(v)
    const wide = halfSpan(c.y) * 1.5 + 10
    const y = q.y > 0 ? ground + unit(c.y) * 6 + 10 : ground - 2
    return { at: vec2((c.x + q.x * wide) / size.x, y / size.y) * 2 - 1, a: vec4(c.x, ground - 1, c.y, c.z), b: vec4(c.w, 0, 0, 0) }
  },
  spot => {
    const light = lightness()
    const L = spot.a.z
    const u = unit(L)
    const span = halfSpan(L)
    const e = smoothstep(0, SLUMP, spot.a.w)
    const grown = spot.b.x
    const pop = 1 - 0.14 * exp(-5 * grown) * cos(14 * grown)
    const lx = spot.point.x - spot.a.x
    const ly = spot.point.y - spot.a.y
    // the heap it slumps into
    const mr = span * (1 + 0.4 * e)
    if (e > 0 && ly < (4 + L * 1.8) * e * max(0, 1 - (lx / mr) * (lx / mr)) && ly > -1) {
      return vec4(vec3(mix(sandCol(light), shadeCol(light), 0.3)), 1)
    }
    if (e > 0.97) return vec4(0)
    const c = piece(lx / (1 + 0.5 * e), ly / max(0.05, (1 - 0.92 * e) * pop), L, light)
    const fade = 1 - smoothstep(0.7, 0.97, e)
    return vec4(c.rgb * c.a * fade, c.a * fade)
  },
)

// The swash: a thin sheet of water running up the sand, foam at its edge,
// in front of anything standing on the beach.
const surf = shapes(
  { count: 6, instances: 1, cover: 1 },
  v => {
    const q = QUAD(v)
    return { at: vec2(q.x, ((q.y > 0 ? berm() + 20 : 0) / size.y) * 2 - 1) }
  },
  spot => {
    const s = swash()
    if (s.x < 1) return vec4(0)
    const light = lightness()
    const x = spot.point.x
    const y = spot.point.y
    const xs = shore()
    const front = xs - s.x
    if (x < front || x > xs + 3) return vec4(0)
    const ground = sandAt(x)
    const depth = 1.5 + 4 * ((x - front) / s.x)
    if (y < ground - 0.5 || y > ground + depth) return vec4(0)
    const edge = x < front + 26 && y > ground + depth - (s.y > 0.5 ? 3.5 : 2) ? 1 : 0
    const col = vec3(mix(nearCol(light), foamCol(light), edge))
    const a = edge > 0.5 ? (s.y > 0.5 ? 0.95 : 0.5) : 0.6
    return vec4(col * a, a)
  },
)

// The spade, under the pointer while it is near the sand, full while it carries.
const spadeShape = shapes(
  { count: 6, instances: 1, cover: 0.1 },
  v => {
    let at = vec2(-1e4, -1e4)
    for (const q of pointers) if (q.gone <= 0) at = vec2(q.at)
    const full = carry().x > 0.5
    if (!full && !nearSand(at.x, at.y)) return { hide: true }
    const q = QUAD(v)
    return { at: vec2((at.x + 2 + (q.x + 1) * 17) / size.x, (at.y - 4 + (q.y + 1) * 19) / size.y) * 2 - 1, a: vec4(at, full ? 1 : 0, 0) }
  },
  spot => {
    const rel = vec2(spot.point - vec2(spot.a.x, spot.a.y))
    // in the spade's own frame: the blade's tip at the origin, the handle up and to the right
    const y = dot(rel, vec2(0.7071, 0.7071))
    const x = dot(rel, vec2(0.7071, -0.7071))
    const bladeW = 6 * min(1, sqrt(max(y, 0) / 7))
    if (spot.a.z > 0.5 && length(vec2(x / 7, (y - 13) / 4)) < 1) return vec4(0.89, 0.8, 0.608, 1) // a spadeful
    if (y > 0 && y < 16 && abs(x) < bladeW) return abs(x) > bladeW - 1 || y < 1 ? vec4(0.639, 0.286, 0.184, 1) : vec4(0.851, 0.467, 0.341, 1)
    if ((y >= 16 && y < 30 && abs(x) < 1.5) || (y >= 28 && y < 31 && abs(x) < 5)) return vec4(0.776, 0.38, 0.275, 1)
    return vec4(0)
  },
)

// Grains thrown up by the spade and by broken castles; spray from breaking waves and splashes.
const grains = shapes(
  { count: 1, instances: (SPLASH + 1) * GRAINS, cover: 1, draw: 'points' },
  (_, i) => {
    const slot = floor(i / GRAINS)
    const e = world.at(vec2(slot, 3))
    if (e.w <= 0 || e.z > 0.9) return { hide: true }
    const turn = hash(i) * 3.1416
    const big = slot === WAVE ? strength(e.w - 1) : 1
    if (slot === WAVE && hash(i + 3) > 0.4 + 0.6 * big) return { hide: true }
    const force = (slot === WAVE ? 120 + 90 * big : slot < CASTLES ? 110 + e.w * 10 : 90) * (0.4 + hash(i + 7) * 0.6)
    const age = e.z
    const x = e.x + cos(turn) * force * age * 0.6
    const y = e.y + (abs(sin(turn)) * force + 40) * age - 420 * age * age
    const water = slot === WAVE || slot === SPLASH || (slot === SPADE && e.w > 1.5) || (slot < CASTLES && hash(i + 5) > 0.6) ? 1 : 0
    return { at: vec2(x / size.x, y / size.y) * 2 - 1, size: 1.5 + hash(i + 9) * 2.5, a: vec4(1 - age / 0.9, water, 0, 0) }
  },
  spot => {
    const light = lightness()
    const a = smoothstep(0.5, 0.2, length(vec2(spot.coord - 0.5))) * spot.a.x
    const col = vec3(mix(sandCol(light), foamCol(light), spot.a.y))
    return vec4(col * a, a)
  },
)

export default shader({ fps: 30, passes: [world, shoreline, castles, surf, spadeShape, grains] })
