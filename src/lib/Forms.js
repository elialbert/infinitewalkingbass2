// Song forms as sections of bars; each bar holds one chord or two (two
// beats each). Chords are roman numerals until `build` puts them in a key.
import { Chord, Interval, Note, Progression } from 'tonal'
import utils from './utils.js'
import musicUtils from './musicUtils.js'

const r = (s) => s.split(' | ').map(bar => bar.split(' '))

const BLUES = r('I7 | IV7 | I7 | Vm7 I7 | IV7 | #IVo7 | I7 | VI7 | IIm7 | V7 | I7 VI7 | IIm7 V7')
const MINOR_BLUES = r('Im7 | IVm7 | Im7 | Im7 | IVm7 | IVm7 | Im7 | Im7 | bVI7 | V7 | Im7 | IIm7b5 V7')
const RHYTHM_A = r('IMaj7 VIm7 | IIm7 V7 | IIIm7 VI7 | IIm7 V7 | I7 | IVMaj7 #IVo7 | IMaj7 VI7 | IIm7 V7')
const RHYTHM_B = r('III7 | III7 | VI7 | VI7 | II7 | II7 | V7 | V7')
const STANDARD_A = r('IMaj7 | VIm7 | IIm7 | V7 | IIIm7 | VI7 | IIm7 | V7')
const STANDARD_B = r('Vm7 | I7 | IVMaj7 | IVMaj7 | IVm7 | bVII7 | IIm7 | V7')
const BIRD_BLUES = r('I7 | VIIm7b5 III7 | VIm7 II7 | Vm7 I7 | IV7 | IVm7 bVII7 | IIIm7 VI7 | bIIIm7 bVI7 | IIm7 | V7 | I7 VI7 | IIm7 V7')
// around the circle of fifths and into the relative minor (Autumn Leaves)
const MINOR_STANDARD_A = r('IIm7 | V7 | IMaj7 | IVMaj7 | VIIm7b5 | III7 | VIm7 | VIm7')
const MINOR_STANDARD_B = r('VIIm7b5 | III7 | VIm7 | VIm7 | IIm7 | V7 | IMaj7 | VIIm7b5 III7')
// one chord for eight bars, then the same a half step up (So What)
const MODAL_A = r('Im7 | Im7 | Im7 | Im7 | Im7 | Im7 | Im7 | Im7')
const MODAL_B = r('bIIm7 | bIIm7 | bIIm7 | bIIm7 | bIIm7 | bIIm7 | bIIm7 | bIIm7')

// name -> [sections as [part, bars]], how many choruses to stay in a key,
// and how often the form is picked (the weights are relative: they need
// not add up to anything)
export const FORMS = {
  'blues': { sections: [['blues', BLUES]], choruses: 4, weight: 30, blues: true },
  'minor blues': { sections: [['blues', MINOR_BLUES]], choruses: 4, weight: 15, blues: true },
  'bird blues': { sections: [['blues', BIRD_BLUES]], choruses: 4, weight: 12, blues: true },
  'minor standard': {
    sections: [['a', MINOR_STANDARD_A], ['a', MINOR_STANDARD_A], ['b', MINOR_STANDARD_B], ['a', MINOR_STANDARD_A]], choruses: 2, weight: 15
  },
  'modal': {
    sections: [['a', MODAL_A], ['a', MODAL_A], ['b', MODAL_B], ['a', MODAL_A]], choruses: 2, weight: 12, modal: true
  },
  'rhythm changes': {
    sections: [['a', RHYTHM_A], ['a', RHYTHM_A], ['b', RHYTHM_B], ['a', RHYTHM_A]], choruses: 2, weight: 20
  },
  'AABA': {
    sections: [['a', STANDARD_A], ['a', STANDARD_A], ['b', STANDARD_B], ['a', STANDARD_A]], choruses: 2, weight: 20
  },
  // the original form: two random progressions laid out A (8) B (12) A (8)
  'ABA': { sections: null, choruses: 2, weight: 15 }
}

export function chooseForm() {
  const names = Object.keys(FORMS)
  let r = utils.random() * names.reduce((sum, n) => sum + FORMS[n].weight, 0)
  for (const name of names) {
    r -= FORMS[name].weight
    if (r < 0) { return name }
  }
  return names[names.length - 1]
}

// how many sections a chorus of the form has
export function sectionCount(name) {
  return FORMS[name].sections ? FORMS[name].sections.length : 3
}

// spread a progression's chords over a section's bars (each chord 1-4 bars)
function spreadOverBars(progression, barCount) {
  const layouts = {
    8: { 3: [2, 2, 4], 4: [2, 2, 2, 2], 6: [2, 2, 1, 1, 1, 1] },
    12: { 3: [4, 4, 4], 4: [3, 3, 3, 3], 6: [2, 2, 2, 2, 2, 2] }
  }
  const counts = layouts[barCount][progression.length]
  return progression.flatMap((chord, i) => Array(counts[i]).fill([chord]))
}

function inKey(key, bars) {
  return bars.map(bar => musicUtils.prepProgression(Progression.fromRomanNumerals(key, bar)))
}

const isDominant = (c) => Chord.get(c).type === 'dominant seventh'
const rootOf = (c) => Chord.get(c).tonic
const resolvesTo = (from, to) => to && Interval.semitones(Interval.distance(rootOf(from), rootOf(to))) % 12 === 5

// same quality, root moved by `interval`, spelled sensibly
function moveChord(chord, interval) {
  const c = Chord.get(chord)
  const root = Note.simplify(Note.transpose(c.tonic, interval))
  return musicUtils.prepProgression([root + chord.slice(c.tonic.length)])[0]
}

// Reharmonize like a bassist would: a dominant resolving down a 5th may
// become its tritone substitute, and a two-bar ii-V may side-slip a half
// step up first. `chance` scales both. Options:
//   keepFirst  leave the first bar alone (the chorus before was led into it)
//   advanced   also the later-chorus moves: a passing diminished between a
//              chord and the one a whole step above it (CMaj7 C#o7 | Dm7),
//              and the backdoor (Fm7 | Bb7 for Dm7 | G7 into CMaj7)
export function substitute(bars, key, chance = 1, { keepFirst = false, advanced = false } = {}) {
  const tonic = Note.chroma(key)
  const out = bars.map(bar => bar.slice())
  const flat = () => out.flatMap((bar, b) => bar.map((chord, i) => ({ b, i, chord })))
  flat().forEach((slot, n, all) => {
    const next = all[n + 1]
    // the tonic's own dominant (bar 1 of a blues) is home, not an approach
    if (next && isDominant(slot.chord) && resolvesTo(slot.chord, next.chord) &&
        Note.chroma(rootOf(slot.chord)) !== tonic && !(keepFirst && n === 0) &&
        utils.random() < 0.2 * chance) {
      out[slot.b][slot.i] = moveChord(slot.chord, '5d')
    }
  })
  for (let b = keepFirst ? 1 : 0; b < out.length - 1; b++) {
    const [ii, V] = [out[b], out[b + 1]]
    if (ii.length === 1 && V.length === 1 && Chord.get(ii[0]).type === 'minor seventh' &&
        isDominant(V[0]) && resolvesTo(ii[0], V[0]) && utils.random() < 0.12 * chance) {
      out[b] = [moveChord(ii[0], '2m'), moveChord(V[0], '2m')]
      out[b + 1] = [ii[0], V[0]]
      b++
    }
  }
  if (!advanced) { return out }
  const up = (from, to) => (Note.chroma(rootOf(to)) - Note.chroma(rootOf(from)) + 12) % 12
  const passing = (chord) => musicUtils.prepProgression([`${Note.simplify(Note.transpose(rootOf(chord), '1A'))}o7`])[0]
  for (let b = 0; b < out.length - 1; b++) {
    const [here, next] = [out[b], out[b + 1]]
    // the backdoor: a ii-V into the major tonic, from its minor IV instead
    const after = out[b + 2]
    if (here.length === 1 && next.length === 1 && after && Chord.get(here[0]).type === 'minor seventh' &&
        isDominant(next[0]) && resolvesTo(here[0], next[0]) && resolvesTo(next[0], after[0]) &&
        Note.chroma(rootOf(after[0])) === tonic && Chord.get(after[0]).type === 'major seventh' &&
        !(keepFirst && b === 0) && utils.random() < 0.1 * chance) {
      out[b] = [moveChord(here[0], '3m')]
      out[b + 1] = [moveChord(next[0], '3m')]
      b++
      continue
    }
    // a diminished chord between two chords a whole step apart, in place of
    // whatever filled the second half of the bar
    const first = here[0]
    const minorNext = Chord.get(next[0]).type === 'minor seventh'
    if (minorNext && up(first, next[0]) === 2 && !isDominant(first) && Chord.get(first).type !== 'diminished seventh' &&
        utils.random() < 0.15 * chance) {
      out[b] = [first, passing(first)]
    }
  }
  return out
}

// Borrowed turnarounds for the last two bars before a return to the tonic:
// Tadd Dameron's (Lady Bird), and dominants falling by half steps. `dominant`
// is for a blues, where the tonic is a dominant chord.
export const TURNAROUNDS = {
  major: [r('IMaj7 bIIIMaj7 | bVIMaj7 bIIMaj7'), r('IIIm7 bIII7 | IIm7 bII7')],
  dominant: [r('I7 bIII7 | bVI7 bII7'), r('I7 bIII7 | II7 bII7')]
}

export function turnaround(key, dominant) {
  return inKey(key, utils.randFromArray(dominant ? TURNAROUNDS.dominant : TURNAROUNDS.major))
}

// sections for `name` in `key`: [{ part, bars: [[chord] | [chord, chord]] }].
// `options` is false for the chart as written, or { chance, advanced } for
// how freely it is reharmonized (see `substitute`).
export function build(name, key, progA, progB, options = {}) {
  if (name === 'ABA') {
    const a = spreadOverBars(progA, 8)
    const b = spreadOverBars(progB, 12)
    return [['a', a], ['b', b], ['a', a]].map(([part, bars]) => ({ part, bars }))
  }
  const reharmonize = options !== false
  const { chance = 1, advanced = false } = options || {}
  return FORMS[name].sections.map(([part, bars], i) => {
    const concrete = inKey(key, bars)
    if (!reharmonize) { return { part, bars: concrete } }
    // a modal tune has no cadences to dress up; now and then the last bar
    // of an A leans a half step up on its way out
    if (FORMS[name].modal) {
      const lean = part === 'a' && utils.random() < 0.25 * chance
      if (lean) { concrete[concrete.length - 1] = [concrete[0][0], moveChord(concrete[0][0], '2m')] }
      return { part, bars: concrete }
    }
    return { part, bars: substitute(concrete, key, chance, { keepFirst: i === 0, advanced }) }
  })
}

export default { FORMS, TURNAROUNDS, chooseForm, sectionCount, build, substitute, turnaround }
