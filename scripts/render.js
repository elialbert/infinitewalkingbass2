// Play generated choruses through the sound engine into a WAV file, to
// listen to a change (or measure it) without opening the page.
//
//   npm run render                              # 2 choruses to render.wav
//   npm run render -- --out /tmp/a.wav --songs 4 --seed 7
//   npm run render -- --preset gut --set sustain=1.2,attack=0.7     # a voice, with dials moved
//   npm run render -- --style cooking --tempo 180
import fs from 'fs'
import { generateSongs } from './metrics.js'
import { OfflineEngine, wav } from './engine.js'
import { articulate } from '../src/lib/Articulation.js'
import { setKnobs } from '../src/lib/Knobs.js'
import utils from '../src/lib/utils.js'
import { DEFAULT_SETTINGS, PRESETS, applyPreset, engineValues } from '../src/audio/settings.js'
import { toNote } from '../src/audio/noteEvent.js'

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  if (i === -1) { return fallback }
  const v = process.argv[i + 1]
  return (v === undefined || v.startsWith('--')) ? true : v
}

const presetName = arg('preset', DEFAULT_SETTINGS.preset)
if (!PRESETS[presetName]) { console.error(`no such preset: ${presetName} (${Object.keys(PRESETS).join(', ')})`); process.exit(2) }
const settings = applyPreset({ ...DEFAULT_SETTINGS }, presetName)
const moved = String(arg('set', '')).split(',').filter(Boolean).map(kv => kv.split('='))
moved.forEach(([k, v]) => {
  if (!(k in settings)) { console.error(`no such dial: ${k}`); process.exit(2) }
  settings[k] = Number(v)
})
settings.tempo = Number(arg('tempo', settings.tempo))
const out = arg('out', 'render.wav')
const seed = Number(arg('seed', 1))
const sampleRate = Number(arg('rate', 48000))

setKnobs({ style: arg('style', undefined) })
const songs = generateSongs(Number(arg('songs', 2)), seed)

// the same seed gives the same file
utils.seed(seed)
const random = () => utils.random()
const engine = new OfflineEngine(sampleRate, seed)
engine.setParams(engineValues(settings))
const beatSeconds = 60 / settings.tempo
let beat = 0
const queue = []
songs.forEach(song => {
  const beats = song.flatten(song.notes)
  articulate(beats, settings).forEach((events, b) => {
    events.forEach((event, i) => {
      if (!event) { return }
      const note = toNote(event, settings, beatSeconds, random)
      queue.push({ ...note, time: 0.1 + (beat + b + i / events.length) * beatSeconds + note.delay })
    })
  })
  beat += beats.length
})
utils.seed(null)
queue.sort((a, b) => a.time - b.time)

// The engine holds only so many notes waiting to start (256), so it is fed
// a little at a time, as the page feeds it: the notes of the next stretch,
// then that stretch is rendered, on one continuous clock.
const CHUNK = 2
const total = 0.1 + beat * beatSeconds + 2.5
const parts = []
let notes = 0
for (let t = 0; t < total; t += CHUNK) {
  const until = engine.frame / sampleRate + CHUNK
  while (notes < queue.length && queue[notes].time < until) {
    const n = queue[notes++]
    engine.note(n.time, n.midi, n.velocity, n.seconds, n.mute)
  }
  parts.push(engine.render(Math.min(CHUNK, total - t)))
}
const join = (k) => {
  const out = new Float32Array(parts.reduce((sum, p) => sum + p[k].length, 0))
  let at = 0
  parts.forEach(p => { out.set(p[k], at); at += p[k].length })
  return out
}
const [left, right] = [join(0), join(1)]
if (notes < queue.length) { console.error(`${queue.length - notes} notes were never played`); process.exitCode = 1 }
let peak = 0
let square = 0
for (let i = 0; i < left.length; i++) {
  peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
  square += left[i] * left[i]
}
const db = v => (20 * Math.log10(Math.max(v, 1e-9))).toFixed(1)
fs.writeFileSync(out, wav(left, right, sampleRate))
console.log(`${out}: ${notes} notes, ${(left.length / sampleRate).toFixed(1)} s at ${settings.tempo} bpm, ` +
  `peak ${db(peak)} dBFS, level ${db(Math.sqrt(square / left.length))} dBFS`)
