// Summer: a sea behind the conversation, a beach along the foot and a dune on
// the prompt box. Waves wash up the sand, wet it and smooth it back. Drag
// through the sand to dig, press on it to fill a bucket, drag the bucket
// through the sand to fill it more, let go to turn it out as a tower. Stack
// towers into a castle: battlements and a flag on top, windows, a door below.
// Too tall, top-heavy or thrown hard, it crumbles; big waves wear it away on
// the shore. Wave the pointer over the sea to ripple it, press to splash.
// Built on winter.ts: same world layout, sand for snow, towers for balls.
// Everything is in points, y up.
import {
  abs, buffer, clamp, composer, cos, dot, dt, exp, first, floor, fract, fresh, length, max, min, mix,
  picture, pointers, scene, shader, shapes, sin, size, smoothstep, step, time, vec2, vec3, vec4,
  type Buffer,
} from 'claude-code/shader'

const COLS = 256
const TOWERS = 10
const GRAINS = 24 // per puff
const G = TOWERS // the spare column of rows 2 and 4
const MAX_R = 32.5
const CASTLE_R = 10.5 // a stack's base needs this half-width to make a castle
const CASTLE_DELAY = 0.25
const BURST_SPEED = 470
const TALL = 0.75 // a tower's half-height, in half-widths

const hash = (n: number) => fract(sin(n * 127.1 + 311.7) * 43758.5453)
const box = () => vec4(composer.x * size.x, composer.y * size.y, composer.z * size.x, composer.w * size.y)
const hasBox = () => composer.z > composer.x
const horizon = () => min(size.y * 0.3, 320)

// The beach and the dune as they lie before anyone touches them.
const beachAt = (x: number) => 30 + 6 * sin(x * 0.013 + 1) + 3 * sin(x * 0.041 + 2)
function duneAt(x: number) {
  const c = box()
  const edge = min(x - c.x, c.z - x)
  return (13 + 4 * sin(x * 0.029 + 0.6)) * smoothstep(2, 40, edge)
}

// How far the surf runs down over the sand at x, and how wet the sand is.
// A wave comes every 7 s; every third or so is big. Wind makes them bigger.
function surf(x: number) {
  const wind = world.at(vec2(G, 2))
  const k = time / 7 + x * 0.00025
  const wave = floor(k)
  const ph = fract(k)
  const big = 0.35 + 0.65 * step(0.62, hash(wave * 3.7))
  const amp = (5 + 13 * big) * (1 + min(1.2, abs(wind.x) / 500))
  const run = smoothstep(0, 0.16, ph) * (1 - smoothstep(0.16, 0.55, ph))
  const wet = smoothstep(0, 0.16, ph) * (1 - smoothstep(0.16, 0.95, ph)) * amp * 0.9 // 0 at both ends: no step between waves
  return vec2(amp * run * (0.85 + 0.15 * sin(x * 0.02 + wave)), wet)
}

/* world, one texel per value:
   row 0: sand depth on the floor, per column across the window
   row 1: sand depth on the prompt box, per column across the box
   row 2: tower x, y, vx, vy                col G: wind x, wind y
   row 3: tower half-width, on (index + 1), held, seconds as a castle top
   row 4: puff x, y, age, size (crumbled)   col G: dig x, y, time, strength
                                            col G+1: splash x, y, age, size */
const world: Buffer = buffer({ size: [COLS, 5], float: 32, filter: 'nearest' }, p => {
  const col = p.cell.x
  const row = p.cell.y
  if (row < 1.5) return vec4(sand(col, row), 0, 0, 0)
  if (first) return vec4(0)
  if (col === G) return row < 2.5 ? weather() : row > 3.5 ? dig() : vec4(0)
  if (col === G + 1 && row > 3.5) return splash()
  if (col > G) return vec4(0)
  if (row > 3.5) return puff(col)
  const next = tower(col)
  return row < 2.5 ? vec4(next.x, next.y, next.z, next.w) : rest(col, next)
})

function depthAt(x: number, row: number) {
  const c = box()
  const u = row < 0.5 ? x / size.x : (x - c.x) / max(1, c.z - c.x)
  if (row > 0.5 && (!hasBox() || u < 0 || u > 1)) return 0
  const f = clamp(u * COLS - 0.5, 0, COLS - 1)
  const lo = world.at(vec2(f, row)).x
  const hi = world.at(vec2(min(f + 1, COLS - 1), row)).x
  return mix(lo, hi, fract(f))
}

function groundAt(x: number, y: number) {
  const c = box()
  if (hasBox() && x > c.x && x < c.z && y > c.w - 6) return vec2(c.w, depthAt(x, 1))
  return vec2(0, depthAt(x, 0))
}

function sand(col: number, row: number) {
  const onBox = row > 0.5
  const c = box()
  if (onBox && !hasBox()) return 0
  const w = onBox ? c.z - c.x : size.x
  const x = (onBox ? c.x : 0) + ((col + 0.5) / COLS) * w
  const lay = onBox ? duneAt(x) : beachAt(x)
  if (first || fresh) return lay
  const base = onBox ? c.w : 0
  let h = world.at(vec2(col, row)).x

  // sand slides only a little; the surf smooths the beach back
  const l = world.at(vec2(max(col - 1, 0), row)).x
  const r = world.at(vec2(min(col + 1, COLS - 1), row)).x
  h += ((l + r) / 2 - h) * min(1, 1.5 * dt)
  if (!onBox) h += (lay - h) * min(1, (0.015 + surf(x).x * 0.03) * dt)

  for (const q of pointers) {
    const d = abs(x - q.at.x)
    const moved = length(vec2(q.at - q.was))
    if (q.gone <= 0 && d < 22 && moved > 0.5 && q.at.y > base - 10 && q.at.y < base + h + 6) {
      h = min(h, max(0, q.at.y - base) + (d * d) / 26)
    }
    if (q.down > 0.5 && q.age <= 0 && d < 14 && abs(q.at.y - base - h * 0.5) < h * 0.5 + 8) h -= 6 * (1 - d / 14)
  }

  for (let i = 0; i < TOWERS; i++) {
    const s = world.at(vec2(i, 2))
    const t = world.at(vec2(i, 3))
    const d = abs(x - s.x)
    // a bucket dragged through the sand fills from it
    if (t.x > 0 && t.z > 0.5 && d < t.x) {
      const under = s.y - t.x * TALL - base - h
      const speed = abs(s.z) + abs(s.w)
      if (under < 3 && under > -t.x && speed > 10) h -= min(h, speed * dt * (1 - d / t.x))
    }
    // a crumbled tower lands as a heap
    const b = world.at(vec2(i, 4))
    if (b.w > 0 && b.z <= 0 && abs(b.y - base - h) < b.w * 2 + 12) {
      h += b.w * 0.8 * max(0, 1 - (abs(x - b.x) / (b.w * 2.2)) ** 2)
    }
  }
  return clamp(h, 0, onBox ? 50 : 80)
}

// A pointer flung through the air raises the wind, which then drops.
function weather() {
  const was = world.at(vec2(G, 2))
  let target = vec2(30 + 20 * sin(time * 0.04), 0)
  let gust = 0
  for (const q of pointers) {
    const v = vec2((q.at - q.was) / max(dt, 0.008))
    if (q.gone <= 0 && length(v) > 220) {
      target = vec2(clamp(v.x * 0.55, -650, 650), 0)
      gust = 1
    }
  }
  const w = vec2(was.x, was.y)
  return vec4(vec2(w + (target - w) * (1 - exp(-(gust > 0 ? 3 : 0.4) * dt))), 0, 0)
}

function dig() {
  const was = world.at(vec2(G, 4))
  for (const q of pointers) {
    const g = groundAt(q.at.x, q.at.y)
    const moved = length(vec2(q.at - q.was))
    if (q.gone <= 0 && moved > 1 && g.y > 2 && q.at.y > g.x - 4 && q.at.y < g.x + g.y + 4) {
      return vec4(q.at, time, min(1, moved / 12))
    }
  }
  return was
}

// Is (x, y) on the open sea: above the beach, below the horizon, off the box?
function onSea(x: number, y: number) {
  const c = box()
  const inBox = hasBox() && x > c.x && x < c.z && y > c.y && y < c.w + depthAt(x, 1)
  return !inBox && y > depthAt(x, 0) + 2 && y < horizon()
}

// One splash a press on the sea; the droplets fly for under a second.
function splash() {
  const was = world.at(vec2(G + 1, 4))
  for (const q of pointers) {
    if (q.down > 0.5 && q.age <= 0 && q.gone <= 0 && onSea(q.at.x, q.at.y)) return vec4(q.at, 0, 6)
  }
  if (was.w <= 0 || was.z > 0.9) return vec4(0)
  return vec4(was.x, was.y, was.z + dt, was.w)
}

function scoop(x: number, y: number) {
  const g = groundAt(x, y)
  if (g.y < 4 || y < g.x - 8 || y > g.x + g.y + 8) return 0
  return clamp(6 + g.y * 0.15, 7, 11)
}

// Does a press at (x, y) land on tower i, the highest one there?
function picked(i: number, x: number, y: number) {
  const s = world.at(vec2(i, 2))
  const r = world.at(vec2(i, 3)).x
  if (r <= 0 || abs(x - s.x) > r + 6 || abs(y - s.y) > r * TALL + 6) return false
  for (let j = 0; j < TOWERS; j++) {
    const o = world.at(vec2(j, 2))
    const rj = world.at(vec2(j, 3)).x
    if (j !== i && rj > 0 && abs(x - o.x) <= rj + 6 && abs(y - o.y) <= rj * TALL + 6 && (o.y > s.y || (o.y === s.y && j > i))) return false
  }
  return true
}

function hitsTower(x: number, y: number) {
  for (let j = 0; j < TOWERS; j++) {
    const o = world.at(vec2(j, 2))
    const rj = world.at(vec2(j, 3)).x
    if (rj > 0 && abs(x - o.x) <= rj + 6 && abs(y - o.y) <= rj * TALL + 6) return true
  }
  return false
}

function depthOf(i: number) {
  let n = 0
  let k = i
  for (let s = 0; s < 4; s++) {
    const on = world.at(vec2(k, 3)).y
    if (on > 0.5) {
      n += 1
      k = on - 1
    }
  }
  return n
}

function carries(i: number) {
  for (let j = 0; j < TOWERS; j++) {
    const t = world.at(vec2(j, 3))
    if (t.x > 0 && abs(t.y - (i + 1)) < 0.5) return true
  }
  return false
}

function tower(i: number) {
  const s = world.at(vec2(i, 2))
  const t = world.at(vec2(i, 3))
  const r = t.x
  if (r <= 0) {
    for (let j = 0; j < TOWERS; j++) if (j < i && world.at(vec2(j, 3)).x <= 0) return vec4(0)
    for (const q of pointers) {
      if (q.down > 0.5 && q.age <= 0 && q.gone <= 0 && scoop(q.at.x, q.at.y) > 0 && !hitsTower(q.at.x, q.at.y)) return vec4(q.at, 0, 0)
    }
    return vec4(0)
  }
  let x = s.x
  let y = s.y
  let vx = s.z
  let vy = s.w

  if (t.z > 0.5) {
    for (const q of pointers) {
      if (q.down > 0.5 && q.gone <= 0) {
        vx = clamp((q.at.x - x) / max(dt, 0.008), -1200, 1200)
        vy = clamp((q.at.y - y) / max(dt, 0.008), -1200, 1200)
        x = q.at.x
        y = q.at.y
      }
    }
    return vec4(x, y, vx, vy)
  }
  if (t.y > 0.5) {
    const u = world.at(vec2(t.y - 1, 2))
    const ru = world.at(vec2(t.y - 1, 3)).x
    if (ru > 0) return vec4(u.x, u.y + (ru + r) * TALL, u.z, u.w)
  }

  vy -= 1500 * dt
  // a pointer walking into a tower shoves it along
  for (const q of pointers) {
    const mv = (q.at.x - q.was.x) / max(dt, 0.008)
    if (q.down < 0.5 && q.gone <= 0 && abs(q.at.y - y) < r * TALL && abs(q.at.x - x) < r + 4 && mv * (x - q.at.x) > 0) {
      vx = clamp(mv * 0.8, -400, 400)
    }
  }
  x += vx * dt
  y += vy * dt

  const g = groundAt(x, s.y - r * TALL)
  const floorY = g.x + g.y
  if (y - r * TALL < floorY) {
    y = floorY + r * TALL
    vy = 0
    vx *= exp(-9 * dt) // sand drags
  }
  if (x < r) {
    x = r
    vx = 0
  }
  if (x > size.x - r) {
    x = size.x - r
    vx = 0
  }

  // side by side, towers shove each other apart
  for (let j = 0; j < TOWERS; j++) {
    const o = world.at(vec2(j, 2))
    const rj = world.at(vec2(j, 3)).x
    const dx = x - o.x
    if (j !== i && rj > 0 && abs(dx) < r + rj && abs(y - o.y) < (r + rj) * TALL * 0.9) {
      x += (dx >= 0 ? 1 : -1) * (r + rj - abs(dx)) * 0.5
      vx = mix(vx, o.z, 0.5)
    }
  }
  return vec4(x, y, vx, vy)
}

function rest(i: number, next: number) {
  const n = vec4(next)
  const s = world.at(vec2(i, 2))
  const t = world.at(vec2(i, 3))
  let r = t.x
  let on = t.y
  let held = t.z
  let top = t.w

  if (r <= 0) {
    for (let j = 0; j < TOWERS; j++) if (j < i && world.at(vec2(j, 3)).x <= 0) return vec4(0)
    for (const q of pointers) {
      if (q.down > 0.5 && q.age <= 0 && q.gone <= 0 && !hitsTower(q.at.x, q.at.y)) {
        const made = scoop(q.at.x, q.at.y)
        if (made > 0) return vec4(made, 0, 1, 0)
      }
    }
    return vec4(0)
  }

  let holding = false
  for (const q of pointers) {
    if (q.down > 0.5 && q.gone <= 0) {
      if (q.age <= 0 && picked(i, q.at.x, q.at.y)) held = 1
      if (held > 0.5) holding = true
    }
  }
  if (!holding) held = 0
  if (held > 0.5) on = 0

  // the bucket fills as it is dragged through the sand
  const g = groundAt(n.x, n.y - r * TALL)
  if (held > 0.5 && n.y - r * TALL < g.x + g.y + 3 && g.y > 2) r = min(MAX_R + 1, r + length(vec2(n.z, n.w)) * dt * 0.06)

  if (held < 0.5 && on < 0.5) {
    if (s.w < -BURST_SPEED && n.w === 0) return vec4(-r, 0, 0, 0)
    for (let j = 0; j < TOWERS; j++) {
      const o = world.at(vec2(j, 2))
      const tj = world.at(vec2(j, 3))
      if (j !== i && tj.x > 0 && abs(n.x - o.x) < r + tj.x && abs(n.y - o.y) < (r + tj.x) * TALL) {
        if (length(vec2(s.z - o.z, s.w - o.w)) > BURST_SPEED) return vec4(-r, 0, 0, 0)
        // turned out on top of another tower: it stacks
        if (abs(n.x - o.x) < tj.x && s.y - r * TALL >= o.y + tj.x * TALL - 6 && tj.z < 0.5 && !carries(j)) {
          if (r > tj.x * 1.2 || depthOf(j) >= 2.5) return vec4(-r, 0, 0, 0)
          on = j + 1
        }
      }
    }
  }
  if (on > 0.5 && world.at(vec2(on - 1, 3)).x <= 0) on = 0
  if (r >= MAX_R && on < 0.5 && held < 0.5) return vec4(-r, 0, 0, 0)

  // the surf wears away a tower standing on the beach
  if (held < 0.5 && on < 0.5 && g.x < 0.5 && surf(n.x).x > 3) {
    r -= 2.5 * dt
    if (r < 4) return vec4(-r, 0, 0, 0)
  }

  let base = i
  for (let k = 0; k < 4; k++) {
    const b = world.at(vec2(base, 3)).y
    if (b > 0.5) base = b - 1
  }
  const isTop = on > 0.5 && held < 0.5 && !carries(i) && (top > 0 || world.at(vec2(base, 3)).x >= CASTLE_R)
  top = isTop ? min(2.2, top + dt) : 0
  return vec4(r, on, held, top)
}

function puff(i: number) {
  const t = world.at(vec2(i, 3))
  const was = world.at(vec2(i, 4))
  if (t.x < 0) {
    const s = world.at(vec2(i, 2))
    return vec4(s.x, s.y - abs(t.x) * TALL * 0.5, 0, abs(t.x))
  }
  if (was.w <= 0 || was.z > 0.9) return vec4(0)
  return vec4(was.x, was.y, was.z + dt, was.w)
}

// Ripples on the sea: height and speed, a quarter as sharp as the picture.
const ripples: Buffer = buffer({ scale: 0.25, float: 16, filter: 'linear' }, p => {
  if (first || fresh || !onSea(p.point.x, p.point.y)) return vec4(0)
  const c = ripples.at(p.cell)
  const around = (ripples.at(vec2(p.cell.x - 1, p.cell.y)).x + ripples.at(vec2(p.cell.x + 1, p.cell.y)).x +
    ripples.at(vec2(p.cell.x, p.cell.y - 1)).x + ripples.at(vec2(p.cell.x, p.cell.y + 1)).x) / 4
  let v = (c.y + (around - c.x) * 1.4) * 0.9
  for (const q of pointers) {
    const d = length(vec2(p.point - q.at))
    const moved = min(length(vec2(q.at - q.was)), 30)
    if (q.gone <= 0 && d < 14) v += (moved * 0.012 + (q.down > 0.5 && q.age <= 0 ? 0.5 : 0)) * (1 - d / 14)
  }
  return vec4(clamp(c.x + v, -1, 1), v, 0, 0)
})

// The page colour, read from the still scene's sky (always sky at its middle).
const sky = () => vec3(scene.sample(vec2(0.5, 0.5)).rgb)
const lightness = () => smoothstep(0.35, 0.65, dot(sky(), vec3(0.299, 0.587, 0.114)))
const SAND_L = vec3(0.918, 0.851, 0.71)
const SAND_D = vec3(0.541, 0.459, 0.325)
const sandCol = (light: number) => vec3(mix(SAND_D, SAND_L, light))
const shadeCol = (light: number) => vec3(mix(vec3(0.38, 0.32, 0.22), vec3(0.78, 0.67, 0.48), light))

// Sky, sea and sand, drawn whole over the still scene so the two always agree.
const beach = picture(p => {
  const light = lightness()
  const x = p.point.x
  const y = p.point.y
  const c = box()
  const grain = (hash(floor(x * 1.7) * 13.1 + floor(y * 1.7)) - 0.5) * 0.04

  // the dune on the box
  if (hasBox() && x > c.x && x < c.z && y > c.w - 2) {
    const top = c.w + depthAt(x, 1)
    if (y < top + 1) {
      const a = smoothstep(-0.8, 0.8, top - y)
      const col = vec3(mix(sandCol(light), shadeCol(light), clamp((top - y) / 26, 0, 1) * 0.6) + grain)
      if (y > c.w) return vec4(mix(skyOrSea(x, y, light), col, a), 1)
    }
  }

  const ground = depthAt(x, 0)
  if (y < ground + 1) {
    const sw = surf(x)
    const wet = smoothstep(ground - sw.y - 2, ground - sw.y + 2, y) * clamp(sw.y / 6, 0, 1)
    let col = vec3(mix(sandCol(light), shadeCol(light), clamp((ground - y) / 40, 0, 1) * 0.5) + grain)
    col = vec3(mix(col, shadeCol(light) * 0.85, wet * 0.55))
    return vec4(mix(skyOrSea(x, y, light), col, smoothstep(-0.8, 0.8, ground - y)), 1)
  }
  return vec4(skyOrSea(x, y, light), 1)
})

function skyOrSea(x: number, y: number, light: number) {
  const h = horizon()
  const page = sky()
  if (y > h + 1) return page
  const deep = vec3(mix(vec3(0.141, 0.278, 0.329), vec3(0.62, 0.8, 0.85), light))
  const far = vec3(mix(vec3(0.18, 0.31, 0.36), vec3(0.78, 0.89, 0.92), light))
  const t = clamp(y / h, 0, 1)
  let col = vec3(mix(deep, far, t))
  // slow swells
  const swell = sin(y * 0.16 - time * 0.7 + sin(x * 0.008 + time * 0.25) * 2.2) * (1 - t) * 0.025
  // ripples, lit from above
  const uv = vec2(x / size.x, y / size.y)
  const e = 1 / max(size.x, 1) * 4
  const slope = ripples.sample(vec2(uv.x, uv.y + e)).x - ripples.sample(vec2(uv.x, uv.y - e)).x
  // a few glints that come and go slowly
  const cell = vec2(floor(x / 9), floor(y / 5))
  const g = hash(cell.x * 7.3 + cell.y * 31.7)
  const glint = step(0.996, g) * smoothstep(0.6, 1, sin(time * (0.7 + g) + g * 40)) * (1 - t * 0.5) * 0.25
  col = vec3(col + swell + slope * 0.09 + glint)
  // haze at the horizon
  return vec3(mix(col, page, smoothstep(h - 26, h + 1, y) * 0.85))
}

// Towers: x, y, half-width; flags for a castle top, a door, windows.
const QUAD = (v: number) => vec2(v === 1 || v === 3 || v === 4 ? 1 : -1, v === 2 || v === 4 || v === 5 ? 1 : -1)

const towers = shapes(
  { count: 6, instances: TOWERS, cover: 1 },
  (v, i) => {
    const s = world.at(vec2(i, 2))
    const t = world.at(vec2(i, 3))
    const r = t.x
    if (r <= 0) return { hide: true }
    const q = QUAD(v)
    const lo = s.y - r * TALL - 1
    const hi = s.y + r * TALL + (t.w > 0 ? r * 2.4 + 8 : r * 0.4)
    const isTop = t.w > CASTLE_DELAY ? 1 : 0
    const door = carries(i) && t.y < 0.5 ? 1 : 0
    const windows = carries(i) && t.y > 0.5 ? 1 : 0
    return {
      at: vec2((s.x + q.x * (r + 4)) / size.x, (q.y > 0 ? hi : lo) / size.y) * 2 - 1,
      a: vec4(s.x, s.y, r, t.w - CASTLE_DELAY),
      b: vec4(isTop, door, windows, i),
    }
  },
  spot => {
    const light = lightness()
    const p = vec2(spot.point)
    const cx = spot.a.x
    const cy = spot.a.y
    const r = spot.a.z
    const age = spot.a.w
    const hh = r * TALL
    const u = (p.y - cy + hh) / (2 * hh) // 0 at the foot, 1 at the top
    const dx = p.x - cx
    const edge = (hash(floor(p.y * 0.8) + spot.b.w * 17) - 0.5) * 0.8 // crumbly sides
    const halfW = r * (1 - 0.14 * clamp(u, 0, 1)) + edge
    const rise = smoothstep(0, 0.35, age) // battlements and flag pop up
    let col = vec3(mix(sandCol(light), shadeCol(light), clamp(dx / r * 0.5 + 0.5, 0, 1) * 0.55))

    // the body: a turned-out bucket, ridged
    if (u >= 0 && u <= 1 && abs(dx) < halfW) {
      const ridge = smoothstep(0.03, 0, abs(fract(u * 3) - 0.02)) * 0.12
      col = vec3(col - ridge)
      if (spot.b.y > 0.5 && abs(dx) < r * 0.28 && u < 0.55 && length(vec2(dx / (r * 0.28), max(0, (u - 0.38) / 0.17))) < 1) {
        col = vec3(col * 0.35) // an arched door
      }
      if (spot.b.z > 0.5 && abs(abs(dx) - r * 0.42) < r * 0.1 && abs(u - 0.55) < 0.14) col = vec3(col * 0.4) // two windows
      if (spot.b.x > 0.5 && abs(dx) < r * 0.09 && abs(u - 0.45) < 0.16) col = vec3(col * 0.4) // a slit window
      return vec4(col, 1)
    }

    // battlements on a castle top
    const merlonH = r * 0.38 * rise
    if (spot.b.x > 0.5 && u > 1 && p.y < cy + hh + merlonH && abs(dx) < r * 0.86) {
      const slot = fract((dx / (r * 0.86) + 1) * 2.5)
      if (slot < 0.55) return vec4(col, 1)
    }

    // a flag that flies with the wind
    if (spot.b.x > 0.5) {
      const poleTop = cy + hh + merlonH + r * 1.6 * rise + 6
      if (abs(dx) < 0.8 && p.y > cy + hh && p.y < poleTop) return vec4(vec3(mix(vec3(0.3, 0.25, 0.18), vec3(0.42, 0.36, 0.27), light)), 1)
      const wind = world.at(vec2(G, 2)).x
      const dir = wind >= 0 ? 1 : -1
      const along = dx * dir
      const len = (6 + r * 0.55) * rise
      const flap = sin(time * (5 + min(abs(wind), 600) / 80) - along * 0.5) * 1.2 * (along / max(len, 1))
      const half = 3.2 * (1 - along / max(len, 1))
      if (along > 0.5 && along < len && abs(p.y - (poleTop - 3.5) - flap) < half) return vec4(0.851, 0.467, 0.341, 1)
    }
    return vec4(0)
  },
)

// The surf: a sheet of water and a line of foam running down over the sand,
// in front of anything standing on the beach.
const surfLine = shapes(
  { count: 6, instances: 1, cover: 1 },
  v => {
    const q = QUAD(v)
    return { at: vec2(q.x, (q.y > 0 ? 110 : 0) / size.y * 2 - 1) }
  },
  spot => {
    const light = lightness()
    const x = spot.point.x
    const y = spot.point.y
    const c = box()
    if (hasBox() && x > c.x && x < c.z && y > c.y) return vec4(0)
    const ground = depthAt(x, 0)
    const run = surf(x).x
    if (run < 0.3 || y > ground + 1 || y < ground - run - 2) return vec4(0)
    const water = vec3(mix(vec3(0.2, 0.36, 0.42), vec3(0.72, 0.87, 0.92), light))
    const foam = vec3(mix(vec3(0.82, 0.88, 0.9), vec3(1), light))
    const lip = smoothstep(2.5, 0, abs(y - (ground - run))) // the foam at the leading edge
    const sheet = smoothstep(ground - run - 0.5, ground - run + 1.5, y) * 0.45
    const a = max(lip * 0.9, sheet)
    const col = vec3(mix(water, foam, lip))
    return vec4(col * a, a)
  },
)

// Grains thrown up by digging and by crumbling towers; droplets from a splash.
const grains = shapes(
  { count: 1, instances: (TOWERS + 2) * GRAINS, cover: 1, draw: 'points' },
  (_, i) => {
    const slot = floor(i / GRAINS)
    const e = world.at(vec2(slot, 4))
    const turn = hash(i) * 3.1416
    let age = e.z
    let force = 60 + hash(i + 7) * e.w * 8
    if (slot === G) {
      const beat = 0.55
      age = fract((time + hash(i + 11) * beat) / beat) * beat
      if (time - e.z > age || e.w <= 0) return { hide: true }
      force = 40 + hash(i + 7) * 110 * e.w
    } else if (e.w <= 0 || age > 0.9) return { hide: true }
    const x = e.x + cos(turn) * force * age * 0.6
    const y = e.y + (abs(sin(turn)) * force + 40) * age - 420 * age * age
    return {
      at: vec2(x / size.x, y / size.y) * 2 - 1,
      size: 1.5 + hash(i + 9) * 2.5,
      a: vec4(1 - age / 0.9, slot === G + 1 ? 1 : 0, 0, 0),
    }
  },
  spot => {
    const light = lightness()
    const a = smoothstep(0.5, 0.2, length(vec2(spot.coord - 0.5))) * spot.a.x
    const drop = vec3(mix(vec3(0.75, 0.85, 0.9), vec3(1), light))
    const col = vec3(mix(sandCol(light), drop, spot.a.y))
    return vec4(col * a, a)
  },
)

export default shader({ fps: 30, passes: [world, ripples, beach, towers, surfLine, grains] })
