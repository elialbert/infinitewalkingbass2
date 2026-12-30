// Fills: the notes a walking bassist slips in between beats, on the swung
// "and" (the last triplet eighth) or as a triplet run into the next beat.
//
// Tuned against the FiloBass corpus (48 tracks, about 11,000 walking bars):
// about 29% of bars carry a fill, spread over all four beats rather than
// piled onto beat 4, and they come in stretches, busy for a few bars and
// then plain for a while, not at a steady rate. Most fills lead somewhere:
// the next beat's note played early, or a step into it.
//
// Triplets are pushed past the corpus rate (~10% of fills) on purpose: an
// arpeggio raked across three strings is too good a sound to keep rare.
import { Chord, Note } from 'tonal'
import utils from './utils.js'
import musicUtils from './musicUtils.js'
import { knobs, scaled } from './Knobs.js'
import { insideChromas } from './WalkScorer.js'

// The line is calm or busy for a few bars at a time: the percent of bars
// with a fill in each mood, and the percent chance of staying in it.
export const MOODS = {
  calm: { fill: 8, stay: 90 },
  busy: { fill: 72, stay: 78 }
}
// fills in a bar that has any (1.4 per fill bar in the corpus)
const COUNTS = [[1, 2, 3], [68, 27, 5]]
// which beat gets a fill (FiloBass: 12 / 8 / 9 / 12% of bars)
const BEAT_WEIGHTS = [12, 8, 9, 12]
// what a fill plays, in percent
export const KINDS = {
  anticipation: 18, // the next beat's note, early
  approach: 18,     // a half step into the next beat's note
  repeat: 15,       // the same note again, ghosted
  run: 17,          // two triplet notes walking into the next beat
  arpeggio: 27,     // two chord tones raked up or down across the strings;
                    // about half don't fit (the beat isn't a chord tone)
  octave: 5         // the octave, ghosted
}

// The story leans on all of this (see Story.js): a hot chorus gets into the
// busy mood more easily, stays there longer and plays more triplets and
// more than one fill a bar; a calm one the other way. ENERGY holds how far
// each moves from a calm tune (energy 0) to a shouting one (1), around the
// tuned values at 0.5.
const ENERGY = { fill: 0.5, calmStay: -10, busyStay: 8, triplets: 0.4 }
// the spice rack and the pedals add fills of their own, so the plain rate
// sits a little under the tuned one
const ENERGY_BASE = 0.9
const COUNTS_CALM = [80, 18, 2]
const COUNTS_HOT = [55, 35, 10]
// bars that lead across a boundary fill beat 4 more, and two-chord bars
// keep beat 1 clear
const LAUNCH_ROLES = ['turnaround', 'blues_pivot', 'modulate']
const LAUNCH_BEAT4 = 1.25
const SPLIT_BEAT1 = 0.6
// chance a bar answering the one before it in a harmonic sequence takes
// that bar's fills too
const SEQUENCE_FILLS = 35
const TRIPLETS = ['run', 'arpeggio']
// fills that lead into the next beat (the others are ghosted)
export const LEADS = ['anticipation', 'approach', 'run', 'arpeggio', 'tie', 'walkin']

// octave skips above this go down, and below it go up
const OCTAVE_UP_BELOW = Note.midi('A2')
const LOW = Note.midi(musicUtils.RANGE_LOW)
const HIGH = Note.midi(musicUtils.RANGE_HIGH)
const inRange = (m) => m >= LOW && m <= HIGH

const pickWeighted = (values, weights) => {
  const total = weights.reduce((a, b) => a + b, 0)
  let r = utils.random() * total
  for (let i = 0; i < values.length; i++) {
    r -= weights[i]
    if (r < 0) { return values[i] }
  }
  return values[values.length - 1]
}

// the chord tone nearest `from` in direction `dir`, a 3rd to a 5th away
// (about the next string over)
function toneFrom(from, dir, tones) {
  for (let d = 3; d <= 7; d++) {
    if (tones.has(((from + d * dir) % 12 + 12) % 12)) { return from + d * dir }
  }
  return null
}

// An arpeggio from the beat's note, which must be a chord tone: up or down
// through the next two chord tones, or root-5th-octave from the root. The
// last note should sit within a 4th of the next beat so the line carries
// on from it (never a leap up and a tritone back down); the closer, the
// likelier.
function arpeggio(main, next, chord) {
  const c = Chord.get(chord || '')
  const tones = new Set(c.notes.map(Note.chroma))
  if (!tones.has(main % 12)) { return null }
  const shapes = []
  for (const dir of [1, -1]) {
    const a = toneFrom(main, dir, tones)
    const b = a !== null && toneFrom(a, dir, tones)
    if (b) { shapes.push([a, b]) }
    if (Note.chroma(c.tonic) === main % 12 && tones.has((main + 7) % 12)) {
      shapes.push(dir > 0 ? [main + 7, main + 12] : [main - 5, main - 12])
    }
  }
  const fitting = shapes.filter(notes => notes.every(inRange) &&
    notes[1] !== next && Math.abs(notes[1] - next) <= 5)
  if (!fitting.length) { return null }
  return pickWeighted(fitting, fitting.map(notes => (6 - Math.abs(notes[1] - next)) ** 2))
}

// two notes of the chord's scale stepping into `next` from the side the
// line comes from, or null if they don't lie between the two beats
function scaleRun(main, next, dir, chord) {
  if (!chord) { return null }
  const inside = insideChromas(chord)
  const stepBefore = (from) => [1, 2].map(d => from - d * dir).find(m => inside.has(((m % 12) + 12) % 12))
  const near = stepBefore(next)
  const far = near === undefined ? undefined : stepBefore(near)
  if (far === undefined || (far - main) * dir <= 0) { return null }
  return [far, near]
}

// the fill notes (midi) after `main` leading to `next`, or null if this
// kind doesn't fit here; `chord` is the harmony under this beat
export function fillNotes(kind, main, next, chord) {
  const dir = Math.sign(next - main) || 1
  const fits = (notes) => notes.every(inRange) ? notes : null
  switch (kind) {
    case 'anticipation':
      return next === main ? null : fits([next])
    case 'approach': {
      // from the side the line is coming from, else from the other side
      const near = next - dir
      if (near !== main && inRange(near)) { return [near] }
      const far = next + dir
      return far !== main && inRange(far) ? [far] : null
    }
    case 'repeat':
      return [main]
    case 'octave':
      return fits([main < OCTAVE_UP_BELOW ? main + 12 : main - 12])
    case 'run': {
      if (Math.abs(next - main) < 2) { return null }
      const shapes = {
        chromatic: [next - 2 * dir, next - dir], // two half steps in
        enclosure: [next + dir, next - dir],     // above, below, then home
        scoop: [main, next - dir],               // the note again, then a half step in
        scale: scaleRun(main, next, dir, chord)  // two scale steps in
      }
      let notes = shapes[pickWeighted(['chromatic', 'enclosure', 'scoop', 'scale'], [42, 26, 17, 15])] || shapes.chromatic
      // a whole step apart, the chromatic run would start on the beat's own note
      if (notes[0] === main && notes !== shapes.scoop) { notes = shapes.enclosure }
      if (Math.abs(notes[0] - main) > 7) { return null }
      return fits(notes)
    }
    case 'arpeggio':
      return arpeggio(main, next, chord)
  }
  return null
}

// would this fill sit badly beside one already placed? The same ghosted
// repeat on two beats running, or the next beat's note played early and
// then again as the start of a scoop.
function clashes(bar, beatIdx, kind, notes, main) {
  const fillAt = (i) => {
    if (i < 0) { return bar.lastBar && bar.lastBar.lastFill ? bar.lastBar.lastFill : null }
    return bar.beats[i] ? bar.beats[i].fill : null
  }
  const before = fillAt(beatIdx - 1)
  const after = fillAt(beatIdx + 1)
  if (kind === 'repeat' && ((before && before.kind === 'repeat') || (after && after.kind === 'repeat'))) { return true }
  const scoop = (k, n, own) => k === 'run' && n[0] === own
  if (before && before.kind === 'anticipation' && scoop(kind, notes, main)) { return true }
  if (kind === 'anticipation' && after && after.kind === 'run' && after.midis && after.midis[0] === notes[0]) { return true }
  return false
}

// Decide the fills for a walking bar whose beats (and the next bar's first
// note) are chosen. Sets bar.mood, and beat.fill = { kind, notes } on the
// beats that get one; the notes are spelled note names. Beats in `reserved`
// (already spoken for: a rest, a tie, a figure of their own) get none.
export function planFills(bar, reserved = []) {
  const ctx = bar.ctx || {}
  const energy = ctx.energy === undefined ? 0.5 : ctx.energy
  const lean = energy - 0.5
  const before = bar.lastBar && bar.lastBar.mood
  let mood = before || 'calm'
  const stay = MOODS[mood].stay + lean * (mood === 'calm' ? ENERGY.calmStay : ENERGY.busyStay)
  if (before && utils.random() * 100 >= stay) {
    mood = mood === 'calm' ? 'busy' : 'calm'
  }
  bar.mood = mood
  const open = [0, 1, 2, 3].filter(b => !reserved.includes(b))

  const place = (beatIdx, wanted) => {
    const beat = bar.beats[beatIdx]
    const main = Note.midi(beat.note)
    const nextNote = beatIdx < 3 ? bar.beats[beatIdx + 1].note : bar.nextBarFirstNote
    const next = Note.midi(nextNote)
    if (main === null || next === null) { return }
    const kinds = Object.keys(KINDS)
    const under = bar.chordAt(beatIdx)
    const weight = (k) => KINDS[k] *
      (TRIPLETS.includes(k) ? (1 + lean * ENERGY.triplets) * (knobs.triplets || 1) : 1) *
      (k === 'anticipation' ? (knobs.syncopation || 1) : 1)
    // a kind that doesn't fit gives way to the next one that does, ending
    // with the repeat, which always fits; an arpeggio tries a run first,
    // to keep the triplet. A fill that would clash with its neighbour
    // gives way too, and if nothing is left the beat stays plain.
    const first = wanted || pickWeighted(kinds, kinds.map(weight))
    const order = [first, ...(first === 'arpeggio' ? ['run'] : []), 'anticipation', 'approach', 'repeat']
    for (const kind of order) {
      const notes = fillNotes(kind, main, next, under)
      if (!notes || clashes(bar, beatIdx, kind, notes, main)) { continue }
      // an arpeggio is spelled in the chord it outlines; other fills lean on
      // where they are going
      const chord = beatIdx === 3 && kind !== 'arpeggio' ? bar.nextChord : under
      beat.fill = {
        kind,
        midis: notes,
        notes: notes.map(m => musicUtils.spell(Note.fromMidi(m), bar.key, chord))
      }
      return
    }
  }

  // answering a bar in a harmonic sequence: its fills come along, sometimes
  const source = bar.sequenceFrom
  const echoed = source && source.beats ? source.beats.map((b, i) => b.fill && open.includes(i) ? [i, b.fill.kind] : null).filter(Boolean) : []
  if (echoed.length && utils.random() * 100 < SEQUENCE_FILLS) {
    echoed.forEach(([beatIdx, kind]) => place(beatIdx, KINDS[kind] ? kind : undefined))
    return
  }

  const chance = scaled(MOODS[mood].fill * (ENERGY_BASE + lean * ENERGY.fill), 'fills')
  if (utils.random() * 100 >= chance) { return }

  const counts = energy < 0.4 ? COUNTS_CALM : energy > 0.75 ? COUNTS_HOT : COUNTS[1]
  const count = pickWeighted(COUNTS[0], counts)
  const beatWeight = (b) => BEAT_WEIGHTS[b] *
    (b === 3 && LAUNCH_ROLES.includes(ctx.role) ? LAUNCH_BEAT4 : 1) *
    (b === 0 && bar.chord2 ? SPLIT_BEAT1 : 1)
  for (let n = 0; n < count && open.length; n++) {
    const beatIdx = pickWeighted(open, open.map(beatWeight))
    open.splice(open.indexOf(beatIdx), 1)
    place(beatIdx)
  }
}

export default { planFills, fillNotes, MOODS, KINDS, LEADS }
