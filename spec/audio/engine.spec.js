/**
 * @jest-environment node
 */
import fs from 'fs'
import path from 'path'
import { DEFAULT_SETTINGS, PRESETS, engineValues, applyPreset } from '../../src/audio/settings.js'

// The built engine (public/bass.wasm), as the page loads it.
const wasm = fs.readFileSync(path.join(process.cwd(), 'public/bass.wasm'))
const x = new WebAssembly.Instance(new WebAssembly.Module(wasm), {}).exports
const name = x.wb_alloc(64)
function id(key) {
  new Uint8Array(x.memory.buffer, name, 64).set(Buffer.from(key, 'ascii'))
  return x.wb_param_id(name, key.length)
}

describe('the built engine', () => {
  it('knows every dial the page sends it, and rests where the page does', () => {
    Object.entries(engineValues(DEFAULT_SETTINGS)).forEach(([key, value]) => {
      expect([key, id(key) >= 0]).toEqual([key, true])
      expect([key, x.wb_param_default(id(key))]).toEqual([key, Math.fround(value)])
    })
  })

  it('has no dial the page does not send', () => {
    const sent = Object.keys(engineValues(DEFAULT_SETTINGS)).length
    expect(Number.isNaN(x.wb_param_default(sent))).toBe(true)
    expect(Number.isNaN(x.wb_param_default(sent - 1))).toBe(false)
  })

  it('plays every voice without overloading or going silent', () => {
    Object.keys(PRESETS).forEach(voice => {
      const rig = x.wb_new(48000, 1)
      Object.entries(engineValues(applyPreset({ ...DEFAULT_SETTINGS }, voice))).forEach(([k, v]) => x.wb_set_param(rig, id(k), v))
      for (let i = 0; i < 8; i++) { x.wb_note(rig, i * 21000, 28 + i * 3, 0.9, 19000, i % 2) }
      let peak = 0
      for (let b = 0; b < 1500; b++) {
        x.wb_process(rig)
        const out = new Float32Array(x.memory.buffer, x.wb_out_l(rig), 128)
        for (let i = 0; i < 128; i++) {
          expect(Number.isFinite(out[i])).toBe(true)
          peak = Math.max(peak, Math.abs(out[i]))
        }
      }
      expect([voice, peak > 0.05, peak <= 1]).toEqual([voice, true, true])
    })
  })
})
