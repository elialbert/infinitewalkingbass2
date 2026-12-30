// The bass's sound engine in an AudioWorklet. It is bass.wasm (built from
// dsp/, Rust) with nothing around it but this: the page hands over the
// module's bytes, then sends notes stamped with the time they sound at and
// the dials whenever one moves; 128 frames are asked for at a time.
//
// Nothing is logged and nothing is allocated in process().

class WalkingBassProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    const o = options.processorOptions
    this.x = new WebAssembly.Instance(new WebAssembly.Module(o.wasm), {}).exports
    this.rig = this.x.wb_new(sampleRate, o.seed || 1)
    this.left = this.x.wb_out_l(this.rig) >> 2
    this.right = this.x.wb_out_r(this.rig) >> 2
    // a dial's name is written here to ask the engine for its number
    this.name = this.x.wb_alloc(64)
    this.ids = new Map()
    this.buffer = null
    this.blocks = 0
    this.view()
    this.port.onmessage = e => this.fromPage(e.data)
  }

  // The module's memory moves if it grows: look again.
  view() {
    const b = this.x.memory.buffer
    if (b !== this.buffer) {
      this.buffer = b
      this.f32 = new Float32Array(b)
      this.u8 = new Uint8Array(b)
    }
  }

  // The engine's number for a dial, or -1 for a setting it does not have
  // (tempo, legato and so on are the page's business).
  id(name) {
    let id = this.ids.get(name)
    if (id === undefined) {
      id = -1
      if (name.length <= 64) {
        this.view()
        for (let i = 0; i < name.length; i++) { this.u8[this.name + i] = name.charCodeAt(i) & 127 }
        id = this.x.wb_param_id(this.name, name.length)
      }
      this.ids.set(name, id)
    }
    return id
  }

  fromPage(m) {
    if (m.t === 'note') {
      // `time` is on the audio clock; the engine counts from the block it
      // makes next, which starts at currentFrame
      const offset = Math.max(0, Math.round(m.time * sampleRate) - currentFrame)
      this.x.wb_note(this.rig, offset, m.midi, m.velocity, m.seconds * sampleRate, m.mute ? 1 : 0)
    } else if (m.t === 'params') {
      for (const name in m.values) {
        const value = m.values[name]
        if (typeof value === 'number') { this.x.wb_set_param(this.rig, this.id(name), value) }
      }
    } else if (m.t === 'stop') {
      this.x.wb_all_off(this.rig)
    }
  }

  process(inputs, outputs) {
    const out = outputs[0]
    this.x.wb_process(this.rig)
    this.view()
    const n = Math.min(128, out[0].length)
    out[0].set(this.f32.subarray(this.left, this.left + n))
    if (out[1]) { out[1].set(this.f32.subarray(this.right, this.right + n)) }
    // The page's clock, about forty times a second: a timer in a page that
    // is not in front is slowed down, and messages from here are not.
    if ((++this.blocks & 7) === 0) { this.port.postMessage(0) }
    return true
  }
}
registerProcessor('walking-bass', WalkingBassProcessor)
