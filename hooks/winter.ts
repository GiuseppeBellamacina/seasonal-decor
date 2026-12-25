// Winter: the claude.ai snow (see src/engine) redone for the Claude Code backdrop.
// Snow piles on the prompt box and on the floor; drag through it to dig, press
// on it to scoop a snowball, roll it to grow it, drop balls on each other to
// build a snowman. Fling the pointer through the air and the blizzard follows.
// The x top right closes it for the session. Everything is in points, y up.
import {
  abs, atan, buffer, clamp, composer, cos, dot, dt, exp, first, floor, fract, fresh, length, max, min, mix,
  picture, pointers, scene, shader, shapes, sin, size, smoothstep, time, values, vec2, vec3, vec4,
  type Buffer,
} from 'claude-code/shader'

const COLS = 256 // drift columns, across the floor and across the box
const BALLS = 10
const FLAKES = 600
const CRUMBS = 24 // per puff
const G = BALLS // the spare column of rows 2 and 4
const MAX_R = 32.5 // radius of the 5300 mass at which a ball topples
const HEAD_R = 10.5 // a stack's base needs this radius to make a snowman
const FACE_DELAY = 0.25
const BURST_SPEED = 470

// The plugin's settings, 1 on and 0 off: dig, snowballs and snowmen; the pointer's
// wind; snow piling up on the box and the floor.
const opts = values({ play: [0, 1], wind: [0, 1], pile: [0, 1] })

// The close button, top right; register.tsx hears the click on the same spot.
const CLOSE = { x: 0.965, y: 0.08 } // of the width and height, from the top left, as in register.tsx

const hash = (n: number) => fract(sin(n * 127.1 + 311.7) * 43758.5453)

// The prompt box: left, bottom, right, top, y up. All zero when there is none.
// A bottom above its top means the app counted from the top: turn it over.
const flipped = () => composer.y > composer.w
const box = () =>
  vec4(
    composer.x * size.x,
    (flipped() ? 1 - composer.y : composer.y) * size.y,
    composer.z * size.x,
    (flipped() ? 1 - composer.w : composer.w) * size.y,
  )
const hasBox = () => composer.z > composer.x

/* world, one texel per value:
   row 0: snow depth on the floor, per column across the window
   row 1: snow depth on the prompt box, per column across the box
   row 2: ball x, y, vx, vy                 col G: wind x, wind y, last dig time
   row 3: ball radius, on (index + 1), held, seconds as a head
   row 4: puff x, y, age, size (a burst)    col G: dig x, y, speed */
const world: Buffer = buffer({ size: [COLS, 5], float: 32, filter: 'nearest' }, p => {
  const col = p.cell.x
  const row = p.cell.y
  if (first) return vec4(0)
  if (row < 1.5) return vec4(drift(col, row), 0, 0, 0)
  if (col === G) return row < 2.5 ? weather() : row > 3.5 ? dig() : vec4(0)
  if (col > G) return vec4(0)
  if (row > 3.5) return puff(col)
  const next = ball(col)
  return row < 2.5 ? vec4(next.x, next.y, next.z, next.w) : rest(col, next)
})

// The surface of a drift row (0 floor, 1 box) at x, from its base.
function depthAt(x: number, row: number) {
  const c = box()
  const u = row < 0.5 ? x / size.x : (x - c.x) / max(1, c.z - c.x)
  if (row > 0.5 && (!hasBox() || u < 0 || u > 1)) return 0
  const f = clamp(u * COLS - 0.5, 0, COLS - 1)
  const lo = world.at(vec2(f, row)).x
  const hi = world.at(vec2(min(f + 1, COLS - 1), row)).x
  return mix(lo, hi, fract(f))
}

// What a ball or flake at x stands on: the box top while above it, else the floor.
function groundAt(x: number, y: number) {
  const c = box()
  if (hasBox() && x > c.x && x < c.z && y > c.w - 6) return vec2(c.w, depthAt(x, 1))
  return vec2(0, depthAt(x, 0))
}

function drift(col: number, row: number) {
  const onBox = row > 0.5
  const c = box()
  if (onBox && !hasBox()) return 0
  const w = onBox ? c.z - c.x : size.x
  const x = (onBox ? c.x : 0) + ((col + 0.5) / COLS) * w
  const base = onBox ? c.w : 0
  let h = world.at(vec2(col, row)).x

  // snowfall: the box fills in a minute or two, the floor more slowly
  const bumps = 0.75 + 0.25 * sin(x * 0.031 + 1.7) * sin(x * 0.0113 + 0.4)
  const edge = min(x - (onBox ? c.x : 0), (onBox ? c.z : size.x) - x)
  const most = opts.pile * (onBox ? 28 : 40) * bumps * smoothstep(onBox ? 2 : -30, onBox ? 26 : 60, edge)
  h += (most - h) * (onBox ? 0.012 : 0.004) * dt

  // slump toward the neighbours
  const l = world.at(vec2(max(col - 1, 0), row)).x
  const r = world.at(vec2(min(col + 1, COLS - 1), row)).x
  h += ((l + r) / 2 - h) * min(1, 6 * dt)

  // a pointer moving through the snow digs a trough
  for (const q of pointers) {
    const d = abs(x - q.at.x)
    const moved = length(vec2(q.at - q.was))
    if (opts.play > 0.5 && q.gone <= 0 && d < 24 && moved > 0.5 && q.at.y > base - 10 && q.at.y < base + h + 6) {
      h = min(h, max(0, q.at.y - base) + (d * d) / 30)
    }
    // a press on the snow scoops a ball out of it
    if (opts.play > 0.5 && q.down > 0.5 && q.age <= 0 && d < 14 && abs(q.at.y - base - h * 0.5) < h * 0.5 + 8) h -= 7 * (1 - d / 14)
  }

  for (let i = 0; i < BALLS; i++) {
    const s = world.at(vec2(i, 2))
    const t = world.at(vec2(i, 3))
    const d = abs(x - s.x)
    // a ball rolling or dragged through the snow takes it up
    if (t.x > 0 && d < t.x && t.y < 0.5) {
      const under = s.y - t.x - base - h
      const speed = t.z > 0.5 ? abs(s.z) + abs(s.w) : abs(s.z)
      if (under < 3 && under > -t.x && speed > 10) h -= min(h, speed * 0.035 * dt * (1 - d / t.x) * 30)
    }
    // a burst or toppled ball lands as a heap
    const b = world.at(vec2(i, 4))
    if (b.w > 0 && b.z <= 0 && abs(b.y - base - h) < b.w * 2 + 12) {
      h += b.w * 0.9 * max(0, 1 - (abs(x - b.x) / (b.w * 2.4)) ** 2)
    }
  }
  return clamp(h, 0, onBox ? 60 : 90)
}

// The blizzard: a gust follows a pointer flung through the air, then calms.
function weather() {
  const was = world.at(vec2(G, 2))
  let target = vec2(-14 + 10 * sin(time * 0.05), 0)
  let gust = 0
  for (const q of pointers) {
    const v = vec2((q.at - q.was) / max(dt, 0.008))
    if (opts.wind > 0.5 && q.gone <= 0 && length(v) > 220) {
      target = vec2(clamp(v.x * 0.55, -650, 650), clamp(v.y * 0.25, -200, 200))
      gust = 1
    }
  }
  const w = vec2(was.x, was.y)
  const next = vec2(w + (target - w) * (1 - exp(-(gust > 0 ? 3 : 0.6) * dt)))
  return vec4(next, was.z, 0)
}

// Where the pointer last dug, for the crumbs it throws up.
function dig() {
  const was = world.at(vec2(G, 4))
  for (const q of pointers) {
    const g = groundAt(q.at.x, q.at.y)
    const moved = length(vec2(q.at - q.was))
    if (opts.play > 0.5 && q.gone <= 0 && moved > 1 && g.y > 2 && q.at.y > g.x - 4 && q.at.y < g.x + g.y + 4) {
      return vec4(q.at, time, min(1, moved / 12))
    }
  }
  return was
}

// The radius under pointer press q's spot if it lands on snow: what a scoop makes.
function scoop(x: number, y: number) {
  const g = groundAt(x, y)
  if (opts.play < 0.5 || g.y < 4 || y < g.x - 8 || y > g.x + g.y + 8) return 0
  return clamp(4 + g.y * 0.22, 5, 10)
}

// Is ball i the one a fresh press at (x, y) picks: the highest under it?
function picked(i: number, x: number, y: number) {
  const s = world.at(vec2(i, 2))
  const r = world.at(vec2(i, 3)).x
  if (r <= 0 || length(vec2(x - s.x, y - s.y)) > r + 6) return false
  for (let j = 0; j < BALLS; j++) {
    const o = world.at(vec2(j, 2))
    const rj = world.at(vec2(j, 3)).x
    if (j !== i && rj > 0 && length(vec2(x - o.x, y - o.y)) <= rj + 6 && (o.y > s.y || (o.y === s.y && j > i))) return false
  }
  return true
}

function hitsBall(x: number, y: number) {
  for (let j = 0; j < BALLS; j++) {
    const o = world.at(vec2(j, 2))
    const rj = world.at(vec2(j, 3)).x
    if (rj > 0 && length(vec2(x - o.x, y - o.y)) <= rj + 6) return true
  }
  return false
}

// How many balls stand under ball i, following `on`.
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
  for (let j = 0; j < BALLS; j++) {
    const t = world.at(vec2(j, 3))
    if (t.x > 0 && abs(t.y - (i + 1)) < 0.5) return true
  }
  return false
}

// Ball i's next x, y, vx, vy. Its radius and links follow in rest().
function ball(i: number) {
  const s = world.at(vec2(i, 2))
  const t = world.at(vec2(i, 3))
  const r = t.x
  if (r <= 0) {
    // the lowest free slot becomes a ball scooped by a fresh press on the snow
    for (let j = 0; j < BALLS; j++) if (j < i && world.at(vec2(j, 3)).x <= 0) return vec4(0)
    for (const q of pointers) {
      if (q.down > 0.5 && q.age <= 0 && q.gone <= 0 && scoop(q.at.x, q.at.y) > 0 && !hitsBall(q.at.x, q.at.y)) return vec4(q.at, 0, 0)
    }
    return vec4(0)
  }
  let x = s.x
  let y = s.y
  let vx = s.z
  let vy = s.w

  if (t.z > 0.5) {
    // held: follow the pointer that holds it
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
    // riding the ball under it, a little sunk in
    const u = world.at(vec2(t.y - 1, 2))
    const ru = world.at(vec2(t.y - 1, 3)).x
    if (ru > 0) return vec4(u.x, u.y + ru + r * 0.78, u.z, u.w)
  }

  vy -= 1500 * dt
  // a resting pointer pushes a ball it walks into
  for (const q of pointers) {
    const mv = (q.at.x - q.was.x) / max(dt, 0.008)
    if (q.down < 0.5 && q.gone <= 0 && abs(q.at.y - y) < r && abs(q.at.x - x) < r + 4 && mv * (x - q.at.x) > 0) {
      vx = clamp(mv * 1.1, -600, 600)
    }
  }
  x += vx * dt
  y += vy * dt

  const g = groundAt(x, s.y - r)
  const floor = g.x + g.y
  if (y - r < floor) {
    y = floor + r
    vy = 0
    vx *= exp(-2.2 * dt)
  }
  if (x < r) {
    x = r
    vx = abs(vx) * 0.4
  }
  if (x > size.x - r) {
    x = size.x - r
    vx = -abs(vx) * 0.4
  }

  // side by side, balls shove each other apart
  for (let j = 0; j < BALLS; j++) {
    const o = world.at(vec2(j, 2))
    const rj = world.at(vec2(j, 3)).x
    const d = length(vec2(x - o.x, y - o.y))
    if (j !== i && rj > 0 && d < r + rj && y < o.y + rj * 0.5) {
      const n = vec2(vec2(x - o.x, y - o.y) / max(d, 0.01))
      x += n.x * (r + rj - d) * 0.5
      y += max(0, n.y * (r + rj - d) * 0.5)
      vx = mix(vx, o.z, 0.5)
    }
  }
  return vec4(x, y, vx, vy)
}

// Ball i's radius, link, held flag and head time, given where it moved.
function rest(i: number, next: number) {
  const n = vec4(next)
  const s = world.at(vec2(i, 2))
  const t = world.at(vec2(i, 3))
  let r = t.x
  let on = t.y
  let held = t.z
  let head = t.w

  if (r <= 0) {
    for (let j = 0; j < BALLS; j++) if (j < i && world.at(vec2(j, 3)).x <= 0) return vec4(0)
    for (const q of pointers) {
      if (q.down > 0.5 && q.age <= 0 && q.gone <= 0 && !hitsBall(q.at.x, q.at.y)) {
        const made = scoop(q.at.x, q.at.y)
        if (made > 0) return vec4(made, 0, 1, 0)
      }
    }
    return vec4(0)
  }

  // grab and let go
  let holding = false
  for (const q of pointers) {
    if (q.down > 0.5 && q.gone <= 0) {
      if (q.age <= 0 && picked(i, q.at.x, q.at.y)) held = 1
      if (held > 0.5) holding = true
    }
  }
  if (!holding) held = 0
  if (held > 0.5) on = 0

  // a held ball dragged along the snow, or one rolling on it, grows
  const g = groundAt(n.x, n.y - r)
  const touching = n.y - r < g.x + g.y + 3 && g.y > 2
  if (touching && on < 0.5) r = min(MAX_R + 1, r + (held > 0.5 ? length(vec2(n.z, n.w)) : abs(n.z)) * dt * 0.018)

  // a loose ball that hits hard bursts; one dropped gently onto another stacks
  if (held < 0.5 && on < 0.5) {
    if (s.w < -BURST_SPEED && n.w === 0) return vec4(-r, 0, 0, 0)
    for (let j = 0; j < BALLS; j++) {
      const o = world.at(vec2(j, 2))
      const tj = world.at(vec2(j, 3))
      const d = length(vec2(n.x - o.x, n.y - o.y))
      if (j !== i && tj.x > 0 && d < r + tj.x) {
        if (length(vec2(s.z - o.z, s.w - o.w)) > BURST_SPEED) return vec4(-r, 0, 0, 0)
        if (n.y > o.y + tj.x * 0.5 && tj.z < 0.5 && !carries(j)) {
          if (r > tj.x * 1.2 || depthOf(j) >= 2.5) return vec4(-r, 0, 0, 0) // too heavy, or too tall
          on = j + 1
        }
      }
    }
  }
  if (on > 0.5 && world.at(vec2(on - 1, 3)).x <= 0) on = 0

  // a ball that grows too big topples into a heap
  if (r >= MAX_R && on < 0.5 && held < 0.5) return vec4(-r, 0, 0, 0)

  // the top of a stack whose base is big enough becomes a head
  let base = i
  for (let k = 0; k < 4; k++) {
    const b = world.at(vec2(base, 3)).y
    if (b > 0.5) base = b - 1
  }
  const isHead = on > 0.5 && held < 0.5 && !carries(i) && (head > 0 || world.at(vec2(base, 3)).x >= HEAD_R)
  head = isHead ? min(2.2, head + dt) : 0
  // and fills out to about half the mass of the ball under it
  if (isHead) r += max(0, world.at(vec2(on - 1, 3)).x * 0.67 - r) * min(1, 7 * dt)
  return vec4(r, on, held, head)
}

// A puff where ball i burst: it starts when the radius turns negative.
function puff(i: number) {
  const t = world.at(vec2(i, 3))
  const was = world.at(vec2(i, 4))
  if (t.x < 0) {
    const s = world.at(vec2(i, 2))
    return vec4(s.x, s.y - abs(t.x) * 0.5, 0, abs(t.x))
  }
  if (was.w <= 0 || was.z > 0.9) return vec4(0)
  return vec4(was.x, was.y, was.z + dt, was.w)
}

// Flakes: x, y, vx, vy. They settle on the snow and start again at the top.
const flakes: Buffer = buffer({ size: [FLAKES, 1], float: 32, filter: 'nearest' }, p => {
  const i = p.cell.x
  const near = hash(i + 3)
  const fall = 26 + near * 40
  const was = flakes.at(p.cell)
  if (first || fresh) return vec4(hash(i) * size.x, hash(i + 1) * size.y, 0, -fall)
  const wind = world.at(vec2(G, 2))
  const sway = sin(time * (0.5 + hash(i + 5)) + i) * (5 + near * 12)
  let v = vec2(was.z, was.w)
  v = vec2(v + (vec2(wind.x * (0.45 + 0.55 * near) + sway, -fall + wind.y * 0.4 * near) - v) * (1 - exp(-1.6 * dt)))
  // and swirl round a pointer swept past them
  for (const q of pointers) {
    const d = length(vec2(vec2(was.x, was.y) - q.at))
    if (opts.wind > 0.5 && q.gone <= 0 && d < 90) v = vec2(v + (q.at - q.was) * (1 - d / 90) * 1.8)
  }
  let x = was.x + v.x * dt
  let y = was.y + v.y * dt
  const g = groundAt(x, was.y)
  const seed = hash(i + fract(time * 0.618) * 977)
  if (y < g.x + g.y - 1 || y < -10) return vec4(seed * size.x, size.y + 8 + hash(seed) * 30, 0, -fall)
  if (x < -20) x += size.x + 40
  if (x > size.x + 20) x -= size.x + 40
  return vec4(x, y, v)
})

// Light or dark under this spot: the backdrop is light-dark(), so read it.
// The still scene's middle is bare sky (no flake there), so it is read alone: the
// shader covers the rest of the still, its flakes and drift, with that sky.
const SKY = vec2(0.5, 0.5)
const sky = () => vec3(scene.sample(SKY).rgb)
const lightAt = (_uv: number) => smoothstep(0.35, 0.65, dot(sky(), vec3(0.299, 0.587, 0.114)))

// The sky, and the snow banks on the floor and on the box: white, shaded toward the bottom.
const banks = picture(p => {
  const c = box()
  const x = p.point.x
  const y = p.point.y
  // the close button: a soft disc with an x
  const k = vec2(x - CLOSE.x * size.x, y - (1 - CLOSE.y) * size.y)
  if (length(k) < 12) {
    const ink = mix(0.92, 0.25, lightAt(p.uv))
    const disc = smoothstep(12, 11, length(k)) * 0.35
    const cross = smoothstep(1.4, 0.6, min(abs(k.x - k.y), abs(k.x + k.y)) * 0.7071) * smoothstep(6, 5, max(abs(k.x), abs(k.y)))
    const a = max(disc, cross * 0.9)
    return vec4(mix(sky(), vec3(ink), a), 1)
  }
  const g = hasBox() && x > c.x && x < c.z && y > c.w - 2 ? vec2(c.w, depthAt(x, 1)) : vec2(0, depthAt(x, 0))
  const top = g.x + g.y
  if (g.y < 0.3 || y > top + 1.5) return vec4(sky(), 1)
  const light = lightAt(p.uv)
  const a = smoothstep(-0.8, 0.8, top - y)
  const deep = clamp((top - y) / 30, 0, 1)
  const body = vec3(mix(vec3(0.914, 0.914, 0.91), vec3(1), light))
  const ink = vec3(mix(vec3(0.545, 0.549, 0.557), vec3(0.667, 0.788, 0.941), light))
  const rim = light * 0.35 * smoothstep(1.6, 0, abs(top - y - 0.6))
  const col = vec3(mix(body, ink, deep * mix(0.22, 0.4, light) + rim))
  return vec4(mix(sky(), col, a), 1)
})

const fallingFlakes = shapes(
  { count: 1, instances: FLAKES, cover: 1, draw: 'points' },
  (_, i) => {
    const f = flakes.at(vec2(i, 0))
    const near = hash(i + 3)
    return { at: vec2(f.x / size.x, f.y / size.y) * 2 - 1, size: 2 + near * 3.5, a: vec4(near) }
  },
  spot => {
    const light = lightAt(spot.uv)
    const near = spot.a.x
    const a = smoothstep(0.5, 0.2, length(vec2(spot.coord - 0.5))) * mix(mix(0.4, 0.67, near), 1, light)
    const col = vec3(mix(vec3(1), vec3(0.667, 0.773, 0.902), light))
    return vec4(col * a, a)
  },
)

// Ball i as drawn: x, y, radius, and whether it carries a head (for arms).
const QUAD = (v: number) => vec2(v === 1 || v === 3 || v === 4 ? 1 : -1, v === 2 || v === 4 || v === 5 ? 1 : -1)

const bodies = shapes(
  { count: 6, instances: BALLS, cover: 1 },
  (v, i) => {
    const s = world.at(vec2(i, 2))
    const r = world.at(vec2(i, 3)).x
    if (r <= 0) return { hide: true }
    const q = vec2(QUAD(v) * 1.1)
    return { at: vec2((s.x + q.x * r) / size.x, (s.y + q.y * r) / size.y) * 2 - 1, a: vec4(q, r, i) }
  },
  spot => {
    const q = vec2(spot.a.x, spot.a.y)
    const r = spot.a.z
    const lump = 1 + 0.025 * sin(atan(q.y, q.x) * 5 + spot.a.w * 2.1)
    const d = length(q)
    const a = smoothstep(lump + 1 / r, lump - 1 / r, d)
    const light = lightAt(spot.uv)
    const body = vec3(mix(vec3(0.914, 0.914, 0.91), vec3(1), light))
    const ink = vec3(mix(vec3(0.545, 0.549, 0.557), vec3(0.667, 0.788, 0.941), light))
    const shade = clamp(length(vec2(q - vec2(-0.35, 0.45))) * 0.5, 0, 1) * mix(0.3, 0.55, light)
    const rim = light * 0.4 * smoothstep(lump - 2.5 / r, lump, d)
    const col = vec3(mix(body, ink, shade + rim))
    return vec4(col * a, a)
  },
)

// Faces on heads, scarves on the heads of three, stick arms on the ball under a head.
const faces = shapes(
  { count: 6, instances: BALLS, cover: 1 },
  (v, i) => {
    const s = world.at(vec2(i, 2))
    const t = world.at(vec2(i, 3))
    if (t.x <= 0 || t.w <= FACE_DELAY || t.y < 0.5) return { hide: true }
    const u = world.at(vec2(t.y - 1, 2))
    const tu = world.at(vec2(t.y - 1, 3))
    // the quad spans the head and the ball under it, arms included
    const ru = tu.x
    const reach = ru + 6 + ru * 0.5
    const lo = u.y - ru
    const hi = s.y + t.x
    const q = QUAD(v)
    const x = s.x + q.x * max(reach, t.x * 1.2)
    const y = q.y > 0 ? hi + 2 : lo
    const scarf = tu.y > 0.5 ? 1 : 0
    return { at: vec2(x / size.x, y / size.y) * 2 - 1, a: vec4(s.x, s.y, t.x, t.w - FACE_DELAY), b: vec4(u.x, u.y, ru, scarf) }
  },
  spot => {
    const p = vec2(spot.point)
    const hx = spot.a.x
    const hy = spot.a.y
    const r = spot.a.z
    const age = spot.a.w
    const pop = 1 - exp(-7 * age) * cos(14 * age)
    // the eyes follow the pointer
    let gx = 0.6
    let gy = 0
    for (const q of pointers) {
      if (q.gone <= 0) {
        gx = clamp((q.at.x - hx) / 60, -1, 1)
        gy = clamp((q.at.y - hy - r / 4) / 70, -1, 1)
      }
    }
    const ga = 0.6 + (gx - 0.6) * 0.79
    const gb = gy * 0.79
    const cx = hx + ga * r * 0.25
    const eye = min(r, 6 + r * 0.45) * pop
    const coal = vec3(0.239, 0.239, 0.227)

    // eyes
    const eyeY = hy + r * (0.34 + 0.11 * gb)
    const eyeR = eye * 0.125
    for (let k = 0; k < 2; k++) {
      const side = k * 2 - 1
      if (length(vec2(p - vec2(cx + side * r * 0.32, eyeY))) < eyeR) return vec4(coal, 1)
    }
    // carrot nose, pointing where it looks
    const noseY = hy + r * (0.12 * gb + 0.02)
    const dir = ga < 0 ? -1 : 1
    const len = eye * 0.86 * max(0.3, abs(ga))
    const along = (p.x - cx) * dir
    const half = eye * 0.07 * (1 - clamp(along / len, 0, 1))
    if (along > -eye * 0.08 && along < len && abs(p.y - noseY - along * (0.07 + 0.16 * gb) * 0.3) < half + 0.3) {
      return vec4(0.851, 0.467, 0.341, 1)
    }
    // scarf: a band at the neck, and a tail hanging down the side
    if (spot.b.w > 0.5) {
      const s = vec2((p.x - hx) / r, (p.y - hy) / r)
      const band = s.y < -0.6 && s.y > -1.15 && abs(s.x) < 0.9 - (s.y + 0.85) * (s.y + 0.85) * 0.6
      const tail = s.x > 0.18 + (s.y + 0.9) * 0.15 && s.x < 0.66 + (s.y + 0.9) * -0.2 && s.y < -0.9 && s.y > -2.15
      const show = smoothstep(0.3, 0.6, age + FACE_DELAY)
      if (tail) return vec4(vec3(0.776, 0.380, 0.275) * show, show)
      if (band) return vec4(vec3(0.851, 0.467, 0.341) * show, show)
    }
    // stick arms on the ball under the head, waving a little at first
    const ux = spot.b.x
    const uy = spot.b.y
    const ru = spot.b.z
    const armLen = (4.05 + ru * 0.37) * pop
    const swing = sin(min(1, age / 1.9) * 3.1416) * (0.3 + 0.27 * sin(age * 15))
    for (let k = 0; k < 2; k++) {
      const side = k * 2 - 1
      const ang = 0.52 + (side > 0 ? swing : 0)
      const from = vec2(ux + side * ru * 0.85, uy + ru * 0.24)
      const way = vec2(side * cos(ang), sin(ang))
      const rel = vec2(p - from)
      const f = clamp(dot(rel, way) / max(armLen, 0.01), 0, 1)
      const bent = vec2(rel - way * f * armLen)
      if (length(bent) < 0.9 && armLen > 0.5) return vec4(coal, 1)
      // a twig off each arm
      const tw = vec2(side * cos(ang + 0.28), sin(ang + 0.28))
      const tf = vec2(from + way * armLen * 0.65)
      const tr = vec2(p - tf)
      const tk = clamp(dot(tr, tw) / max(armLen * 0.25, 0.01), 0, 1)
      if (length(vec2(tr - tw * tk * armLen * 0.25)) < 0.8 && armLen > 0.5) return vec4(coal, 1)
    }
    return vec4(0)
  },
)

// Crumbs: thrown up from where the pointer digs, and from each burst.
const crumbs = shapes(
  { count: 1, instances: (BALLS + 1) * CRUMBS, cover: 1, draw: 'points' },
  (_, i) => {
    const slot = floor(i / CRUMBS)
    const e = world.at(vec2(slot, 4))
    const turn = hash(i) * 3.1416
    let age = e.z
    let force = 60 + hash(i + 7) * e.w * 8
    let at = vec2(e.x, e.y)
    if (slot === G) {
      // the dig: each crumb leaves on its own beat while the pointer digs
      const beat = 0.55
      age = fract((time + hash(i + 11) * beat) / beat) * beat
      if (time - e.z > age || e.w <= 0) return { hide: true }
      force = 40 + hash(i + 7) * 120 * e.w
    } else if (e.w <= 0 || age > 0.9) return { hide: true }
    const x = at.x + cos(turn) * force * age * 0.6
    const y = at.y + (abs(sin(turn)) * force + 40) * age - 420 * age * age
    return { at: vec2(x / size.x, y / size.y) * 2 - 1, size: 2 + hash(i + 9) * 3, a: vec4(1 - age / 0.9) }
  },
  spot => {
    const light = lightAt(spot.uv)
    const a = smoothstep(0.5, 0.2, length(vec2(spot.coord - 0.5))) * spot.a.x
    const col = vec3(mix(vec3(0.914, 0.914, 0.91), vec3(0.867, 0.918, 0.976), light))
    return vec4(col * a, a)
  },
)

export default shader({ fps: 30, passes: [world, flakes, banks, fallingFlakes, bodies, faces, crumbs] })
