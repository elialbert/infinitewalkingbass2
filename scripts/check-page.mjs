// The page in headless Chrome with the sound switched off: press Play and
// see that the engine loads and that level reaches the meter.
//
//   npm run build && npm run check:page
//   SHOT=panel.png npm run check:page     # and a picture of the sound panel
//
// Nothing is heard: Chrome is given no audio output.
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public')
if (!fs.existsSync(path.join(root, 'build/bundle.js'))) { console.error('build first: npm run build'); process.exit(2) }
const chromeBin = process.env.CHROME || ['google-chrome', 'chromium', 'chromium-browser'].find(b =>
  (process.env.PATH || '').split(':').some(d => fs.existsSync(path.join(d, b))))
if (!chromeBin) { console.error('no Chrome found: set CHROME'); process.exit(2) }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' }
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (p.endsWith('/')) { p += 'index.html' }
  const f = path.join(root, path.normalize(p))
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
  fs.createReadStream(f).pipe(res)
})
await new Promise(ok => server.listen(0, '127.0.0.1', ok))
const base = `http://127.0.0.1:${server.address().port}/`

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'iwb-chrome-'))
const chrome = spawn(chromeBin, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  // nothing may sound: the engine runs into a sink that goes nowhere
  '--disable-audio-output', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required',
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] })
let failed = 0
try {
  const wsUrl = await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('Chrome did not start')), 20000)
    chrome.stderr.on('data', d => {
      const m = String(d).match(/DevTools listening on (ws:\/\/\S+)/)
      if (m) { clearTimeout(t); ok(m[1]) }
    })
  })
  const targets = await (await fetch(`http://127.0.0.1:${new URL(wsUrl).port}/json`)).json()
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl)
  await new Promise(ok => ws.addEventListener('open', ok))
  let seq = 0
  const waiting = new Map()
  const errors = []
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data)
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id) } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text))
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push('console.error: ' + m.params.args.map(a => a.value ?? a.description).join(' '))
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      errors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''))
    }
  })
  const cdp = (method, params = {}) => new Promise(ok => { const id = ++seq; waiting.set(id, ok); ws.send(JSON.stringify({ id, method, params })) })
  async function js(expr) {
    const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.result.exceptionDetails) { throw new Error('in the page: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)) }
    return r.result.result.value
  }
  const sleep = ms => new Promise(ok => setTimeout(ok, ms))
  async function until(expr, ms, what) {
    const t0 = Date.now()
    for (;;) {
      const v = await js(`return (${expr});`)
      if (v) { return v }
      if (Date.now() - t0 > ms) { throw new Error('timed out waiting for ' + what) }
      await sleep(100)
    }
  }
  const check = (ok, what, detail = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + what + (detail ? ': ' + detail : '')); if (!ok) { failed++ } }
  const click = text => js(`const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)})); if (!b) throw new Error('no button: ${text}'); b.click(); return true`)
  // the widest the meter has been since the last look, in percent
  const METER = `(() => { const v = window.__meter || 0; window.__meter = 0; return v })()`

  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable')
  await cdp('Page.navigate', { url: base })
  await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Play')`, 15000, 'the page')
  await click('Sound')
  await until(`document.querySelector('.meter > div')`, 5000, 'the dials panel')
  await js(`window.__meter = 0; setInterval(() => { window.__meter = Math.max(window.__meter, parseFloat(document.querySelector('.meter > div')?.style.width) || 0) }, 30); return true`)
  check(await js(`return ${METER}`) === 0, 'silent before Play')
  // SHOT=file.png keeps a picture of the panel at a phone's width
  if (process.env.SHOT) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    await sleep(300)
    const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
    fs.writeFileSync(process.env.SHOT, Buffer.from(shot.result.data, 'base64'))
    await cdp('Emulation.clearDeviceMetricsOverride')
  }

  await click('Play')
  await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Pause')`, 15000, 'the engine to load')
  check(!(await js(`return !!document.querySelector('.load-error')`)), 'the engine loaded')
  await sleep(3000)
  const playing = await js(`return ${METER}`)
  check(playing > 20, 'sound reaches the meter while playing', `${playing.toFixed(0)}% of the meter`)
  const rate = await js(`return Tone.getContext().sampleRate`)
  console.log(`      audio context at ${rate} Hz`)

  // a dial moved while it plays
  await js(`const r = [...document.querySelectorAll('label.dial')].find(l => l.textContent.includes('Volume')).querySelector('input'); r.value = -24; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); return true`)
  await sleep(1500); await js(`return ${METER}`); await sleep(1500)
  const quiet = await js(`return ${METER}`)
  check(quiet > 0 && quiet < playing - 15, 'the volume dial reaches the engine', `${quiet.toFixed(0)}%`)

  // every voice in turn, back at full volume
  await js(`const r = [...document.querySelectorAll('label.dial')].find(l => l.textContent.includes('Volume')).querySelector('input'); r.value = 0; r.dispatchEvent(new Event('input', { bubbles: true })); return true`)
  const voices = await js(`return [...[...document.querySelectorAll('label.preset')].find(l => l.textContent.includes('Voice')).querySelector('select').options].map(o => o.value)`)
  for (const voice of voices) {
    await js(`const s = [...document.querySelectorAll('label.preset')].find(l => l.textContent.includes('Voice')).querySelector('select'); s.value = ${JSON.stringify(voice)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true`)
    await sleep(300); await js(`return ${METER}`); await sleep(1200)
    const level = await js(`return ${METER}`)
    check(level > 20, `the ${voice} voice sounds`, `${level.toFixed(0)}%`)
  }

  // the Lines panel: a style sets the line dials, a moved dial is counted,
  // the score is rewritten, and it still plays
  await click('Lines')
  await until(`document.querySelector('section.lines')`, 5000, 'the lines panel')
  const LINE = `(name) => [...document.querySelectorAll('section.lines label.dial')].find(l => l.textContent.includes(name)).querySelector('input')`
  await js(`const s = document.querySelector('section.lines select'); s.value = 'cooking'; s.dispatchEvent(new Event('change', { bubbles: true })); return true`)
  await sleep(200)
  check(await js(`return (${LINE})('Fills').value`) === '1.5', 'a style sets the line dials')
  const before = await js(`return document.querySelector('.score').textContent`)
  await js(`const r = (${LINE})('Fills'); r.value = 4; r.dispatchEvent(new Event('input', { bubbles: true })); return true`)
  await sleep(2500)
  check((await js(`return document.querySelector('section.lines').textContent`)).includes('1 dial moved'), 'a moved line dial is counted')
  check(await js(`return document.querySelector('.score').textContent`) !== before, 'a line dial rewrites the score')
  await js(`return ${METER}`); await sleep(1200)
  check(await js(`return ${METER}`) > 20, 'still sounding after the line is rewritten')
  await js(`const s = document.querySelector('section.lines select'); s.value = 'hardbop'; s.dispatchEvent(new Event('change', { bubbles: true })); return true`)

  await click('Pause')
  await sleep(2500); await js(`return ${METER}`); await sleep(1000)
  const paused = await js(`return ${METER}`)
  check(paused < 5, 'quiet after Pause', `${paused.toFixed(0)}%`)
  check(errors.length === 0, 'no errors in the page', errors.join(' | '))
} catch (e) {
  console.log('FAIL  ' + e.message)
  failed++
} finally {
  chrome.kill()
  server.close()
  // Chrome may still be writing as it goes
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch (e) {}
}
process.exit(failed ? 1 : 0)
