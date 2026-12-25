// End-to-end equivalence check: original neve/ chunks vs the clean port.
//
//   python -m http.server 8777        (from seasonal-decor/, in another shell)
//   node tests/visual/compare.mjs          (GPU=1 to also exercise the WebGL compositor)
//
// Loads orig.html and clean.html in headless Edge/Chrome; each plays the same
// seeded, scripted session (see harness.js) and dumps a fingerprint per
// checkpoint. Prints "visual: OK" when every checkpoint matches, otherwise the
// first one that differs.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BROWSERS = [
  process.env.BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean)
const browser = BROWSERS.find(existsSync)
if (!browser) throw new Error('no Chromium browser found; set BROWSER=/path/to/chrome')
const base = process.env.BASE ?? 'http://localhost:8777'

function run(page, query = '') {
  const r = spawnSync(browser, [
    '--headless=new', ...(process.env.GPU ? [] : ['--disable-gpu']), '--no-first-run', '--hide-scrollbars',
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'snow-'))}`,
    '--window-size=1280,800', '--dump-dom', `${base}/tests/visual/${page}.html${query}`,
  ], { encoding: 'utf8', timeout: 600_000, maxBuffer: 64 << 20 })
  const m = /<pre id="out"[^>]*>([\s\S]*?)<\/pre>/.exec(r.stdout ?? '')
  if (!m || !m[1].trim()) throw new Error(`${page}: no output (status ${r.status}) ${r.stderr?.slice(0, 500)}`)
  return JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'))
}

const orig = run('orig')
const clean = run('clean')
if (process.env.DUMP) for (const [n, r] of [['orig', orig], ['clean', clean]]) writeFileSync(`${process.env.DUMP}-${n}.json`, JSON.stringify(r))
for (const [name, r] of [['orig', orig], ['clean', clean]])
  if (r.errors.length) console.log(`${name} errors (${r.errors.length}), first:\n  ${r.errors[0]}`)

// first tick where the engines' internal state (Hand + Snowpile) differs
const at = orig.stateLog.findIndex((h, i) => JSON.stringify(h) !== JSON.stringify(clean.stateLog[i]))
if (at >= 0) {
  const tick = orig.stateLog[at][0]
  console.log(`first internal-state divergence by tick ${tick} (previous identical log entry: tick ${orig.stateLog[at - 1]?.[0]})`)
  const a = run('orig', `?dumpAt=${tick}`).dump
  const b = run('clean', `?dumpAt=${tick}`).dump
  const diffs = []
  const cmp = (x, y, path) => {
    if (diffs.length > 12) return
    if (typeof x === 'number' && typeof y === 'number') {
      if (Math.abs(x - y) > 1e-6 * Math.max(1, Math.abs(x))) diffs.push(`${path}: orig=${x} clean=${y}`)
    } else if (x && y && typeof x === 'object' && typeof y === 'object') {
      if (Array.isArray(x) && x.length !== y.length) diffs.push(`${path}.length: orig=${x.length} clean=${y.length}`)
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) cmp(x[k], y[k], `${path}.${k}`)
    } else if (JSON.stringify(x) !== JSON.stringify(y)) diffs.push(`${path}: orig=${JSON.stringify(x)?.slice(0, 80)} clean=${JSON.stringify(y)?.slice(0, 80)}`)
  }
  cmp(a, b, '')
  for (const d of diffs) console.log(`  ${d}`)
}

// first RNG call made at a different time (or from a different place) in the two engines
const ro = orig.rngLog, rc = clean.rngLog
const first = ro.findIndex((x, i) => !rc[i] || x[0] !== rc[i][0])
if (first >= 0) {
  console.log(`first RNG divergence at call #${first} (t=${ro[first][0]} vs ${rc[first]?.[0]})`)
  for (let i = Math.max(0, first - 3); i < first + 6; i++) {
    console.log(`  orig  #${i} t=${ro[i]?.[0]} ${ro[i]?.[1]}`)
    console.log(`  clean #${i} t=${rc[i]?.[0]} ${rc[i]?.[1]}`)
  }
}

let bad = 0
for (let i = 0; i < Math.max(orig.out.length, clean.out.length); i++) {
  const a = orig.out[i]
  const b = clean.out[i]
  const same = JSON.stringify(a) === JSON.stringify(b)
  console.log(`${same ? 'ok  ' : 'DIFF'} ${a?.name ?? b?.name}`)
  if (!same && !bad++) {
    for (const k of Object.keys({ ...a, ...b }))
      if (JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k])) console.log(`       ${k}: orig=${JSON.stringify(a?.[k])} clean=${JSON.stringify(b?.[k])}`)
  }
}
if (bad || orig.errors.length !== clean.errors.length) {
  console.log(`visual: FAIL (${bad} differing checkpoints)`)
  process.exit(1)
}
console.log(`visual: OK (${orig.out.length} checkpoints identical)`)
