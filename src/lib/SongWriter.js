import Section from './Section.js'
import musicUtils from './musicUtils.js'
import Forms, { FORMS, sectionCount } from './Forms.js'
import Memory from './Memory.js'
import Story from './Story.js'
import Delights from './Delights.js'
import utils from './utils.js'
import { newPersona, stepPersona, setPersona } from './Knobs.js'
import { Chord, Note } from 'tonal'

const KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F']
// Where the next tune goes, as steps along KEYS (the circle of fifths) and
// how often: up a 5th, up a 4th, up a half step, up a minor 3rd. A key
// already visited is passed over until all twelve have been played.
const MODULATIONS = [[1, 50], [11, 25], [7, 15], [9, 10]]

// How freely the chart is reharmonized: lightly the first time through, so
// the tune's own harmony is heard first; more, and with more kinds of
// substitution, from the third chorus or when the tune is hot.
const REHARM = { first: 0.4, later: 1.5, hot: 0.7 }
// percent chance a turnaround home is played on borrowed chords (see
// Delights.js; it counts as a spice move)
const TURNAROUND_CHANCE = 50

// Two-bar gestures, in percent of the places they fit: over a chord held
// for two bars, one sweep through both or the line cliche 1 7 6 5; over a
// ii-V in two bars, a line walked into the V's 3rd or 5th instead of its root.
const GESTURES = { held: 45, cliche: 40, iiV: 25 }
// A bar that repeats the harmony before it at another pitch (a harmonic
// sequence) may answer with the same shape: percent chance, and how many
// bars running at most
const SEQUENCE = { chance: 40, run: 2 }

const chance = (percent) => utils.random() * 100 < percent
const rootChroma = (chord) => Note.chroma(Chord.get(chord).tonic)

// One chorus. Passing the previous chorus keeps the key and form for the
// form's set number of choruses, then moves to another key, and carries
// the line across the chorus boundary.
class SongWriter {
  constructor(songIdx, prev = null, formName = null) {
    this.keys = KEYS
    if (prev) {
      Object.assign(this, prev.next)
      this.carryOver = prev.lastBarSummary()
      // bars played since the start, and since this tune began
      this.barOffset = prev.barOffset + prev.bars().length
      this.tuneOffset = this.chorusInKey === 0 ? 0 : prev.tuneOffset + prev.bars().length
      // the player leans a little further toward this tune's bassist, or
      // on a new tune turns toward another
      this.persona = stepPersona(prev.persona, this.chorusInKey === 0)
    } else {
      this.keyIdx = (songIdx || 0) % KEYS.length
      this.formName = formName || Forms.chooseForm()
      this.chorusInKey = 0
      this.chordProgA = musicUtils.chooseProgression(KEYS[this.keyIdx])
      this.chordProgB = musicUtils.chooseProgression(KEYS[this.keyIdx])
      this.barOffset = 0
      this.tuneOffset = 0
      this.visited = [this.keyIdx]
      this.persona = newPersona()
    }
    this.key = KEYS[this.keyIdx]
    this.chorusesInKey = FORMS[this.formName].choruses
    // what has been played on this tune, and the shape it is taking, kept
    // until the key changes
    this.memory = this.memory || new Memory()
    this.story = this.story || new Story(this.formName, this.chorusesInKey, sectionCount(this.formName))
    // the spice rack outlives the tune
    this.delights = this.delights || new Delights()
    this.next = this.planNext()
    this.beatCounter = 0
  }

  // the following chorus: same tune again, or a new key and form
  planNext() {
    if (this.chorusInKey + 1 < this.chorusesInKey) {
      return { keyIdx: this.keyIdx, formName: this.formName, chorusInKey: this.chorusInKey + 1,
        chordProgA: this.chordProgA, chordProgB: this.chordProgB, memory: this.memory,
        story: this.story, delights: this.delights, visited: this.visited }
    }
    const { keyIdx, visited } = this.nextKey()
    return { keyIdx, visited, formName: Forms.chooseForm(), chorusInKey: 0,
      chordProgA: musicUtils.chooseProgression(KEYS[keyIdx]),
      chordProgB: musicUtils.chooseProgression(KEYS[keyIdx]),
      memory: null, story: null, delights: this.delights }
  }

  // the key of the next tune: one of the MODULATIONS not yet visited, or
  // failing that the nearest unvisited key round the circle
  nextKey() {
    const visited = this.visited.length >= KEYS.length ? [this.keyIdx] : this.visited
    const at = (step) => (this.keyIdx + step) % KEYS.length
    const open = MODULATIONS.filter(([step]) => !visited.includes(at(step)))
    let keyIdx
    if (open.length) {
      let r = utils.random() * open.reduce((sum, [, weight]) => sum + weight, 0)
      keyIdx = at(open[open.length - 1][0])
      for (const [step, weight] of open) {
        r -= weight
        if (r < 0) { keyIdx = at(step); break }
      }
    } else {
      keyIdx = KEYS.map((_, step) => at(step + 1)).find(k => !visited.includes(k))
    }
    return { keyIdx, visited: [...visited, keyIdx] }
  }

  get lastChorusInKey() {
    return this.chorusInKey === this.chorusesInKey - 1
  }

  nextSection(sectionIdx) {
    return this.sections()[sectionIdx + 1]
  }

  prevSection(sectionIdx) {
    return this.sections()[sectionIdx - 1]
  }

  // this chorus's place in the whole performance, in bars, and how many
  // spice moves it may hold: one if it is calm, two if not
  chorusSpan() {
    const count = this.barCount || this.bars().length
    return { start: this.barOffset, end: this.barOffset + count, budget: this.story.chorusEnergy(this.chorusInKey) < 0.45 ? 1 : 2 }
  }

  generate() {
    setPersona(this.persona.vector)
    const n = this.next
    const nextKey = KEYS[n.keyIdx]
    // the chord the next chorus starts on, so the last bar leads into it
    // (a reharmonized chart keeps its first chord, so this holds)
    this.nextChorusChord = Forms.build(n.formName, nextKey, n.chordProgA, n.chordProgB, false)[0].bars[0][0]
    const hot = this.story.chorusEnergy(this.chorusInKey) > REHARM.hot
    const freedom = this.chorusInKey === 0 ? REHARM.first : (this.chorusInKey >= 2 || hot) ? REHARM.later : 1
    const forms = Forms.build(this.formName, this.key, this.chordProgA, this.chordProgB, { chance: freedom, advanced: freedom > 1 })
    this.barCount = forms.reduce((sum, section) => sum + section.bars.length, 0)
    this.reharmonized = []
    this.borrowTurnarounds(forms)
    if (this.lastChorusInKey) {
      // modulate: a ii-V of the next chorus's first chord in the last bar
      const target = Chord.get(this.nextChorusChord).tonic
      const last = forms[forms.length - 1].bars
      last[last.length - 1] = musicUtils.prepProgression([
        `${Note.simplify(Note.transpose(target, '2M'))}m7`, `${Note.simplify(Note.transpose(target, '5P'))}7`])
    }
    this.sectionList = forms.map(({ part, bars }, i) =>
      // the head of each new key is played in two
      new Section(this, part, i, bars, this.story.twoFeelLines(this.chorusInKey, i)))
    this.sectionList.forEach(section => section.generate())
    this.plan()
  }

  // The spice rack's turnaround: the last two bars before a return to the
  // tonic, where the chart has a turnaround from I or III, played on
  // borrowed chords. Not the first time through a longer tune, and not
  // where the tune modulates.
  borrowTurnarounds(forms) {
    if (!FORMS[this.formName].sections || FORMS[this.formName].modal) { return }
    const tonic = Note.chroma(this.key)
    let start = 0
    forms.forEach((section, i) => {
      const from = start
      start += section.bars.length
      const closing = i === forms.length - 1
      if (closing && this.lastChorusInKey) { return }
      if (this.chorusInKey === 0 && !(closing && this.chorusesInKey <= 2)) { return }
      const to = closing ? this.nextChorusChord : forms[i + 1].bars[0][0]
      const home = Chord.get(to)
      if (Note.chroma(home.tonic) !== tonic || !['major seventh', 'dominant seventh'].includes(home.type)) { return }
      const at = section.bars.length - 2
      const opens = (rootChroma(section.bars[at][0]) - tonic + 12) % 12
      if (at < 1 || section.bars[at].length !== 2 || (opens !== 0 && opens !== 4)) { return }
      const pos = this.barOffset + from + at
      if (!this.delights.allowed('reharm', pos, this.chorusSpan()) || !chance(TURNAROUND_CHANCE)) { return }
      const [first, second] = Forms.turnaround(this.key, home.type === 'dominant seventh')
      section.bars[at] = first
      section.bars[at + 1] = second
      this.delights.record('reharm', pos, true)
      this.reharmonized.push(from + at, from + at + 1)
    })
  }

  // Once the bars exist and are linked, and before any note is chosen:
  // number them, give each what the story asks of it, and plan what spans
  // more than one bar.
  plan() {
    const bars = this.bars()
    let i = 0
    this.sections().forEach((section, sectionIdx) => {
      const inSection = section.lines.reduce((sum, line) => sum + line.bars.length, 0)
      let k = 0
      section.lines.forEach(line => line.bars.forEach(bar => {
        bar.idx = i
        bar.pos = this.barOffset + i
        bar.tunePos = this.tuneOffset + i
        bar.story = this.story.barContext({
          chorus: this.chorusInKey, sectionIdx, part: section.part,
          barInChorus: i, barsInChorus: bars.length, barInSection: k, barsInSection: inSection,
          lastChorus: this.lastChorusInKey, twoFeel: bar.twoFeel
        })
        bar.reharm = this.reharmonized.includes(i)
        i++
        k++
      }))
    })
    this.planGestures(bars)
    this.planSequences(bars)
  }

  // two-bar gestures: see GESTURES and Bar.plannedFigure
  planGestures(bars) {
    for (let i = 0; i < bars.length - 1; i++) {
      const [a, b] = [bars[i], bars[i + 1]]
      if (a.twoFeel || b.twoFeel || a.chord2 || b.chord2) { continue }
      const type = Chord.get(a.chord).type
      if (a.chord === b.chord) {
        if (!chance(GESTURES.held)) { continue }
        const cliche = ['major seventh', 'minor seventh'].includes(type) && chance(GESTURES.cliche)
        const kind = cliche ? 'cliche' : 'sweep'
        a.gesture = { kind, lead: true }
        b.gesture = { kind, lead: false }
        i++
      } else if (type === 'minor seventh' && Chord.get(b.chord).type === 'dominant seventh' &&
          (rootChroma(b.chord) - rootChroma(a.chord) + 12) % 12 === 5 && chance(GESTURES.iiV)) {
        a.gesture = { kind: 'iiV', lead: true }
        i++
      }
    }
  }

  // Harmonic sequences: a bar whose chords are those of the bar before (or
  // of two bars before, for two-bar units like E7 E7 A7 A7) moved to
  // another pitch. bar.sequenceOf is that earlier bar; bar.sequenceFrom is
  // set when this bar is to answer it with the same shape.
  planSequences(bars) {
    const types = (bar) => bar.chords.map(c => Chord.get(c).type).join()
    const moved = (bar, source) => {
      if (!source || source.twoFeel || bar.twoFeel || types(bar) !== types(source)) { return false }
      const by = (rootChroma(bar.chords[0]) - rootChroma(source.chords[0]) + 12) % 12
      return by !== 0 && bar.chords.every((c, k) => (rootChroma(c) - rootChroma(source.chords[k]) + 12) % 12 === by)
    }
    bars.forEach((bar, i) => {
      const source = moved(bar, bars[i - 1]) ? bars[i - 1] : moved(bar, bars[i - 2]) ? bars[i - 2] : null
      if (!source) { return }
      bar.sequenceOf = source
      const run = source.sequenceRun || 0
      if (run < SEQUENCE.run && chance(SEQUENCE.chance)) {
        bar.sequenceFrom = source
        bar.sequenceRun = run + 1
      }
    })
  }

  sections() {
    return this.sectionList || []
  }

  gather() {
    setPersona(this.persona.vector)
    return this.sections().map(section => section.gather())
  }

  bars() {
    return this.sections().flatMap(section => section.lines.flatMap(line => line.bars))
  }

  // Write bar `from` onward again (after a generator dial moves) and rebuild
  // `notes`. Earlier bars keep their notes and beat numbers, and bar
  // `from` keeps its first note, which the bar before it led into. Spice
  // moves from that bar on are taken back; what a later, queued chorus
  // remembers or has spent is ignored until it is rewritten too (see
  // Memory and Delights, which look only at earlier bars).
  regenerateFrom(from) {
    const bars = this.bars()
    if (from >= bars.length) { return }
    setPersona(this.persona.vector)
    this.delights.forgetFrom(bars[from].pos)
    this.beatCounter = from > 0 ? bars[from].firstBeatNumber : 0
    bars.slice(from).forEach(bar => bar.regenerate())
    let i = 0
    this.notes = this.sections().map((section, s) => section.lines.map((line, l) => line.bars.map((bar, b) =>
      i++ < from ? this.notes[s][l][b] : bar.gather())))
  }

  // write this whole chorus again so it carries on from `prev`'s new ending
  continueFrom(prev) {
    this.carryOver = prev.lastBarSummary()
    this.bars()[0].lastBar = this.carryOver
    this.regenerateFrom(0)
  }

  // what the next chorus needs to continue the line
  lastBarSummary() {
    const lastSection = this.sectionList[this.sectionList.length - 1]
    const lastLine = lastSection.lines[lastSection.lines.length - 1]
    const bar = lastLine.bars[lastLine.bars.length - 1]
    return {
      nextBarFirstNote: bar.nextBarFirstNote, shape: bar.shape, direction: bar.direction, mood: bar.mood,
      beat4Midi: bar.beat4Midi, replayed: bar.replayed, leadsOut: bar.leadsOut, lastFill: bar.lastFill, pedal: bar.pedal
    }
  }

  flatten(d) {
    return d.flat().flat().flat()
  }
}

export default SongWriter
