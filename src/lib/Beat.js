import { Chord, Note } from 'tonal'
import utils from './utils.js'
import { knobs } from './Knobs.js'
import { NEUTRAL } from './Story.js'
import { LEADS } from './Fills.js'

// fills (see Fills.js): the same note or the octave is ghosted, short and
// soft; a note leading into the next beat is played, lighter than the beat
// it leads to, which gets a push (da-DUM); a triplet is raked: light in the
// middle, leaning into the arrival
const GHOST = { velocity: 0.5, duration: '32n' }
const LEAD = { velocity: 0.56, duration: '8t' }
const RAKE = [0.56, 0.68]
const GHOSTED_FILLS = ['repeat', 'octave']
// two-feel pickups sit on the last triplet of a held beat
const PICKUP = { velocity: 0.6, duration: '16t' }

// Walking dynamics. A bar is as loud as the tune is hot (`base` at no
// energy, `energy` more at full), 2 and 4 are pushed, and single notes are
// leaned on for what they do: a rising line swells, a low root on 1 has
// weight, an arrival is marked.
const DYNAMICS = {
  base: 0.72, energy: 0.16,
  backbeat: 0.08, hotBackbeat: 0.02, twoFeelBackbeat: 0.04, hot: 0.75,
  rise: 0.02, riseMore: 0.02, lowRoot: 0.05, arrival: 0.06, secondChord: 0.04,
  wink: 0.04, afterLead: 0.06, peak: 0.04, accent: 0.08, swell: 0.025,
  hit: 0.94, tie: 0.86, walkIn: 0.7,
  jitter: 0.06, min: 0.35, max: 0.98
}
const LOW_ROOT = Note.midi('A1')
// a stop-time hit rings this many beats and is then stopped
const HIT_RING = 1.4

const clamp = (v) => Math.max(DYNAMICS.min, Math.min(DYNAMICS.max, v))

class Beat {
  constructor(bar, beatIdx) {
    this.bar = bar
    this.beatIdx = beatIdx
    // { kind, notes } when Fills gives this beat extra notes
    this.fill = null
  }

  // actual note choosing logic happens during second pass ie gather
  generate(note) {
    this.note = note
  }

  chooseNote(note) {
    this.note = note
  }

  // nothing is plucked on this beat: a note tied over from before (a
  // syncopation held across the barline or across beat 3), or a rest
  get silent() {
    return !!(this.tiedIn || this.rest || (this.beatIdx === 0 && this.bar.tiedIn))
  }

  // the note before this one (midi), across the barline if need be
  before() {
    if (this.beatIdx > 0) {
      const prev = this.bar.beats[this.beatIdx - 1]
      return prev ? Note.midi(prev.note) : null
    }
    const last = this.bar.lastBar
    return last && typeof last.beat4Midi === 'number' ? last.beat4Midi : null
  }

  // was the beat before this one led into it by a fill?
  afterLead() {
    if (this.beatIdx > 0) {
      const prev = this.bar.beats[this.beatIdx - 1]
      return !!(prev && prev.fill && LEADS.includes(prev.fill.kind))
    }
    return !!(this.bar.lastBar && this.bar.lastBar.leadsOut)
  }

  dynamics() {
    const D = DYNAMICS
    const bar = this.bar
    const ctx = bar.ctx || NEUTRAL
    const i = this.beatIdx
    let v
    if (bar.pedalDynamics) {
      v = bar.pedalDynamics[i] + (ctx.energy - 0.5) * 0.1
    } else {
      v = D.base + D.energy * ctx.energy
      if (i % 2 === 1) {
        v += (bar.twoFeel ? D.twoFeelBackbeat : D.backbeat + (ctx.energy > D.hot ? D.hotBackbeat : 0)) + (knobs.backbeat || 0)
      }
    }
    const midi = Note.midi(this.note)
    const prev = this.before()
    if (midi !== null && prev !== null && midi > prev) { v += D.rise + D.riseMore * Math.min(1, (midi - prev) / 7) }
    if (i === 0) {
      if (midi !== null && midi <= LOW_ROOT) { v += D.lowRoot }
      if (ctx.sectionStart) { v += D.arrival }
      if (bar.reharm) { v += D.wink }
    }
    if (i === 2 && bar.chord2 && midi !== null && midi % 12 === Note.chroma(Chord.get(bar.chord2).tonic)) { v += D.secondChord }
    if (this.afterLead()) { v += D.afterLead }
    if (bar.peakBeat === i) { v += D.peak }
    if (bar.accents && bar.accents.includes(i)) { v += D.accent }
    if (bar.swell) { v += D.swell * i }
    if (this.hit) { v = D.hit }
    v = 0.8 + (v - 0.8) * (knobs.dynamics || 1)
    return { velocity: clamp(v + (utils.random() - 0.5) * D.jitter) }
  }

  // Where the note sits in the bar and how the bar feels, for the timing
  // (see noteEvent.js): `at` the beat, `two` for two-feel, `energy`, and
  // `layback` the player's own lean in ms.
  tags() {
    const ctx = this.bar.ctx || NEUTRAL
    const tags = { at: this.beatIdx, energy: ctx.energy }
    if (this.bar.twoFeel) { tags.two = true }
    if (knobs.layback) { tags.layback = knobs.layback }
    return tags
  }

  // a note on the swung "and": the timing moves it with the tempo
  skip(event) {
    const out = { ...event, role: 'skip' }
    if (knobs.layback) { out.layback = knobs.layback }
    return out
  }

  // what plays in this beat's slot, subdivided into triplet eighths when
  // there is more than one event; null is silence (a held note sustains)
  events() {
    const bar = this.bar
    if (this.silent) { return [null] }
    if (this.held) {
      if (!this.pickup) { return [null] }
      // the bounce: beat 3's note played early and held across the beat
      if (this.bounce) {
        return [null, null, this.skip({ note: this.pickup, velocity: this.dynamics().velocity, duration: '8t', tied: true })]
      }
      return [null, null, this.skip({ note: this.pickup, ...PICKUP })]
    }
    const main = { note: this.note, ...this.dynamics(), ...this.tags() }
    if (this.hit) { return [{ ...main, duration: '8n', ring: HIT_RING }] }
    if (bar.cry) { main.smooth = true }
    if (this.fill) {
      // one fill note lands on the last triplet eighth (the swung "and"),
      // two fill the beat's triplet
      main.duration = '8t'
      const kind = this.fill.kind
      const notes = this.fill.notes
      if (notes.length > 1) {
        return [main, ...notes.map((note, k) => ({ note, velocity: RAKE[k] ?? RAKE[RAKE.length - 1], duration: '8t' }))]
      }
      let style = GHOSTED_FILLS.includes(kind) ? GHOST : LEAD
      if (kind === 'tie') { style = { velocity: DYNAMICS.tie, duration: '8t', tied: true } }
      if (kind === 'walkin') {
        main.smooth = true
        style = { velocity: DYNAMICS.walkIn + DYNAMICS.swell * this.beatIdx, duration: '8t', smooth: true }
      }
      return [main, null, this.skip({ note: notes[0], ...style })]
    }
    if (this.breath) { main.breath = true }
    if (this.crisp) { main.crisp = true }
    return [{ ...main, duration: bar.twoFeel ? '4n' : '8n' }]
  }

  // what the score shows for this beat after gather: the main note, a dash
  // for a held or tied beat or a dot for a rest, plus any fill or pickup
  // notes (small); `beat` is the score beat number each one plays on
  display() {
    const nums = this.beatNumbers || []
    if (this.silent) { return [{ text: this.rest ? '·' : '–' }] }
    if (this.held) {
      return [{ text: '–' }, ...(this.pickup ? [{ text: this.pickup, beat: nums[0], small: true }] : [])]
    }
    if (this.fill) {
      return [{ text: this.note, beat: nums[0] },
        ...this.fill.notes.map((text, i) => ({ text, beat: nums[i + 1], small: true }))]
    }
    return [{ text: this.note, beat: nums[0] }]
  }

  // each sounding note takes the next score beat number and carries it, so
  // the player highlights exactly the note it is playing
  gather() {
    const song = this.bar.line.section.song
    const events = this.events()
    this.beatNumbers = []
    return events.map(event => {
      if (event === null) { return null }
      const beat = song.beatCounter++
      this.beatNumbers.push(beat)
      return { ...event, beat }
    })
  }
}

export default Beat
