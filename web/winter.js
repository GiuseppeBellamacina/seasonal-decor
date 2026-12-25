// cosmic-seasons, winter. CosmicSeasons.winter({ surfaces: '.card' }) returns a function that removes it.
(() => {
  const STEP = 4 // px per column of snow
  const MAX_R = 38
  const MAX_BALLS = 24
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

  function winter({ surfaces = '[data-snow]', zIndex = 10, flakes: count = Math.round(innerWidth * innerHeight / 230) } = {}) {
    const still = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText = `position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:${zIndex}`
    document.body.append(canvas)
    const g = canvas.getContext('2d')

    let W = 0, H = 0, frame = 0, last = performance.now(), ploughed = 0, held = null
    const floor = { h: new Float32Array(0), max: 0, x: 0, y: 0, w: 0 }
    const ledges = new Map() // element -> bank
    let banks = [floor], balls = [], bits = []
    const flakes = Array.from({ length: count }, () => ({ x: Math.random(), y: Math.random(), near: Math.random(), dx: 0, dy: 0 }))
    const mouse = { x: -999, y: -999, px: -999, py: -999 }

    // --- snow banks: the floor and the top of each surface element ---
    function fit(bank, x, y, w) {
      const n = Math.ceil(w / STEP) + 1
      Object.assign(bank, { x, y, w })
      if (bank.h.length !== n) bank.h = Float32Array.from({ length: n }, (_, i) => bank.h[i] ?? full(bank, i * STEP) * 0.7)
    }
    // how deep the snow gets at `x` from the left end: tall drifts in the corners of the floor, a broad dome on a ledge
    function full(bank, x) {
      const swell = 1 + 0.12 * Math.sin(x * 0.009 + 1) + 0.06 * Math.sin(x * 0.023 + 4)
      if (bank === floor) {
        const side = Math.abs(x / (bank.w || 1) - 0.5) * 2
        return bank.max * (0.22 + 0.78 * side ** 2.2) * swell
      }
      return Math.min(bank.max * swell, taper(bank, x))
    }
    // rounded ends of the snow on a ledge
    const taper = (bank, x) => bank.max * 1.15 * Math.sqrt(1 - (1 - clamp(Math.min(x, bank.w - x) / 64, 0, 1)) ** 2)
    function measure() {
      const dpr = Math.min(2, devicePixelRatio)
      W = canvas.clientWidth
      H = canvas.clientHeight
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr)
        canvas.height = Math.round(H * dpr)
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      floor.max = H * 0.28
      fit(floor, 0, H, W)
      const found = new Set(document.querySelectorAll(surfaces))
      for (const el of ledges.keys()) if (!found.has(el)) ledges.delete(el)
      for (const el of found) {
        const box = el.getBoundingClientRect()
        const bank = ledges.get(el) ?? { h: new Float32Array(0) }
        bank.max = Math.min(120, box.width * 0.14)
        // sits a little into the element, inside its rounded corners
        const corner = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
        fit(bank, box.left + corner * 0.15, box.top + corner * 0.4, box.width - corner * 0.3)
        ledges.set(el, bank)
      }
      banks = [floor, ...ledges.values()]
    }
    const inside = (bank, x) => x >= bank.x && x <= bank.x + bank.w
    const depth = (bank, x) => bank.h[clamp(Math.round((x - bank.x) / STEP), 0, bank.h.length - 1)]
    // the highest surface under x that is not above `from`
    function ground(x, from) {
      let best = floor.y - depth(floor, x)
      for (const bank of ledges.values()) {
        if (inside(bank, x) && from <= bank.y + 2) best = Math.min(best, bank.y - depth(bank, x))
      }
      return best
    }
    const inSnow = (x, y, slack) => banks.some(b => inside(b, x) && y > b.y - depth(b, x) - slack && y < b.y + 8)
    function reshape(bank, x, radius, change) {
      const from = Math.max(0, Math.floor((x - radius - bank.x) / STEP))
      const to = Math.min(bank.h.length - 1, Math.ceil((x + radius - bank.x) / STEP))
      for (let i = from; i <= to; i++) bank.h[i] = Math.max(0, change(bank.h[i], bank.x + i * STEP - x))
    }
    function settle(dt) {
      for (const bank of banks) {
        const { h } = bank
        const grow = 1 - Math.exp(-dt / 90)
        const slump = Math.min(1, dt * 0.6)
        for (let i = 0; i < h.length; i++) {
          h[i] += Math.max(0, full(bank, i * STEP) - h[i]) * grow
          h[i] += (((h[i - 1] ?? h[i]) + (h[i + 1] ?? h[i])) / 2 - h[i]) * slump
        }
        if (bank !== floor) for (let i = 0; i < h.length; i++) h[i] = Math.min(h[i], taper(bank, i * STEP))
      }
    }

    // --- loose snow and balls ---
    function spray(x, y, amount) {
      for (let i = 0; i < amount; i++) {
        const turn = Math.random() * Math.PI
        const force = 40 + Math.random() * 180
        bits.push({ x, y, vx: Math.cos(turn) * force, vy: -Math.sin(turn) * force - 40, life: 0.4 + Math.random() * 0.5 })
      }
      bits = bits.slice(-600)
    }
    function burst(ball) {
      if (ball.dead) return
      ball.dead = true
      spray(ball.x, ball.y, Math.round(ball.r * 2))
    }
    const rider = ball => balls.find(b => b.on === ball && !b.dead)
    function ballAt(x, y, slack) {
      for (let i = balls.length - 1; i >= 0; i--) {
        if (Math.hypot(balls[i].x - x, balls[i].y - y) < balls[i].r + slack) return balls[i]
      }
    }

    function moveBall(ball, dt, mvx) {
      if (ball === held) {
        ball.vx = clamp((mouse.x - ball.x) / dt, -900, 900)
        ball.vy = clamp((mouse.y - ball.y) / dt, -900, 900)
        ball.x = mouse.x
        ball.y = mouse.y
        ball.on = null
        return
      }
      const under = ball.on
      if (under) {
        // a shaken base drops what it carries
        if (under.dead || Math.abs(under.vx) > 420 || Math.abs(under.vy) > 600) {
          ball.on = null
          ball.vx = under.vx / 2
          ball.vy = -120
        } else {
          Object.assign(ball, { x: under.x, y: under.y - under.r - ball.r * 0.7, vx: under.vx, vy: under.vy })
        }
        return
      }
      const bottom = ball.y + ball.r
      ball.vy += 900 * dt
      ball.x += ball.vx * dt
      ball.y += ball.vy * dt
      if (Math.hypot(mouse.x - ball.x, mouse.y - ball.y) < ball.r + 10 && mvx * (ball.x - mouse.x) > 0) {
        ball.vx = clamp(mvx * 1.1, -500, 500)
      }
      const rest = ground(ball.x, bottom)
      if (ball.y + ball.r > rest) {
        if (ball.vy > 650) return burst(ball)
        ball.y = rest - ball.r
        ball.vy = 0
        ball.r = Math.min(MAX_R, ball.r + Math.abs(ball.vx) * dt * 0.025)
        if (Math.abs(ball.vx) > 20) {
          for (const b of banks) {
            if (inside(b, ball.x) && Math.abs(b.y - depth(b, ball.x) - rest) < 2) {
              reshape(b, ball.x, ball.r, (h, d) => h - 14 * dt * (1 - Math.abs(d) / ball.r))
            }
          }
        }
        ball.vx *= Math.exp(-2.5 * dt)
      }
      if (ball.x < ball.r || ball.x > W - ball.r) {
        ball.x = clamp(ball.x, ball.r, W - ball.r)
        ball.vx *= -0.5
      }
    }

    function meet(ball) {
      if (ball === held || ball.on || ball.dead) return
      for (const other of balls) {
        if (other === ball || other === held || other.dead || other.on === ball) continue
        const dx = ball.x - other.x
        const dy = ball.y - other.y
        const near = Math.hypot(dx, dy)
        if (near >= ball.r + other.r) continue
        if (Math.hypot(ball.vx - other.vx, ball.vy - other.vy) > 650) {
          burst(ball)
          burst(other)
          return
        }
        if (-dy > other.r * 0.6 && Math.abs(dx) < other.r * 0.8 && ball.r <= other.r * 1.1 && !rider(other)) {
          ball.on = other
          return
        }
        ball.x += (dx >= 0 ? 1 : -1) * (ball.r + other.r - near) * 0.4
      }
    }

    function step(dt) {
      settle(dt)
      const seen = mouse.px > -999
      const mdx = seen ? mouse.x - mouse.px : 0
      const mdy = seen ? mouse.y - mouse.py : 0

      // dig
      if (!held && Math.abs(mdx) + Math.abs(mdy) > 0.5) {
        for (const b of banks) {
          if (mouse.y > b.y - depth(b, mouse.x) - 8 && mouse.y < b.y + 8) {
            reshape(b, mouse.x, 48, (h, d) => Math.min(h, Math.max(0, b.y - mouse.y) + (d * d) / 40))
          }
        }
      }
      // plough a new ball
      ploughed *= Math.exp(-0.6 * dt)
      if (!held && inSnow(mouse.x, mouse.y, 6) && !ballAt(mouse.x, mouse.y, 60)) ploughed += Math.abs(mdx)
      if (ploughed > 130 && balls.length < MAX_BALLS && mdx) {
        const x = mouse.x + Math.sign(mdx) * 16
        balls.push({ x, y: ground(x, mouse.y - 8) - 9, vx: Math.sign(mdx) * 90, vy: 0, r: 9, on: null })
        ploughed = 0
      }

      for (const ball of balls) if (!ball.dead) moveBall(ball, dt, mdx / dt)
      for (const ball of balls) meet(ball)
      balls = balls.filter(b => !b.dead)
      if (held?.dead) held = null

      for (const f of flakes) {
        const x = f.x * W + f.dx
        const y = f.y * H + f.dy
        const d = Math.hypot(x - mouse.x, y - mouse.y)
        if (d < 100) {
          f.dx += mdx * (1 - d / 100) * 0.6
          f.dy += mdy * (1 - d / 100) * 0.6
        }
        f.dx *= Math.exp(-0.5 * dt)
        f.dy *= Math.exp(-0.5 * dt)
        f.y += (18 + f.near * 34) * dt / H
        f.x += Math.sin(performance.now() / 900 + f.near * 40) * (6 + f.near * 10) * dt / W
        // only the far flakes settle on ledges, so it still snows below them
        const landed = banks.some(b => (b === floor || f.near < 0.35) && inside(b, x) && y > b.y - depth(b, x) && y < b.y + 6)
        if (landed || f.y * H + f.dy > H) Object.assign(f, { x: Math.random(), y: -0.02, dx: 0, dy: 0 })
      }
      for (const b of bits) {
        b.vy += 640 * dt
        b.x += b.vx * dt
        b.y += b.vy * dt
        b.life -= dt
      }
      bits = bits.filter(b => b.life > 0)
      mouse.px = mouse.x
      mouse.py = mouse.y
    }

    // --- drawing ---
    function disc(x, y, r, color) {
      g.fillStyle = color
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.fill()
    }
    // a tile of fine grain, laid over the snow
    const tile = document.createElement('canvas')
    tile.width = tile.height = 128
    const t = tile.getContext('2d')
    for (let i = 0; i < 5000; i++) {
      t.fillStyle = i % 2 ? 'rgb(110 112 118 / .07)' : 'rgb(255 255 255 / .45)'
      t.fillRect(Math.random() * 128, Math.random() * 128, 1, 1)
    }
    const grain = g.createPattern(tile, 'repeat')
    const noise = n => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1
    // neutral snow on dark pages, bluish on light ones
    const paper = getComputedStyle(document.body).backgroundColor.match(/\d+/g)
    const light = paper && +paper[3] !== 0 && +paper[0] + +paper[1] + +paper[2] > 384
    const tone = light
      ? { body: '#f9fbfc', shade: '221 230 242', edge: 'rgb(150 172 205 / .5)', flake: '#a9c2e4' }
      : { body: '#e9e9e8', shade: '218 219 220', edge: 'rgb(150 152 156 / .25)', flake: '#f4f5f6' }

    function drawBank(b) {
      g.save()
      g.beginPath()
      g.moveTo(b.x, b.y)
      for (let i = 0; i < b.h.length; i++) g.lineTo(Math.min(b.x + i * STEP, b.x + b.w), b.y - b.h[i])
      g.lineTo(b.x + b.w, b.y)
      g.fillStyle = tone.body
      g.fill()
      g.strokeStyle = tone.edge
      g.stroke()
      g.clip()
      // long slanted folds give the bank its volume
      for (let x = -60, i = 0; x < b.w; x += 190, i++) {
        g.save()
        g.translate(b.x + x + noise(i) * 110, b.y - b.max * (0.1 + noise(i + 7) * 0.45))
        g.rotate(-0.5)
        g.scale(3.2, 1)
        const size = 24 + noise(i + 3) * 30
        const shade = g.createRadialGradient(0, 0, 0, 0, 0, size)
        shade.addColorStop(0, `rgb(${tone.shade} / .85)`)
        shade.addColorStop(0.75, `rgb(${tone.shade} / .65)`)
        shade.addColorStop(1, `rgb(${tone.shade} / 0)`)
        g.fillStyle = shade
        g.fillRect(-size, -size, size * 2, size * 2)
        g.restore()
      }
      if (grain) {
        g.fillStyle = grain
        g.fillRect(b.x, b.y - b.max * 2, b.w, b.max * 2)
      }
      g.restore()
    }
    // thousands of tiny uneven grains, fading in below the top of the window
    function drawFlakes() {
      g.fillStyle = tone.flake
      for (const f of flakes) {
        const y = f.y * H + f.dy
        g.globalAlpha = (0.35 + f.near * 0.4) * clamp((y - 40) / (H * 0.16), 0, 1)
        const size = 1 + f.near ** 3 * 1.8
        g.fillRect(f.x * W + f.dx, y, size, size * (0.8 + ((f.near * 7) % 1) * 0.9))
      }
      g.globalAlpha = 1
    }
    function drawBall(ball) {
      const { x, y, r } = ball
      const shade = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.1)
      shade.addColorStop(0, tone.body)
      shade.addColorStop(1, light ? '#cfdcf0' : '#cfd0d2')
      disc(x, y, r, shade)
      g.strokeStyle = 'rgb(130 160 205 / .45)'
      g.stroke()
      const top = rider(ball)
      if (top && !ball.on) {
        g.strokeStyle = '#5c4030'
        g.lineWidth = 2
        g.beginPath()
        for (const side of [-1, 1]) {
          g.moveTo(x + side * r * 0.9, y)
          g.lineTo(x + side * r * 1.8, y - r * 0.55)
          g.moveTo(x + side * r * 1.5, y - r * 0.37)
          g.lineTo(x + side * r * 1.55, y - r * 0.75)
        }
        g.stroke()
        g.lineWidth = 1
      }
      if (!ball.on || top) return
      const lx = clamp((mouse.x - x) / 200, -1, 1)
      const ly = clamp((mouse.y - y) / 200, -1, 1)
      for (const side of [-1, 1]) disc(x + (side * 0.3 + lx * 0.12) * r, y + (-0.25 + ly * 0.12) * r, r * 0.11, '#22242e')
      g.fillStyle = '#f29e1a' // carrot
      g.beginPath()
      g.moveTo(x + lx * r * 0.18, y - r * 0.12)
      g.lineTo(x + lx * r * 0.18 + (lx < 0 ? -r : r) * 0.65, y + r * 0.04)
      g.lineTo(x + lx * r * 0.18, y + r * 0.16)
      g.fill()
      g.fillStyle = '#1a8c85' // scarf
      g.fillRect(x - r * 0.8, y + r * 0.55, r * 1.6, r * 0.3)
      g.fillStyle = '#14736d'
      g.fillRect(x + r * 0.25, y + r * 0.7, r * 0.3, r * 0.65)
    }
    function draw() {
      g.clearRect(0, 0, W, H)
      drawFlakes()
      banks.forEach(drawBank)
      const level = b => (b.on ? 1 + level(b.on) : 0)
      for (const ball of [...balls].sort((a, b) => level(a) - level(b))) drawBall(ball)
      for (const b of bits) disc(b.x, b.y, 1.8, `rgb(255 255 255 / ${Math.min(1, b.life * 2)})`)
    }

    function tick(now) {
      // shortcut: physics follows the frame rate; fixed steps if balls tunnel on slow machines
      const dt = clamp((now - last) / 1000, 0.001, 1 / 30)
      last = now
      measure()
      step(dt)
      draw()
      frame = requestAnimationFrame(tick)
    }

    // --- input: the canvas lets clicks through, so listen on the window ---
    const events = new AbortController()
    const on = (type, fn, options) => addEventListener(type, fn, { signal: events.signal, ...options })
    const point = e => {
      mouse.x = e.clientX
      mouse.y = e.clientY
    }
    on('pointermove', e => {
      point(e)
      document.documentElement.style.cursor = held ? 'grabbing' : ballAt(mouse.x, mouse.y, 4) ? 'grab' : ''
    })
    on('pointerdown', e => {
      point(e)
      mouse.px = mouse.x
      mouse.py = mouse.y
      if (e.button !== 0 || e.target.closest('a,button,input,textarea,select,label,[role=button]')) return
      held = ballAt(mouse.x, mouse.y, 6) ?? null
      if (held) e.preventDefault()
      else if (inSnow(mouse.x, mouse.y, 24)) {
        spray(mouse.x, mouse.y, 24)
        for (const b of banks) {
          if (Math.abs(mouse.y - (b.y - depth(b, mouse.x))) < 30) reshape(b, mouse.x, 36, (h, d) => h - 16 * (1 - Math.abs(d) / 36))
        }
      }
    })
    for (const type of ['pointerup', 'pointercancel', 'blur']) on(type, () => (held = null))
    on('touchmove', e => held && e.preventDefault(), { passive: false })

    if (still) {
      const paint = () => (measure(), draw())
      paint()
      on('resize', paint)
    } else {
      frame = requestAnimationFrame(tick)
    }

    return () => {
      cancelAnimationFrame(frame)
      events.abort()
      canvas.remove()
      document.documentElement.style.cursor = ''
    }
  }

  globalThis.CosmicSeasons = { ...globalThis.CosmicSeasons, winter }
})()
