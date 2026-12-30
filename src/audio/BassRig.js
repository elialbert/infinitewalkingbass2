import * as Tone from 'tone'
import { DEFAULT_SETTINGS, engineValues } from './settings.js'
import { toNote } from './noteEvent.js'

export { DEFAULT_SETTINGS }

// The sound: a modelled upright bass (dsp/, Rust, compiled to
// public/bass.wasm) running in an AudioWorklet. Tone keeps the time and
// says when each note falls; the engine makes every sample.
const WASM_URL = '/bass.wasm'
const WORKLET_URL = '/bass-worklet.js'

export class BassRig {
  constructor() {
    this.master = new Tone.Gain(1)
    // Out through an <audio> element when there can be one: a phone keeps
    // a media player going with the screen locked or the page behind
    // another app, and stops a page that only has an audio context.
    this.player = null
    const context = Tone.getContext()
    try {
      const out = context.createMediaStreamDestination()
      Tone.connect(this.master, out)
      this.player = new Audio()
      this.player.setAttribute('playsinline', '')
      this.player.srcObject = out.stream
    } catch (e) {
      this.player = null
      this.master.toDestination()
    }
    // the player may have been paused along with the context (a call,
    // headphones pulled out): the sound goes through it, so start it again
    context.on('statechange', state => { if (state === 'running') { this.wake() } })
    this.scope = new Tone.Waveform(512)
    this.meter = new Tone.Meter({ smoothing: 0.85 })
    this.master.fan(this.scope, this.meter)
    this.settings = { ...DEFAULT_SETTINGS }
    this.node = null
    this.loading = null
  }

  // Start the media player. A phone allows this only from a touch, so call
  // it first thing in the handler, before anything is awaited.
  wake() {
    if (this.player && this.player.paused) {
      const started = this.player.play()
      if (started) { started.catch(() => {}) }
    }
  }

  // Fetch the engine and start it. Call after Tone.start(): the audio
  // context has to be running. Safe to call again.
  load() {
    if (!this.loading) {
      this.loading = (async () => {
        const context = Tone.getContext()
        const response = await fetch(WASM_URL)
        if (!response.ok) { throw new Error(`${WASM_URL} is missing: run npm run build:wasm`) }
        const wasm = await response.arrayBuffer()
        await context.addAudioWorkletModule(WORKLET_URL)
        this.node = context.createAudioWorkletNode('walking-bass', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: { wasm, seed: Math.floor(Math.random() * 2 ** 31) + 1 }
        })
        Tone.connect(this.node, this.master)
        // The engine's blocks drive Tone's clock as well as Tone's own
        // timer does, so notes keep being handed over while the page is
        // hidden and its timers are slowed.
        this.node.port.onmessage = () => context.emit('tick')
        this.send()
      })()
      // a failed load can be tried again
      this.loading.catch(() => { this.loading = null })
    }
    return this.loading
  }

  send() {
    if (this.node) { this.node.port.postMessage({ t: 'params', values: engineValues(this.settings) }) }
  }

  apply(settings) {
    this.settings = { ...settings }
    this.send()
  }

  // play one articulated event at audio time `time`; returns the time it
  // will really sound, so the score can light up with it
  play(event, time, beatSeconds) {
    const { delay, ...note } = toNote(event, this.settings, beatSeconds)
    const at = Math.max(time + delay, Tone.now())
    if (this.node) { this.node.port.postMessage({ t: 'note', time: at, ...note }) }
    return at
  }

  // a hand on the strings
  stop() {
    if (this.node) { this.node.port.postMessage({ t: 'stop' }) }
  }
}

export default BassRig
