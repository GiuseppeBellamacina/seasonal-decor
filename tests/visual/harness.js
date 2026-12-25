// Deterministic end-to-end driver for the snow engine, shared by orig.html
// (the original neve/ chunks) and clean.html (the port in src/engine/).
//
// Replaces Math.random, the clock, requestAnimationFrame and timers with
// controllable fakes, then plays one scripted session synchronously: idle
// build-up, digging on the box, grabbing and rolling balls, touch, scroll,
// the 10-minute ground pile, digging the ground, box resizes, a theme switch,
// the greeting spark and a long idle. At every checkpoint it fingerprints the
// state (canvas pixels, RNG calls, canvas styles, cursor, errors) into
// <pre id="out">. Same seed + same script => both pages must produce the same
// list; the first differing checkpoint locates a porting bug.
//
// Run: node tests/visual/compare.mjs  (needs `python -m http.server 8777`
// started from seasonal-decor/).

(() => {
  let clock = 1000
  // —— seeded RNG with a call counter ———————————————————————————————
  let seed = 0x1234abcd
  let rngCalls = 0
  const rngLog = []
  Math.random = () => {
    rngCalls++
    if (rngLog.length < 400000)
      rngLog.push([clock, new Error().stack.split('\n').slice(2, 5).map(l => l.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+/, '')).join(' < ')])
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  // —— fake clock + scheduler ———————————————————————————————————————
    performance.now = () => clock
  let focused = true
  Document.prototype.hasFocus = () => focused
  const observers = []
  window.ResizeObserver = class {
    constructor(cb) {
      this.cb = cb
      observers.push(this)
    }
    observe() {}
    unobserve() {}
    disconnect() {
      observers.splice(observers.indexOf(this), 1)
    }
  }

  let rafQ = []
  let rafId = 0
  window.requestAnimationFrame = cb => {
    rafQ.push({ id: ++rafId, cb })
    return rafId
  }
  window.cancelAnimationFrame = id => {
    rafQ = rafQ.filter(r => r.id !== id)
  }
  let timers = []
  let timerId = 0
  window.setTimeout = (cb, ms = 0) => {
    timers.push({ id: ++timerId, cb, at: clock + ms })
    return timerId
  }
  window.clearTimeout = id => {
    timers = timers.filter(t => t.id !== id)
  }

  const errors = []
  window.addEventListener('error', e => errors.push(String(e.error?.stack ?? e.message)))
  const guard = fn => {
    try {
      fn()
    } catch (e) {
      errors.push(String(e?.stack ?? e))
    }
  }

  // —— internal-state tracking (Hand + Snowpile of whichever engine runs) ————
  const tracked = {}
  window.__track = (classes) => {
    for (const [key, Cls] of Object.entries(classes)) {
      const step = Cls.prototype.step
      Cls.prototype.step = function (...args) {
        tracked[key] = this
        return step.apply(this, args)
      }
    }
  }
  const walk = (value, visit, seen = new Set()) => {
    if (typeof value === 'number') return visit(value)
    if (typeof value === 'boolean' || value == null) return visit(value ? 1 : value === false ? 0 : -1)
    if (typeof value !== 'object' || seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      visit(value.length)
      for (let i = 0; i < value.length; i++) walk(value[i], visit, seen)
      return
    }
    for (const k of Object.keys(value).sort()) if (typeof value[k] !== 'function') walk(value[k], visit, seen)
  }
  const f64 = new Float64Array(1)
  const u32 = new Uint32Array(f64.buffer)
  const stateHash = () => {
    let h = 0x811c9dc5
    walk(tracked, v => {
      f64[0] = Math.round(v * 1e6) / 1e6
      h = Math.imul(h ^ u32[0], 16777619)
      h = Math.imul(h ^ u32[1], 16777619)
    })
    return (h >>> 0).toString(16)
  }
  const plain = (value, seen = new Map()) => {
    if (typeof value !== 'object' || value === null) return value
    if (seen.has(value)) return `<ref ${seen.get(value)}>`
    seen.set(value, seen.size)
    if (ArrayBuffer.isView(value)) return Array.from(value)
    if (Array.isArray(value)) return value.map(v => plain(v, seen))
    const o = {}
    for (const k of Object.keys(value).sort()) if (typeof value[k] !== 'function') o[k] = plain(value[k], seen)
    return o
  }
  const stateLog = []
  const dumpAt = Number(new URLSearchParams(location.search).get('dumpAt') ?? -1)
  let dump
  let tickNo = 0

  // Advance `seconds` of fake time in `dt`-second ticks.
  const wait = (seconds, dt = 0.016) => {
    const ticks = Math.round(seconds / dt)
    for (let i = 0; i < ticks; i++) {
      clock += dt * 1000
      const due = timers.filter(t => t.at <= clock).sort((a, b) => a.at - b.at || a.id - b.id)
      timers = timers.filter(t => t.at > clock)
      for (const t of due) guard(t.cb)
      const gen = rafQ
      rafQ = []
      for (const r of gen) guard(() => r.cb(clock))
      tickNo++
      if (tickNo <= 15000 || tickNo % 20 === 0) stateLog.push([tickNo, stateHash()])
      if (tickNo === dumpAt) dump = plain(tracked)
    }
  }

  // —— synthetic input with fake timestamps ——————————————————————————
  const stamp = ev => Object.defineProperty(ev, 'timeStamp', { value: clock })
  const at = (x, y) => document.elementFromPoint(x, y) ?? document.body
  const fire = (target, ev) => guard(() => target.dispatchEvent(stamp(ev)))
  let buttons = 0
  const pointer = (type, x, y, target = at(x, y)) =>
    fire(target, new PointerEvent(type, { clientX: x, clientY: y, buttons, button: 0, bubbles: true, cancelable: true, pointerType: 'mouse', isPrimary: true }))
  const mouse = (type, x, y, target = at(x, y)) =>
    fire(target, new MouseEvent(type, { clientX: x, clientY: y, buttons, button: 0, bubbles: true, cancelable: true }))
  let px = 0
  let py = 0
  const move = (x, y) => {
    px = x
    py = y
    pointer('pointermove', x, y)
    wait(0.016)
  }
  const sweep = (y, x0, x1, step = 6) => {
    const dir = Math.sign(x1 - x0)
    for (let x = x0; dir > 0 ? x <= x1 : x >= x1; x += step * dir) move(x, y)
  }
  const press = (x, y) => {
    buttons = 1
    pointer('pointerdown', x, y)
    mouse('mousedown', x, y)
    wait(0.016)
  }
  const release = (x, y) => {
    buttons = 0
    pointer('pointerup', x, y)
    mouse('mouseup', x, y)
    wait(0.016)
  }
  const drag = (y, x0, x1, step = 5) => {
    move(x0 - 30, y)
    move(x0, y)
    press(x0, y)
    sweep(y, x0, x1, step)
    release(x1, y)
  }
  const touch = (type, x, y) => {
    const target = at(x, y)
    const t = new Touch({ identifier: 1, target, clientX: x, clientY: y })
    const list = type === 'touchend' ? [] : [t]
    fire(target, new TouchEvent(type, { touches: list, targetTouches: list, changedTouches: [t], bubbles: true, cancelable: true }))
    wait(0.016)
  }
  // gestures the way a person makes them: travel through the air above the
  // snow, push slowly and ease off, lower a carried ball gently onto another
  const card = () => document.querySelector('[data-cds-part=composer-card]').getBoundingClientRect()
  const travel = (x, y) => {
    const high = card().top - 220
    for (let k = 1; k <= 6; k++) move(px, py + ((high - py) * k) / 6)
    const d = Math.sign(x - px) || 1
    while (Math.abs(x - px) > 12) move(px + 12 * d, high)
    for (let k = 1; k <= 8; k++) move(x, high + ((y - high) * k) / 8)
  }
  const roll = (x0, x1, y = card().top - 6) => {
    travel(x0 - 30, y)
    move(x0, y)
    press(x0, y)
    const d = Math.sign(x1 - x0)
    while (Math.abs(x1 - px) > 3) move(px + (Math.abs(x1 - px) > 40 ? 3 : 1) * d, y)
    wait(0.6)
    release(px, py)
    travel(px, card().top - 200)
    wait(2)
  }
  const ballR = b => Math.sqrt(b.mass / 1.6 / Math.PI)
  const onScreen = b => ({ x: card().left + 3 + b.x, y: card().top - b.z })
  const carry = (ball, toX, restZ) => {
    const p = onScreen(ball)
    travel(p.x, p.y - 2)
    press(px, py)
    const highY = card().top - (restZ + 40)
    for (let k = 1; k <= 15; k++) move(p.x, p.y + ((highY - p.y) * k) / 15)
    const d = Math.sign(toX - px) || 1
    while (Math.abs(toX - px) > 3) move(px + 3 * d, py)
    for (let k = 1; k <= 12; k++) move(toX, highY + ((card().top - restZ - highY) * k) / 12)
    wait(0.5)
    release(px, py)
    travel(px, card().top - 200)
    wait(3)
  }
  const stackOn = (ball, target) => carry(ball, onScreen(target).x, target.z + ballR(target) + ballR(ball) + 4)
  const ping = () => fire(window, new KeyboardEvent('keyup', { key: 'Shift' }))

  // —— fingerprints ————————————————————————————————————————————————
  const hash = canvas => {
    if (!canvas.width || !canvas.height) return `empty:${canvas.width}x${canvas.height}`
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    const words = new Uint32Array(data.buffer)
    let h = 0x811c9dc5
    for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 16777619)
    return `${(h >>> 0).toString(16)}:${canvas.width}x${canvas.height}`
  }
  const out = []
  const checkpoint = name => {
    const [back, front] = document.querySelectorAll('canvas[data-neve]')
    out.push({
      name,
      t: Math.round(clock),
      rng: rngCalls,
      back: back && hash(back),
      front: front && hash(front),
      frontHidden: front?.hidden,
      frontStyle: front && `${front.style.width}|${front.style.translate}`,
      backPointer: back?.style.pointerEvents,
      cursor: document.documentElement.style.cursor,
      errors: errors.length,
      // balls / stacked / plops / snowmen counted (from the tracked Hand)
      balls: tracked.hand && [
        tracked.hand.balls.all.length,
        tracked.hand.balls.all.filter(b => b.on).length,
        tracked.hand.balls.plops.length,
        tracked.hand.balls.all.filter(b => b.counted).length,
      ].join('/'),
    })
  }

  // —— the scripted session ———————————————————————————————————————————
  // Own PRNG for the "monkey" gestures, so it never touches the engine's RNG.
  let mseed = 42
  const mrand = () => ((mseed = (Math.imul(mseed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296

  // manual mode (?manual): expose the controls for interactive exploration
  window.__h = { wait, move, press, release, sweep, drag, touch, ping, checkpoint, tracked, out, errors, setFocus: v => (focused = v) }
  window.__run = () => {
    if (location.search.includes('manual')) return
    const main = document.querySelector('main')
    const card = document.querySelector('[data-cds-part=composer-card]')
    const notice = document.querySelector('[data-notices]')
    const greeting = document.querySelector('[data-new-page-greeting-text]')
    // the engine's box: the card, extended up over a non-empty notices banner
    const box = () => {
      const r = card.getBoundingClientRect()
      const top = notice.textContent ? Math.min(r.top, notice.getBoundingClientRect().top) : r.top
      return { left: r.left, right: r.right, top, width: r.width }
    }
    const floor = innerHeight - 5
    const resize = () => observers.slice().forEach(o => guard(() => o.cb([], o)))
    const balls = () => tracked.hand?.balls.all ?? []
    const radiusOf = b => Math.cbrt(b.mass) // only for aiming; shape of the curve does not matter
    const onScreen = b => {
      const r = box()
      return { x: r.left + 3 + b.x, y: r.top - b.z }
    }
    // pick a ball up, lift it, carry it to x (screen) at height `lift` above its
    // start, then lower onto the target and release
    const carry = (ball, toX, lift) => {
      const p = onScreen(ball)
      move(p.x - 12, p.y)
      move(p.x, p.y)
      press(p.x, p.y)
      for (let k = 1; k <= 12; k++) move(p.x, p.y - (lift * k) / 12)
      const dir = Math.sign(toX - p.x) || 1
      for (let x = p.x; dir > 0 ? x <= toX : x >= toX; x += 6 * dir) move(x, p.y - lift)
      wait(0.3)
      release(toX, p.y - lift)
      wait(2.5)
    }
    const biggest = () => balls().filter(b => !b.on).sort((a, c) => c.mass - a.mass)
    const topOf = b => balls().find(o => o.on === b)
    let b

    // build-up, then the blizzard bent by fast drags across empty sky (wind)
    pointer('pointerenter', 60, 120, main)
    wait(25)
    checkpoint('rest')
    for (let pass = 0; pass < 3; pass++) {
      for (let x = 60; x < innerWidth - 60; x += 45) move(x, 120 + pass * 30)
      for (let x = innerWidth - 60; x > 60; x -= 45) move(x, 200 + pass * 30)
    }
    checkpoint('wind-drag')
    wait(0.5)
    checkpoint('wind-gust')
    wait(4)
    checkpoint('wind-calm')

    // dig the snow on the box
    b = box()
    sweep(b.top - 10, b.left + 10, b.right - 10)
    checkpoint('dig-box-1')
    sweep(b.top - 4, b.right - 10, b.left + 10)
    checkpoint('dig-box-2')
    wait(2)
    checkpoint('dig-settle')

    // roll balls by pushing snow, and push them into each other
    drag(b.top - 6, b.left + 100, b.left + 420)
    wait(2)
    checkpoint('roll-1')
    drag(b.top - 6, b.right - 120, b.left + 440)
    wait(2)
    checkpoint('roll-2')
    drag(b.top - 6, b.left + 600, b.left + 450)
    wait(2)
    checkpoint('roll-3')

    // snowmen: roll three separate balls, stack them, watch the face follow
    const all = () => tracked.hand?.balls.all ?? []
    const free = () => all().filter(x => !x.on && !all().some(o => o.on === x)).sort((p, q) => q.mass - p.mass)
    const headOf = x => {
      while (all().some(o => o.on === x)) x = all().find(o => o.on === x)
      return x
    }
    const snowman = (x0, x1, x2) => {
      roll(b.left + x0, b.left + x0 + 120)
      roll(b.left + x1, b.left + x1 - 120)
      roll(b.left + x2, b.left + x2 - 80)
      const [base, mid, top] = free()
      if (mid) stackOn(mid, base)
      if (top && base) stackOn(top, headOf(base))
      return base
    }
    travel(b.left, b.top - 200)
    wait(20)
    let base = snowman(40, 840, 560)
    checkpoint('snowman-1')
    for (const [dx, dy] of [[-150, -200], [150, -200], [0, -300], [-260, -40], [260, -40]]) {
      const t = onScreen(headOf(base ?? {}))
      travel(t.x + dx, t.y + dy)
      wait(1)
    }
    checkpoint('snowman-gaze')
    roll(b.left + 700, b.left + 620)
    const extra = free()[0]
    if (extra && base) stackOn(extra, headOf(base))
    wait(3)
    checkpoint('snowman-too-tall')

    base = snowman(60, 820, 520)
    checkpoint('snowman-2')
    if (base) {
      const p = onScreen(base)
      travel(p.x, p.y - 2)
      press(px, py)
      for (let k = 1; k <= 30; k++) move(p.x + k * 6, p.y)
      release(px, py)
      travel(px, b.top - 200)
      wait(4)
    }
    checkpoint('snowman-tug')

    base = snowman(60, 820, 520)
    checkpoint('snowman-3')
    if (base) carry(base, b.right + 90, base.z + 30)
    wait(4)
    checkpoint('snowman-off-edge')

    roll(b.left + 60, b.left + 200)
    roll(b.left + 700, b.left + 560)
    const [big, small] = free()
    if (big && small) stackOn(big, small)
    wait(4)
    checkpoint('heavy-head')

    roll(b.left + 20, b.right - 40)
    roll(b.right - 40, b.left + 40)
    roll(b.left + 40, b.right - 40)
    wait(4)
    checkpoint('huge-ball')

    touch('touchstart', b.left + 300, b.top - 6)
    for (let x = b.left + 300; x < b.left + 500; x += 8) touch('touchmove', x, b.top - 6)
    touch('touchend', b.left + 500, b.top - 6)
    wait(1)
    checkpoint('touch')
    const tb = balls()[0]
    if (tb) {
      const p = onScreen(tb)
      touch('touchstart', p.x, p.y)
      for (let k = 0; k < 20; k++) touch('touchmove', p.x + k * 6, p.y - k * 3)
      touch('touchend', p.x + 120, p.y - 60)
      wait(2)
    }
    checkpoint('touch-ball')

    // tug the bottom of a stack, throw a ball fast at another, push one off the edge
    const stacked = balls().find(x => topOf(x) && !x.on)
    if (stacked) {
      const p = onScreen(stacked)
      move(p.x - 10, p.y)
      move(p.x, p.y)
      press(p.x, p.y)
      for (let k = 1; k <= 20; k++) move(p.x + k * 9, p.y)
      release(p.x + 180, p.y)
      wait(3)
    }
    checkpoint('tug')
    drag(b.top - 6, b.left + 40, b.left + 300)
    wait(1)
    const [t1, t2] = balls()
    if (t1 && t2) {
      const p = onScreen(t1)
      const q = onScreen(t2)
      move(p.x, p.y)
      press(p.x, p.y)
      for (let k = 1; k <= 8; k++) move(p.x, p.y - k * 15)
      const dir = Math.sign(q.x - p.x) || 1
      for (let x = p.x; Math.abs(x - q.x) > 40; x += 60 * dir) move(x, q.y - 40)
      release(q.x, q.y)
      wait(3)
    }
    checkpoint('throw')
    const held = free()[0]
    if (held) {
      const p = onScreen(held)
      travel(p.x, p.y - 2)
      press(px, py)
      move(px, py - 30)
      buttons = 0 // the button came up outside the window: next move drops the ball
      move(px + 20, py)
      wait(2)
    }
    checkpoint('release-outside')
    drag(b.top - 6, b.right - 300, b.right + 60)
    wait(4)
    checkpoint('off-edge')
    drag(b.top - 6, b.left + 300, b.left - 80)
    wait(4)
    checkpoint('off-edge-left')

    fire(main, new Event('scroll'))
    fire(card, new InputEvent('input', { bubbles: true }))
    wait(1)
    checkpoint('scroll-input')

    // ten minutes: the ground pile
    for (let i = 0; i < 24; i++) {
      wait(30, 0.05)
      ping()
      if (i % 6 === 5) checkpoint(`pile-${i + 1}`)
    }
    sweep(floor, 40, innerWidth - 40)
    wait(2)
    checkpoint('dig-ground')
    drag(floor, 300, 700)
    wait(2)
    drag(floor, 900, 600)
    wait(2)
    checkpoint('roll-ground')

    // the monkey: seeded random presses, drags, lifts and flicks over box and ground
    for (let g = 0; g < 360; g++) {
      b = box()
      const onBox = mrand() < 0.6
      const x0 = onBox ? b.left + 10 + mrand() * (b.width - 20) : 20 + mrand() * (innerWidth - 40)
      const y0 = onBox ? b.top - 2 - mrand() * 30 : floor - mrand() * 40
      const kind = mrand()
      move(x0 - 8, y0)
      move(x0, y0)
      if (kind < 0.25) {
        for (let k = 0; k < 25; k++) move(x0 + (mrand() - 0.5) * 200, y0 - mrand() * 60)
      } else {
        press(x0, y0)
        const steps = 10 + Math.floor(mrand() * 40)
        const vx = (mrand() - 0.5) * (kind > 0.85 ? 90 : 14)
        const vy = kind > 0.6 ? -mrand() * 8 : (mrand() - 0.5) * 2
        let x = x0
        let y = y0
        for (let k = 0; k < steps; k++) move((x += vx), (y += vy))
        release(x, y)
      }
      wait(mrand() * 1.5)
      if (g % 60 === 59) checkpoint(`monkey-${g + 1}`)
    }
    wait(5)
    checkpoint('monkey-settled')

    // the box moves: a notices banner appears above it (bounce), card resizes
    notice.textContent = 'Avviso di prova'
    wait(1)
    checkpoint('banner-on')
    wait(2)
    notice.textContent = ''
    wait(1)
    checkpoint('banner-off')
    card.style.height = '200px'
    wait(1.5)
    checkpoint('taller')
    card.style.height = '120px'
    wait(2)
    checkpoint('shorter')
    card.style.width = '60%'
    wait(2)
    checkpoint('narrower')
    card.style.width = '70%'
    wait(2)
    checkpoint('wider')

    document.body.style.background = '#f5f5f0'
    wait(5)
    checkpoint('light')
    document.body.style.background = '#1a1a19'
    wait(5)
    checkpoint('dark')

    const spark = document.querySelector('[data-new-page-greeting-spark]')
    const s = spark.getBoundingClientRect()
    move(s.x + 3, s.y + 3)
    mouse('click', s.x + 3, s.y + 3, spark)
    wait(1)
    checkpoint('spark')

    // hidden page, greeting gone, unfocused idle
    main.style.display = 'none'
    resize()
    wait(2)
    checkpoint('hidden')
    main.style.display = ''
    resize()
    wait(2)
    checkpoint('shown')
    greeting.remove()
    wait(2)
    checkpoint('no-greeting')
    main.prepend(greeting)
    wait(3)
    checkpoint('greeting-back')
    focused = false
    wait(240, 0.05)
    checkpoint('unfocused-idle')
    ping()
    wait(3)
    checkpoint('unfocused-back')
    focused = true

    // half an hour untouched: the slow intro (denser snow, GPU compositor if any)
    wait(420, 0.1)
    checkpoint('intro-1')
    wait(1500, 0.1)
    checkpoint('intro-2')
    move(300, 300)
    wait(2)
    checkpoint('intro-wake')

    fire(main, new PointerEvent('pointerleave'))
    fire(window, new Event('blur'))
    wait(1)
    checkpoint('leave')
    guard(() => window.__stop())
    wait(3)
    checkpoint('stopped')

    document.getElementById('out').textContent = JSON.stringify({ out, errors, rngLog, stateLog, dump })
  }
})()
