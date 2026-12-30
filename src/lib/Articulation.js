import { Note } from 'tonal'
import utils from './utils.js'

// How long each note rings, as a fraction of the time until the next note.
// The generator says what to play; this says how a player lets go of it.
// A walking line is mostly legato, but a real bassist clips some notes,
// lifts before a re-plucked repeat, and lets two-feel half notes breathe.
//
// Short notes are not sprinkled evenly: they come more often before a leap
// (where the hand shifts) and never next to another short note or on the
// same beat as one in the bar before or after, so they don't settle into a
// pattern like long-long-short-short.
//
// Fills are the exception to legato: they are the color, and they pop. In a
// skip (the beat, a gap, then the swung "and") the beat note is usually
// stopped short so the gap is heard as space, and inside a triplet the
// notes are a little detached; only the last fill note runs into the beat.
//
// A few notes say how they want to be played (see Beat.js): a note `tied`
// over the barline rings through the beat it is held across, a stop-time
// hit rings for `ring` beats and is then stopped, a `breath` clips the note
// before a leap into a new section, `crisp` detaches it, and `smooth` (a
// phrase sung high, a swung run) is as legato as it gets.
export const DEFAULTS = {
  legato: 0.92,      // share of the gap a normal note fills
  shortChance: 0,    // percent of walking notes that may be played short (off: they sounded choppy)
  shortLength: 0.5,  // a short note's length, in beats
  liftChance: 40,    // percent of two-feel half notes lifted early
  ghostLength: 0.2,  // ghosted fills and two-feel pickups, in beats
  popChance: 80,     // percent of skips whose beat note is stopped short
  popLength: 0.15,   // that note's length, in beats
  tripletLegato: 0.6 // share of the gap a note inside a triplet fills
}
// the lengths behind those marks, in beats or as a share of the gap
const MARKS = { breath: 0.72, crisp: 0.8, smooth: 0.96, tiedMax: 2 }
// Timing breathes rather than rattles: each note's lateness is mostly the
// last note's (DRIFT.keep) plus a little that is new, so the time wanders
// smoothly, with a small jitter of its own on top (see noteEvent.js).
const DRIFT = { keep: 0.85, fresh: 0.5 }

// durations the generator writes for ghosted fills and two-feel pickups
const GHOST_DURATIONS = ['32n', '16t']

// Takes the flattened chorus (one array of events per beat; null is
// silence) and returns the same shape with `length` (in beats) and `mute`
// (a fingered stop rather than a natural ring-out) on every event, plus
// `gap`, the beats until the next note starts.
// `next` is the first beat of whatever plays afterwards, if known.
//
// Each note draws its random numbers once and keeps them (`roll`, and for
// the timing `drift` and `jitter`, written onto the input event), so
// articulating again with new settings moves a dial smoothly: raising
// shortChance only adds short notes, never reshuffles, and a bar already
// played keeps its timing when the bars after it are rewritten. Each
// output event also carries `follow`, the event after it, so its length
// can be cut to where that one really starts.
export function articulate(beats, settings = {}, next = null) {
  const s = { ...DEFAULTS, ...settings }
  const onsets = []
  beats.forEach((events, b) => {
    events.forEach((event, i) => {
      if (event) { onsets.push({ b, i, start: b + i / events.length, event }) }
    })
  })
  const following = next && next.find(e => e)
  const out = beats.map(events => events.map(() => null))
  let drift = 0
  onsets.forEach(onset => {
    const e = onset.event
    if (e.roll === undefined) { e.roll = utils.random() }
    if (e.drift === undefined) {
      e.drift = Math.max(-1, Math.min(1, DRIFT.keep * drift + DRIFT.fresh * (utils.random() * 2 - 1)))
      e.jitter = utils.random() * 2 - 1
    }
    drift = e.drift
  })
  const byStart = new Map(onsets.map(onset => [onset.start, onset]))
  onsets.forEach((onset, k) => {
    const after = onsets[k + 1]
    const gap = after ? after.start - onset.start : beats.length - onset.start
    const nextNote = after ? after.event.note : following && following.note
    // the notes a short note must not sit beside: the ones either side, and
    // the same beat in the bars either side
    const neighbors = [onsets[k - 1], after, byStart.get(onset.start - 4), byStart.get(onset.start + 4)]
    const canClip = neighbors.every(n => !n || onset.event.roll < n.event.roll)
    // a note followed by another in the same beat is inside a fill
    const inFill = after && after.b === onset.b
    out[onset.b][onset.i] = {
      ...onset.event, gap, follow: after ? after.event : null,
      ...noteLength(onset.event, gap, nextNote, s, canClip, inFill)
    }
  })
  return out
}

function chance(event, percent) {
  return event.roll * 100 < percent
}

// short notes are likelier before a leap of a 4th or more, rarer before a step
const SHORT_BEFORE = { leap: 1.8, step: 0.7 }

function noteLength(event, gap, nextNote, s, canClip, inFill) {
  if (GHOST_DURATIONS.includes(event.duration)) {
    return { length: Math.min(gap * s.legato, s.ghostLength), mute: true }
  }
  // a hit left ringing into the silence after it, then stopped
  if (event.ring) { return { length: Math.min(event.ring, gap * s.legato), mute: true } }
  // held over the barline (or over beat 3): it rings, whatever else applies
  if (event.tied) { return { length: Math.min(gap * s.legato, MARKS.tiedMax), mute: false } }
  if (event.smooth && (inFill ? gap > 0.5 : gap < 2)) {
    return { length: gap * Math.max(s.legato, MARKS.smooth), mute: false }
  }
  if (inFill) {
    // the beat note of a skip: popped, leaving space before the "and"
    if (gap > 0.5) {
      if (chance(event, s.popChance)) { return { length: Math.min(s.popLength, gap), mute: true } }
      return { length: gap * s.legato, mute: false }
    }
    return { length: gap * s.tripletLegato, mute: true }
  }
  // two-feel half notes: ring through, or lift on the "and" of two
  if (gap >= 2) {
    if (chance(event, s.liftChance)) { return { length: 1.5, mute: true } }
    return { length: gap * s.legato, mute: false }
  }
  // a walking quarter (or longer): sometimes clipped short
  if (gap >= 1 && canClip) {
    const jump = nextNote ? Math.abs(Note.midi(nextNote) - Note.midi(event.note)) : 0
    const lean = jump >= 5 ? SHORT_BEFORE.leap : jump <= 2 ? SHORT_BEFORE.step : 1
    if (chance(event, s.shortChance * lean)) {
      return { length: Math.min(s.shortLength, gap), mute: true }
    }
  }
  // the same pitch again has to be stopped before it is plucked again
  if (nextNote === event.note) {
    return { length: gap * Math.min(s.legato, 0.8), mute: true }
  }
  if (event.breath && gap <= 1) { return { length: gap * MARKS.breath, mute: true } }
  if (event.crisp && gap <= 1) { return { length: gap * Math.min(s.legato, MARKS.crisp), mute: false } }
  return { length: gap * s.legato, mute: false }
}

export default { articulate, DEFAULTS }
