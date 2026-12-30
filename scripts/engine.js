// The sound engine (public/bass.wasm) in Node, driven the way the page's
// AudioWorklet drives it. No audio device is involved.
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const WASM_PATH = path.join(here, '../public/bass.wasm')

export class OfflineEngine {
  constructor(sampleRate = 48000, seed = 1) {
    if (!fs.existsSync(WASM_PATH)) { throw new Error('public/bass.wasm is missing: run npm run build:wasm') }
    this.sampleRate = sampleRate
    this.x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(WASM_PATH)), {}).exports
    this.rig = this.x.wb_new(sampleRate, seed)
    this.name = this.x.wb_alloc(64)
    // samples made so far
    this.frame = 0
  }

  // false if the engine has no dial of that name
  setParam(name, value) {
    new Uint8Array(this.x.memory.buffer, this.name, 64).set(Buffer.from(name, 'ascii').subarray(0, 64))
    const id = this.x.wb_param_id(this.name, Math.min(64, name.length))
    if (id >= 0) { this.x.wb_set_param(this.rig, id, value) }
    return id >= 0
  }

  setParams(values) {
    Object.entries(values).forEach(([k, v]) => { if (typeof v === 'number') { this.setParam(k, v) } })
  }

  // a note at `time` seconds from the start of the render
  note(time, midi, velocity, seconds, mute = false) {
    const offset = Math.max(0, Math.round(time * this.sampleRate) - this.frame)
    this.x.wb_note(this.rig, offset, midi, velocity, seconds * this.sampleRate, mute ? 1 : 0)
  }

  stop() { this.x.wb_all_off(this.rig) }

  // the next `seconds`, as [left, right]
  render(seconds) {
    const blocks = Math.ceil(seconds * this.sampleRate / 128)
    const left = new Float32Array(blocks * 128)
    const right = new Float32Array(blocks * 128)
    const pl = this.x.wb_out_l(this.rig)
    const pr = this.x.wb_out_r(this.rig)
    for (let b = 0; b < blocks; b++) {
      this.x.wb_process(this.rig)
      left.set(new Float32Array(this.x.memory.buffer, pl, 128), b * 128)
      right.set(new Float32Array(this.x.memory.buffer, pr, 128), b * 128)
    }
    this.frame += blocks * 128
    return [left, right]
  }
}

// a 16-bit stereo WAV file
export function wav(left, right, sampleRate) {
  const n = Math.min(left.length, right.length)
  const out = Buffer.alloc(44 + n * 4)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + n * 4, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(2, 22)
  out.writeUInt32LE(sampleRate, 24)
  out.writeUInt32LE(sampleRate * 4, 28)
  out.writeUInt16LE(4, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4)
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4)
  }
  return out
}
