// node web/winter.check.mjs: runs the scene against a fake page and drives the mouse.
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const noop = () => {}
let circles = 0, scarves = 0, frame, now = 0, removed = false
const g = new Proxy({}, {
  get: (_, k) => k === 'arc' ? () => circles++ : k === 'fillRect' ? () => scarves++
    : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop,
  set: () => true,
})
const listeners = {}
const canvas = { style: {}, clientWidth: 800, clientHeight: 600, width: 0, height: 0, setAttribute: noop, getContext: () => g, remove: () => (removed = true) }
const page = vm.createContext({
  document: { createElement: () => canvas, body: { append: noop }, querySelectorAll: () => [], documentElement: { style: {} } },
  matchMedia: () => ({ matches: false }),
  addEventListener: (type, fn) => (listeners[type] = fn),
  requestAnimationFrame: fn => ((frame = fn), 1),
  cancelAnimationFrame: noop,
  performance: { now: () => now },
  devicePixelRatio: 1,
  getComputedStyle: () => ({ backgroundColor: 'rgb(26, 26, 25)' }),
  innerWidth: 800,
  innerHeight: 600,
  AbortController,
})
vm.runInContext(readFileSync(new URL('./winter.js', import.meta.url), 'utf8'), page)
const stop = page.CosmicSeasons.winter({ flakes: 0 })

const event = (type, x, y) => listeners[type]({ clientX: x, clientY: y, button: 0, target: { closest: () => null }, preventDefault: noop })
const run = n => { for (let i = 0; i < n; i++) frame((now += 16)) }
const drawn = () => { circles = 0; scarves = 0; run(1); return { circles, scarves } }

run(60)
assert.equal(drawn().circles, 0, 'no balls before the mouse moves')

// plough along the floor snow: a ball appears
for (let x = 100; x <= 300; x += 10) { event('pointermove', x, 595); run(1) }
event('pointermove', 400, 100)
run(120)
assert.ok(drawn().circles >= 1, 'ploughing makes a ball')

stop()
assert.ok(removed, 'stop removes the canvas')
console.log('ok')
