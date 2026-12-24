import {
  abs, atan, buffer, clamp, composer, cos, dt, exp, first, floor, fract, length, max, min, mix,
  picture, pointers, px, shader, shapes, sign, sin, size, smoothstep, time, vec2, vec3, vec4,
  type Buffer,
} from 'claude-code/shader'

// Everything is in points, y up.
const COLS = 256
const BALLS = 12
const FLAKES = 384
const SPARKS = 24
const CLICK = BALLS // burst slot of the last click
const MAX_R = 38

const hash = (n: number) => fract(sin(n * 127.1 + 311.7) * 43758.5453)

// The prompt box as left, bottom, right, top. All zero when there is none.
const box = () => vec4(composer.x * size.x, composer.y * size.y, composer.z * size.x, composer.w * size.y)

/* world, one texel per value:
   row 0: snow height on the floor, per column
   row 1: snow height on the prompt box, per column
   row 2: ball x, y, vx, vy    row 3: ball radius, resting on (index + 1), held
   row 4: burst x, y, birth time, strength (one per ball, then the last click)
   texel (BALLS, 2): distance the mouse has ploughed through the floor snow */
const world: Buffer = buffer({ size: [COLS, 5], float: 32, filter: 'nearest' }, p => {
  const col = p.cell.x
  const row = p.cell.y
  if (first) return row < 1.5 ? vec4(row < 0.5 ? 14 : 4, 0, 0, 0) : vec4(0)
  if (row < 1.5) return pile(col, row)
  if (row < 3.5) {
    if (col === BALLS && row < 2.5) return vec4(plough(), 0, 0, 0)
    if (col >= BALLS) return vec4(0)
    const i = col
    const s = world.at(vec2(i, 2))
    const t = world.at(vec2(i, 3))
    let x = s.x
    let y = s.y
    let vx = s.z
    let vy = s.w
    let r = t.x
    let on = t.y
    let held = t.z

    if (r < 0) return vec4(0)
    if (r <= 0) {
      // The first free slot becomes a new ball once enough snow is ploughed.
      let lower = false
      for (let j = 0; j < BALLS; j++) if (j < i && world.at(vec2(j, 3)).x <= 0) lower = true
      if (lower || plough() < 130) return vec4(0)
      for (const q of pointers) {
        if (q.down < 0.5 && q.gone <= 0) {
          const dir = sign(q.at.x - q.was.x)
          if (row < 2.5) return vec4(q.at.x + dir * 16, heightAt(q.at.x, 0) + 9, dir * 90, 0)
          return vec4(9, 0, 0, 0)
        }
      }
      return vec4(0)
    }

    // grab and drag
    let finger = false
    for (const q of pointers) {
      if (q.down > 0.5 && q.gone <= 0) {
        if (q.age <= 0 && length(vec2(q.at.x - x, q.at.y - y)) < r + 6) held = 1
        if (held > 0.5) {
          finger = true
          vx = clamp((q.at.x - x) / max(dt, 0.008), -900, 900)
          vy = clamp((q.at.y - y) / max(dt, 0.008), -900, 900)
          x = q.at.x
          y = q.at.y
          on = 0
        }
      }
    }
    if (!finger) held = 0

    let dead = false
    if (on > 0.5) {
      const under = world.at(vec2(on - 1, 2))
      const ur = world.at(vec2(on - 1, 3)).x
      // a shaken base drops what it carries
      if (ur <= 0 || abs(under.z) > 420 || abs(under.w) > 600) {
        on = 0
        vx = under.z * 0.5
        vy = 120
      } else {
        x = under.x
        y = under.y + ur + r * 0.7
        vx = under.z
        vy = under.w
      }
    } else if (held < 0.5) {
      vy -= 900 * dt
      x += vx * dt
      y += vy * dt

      // the mouse pushes, and a ball rolling on snow grows
      for (const q of pointers) {
        if (q.down < 0.5 && q.gone <= 0 && length(vec2(q.at.x - x, q.at.y - y)) < r + 10) {
          const mv = (q.at.x - q.was.x) / max(dt, 0.008)
          if (mv * (x - q.at.x) > 0) vx = clamp(mv * 1.1, -500, 500)
        }
      }

      const c = box()
      let ground = heightAt(x, 0)
      if (c.z > c.x && x > c.x && x < c.z && s.y - r >= c.w - 8) ground = c.w + heightAt(x, 1)
      if (y - r < ground) {
        if (vy < -650) dead = true
        y = ground + r
        vy = 0
        r = min(MAX_R, r + abs(vx) * dt * 0.025)
        vx *= exp(-2.5 * dt)
      }
      if (x < r) { x = r; vx = abs(vx) * 0.5 }
      if (x > size.x - r) { x = size.x - r; vx = -abs(vx) * 0.5 }

      // meet the others: stack, shove apart, or burst
      for (let j = 0; j < BALLS; j++) {
        const o = world.at(vec2(j, 2))
        const ot = world.at(vec2(j, 3))
        if (j !== i && ot.x > 0 && ot.z < 0.5 && ot.y !== i + 1) {
          const dx = x - o.x
          const dy = y - o.y
          const near = length(vec2(dx, dy))
          if (near < r + ot.x) {
            if (length(vec2(vx - o.z, vy - o.w)) > 650) dead = true
            else if (dy > ot.x * 0.6 && abs(dx) < ot.x * 0.8 && r <= ot.x * 1.1) {
              let taken = false
              for (let k = 0; k < BALLS; k++) if (k !== i && world.at(vec2(k, 3)).y === j + 1) taken = true
              if (!taken) on = j + 1
            } else if (on < 0.5) {
              x += (dx >= 0 ? 1 : -1) * (r + ot.x - near) * 0.4
            }
          }
        }
      }
    }
    if (row < 2.5) return vec4(x, y, vx, vy)
    return vec4(dead ? -r : r, on, held, 0)
  }
  // bursts
  if (col === CLICK) {
    const c = box()
    for (const q of pointers) {
      const onFloor = q.at.y < heightAt(q.at.x, 0) + 24
      const onBox = q.at.x > c.x && q.at.x < c.z && abs(q.at.y - c.w - heightAt(q.at.x, 1)) < 24
      if (q.down > 0.5 && q.age <= 0 && (onFloor || onBox)) return vec4(q.at.x, q.at.y, time, 14)
    }
  }
  if (col < BALLS) {
    const s = world.at(vec2(col, 2))
    const r = world.at(vec2(col, 3)).x
    if (r < 0) return vec4(s.x, s.y, time, -r)
  }
  return world.at(p.cell)
})

// Height of the snow at x, from row 0 (floor) or row 1 (prompt box).
function heightAt(x: number, row: number) {
  const c = box()
  const u = row < 0.5 ? x / size.x : (x - c.x) / max(c.z - c.x, 1)
  const f = clamp(u * COLS - 0.5, 0, COLS - 1)
  const i = floor(f)
  return mix(world.at(vec2(i, row)).x, world.at(vec2(i + 1, row)).x, f - i)
}

// Distance ploughed so far; starts over after it has made a ball.
function plough() {
  const had = world.at(vec2(BALLS, 2)).x
  let got = had > 130 ? 0 : had * exp(-0.6 * dt)
  for (const q of pointers) {
    let busy = false
    for (let i = 0; i < BALLS; i++) {
      const s = world.at(vec2(i, 2))
      if (world.at(vec2(i, 3)).x > 0 && length(vec2(q.at.x - s.x, q.at.y - s.y)) < 70) busy = true
    }
    if (!busy && q.down < 0.5 && q.gone <= 0 && q.at.y < heightAt(q.at.x, 0) + 6) got += abs(q.at.x - q.was.x)
  }
  return got
}

// One column of snow: settles, slumps, and gives way to the mouse and the balls.
function pile(col: number, row: number) {
  const c = box()
  const onBox = row > 0.5
  if (onBox && c.z <= c.x) return vec4(0)
  const u = (col + 0.5) / COLS
  const x = onBox ? mix(c.x, c.z, u) : u * size.x
  const base = onBox ? c.w : 0
  const lumps = 0.75 + 0.2 * sin(x * 0.017) + 0.12 * sin(x * 0.047 + 2)
  const full = onBox ? 16 * lumps * smoothstep(0, 24, min(x - c.x, c.z - x)) : 46 * lumps
  const left = world.at(vec2(col - 1, row)).x
  const right = world.at(vec2(col + 1, row)).x
  let h = world.at(vec2(col, row)).x
  h += max(0, full - h) * (1 - exp(-dt / 50))
  h = mix(h, (left + right) * 0.5, min(1, dt * 1.5))

  for (const q of pointers) {
    const d = abs(x - q.at.x)
    const moving = abs(q.at.x - q.was.x) + abs(q.at.y - q.was.y)
    if (q.gone <= 0 && d < 22 && moving > 0.5 && q.at.y > base - 8 && q.at.y < base + h + 8) {
      h = min(h, max(0, q.at.y - base) + d * d / 34)
    }
  }
  const tap = world.at(vec2(CLICK, 4))
  if (time - tap.z < dt && abs(tap.y - base - h) < 30) h -= 18 * max(0, 1 - abs(x - tap.x) / 36)

  for (let i = 0; i < BALLS; i++) {
    const s = world.at(vec2(i, 2))
    const r = world.at(vec2(i, 3)).x
    const d = abs(x - s.x)
    if (r > 0 && d < r && abs(s.z) > 20 && abs(s.y - r - base - h) < 6) h -= 14 * dt * (1 - d / r)
    const b = world.at(vec2(i, 4))
    if (!onBox && time - b.z < dt) h += b.w * 0.5 * max(0, 1 - abs(x - b.x) / (b.w * 2.5 + 1))
  }
  return vec4(max(0, h), 0, 0, 0)
}

// Where flake i would be with no mouse about, and how near it looks.
function fall(i: number) {
  const near = hash(i + 3)
  const speed = 18 + near * 34
  const x = hash(i) * size.x + sin(time * (0.4 + hash(i + 1)) + i) * (6 + near * 14)
  const y = (1 - fract(hash(i + 2) + time * speed / (size.y + 20))) * (size.y + 20) - 10
  return vec3(x, y, near)
}

// How far the mouse has blown each flake, and how fast: dx, dy, vx, vy.
const wind: Buffer = buffer({ size: [FLAKES, 1], float: 16, filter: 'nearest' }, p => {
  if (first) return vec4(0)
  const was = wind.at(p.cell)
  const f = fall(p.cell.x)
  const at = vec2(f.x + was.x, f.y + was.y)
  let v = vec2(was.z, was.w)
  for (const q of pointers) {
    const d = length(vec2(at - q.at))
    if (q.gone <= 0 && d < 100) v = vec2(v + (q.at - q.was) * (1 - d / 100) * 2.5)
  }
  v = vec2(v * exp(-2 * dt))
  const off = vec2((vec2(was.x, was.y) + v * dt) * exp(-0.35 * dt))
  return vec4(off, v)
})

const flakes = shapes(
  { count: 1, instances: FLAKES, cover: 1, draw: 'points' },
  (_, i) => {
    const f = fall(i)
    const w = wind.at(vec2(i, 0))
    const x = f.x + w.x
    const y = f.y + w.y
    const c = box()
    const settled = y < heightAt(x, 0) || (x > c.x && x < c.z && y < c.w + heightAt(x, 1) && y > c.y)
    if (settled) return { hide: true }
    return { at: vec2(x / size.x, y / size.y) * 2 - 1, size: (2 + f.z * 4) / px, a: vec4(f.z) }
  },
  spot => {
    const a = smoothstep(0.5, 0.15, length(vec2(spot.coord - 0.5))) * (0.45 + spot.a.x * 0.5)
    return vec4(vec3(0.97, 0.98, 1) * a, a)
  },
)

// The banks of snow, on the floor and on the prompt box.
const banks = picture(p => {
  const c = box()
  const x = p.point.x
  const y = p.point.y
  let top = heightAt(x, 0)
  if (c.z > c.x && x > c.x && x < c.z && y > c.w - 2) {
    const h = heightAt(x, 1)
    if (h < 0.5) return vec4(0)
    top = c.w + h
  }
  const d = top - y
  if (d < -1) return vec4(0)
  const a = smoothstep(-1, 0.5, top - y)
  const shade = vec3(mix(vec3(1, 1, 1), vec3(0.76, 0.83, 0.94), clamp(d / 34, 0, 1)))
  return vec4(shade * a, a)
})

// Balls, and the faces of the ones that became heads.
const balls = shapes(
  { count: 6, instances: BALLS * 2, cover: 1 },
  (v, n) => {
    const i = n < BALLS ? n : n - BALLS
    const s = world.at(vec2(i, 2))
    const t = world.at(vec2(i, 3))
    const r = t.x
    if (r <= 0 || (n < BALLS) !== (t.y < 0.5)) return { hide: true }
    let carries = false
    for (let k = 0; k < BALLS; k++) if (world.at(vec2(k, 3)).y === i + 1 && world.at(vec2(k, 3)).x > 0) carries = true
    const head = t.y > 0.5 && !carries
    const body = carries && t.y < 0.5
    // two triangles, wide enough for the arms
    const cx = v === 1 || v === 3 || v === 4 ? 2 : -2
    const cy = v === 2 || v === 4 || v === 5 ? 1.4 : -1.4
    let look = vec2(0, 0)
    for (const q of pointers) {
      if (q.gone <= 0) look = vec2(clamp((q.at.x - s.x) / 200, -1, 1), clamp((q.at.y - s.y) / 200, -1, 1))
    }
    return {
      at: vec2((s.x + cx * r) / size.x, (s.y + cy * r) / size.y) * 2 - 1,
      a: vec4(cx, cy, head ? 1 : 0, body ? 1 : 0),
      b: vec4(look, r, 0),
    }
  },
  spot => {
    const q = vec2(spot.a.x, spot.a.y)
    const r = spot.b.z
    const one = 1 / r // one point, in radii
    const d = length(q)
    const lump = 1 + 0.03 * sin(atan(q.y, q.x) * 5 + r)
    let a = smoothstep(lump + one, lump - one, d)
    let col = vec3(mix(vec3(1, 1, 1), vec3(0.72, 0.8, 0.92), clamp(length(vec2(q - vec2(-0.35, 0.4))) * 0.55, 0, 1)))
    if (spot.a.w > 0.5) {
      // stick arms
      const ax = abs(q.x)
      const arm = abs(q.y - (ax - 0.9) * 0.6)
      if (ax > 0.9 && ax < 1.8 && arm < 1.3 * one) return vec4(0.36, 0.25, 0.18, 1)
    }
    if (spot.a.z > 0.5) {
      const look = vec2(spot.b.x, spot.b.y)
      const eyeL = length(vec2(q - vec2(-0.3, 0.25) - look * 0.12))
      const eyeR = length(vec2(q - vec2(0.3, 0.25) - look * 0.12))
      if (min(eyeL, eyeR) < 0.11) col = vec3(0.13, 0.14, 0.18)
      const n = vec2(q - look * 0.18)
      const along = n.x * (look.x < 0 ? -1 : 1)
      if (along > 0 && along < 0.65 && abs(n.y + 0.02) < 0.14 * (1 - along / 0.65)) col = vec3(0.95, 0.62, 0.1)
      if (q.y < -0.55 && q.y > -0.85 && a > 0) col = vec3(0.1, 0.55, 0.52)
      if (q.x > 0.25 && q.x < 0.55 && q.y < -0.7 && q.y > -1.35) {
        col = vec3(0.08, 0.45, 0.43)
        a = 1
      }
    }
    return vec4(col * a, a)
  },
)

const spray = shapes(
  { count: 1, instances: (BALLS + 1) * SPARKS, cover: 1, draw: 'points' },
  (_, i) => {
    const slot = floor(i / SPARKS)
    const b = world.at(vec2(slot, 4))
    const age = time - b.z
    if (b.w <= 0 || age > 0.8) return { hide: true }
    const turn = hash(i) * 6.283
    const force = 40 + hash(i + 7) * b.w * 7
    const x = b.x + cos(turn) * force * age
    const y = b.y + (abs(sin(turn)) * force + 60) * age - 320 * age * age
    return { at: vec2(x / size.x, y / size.y) * 2 - 1, size: (3 + hash(i + 9) * 4) / px, a: vec4(1 - age / 0.8) }
  },
  spot => {
    const a = smoothstep(0.5, 0.2, length(vec2(spot.coord - 0.5))) * spot.a.x
    return vec4(vec3(a), a)
  },
)

export default shader({ fps: 30, passes: [world, wind, banks, flakes, balls, spray] })
