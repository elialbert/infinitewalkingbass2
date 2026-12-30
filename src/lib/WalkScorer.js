// Chooses beats 2, 3 and 4 of a walking bar together: every reasonable
// candidate is generated, unplayable or unresolved ones are rejected, the
// rest are scored, and one is picked with a softmax over the scores.
//
// Works in midi numbers; Bar spells the result.
import { Chord, Interval, Note, Scale } from 'tonal'
import utils from './utils.js'
import musicUtils from './musicUtils.js'
import { knobs } from './Knobs.js'

const LOW = Note.midi(musicUtils.RANGE_LOW)
const HIGH = Note.midi(musicUtils.RANGE_HIGH)

// the mode a bassist hears over each chord quality; notes outside it (and
// outside the chord) are chromatic and must resolve by half step
const MODE = {
  'major seventh': 'major',
  'sixth': 'major',
  'major': 'major',
  'minor seventh': 'dorian',
  'minor': 'dorian',
  'dominant seventh': 'mixolydian',
  'diminished seventh': 'whole-half diminished',
  'diminished': 'whole-half diminished',
  'half-diminished': 'locrian #2',
  'minor sixth': 'melodic minor',
  'minor/major seventh': 'melodic minor'
}

// Vocabulary cells as degrees of the chord; '-' means an octave lower.
// A plain digit is the chord's own degree (3 is a minor 3rd over a minor
// chord); a degree with an accidental is absolute, counted from the major
// scale on the root (b3 is always 3 semitones up, b7 always 10), so a cell
// whose notes collapse over a chord (1-2-b3-3 over a minor one) drops out.
// A bar matching a cell's first three notes gets a bonus, all four a bigger one.
export const CELLS = {
  '1-2-3-5': ['1', '2', '3', '5'],
  '1-3-5-6': ['1', '3', '5', '6'],
  '1-7-6-5 down': ['1', '7-', '6-', '5-'],
  '1-5-8-7': ['1', '5', '8', '7'],
  '1-2-b3-3': ['1', '2', 'b3', '3'],
  '5-#5-6-7': ['5', '#5', '6', '7'],
  '3-2-1-7 down': ['3', '2', '1', '7-'],
  '1-5-3 down': ['1', '5-', '3-', '2-'],
  '1-8-7-6': ['1', '8', '7', '6'],
  '1-3-2-1': ['1', '3', '2', '1'],
  '1-b3-3-5': ['1', 'b3', '3', '5'],
  '1-5-6-b7': ['1', '5', '6', 'b7'],
  '1-b7-6-b6 down': ['1', 'b7-', '6-', 'b6-'],
  '5-3-2-1 down': ['5', '3', '2', '1'],
  '3-5-6-7': ['3', '5', '6', '7'],
  '1-3-2-b2': ['1', '3', '2', 'b2'],
  '1-5-#4-4': ['1', '5', '#4', '4'],
  '5-6-b7-7': ['5', '6', 'b7', '7']
}

// Stock figures: beats 2, 3 and 4 and the next bar's beat 1, in semitones
// above beat 1, by how far the next chord's root lies above this chord's
// (0 when the chord carries on). From FiloBass bars that start on the root;
// the value is the percent of those bars playing the figure. Most leave the
// root and then walk chromatically into the arrival (D E F F# into G7).
export const FIGURES = {
  0: { '4,5,6>7': 8.8, '-2,-3,-4>-5': 8.3, '-8,-7,-6>-5': 5.2, '-1,-2,-3>-5': 3.6 },
  2: { '7,12,13>14': 5.7, '2,3,1>2': 5.2, '-1,0,1>2': 4.5, '-8,-3,4>2': 3.5 },
  5: { '2,3,4>5': 18.2, '1,2,4>5': 5.7, '-2,-3,-5>-7': 4.0 },
  6: { '-1,-3,-5>-6': 6.5, '-2,-5,-2>-6': 6.0, '-8,-3,-5>-6': 4.0 },
  7: { '-2,-3,-4>-5': 13.5, '1,2,6>7': 11.6, '4,5,6>7': 8.4, '1,2,-4>-5': 5.1 },
  9: { '0,-1,-2>-3': 8.9, '0,-2,-2>-3': 7.0, '2,0,-2>-3': 6.2, '0,-1,-8>-3': 3.1, '2,7,10>9': 3.1 },
  10: { '7,12,11>10': 19.7, '-1,0,-1>-2': 9.1, '-5,-3,-7>-2': 7.6 },
  11: { '-9,-5,0>-1': 7.3, '3,2,0>-1': 6.5, '7,4,0>-1': 4.4, '4,7,12>11': 4.1, '-5,-8,-12>-13': 4.1, '-8,-5,0>-1': 3.9 }
}

// score weights; the softmax temperature sets how adventurous the pick is.
// Tuned against FiloBass (see scripts/analyze.js): real lines put chord
// tones on beat 2, arpeggiate (leaps between chord tones, the 3rd to the
// 7th included), and turn around in a third of their bars, rather than
// walking scales.
export const WEIGHTS = {
  temperature: 0.8,
  beat3ChordTone: 0.3,
  beat3Chromatic: -0.5,
  beat2ChordTone: 0.4,
  beat2Inside: 0.1,
  // a leap of a 4th to a 6th from one tone of a chord to another of the
  // same chord: an arpeggio, not a jump
  chordToneLeap: 1.15,
  approachHalfStep: 1.7,
  approachWholeStep: 1.0,
  // walking into a chord change: beats 3 and 4 both by half step, and not
  // giving the arrival away by playing its note on beat 3
  doubleChromatic: 0.3,
  beat3OnTarget: -1.5,
  // extra pull toward a half step (and a chromatic run in from beat 2) when
  // the bar resolves: per level of `resolve`, 1 for a V-I, 2 for home
  resolveHalfStep: 0.6,
  resolveDoubleChromatic: 0.2,
  homeChromaticRun: 0.6,
  approachFourthFifth: 0.6,
  approachThird: 0.3,
  approachLeap: -3,
  step: 0.6,
  third: -0.1,
  tritone: 0.4,
  leapOverFifth: -1.5,
  // an octave is a pop off the root or 5th on beat 2, and a jerk anywhere else
  octave: -0.8,
  octavePop: -0.1,
  repeat: -1.6,
  stepwiseRun: 0,
  reversal: -0.4,
  extraLeap: -1.5,
  sameShape: -1.5,
  splitRoot: 2.5,
  cellStart: 1,
  cellWhole: 0.5,
  // per 10% of FIGURES share
  figure: 1,
  // into the second chord of a split bar, like into a new bar
  splitHalfStep: 1.1,
  splitWholeStep: 0.6,
  splitFourthFifth: 0.4,
  splitTritone: -1,
  splitCell: 0.5,
  // across the barline: not straight back to the note just left, not a
  // second big leap, and a chromatic arrival carries on the same way
  barlineBounceBack: -1.5,
  barlineDoubleLeap: -0.7,
  barlineMomentum: 0.25,
  // the bar leans the way its phrase is heading, and toward the register
  // the tune is in (both gentle: the chords come first)
  arcBias: 0.4,
  registerPull: 0.05,
  registerMax: 0.4,
  // the color tones of a dominant resolving to a minor chord (b9, b13),
  // and its natural 13, which rubs against where it is going
  color: 0.3,
  avoid: -0.3,
  // a harmonic sequence answered with the same shape: its opening, and all of it
  sequenceStart: 1.6,
  sequenceEcho: 2.2,
  // a shape already played in this tune
  tuneShape: 0.3
}

const APPROACHES = [-1, 1, -2, 2, -5, 7, -7, 5, -3, 3, -4, 4]

const ABSOLUTE = { 'b2': 1, 'b3': 3, '#4': 6, '#5': 8, 'b6': 8, 'b7': 10 }

// semitones above the root for each degree token over this chord
export function degrees(chord) {
  const c = Chord.get(chord)
  const tones = c.intervals.map(Interval.semitones)
  const mode = Scale.get(`${c.tonic} ${MODE[c.type] || 'major'}`).intervals.map(Interval.semitones)
  const seven = mode.length === 7 ? mode : [0, 2, tones[1] ?? 4, 5, tones[2] ?? 7, 9, tones[3] ?? 11]
  return {
    '1': 0, '2': seven[1], '3': tones[1] ?? seven[2], '4': seven[3],
    '5': tones[2] ?? seven[4], '6': seven[5],
    '7': tones[3] >= 10 ? tones[3] : seven[6], '8': 12,
    ...ABSOLUTE
  }
}

function tokenSemis(degs, token) {
  return token.endsWith('-') ? degs[token.slice(0, -1)] - 12 : degs[token]
}

const MINOR_TYPES = ['minor seventh', 'minor', 'minor sixth', 'minor/major seventh', 'half-diminished']
const chroma = (note) => Note.chroma(note)

// The scale a chord takes from its place in the key and from where it is
// going: { mode, color, avoid }. A IIIm7 and a VIm7 keep to the key
// (phrygian, aeolian) where a IIm7 is dorian; a dominant going down a half
// step is lydian dominant. A dominant resolving down a 5th to a minor
// chord gets b9 and b13 as `color`: not inside (they still leave by half
// step) but wanted, with the natural 13 to `avoid`.
function functionOf(c, key, dest) {
  const root = chroma(c.tonic)
  const d = dest ? Chord.get(dest) : null
  const move = d && d.tonic ? (chroma(d.tonic) - root + 12) % 12 : null
  const rel = key ? (root - chroma(key) + 12) % 12 : null
  const plain = { mode: MODE[c.type] || 'major', color: [], avoid: [] }
  if (c.type === 'minor seventh' || c.type === 'minor') {
    if (rel === 4) { return { ...plain, mode: 'phrygian' } }
    if (rel === 9) { return { ...plain, mode: 'aeolian' } }
    const toFlatSix = move === 8 && d.type === 'dominant seventh'
    const toMinorFour = move === 5 && MINOR_TYPES.includes(d.type)
    if (rel === 0 && (toFlatSix || toMinorFour)) { return { ...plain, mode: 'aeolian' } }
    return plain
  }
  if (c.type === 'dominant seventh' && move !== null && dest !== c.symbol) {
    if (move === 5 && MINOR_TYPES.includes(d.type)) {
      return { ...plain, color: [(root + 1) % 12, (root + 8) % 12], avoid: [(root + 9) % 12] }
    }
    if (move === 11) { return { ...plain, mode: 'lydian dominant' } }
  }
  return plain
}

const harmonies = new Map()

// what counts as a chord tone, inside, and a vocabulary cell over one
// chord, in `key`, on its way to `dest` (both optional)
function harmony(chord, key, dest) {
  const id = `${chord}|${key || ''}|${dest || ''}`
  if (harmonies.has(id)) { return harmonies.get(id) }
  const c = Chord.get(chord)
  const fn = functionOf(c, key, dest)
  const chordChromas = new Set(c.notes.map(Note.chroma))
  const inside = new Set(chordChromas)
  Scale.get(`${c.tonic} ${fn.mode}`).notes.forEach(n => inside.add(Note.chroma(n)))
  const degs = degrees(chord)
  // a cell must be spelled out over this chord, with no note played twice
  // running (b3 then 3 over a minor chord)
  const cells = Object.entries(CELLS)
    .map(([name, tokens]) => [name, tokens.map(t => tokenSemis(degs, t))])
    .filter(([, semis]) => semis.every((v, i) => Number.isFinite(v) && v !== semis[i - 1]))
  const h = {
    rootChroma: Note.chroma(c.tonic), chordChromas, inside, cells,
    color: new Set(fn.color), avoid: new Set(fn.avoid)
  }
  harmonies.set(id, h)
  return h
}

// the pitch classes a chord's plain mode (and the chord) holds
export function insideChromas(chord) {
  return harmony(chord).inside
}

class WalkScorer {
  // chord2, if given, sounds on beats 3 and 4. `key` and `nextChord` (the
  // chord after this bar) let each chord take the scale of its function.
  constructor(chord, chord2, { key, nextChord } = {}) {
    this.split = !!chord2
    const first = harmony(chord, key, chord2 || nextChord)
    const second = chord2 ? harmony(chord2, key, nextChord) : first
    Object.assign(this, first)
    // the harmony under beats 1 to 4
    this.byBeat = [first, first, second, second]
  }

  isChordTone(midi, beat = 0) { return this.byBeat[beat].chordChromas.has(midi % 12) }
  isInside(midi, beat = 0) { return this.byBeat[beat].inside.has(midi % 12) }

  // all candidate [beat2, beat3, beat4] from beat 1 toward the next bar's
  // beat 1. `pins` may fix beat2 or beat3 (midi); `cap` is the widest
  // beat 3 to 4 (a 5th: nothing jumps into the barline).
  candidates(first, target, { beat2, beat3, cap = 7 } = {}) {
    const result = []
    const inRange = (m) => m >= LOW && m <= HIGH
    for (let b2 = first - 7; b2 <= first + 7; b2++) {
      if (!inRange(b2) || (beat2 !== undefined && b2 !== beat2)) { continue }
      const outside2 = !this.isInside(b2, 1)
      const entry = Math.abs(b2 - first)
      for (let b3 = b2 - 7; b3 <= b2 + 7; b3++) {
        if (!inRange(b3) || (beat3 !== undefined && b3 !== beat3)) { continue }
        // a chromatic note arrives by step and leaves by half step; from a
        // minor 3rd away only as an enclosure, turning back (A, F#, G)
        if (outside2) {
          if (Math.abs(b3 - b2) !== 1 || entry > 3) { continue }
          if (entry === 3 && Math.sign(b3 - b2) === Math.sign(b2 - first)) { continue }
        }
        if (!this.isInside(b3, 2) && Math.abs(b3 - b2) > 4) { continue }
        // the second chord of a split bar arrives on a fresh chord tone
        if (this.split && (!this.isChordTone(b3, 2) || b3 === b2)) { continue }
        APPROACHES.forEach(a => {
          const b4 = target + a
          if (!inRange(b4) || Math.abs(b4 - b3) > cap) { return }
          if (!this.isInside(b3, 2) && Math.abs(b4 - b3) !== 1) { return }
          // an outside beat 4 must lead into the target by step
          if (!this.isInside(b4, 3) && (Math.abs(a) > 2 || Math.abs(b4 - b3) > 5)) { return }
          result.push([b2, b3, b4])
        })
      }
    }
    return result
  }

  // the cell this bar plays, if any: [name, wholeCellMatched]. A whole
  // cell wins over one that only shares its opening. `target` (the next
  // bar's beat 1) is needed for the split-bar cells.
  matchCell(notes, target) {
    if (this.split) { return this.matchSplitCell(notes, target) }
    let opening = null
    for (const [name, semis] of this.cells) {
      const root = notes[0] - semis[0]
      if ((root - this.rootChroma) % 12 !== 0) { continue }
      if (notes[1] === root + semis[1] && notes[2] === root + semis[2]) {
        if (notes[3] === root + semis[3]) { return [name, true] }
        opening = opening || name
      }
    }
    return [opening, false]
  }

  // Two-chord bars have their own grammar: root, then the 3rd or 5th, then
  // the second root and a half step out; or half steps into both arrivals.
  matchSplitCell(notes, target) {
    const [b1, b2, b3, b4] = notes
    const second = this.byBeat[2]
    if (target === undefined || b1 % 12 !== this.rootChroma || b3 % 12 !== second.rootChroma) { return [null, false] }
    if (Math.abs(target - b4) !== 1) { return [null, false] }
    if (Math.abs(b3 - b2) === 1) { return ['R-half | R-half', true] }
    if (b2 % 12 !== this.rootChroma && this.isChordTone(b2, 1)) {
      return [(b2 - b1 + 12) % 12 === 7 ? 'R-5 | R-half' : 'R-3 | R-half', true]
    }
    return [null, false]
  }

  // context: { change: the next bar brings a new chord, resolve: 0 none,
  // 1 a dominant resolving, 2 coming home (section start or tonic),
  // motion: semitones from this chord's root up to the next chord's,
  // prev: the beat 4 before this bar (midi), direction: 'up' | 'down' the
  // way the bar is heading, register: the midi the tune is centered on now,
  // sequenceShape: the shape of the bar this one answers in a harmonic
  // sequence, tuneShapes: a Set of shapes already played in this tune }
  score(first, cand, target, recentShapes, context = {}) {
    const W = WEIGHTS
    const resolve = context.resolve || 0
    const notes = [first, ...cand]
    const [b2, b3, b4] = cand
    let s = 0

    if (this.isChordTone(b3, 2)) { s += W.beat3ChordTone } else if (this.byBeat[2].color.has(b3 % 12)) { s += W.color } else if (!this.isInside(b3, 2)) { s += W.beat3Chromatic }
    if (this.split && b3 % 12 === this.byBeat[2].rootChroma) { s += W.splitRoot }
    if (this.isChordTone(b2, 1)) { s += W.beat2ChordTone } else if (this.isInside(b2, 1)) { s += W.beat2Inside }
    if (this.byBeat[1].color.has(b2 % 12)) { s += W.color }
    if (this.byBeat[1].avoid.has(b2 % 12)) { s += W.avoid }
    if (this.byBeat[2].avoid.has(b3 % 12)) { s += W.avoid }

    const approach = Math.abs(target - b4)
    if (approach === 1) { s += W.approachHalfStep }
    else if (approach === 2) { s += W.approachWholeStep }
    else if (approach === 5 || approach === 7) { s += W.approachFourthFifth }
    else if (approach === 3 || approach === 4) { s += W.approachThird }
    else { s += W.approachLeap }

    // beat 2 into the second chord is an approach too
    if (this.split) {
      const into = Math.abs(b3 - b2)
      if (into === 1) { s += W.splitHalfStep }
      else if (into === 2) { s += W.splitWholeStep }
      else if (into === 5 || into === 7) { s += W.splitFourthFifth }
      else if (into === 6) { s += W.splitTritone }
    }

    const half = (from, to) => to - from === 1 || to - from === -1
    const sameWay = Math.sign(b4 - b3) === Math.sign(target - b4)
    const doubleChromatic = approach === 1 && half(b3, b4) && sameWay
    if (context.change) {
      if (doubleChromatic) { s += W.doubleChromatic }
      if ((b3 - target) % 12 === 0) { s += W.beat3OnTarget }
    }
    if (resolve) {
      if (approach === 1) { s += W.resolveHalfStep * resolve }
      if (doubleChromatic) { s += W.resolveDoubleChromatic * resolve }
      if (resolve === 2 && doubleChromatic && half(b2, b3) && Math.sign(b3 - b2) === Math.sign(b4 - b3)) {
        s += W.homeChromaticRun
      }
    }

    const steps = [b2 - first, b3 - b2, b4 - b3]
    steps.forEach((d, i) => {
      const a = Math.abs(d)
      const oneChord = this.byBeat[i] === this.byBeat[i + 1]
      if (a >= 5 && a <= 9 && oneChord && this.isChordTone(notes[i], i) && this.isChordTone(notes[i + 1], i + 1)) { s += W.chordToneLeap }
      if (a === 0) { s += W.repeat }
      else if (a <= 2) { s += W.step }
      else if (a <= 4) { s += W.third }
      else if (a === 6) { s += W.tritone }
      else if (a === 12) {
        const fromRoot = (notes[i] - this.rootChroma) % 12
        s += i === 0 && (fromRoot === 0 || fromRoot === 7) ? W.octavePop : W.octave
      }
      else if (a > 7) { s += W.leapOverFifth }
    })
    // one leap of a 4th or more gives a bar shape; more makes it jumpy
    const leaps = steps.filter(d => Math.abs(d) >= 5).length
    if (leaps > 1) { s += W.extraLeap * (leaps - 1) }
    if (steps[0] * steps[1] < 0) { s += W.reversal }
    const oneWay = steps.every(d => d > 0) || steps.every(d => d < 0)
    if (oneWay && steps.every(d => Math.abs(d) <= 2)) { s += W.stepwiseRun }

    const shape = steps.join(',')
    const answered = context.sequenceShape ? context.sequenceShape.split(',').map(Number) : null
    if (answered && answered[0] === steps[0] && answered[1] === steps[1]) {
      s += answered[2] === steps[2] ? W.sequenceEcho : W.sequenceStart
    } else if (recentShapes.includes(shape)) {
      s += W.sameShape
    } else if (context.tuneShapes && context.tuneShapes.has(shape)) {
      s += W.tuneShape
    }

    // the barline: context.prev is the note that led into this bar
    if (typeof context.prev === 'number') {
      const into = first - context.prev
      if (b2 === context.prev && into !== 0 && Math.abs(into) <= 2) { s += W.barlineBounceBack }
      if (Math.abs(into) >= 5 && Math.abs(steps[0]) >= 5) {
        const arpeggio = Math.sign(into) === Math.sign(steps[0]) && this.isChordTone(first, 0) && this.isChordTone(b2, 1)
        if (!arpeggio) { s += W.barlineDoubleLeap }
      }
      if (Math.abs(into) === 1 && Math.sign(steps[0]) === Math.sign(into) && Math.abs(steps[0]) <= 4) { s += W.barlineMomentum }
    }

    // an up bar swells above the straight line from this beat 1 to the
    // next, a down bar dips below it
    if (context.direction) {
      const way = context.direction === 'up' ? 1 : -1
      const mid = (b2 + b3) / 2 - (first + target) / 2
      if (mid * way > 0 || (mid === 0 && steps[0] * way > 0)) { s += W.arcBias }
    }
    if (typeof context.register === 'number') {
      const off = Math.abs((b2 + b3 + b4) / 3 - context.register) - 5
      if (off > 0) { s -= Math.min(W.registerMax, W.registerPull * off) }
    }

    // context.motion: semitones from this chord's root up to the next one's
    if (!this.split && context.motion !== undefined && first % 12 === this.rootChroma) {
      const share = (FIGURES[context.motion] || {})[`${b2 - first},${b3 - first},${b4 - first}>${target - first}`]
      if (share) { s += W.figure * share / 10 }
    }

    const [cell, whole] = this.matchCell(notes, target)
    if (cell) { s += this.split ? W.splitCell : W.cellStart + (whole ? W.cellWhole : 0) }
    if (knobs.chromatic) {
      s += knobs.chromatic * cand.filter((m, i) => !this.isInside(m, i + 1)).length
    }
    return s
  }

  // pick beats 2-4; returns { notes: [b2, b3, b4] as midi, shape, cell,
  // pinned }. context.pins = { beat2, beat3 } asks for those notes; if no
  // candidate has them the bar is chosen freely (pinned: false), and if the
  // 5th into the barline leaves nothing, with the old octave of room.
  choose(first, target, recentShapes = [], context = {}) {
    const pins = context.pins && (context.pins.beat2 !== undefined || context.pins.beat3 !== undefined) ? context.pins : null
    let cands = pins ? this.candidates(first, target, pins) : []
    const pinned = cands.length > 0
    if (!pinned) { cands = this.candidates(first, target) }
    if (cands.length === 0) { cands = this.candidates(first, target, { cap: 12 }) }
    if (cands.length === 0) { return null }
    const scores = cands.map(c => this.score(first, c, target, recentShapes, context))
    const top = Math.max(...scores)
    const temperature = WEIGHTS.temperature * knobs.adventure
    const weights = scores.map(s => Math.exp((s - top) / temperature))
    const total = weights.reduce((a, b) => a + b, 0)
    let r = utils.random() * total
    let idx = 0
    while (idx < weights.length - 1 && r >= weights[idx]) { r -= weights[idx]; idx++ }
    const chosen = cands[idx]
    const steps = [chosen[0] - first, chosen[1] - chosen[0], chosen[2] - chosen[1]]
    return { notes: chosen, shape: steps.join(','), cell: this.matchCell([first, ...chosen], target)[0], pinned }
  }
}

export default WalkScorer
