import Beat from './Beat.js'
import { Chord, Note } from 'tonal'
import NoteChooser from './NoteChooser.js'
import { planFills, fillNotes, LEADS } from './Fills.js'
import Memory from './Memory.js'
import { NEUTRAL } from './Story.js'
import musicUtils from './musicUtils.js'
import utils from './utils.js'
import { knobs, scaled } from './Knobs.js'

const LOW = Note.midi(musicUtils.RANGE_LOW)
const HIGH = Note.midi(musicUtils.RANGE_HIGH)
const inRange = (m) => m >= LOW && m <= HIGH

// Percent chances a bar is played as a pedal, when it could be:
//   dominant  a dominant that carries on into the next bar, on its root
//   tonic     the first bar of a later chorus, on the tonic
//   iiV       a ii bar of a ii-V in a hot or bridge passage, which goes to
//             the V's root after beat 1 and stays there
//   carry     the V bar after such a ii bar
//   launch    a pedal bar's beat 4 fills into the next bar
//   apart     bars of walking between two pedals
const PEDAL = { dominant: 70, tonic: 35, iiV: 28, carry: 80, launch: 25, iiVEnergy: 0.55, apart: 5 }
// what a pedal bar plays on beats 2 and 3 (semitones from its root), and
// how often; beat 4 is a half step into the next bar
const PEDAL_SHAPES = {
  drive: { weight: 35 },   // root, root, root
  bounce: { weight: 25 },  // the octave on 2
  pulse: { weight: 25 },   // the 5th on 2
  counter: { weight: 15 }  // the 7th (or 6th) under the root on 2
}
// a pedal builds through the bar, or bounces
const PEDAL_DYNAMICS = [[0.76, 0.82, 0.88, 0.92], [0.86, 0.68, 0.88, 0.78]]

// two-feel pickups: a short note on the last triplet of beat 2 or 4
const PICKUP_CHANCE = { beat2: 15, beat4: 35 }
// Two-feel craft, in percent. The last bar in two usually walks into the
// four-feel (all four beats, or just 3 and 4). Other bars may play beat 3
// early and hold it over (the bounce), or add a walking beat 4.
const TWO_FEEL = { walkIn: 68, walkInWhole: 50, bounce: 12, walkUp: 20 }

// The spice rack (see Delights.js): percent chance of each move where it fits
const SPICE = { tie: 16, walkin: 55, stoptime: 30, hemiola: 60 }
const SPICE_ENERGY = { tie: 0.4, walkin: 0.6, stoptime: 0.7, hemiola: 0.55 }
// in a blues, F then F#o7 then the 5th of the tonic: percent of the time
const SHARP_FOUR_CLIMB = 45

const chance = (percent) => utils.random() * 100 < percent
const pickWeighted = (values, weights) => {
  let r = utils.random() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < values.length; i++) {
    r -= weights[i]
    if (r < 0) { return values[i] }
  }
  return values[values.length - 1]
}

class Bar {
  // chords: one chord for the whole bar, or two (beats 1-2 and 3-4)
  constructor(line, chords, barIdx) {
    this.line = line;
    this.chords = Array.isArray(chords) ? chords : [chords]
    this.chord = this.chords[0]
    this.chord2 = this.chords[1]
    this.barIdx = barIdx // spot in line
    this.key = this.line.section.song.key
    this.twoFeel = !!this.line.twoFeel
    this.beats = []
    // respell chord tones so a Dbo7 is Db E G Bb rather than Db Fb Abb Cbb
    this.notes = Chord.get(this.chord).notes.map(n => musicUtils.spell(n, this.key))
    if (!this.notes[3]) {
      this.notes[3] = this.notes[0]
    }
  }

  // the chord sounding on a beat
  chordAt(beatIdx) {
    return beatIdx >= 2 && this.chord2 ? this.chord2 : this.chord
  }

  get lastChord() {
    return this.chord2 || this.chord
  }

  // what the tune asks of this bar (see Story.js); a phrase sung high
  // (`cry`) moves its register up
  get ctx() {
    const story = this.story || NEUTRAL
    return this.cry ? { ...story, register: this.cry } : story
  }

  // a plain walking bar, as opposed to two-feel, a pedal or a hemiola
  get walking() {
    return !this.twoFeel && !this.pedal && !this.hemiola
  }

  get song() {
    return this.line.section.song
  }

  nextBarFirstNoteCallback = (note) => {
    this.nextBarFirstNote = note
  }

  firstNote() {
    return this.noteChooser.firstNote()
  }

  prepNextBar() {
    this.nextBar = this.line.nextBar(this.barIdx)
    this.nextChord = this.followingChord()
  }

  // the chord after this bar
  followingChord() {
    const next = this.line.nextBar(this.barIdx)
    return next ? next.chord : (this.line.section.song.nextChorusChord || this.lastChord)
  }

  get memory() {
    return this.line.section.song.memory
  }

  // this bar's harmony, as the memory files it
  get memoryKey() {
    return Memory.key(this.chords, this.followingChord())
  }

  // may the next bar start on this note (midi)? On a chord change only on a
  // chord tone, and within an octave of this bar's beat 1.
  validLanding(midi) {
    const first = Note.midi(this.chosenFirstNote)
    if (!inRange(midi) || Math.abs(midi - first) > 12) { return false }
    if (this.nextChord === this.lastChord) { return true }
    return Chord.get(this.nextChord).notes.map(Note.chroma).includes(midi % 12)
  }

  // A beat 1 for the next bar that was played there before, if the next
  // bar walks over harmony already heard. The same harmony can be filed by a
  // bar inside a long chord, free to start on a 9th, so on a chord change
  // only a chord tone is taken. The note comes back in the octave nearer to
  // where the tune now sits: a later, hotter chorus lands on the same
  // pitches higher up.
  rememberedLanding() {
    const next = this.nextBar
    if (!this.memory || !next || next.twoFeel) { return null }
    let midi = this.memory.landing(next.memoryKey, next.tunePos)
    if (midi === null) { return null }
    const register = next.ctx.register
    if (typeof register === 'number' && Math.abs(midi - register) > 6) {
      const nearer = [midi + 12, midi - 12].find(m => inRange(m) && Math.abs(m - register) < Math.abs(midi - register))
      if (nearer !== undefined && this.validLanding(nearer)) { midi = nearer }
    }
    return this.validLanding(midi) ? Note.fromMidi(midi) : null
  }

  // A bar played before on this harmony from this note or its octave, in
  // one of three ways (see Memory.js): { tier, midis, next } to play it
  // again whole (as it was, or an octave away), or { tier: 'varied', beat2 }
  // to keep its opening. A whole bar must still fit: in range, and ending
  // where this bar has to go (`pin`), or only its opening is kept.
  recall(first, pin) {
    if (!this.memory) { return null }
    const last = this.lastBar
    const found = this.memory.recall(this.memoryKey, first, {
      pos: this.tunePos,
      energy: this.ctx.energy,
      noReplay: !!(last && (last.replayed === 'exact' || last.replayed === 'shifted'))
    })
    if (!found) { return null }
    const midis = found.figure.midis.map(m => m + found.shift)
    const next = found.figure.next + found.shift
    if (found.tier !== 'varied') {
      const agrees = !pin || ((pin.landing === undefined || pin.landing === next) &&
        (pin.beat3 === undefined || pin.beat3 === midis[2]))
      if (agrees && midis.every(inRange) && Number.isFinite(next) && this.validLanding(next)) {
        return { tier: found.tier, midis, next }
      }
    }
    return inRange(midis[1]) ? { tier: 'varied', beat2: midis[1] } : null
  }

  spell(note, beatIdx) {
    return musicUtils.spell(note, this.key, this.chordAt(beatIdx))
  }

  setBeats(notes) {
    notes.forEach((note, i) => this.beats[i].chooseNote(this.spell(note, i)))
  }

  setMidis(midis) {
    this.setBeats(midis.map(m => Note.fromMidi(m)))
  }

  // Where this bar has to go, if something larger than the bar says so:
  // { landing, beat3 } in midi (either may be missing), or null.
  //   - in a blues, IV then #IVo7 may climb on to the 5th of the tonic
  //   - a two-bar gesture planned over this bar and its neighbour (see
  //     SongWriter.planGestures): one sweep through a held chord, the line
  //     cliche 1 7 6 5 under it, or a ii-V walked into the V's 3rd or 5th
  plannedFigure(first) {
    const c = Chord.get(this.chord)
    const root = Note.chroma(c.tonic)
    const onRoot = first % 12 === root
    const tonic = Note.chroma(this.key)
    if (this.story && !this.chord2 && onRoot && c.type === 'diminished seventh' && root === (tonic + 6) % 12 &&
        Note.chroma(Chord.get(this.nextChord).tonic) === tonic && inRange(first + 1) && chance(SHARP_FOUR_CLIMB)) {
      return { landing: first + 1 }
    }
    const g = this.gesture
    if (!g) { return null }
    if (g.kind === 'sweep' && g.lead && onRoot && Note.chroma(c.notes[2]) === (root + 7) % 12) {
      const up = this.direction === 'up'
      const landing = [up ? first + 7 : first - 5, up ? first - 5 : first + 7].find(inRange)
      return landing === undefined ? null : { landing }
    }
    if (g.kind === 'cliche') {
      if (g.lead && onRoot && inRange(first - 3)) {
        this.clicheOn = true
        return { landing: first - 3, beat3: first - (c.type === 'major seventh' ? 1 : 2) }
      }
      if (!g.lead && this.lastBar && this.lastBar.clicheOn && inRange(first - 2)) { return { beat3: first - 2 } }
    }
    if (g.kind === 'iiV' && onRoot) {
      const tones = Chord.get(this.nextChord).notes
      const landing = Note.midi(this.noteChooser.placeInDirection(tones[chance(50) ? 1 : 2], this.chosenFirstNote, false))
      return this.validLanding(landing) ? { landing } : null
    }
    return null
  }

  get delights() {
    return this.story ? this.song.delights : null
  }

  // roll for a spice move here (see Delights.js)
  spice(kind, percent) {
    return !!this.delights && this.delights.offer(kind, this.pos, this.song.chorusSpan(), percent)
  }

  // How this bar is played: 'two', 'hemiola2' (the second bar of one),
  // 'hemiola', 'pedal' or 'walk'. A pedal or hemiola may fix where the bar
  // lands (this.pin).
  chooseMode(first) {
    this.walkIn = null
    if (this.twoFeel) {
      // the last bar in two usually walks into the four-feel
      const last = !this.nextBar || !this.nextBar.twoFeel
      if (last && chance(TWO_FEEL.walkIn)) {
        this.walkIn = chance(TWO_FEEL.walkInWhole) ? 'whole' : 'half'
        this.swell = true
        if (this.walkIn === 'whole') {
          this.twoFeel = false
          return 'walk'
        }
      }
      return 'two'
    }
    if (this.hemiolaIn) { return 'hemiola2' }
    if (this.chord2) { return 'walk' }
    const c = Chord.get(this.chord)
    const root = Note.chroma(c.tonic)
    if (first % 12 !== root) { return 'walk' }
    const next = this.nextBar
    const ctx = this.ctx
    const held = this.nextChord === this.chord && c.type === 'dominant seventh'
    // three against four over two bars of one dominant
    if (held && next && !next.chord2 && !next.twoFeel && ctx.energy >= SPICE_ENERGY.hemiola) {
      const figure = inRange(first + 10) ? [first, first + 7, first + 10, first] : [first, first - 5, first - 2, first]
      if (figure.every(inRange) && this.spice('hemiola', SPICE.hemiola)) {
        this.hemiolaFigure = figure
        this.pin = { landing: figure[1] }
        return 'hemiola'
      }
    }
    const pedal = (percent) => chance(scaled(percent, 'pedals'))
    if (this.lastBar && this.lastBar.pedalInto === this.chord) { return pedal(PEDAL.carry) ? 'pedal' : 'walk' }
    // a pedal is an event: not another one for a few bars
    let back = this.lastBar
    for (let n = 0; n < PEDAL.apart && back; n++, back = back.lastBar) {
      if (back.pedal) { return 'walk' }
    }
    if (held) { return pedal(PEDAL.dominant) ? 'pedal' : 'walk' }
    if (!this.story) { return 'walk' }
    if (ctx.barInChorus === 0 && ctx.chorus > 0 && root === Note.chroma(this.key)) {
      return pedal(PEDAL.tonic) ? 'pedal' : 'walk'
    }
    // the V's root under its ii: begun after beat 1, so the bar still
    // starts on the chord
    const d = next && !next.chord2 ? Chord.get(next.chord) : null
    if (d && c.type === 'minor seventh' && d.type === 'dominant seventh' &&
        (Note.chroma(d.tonic) - root + 12) % 12 === 5 && (ctx.energy >= PEDAL.iiVEnergy || ctx.part === 'b')) {
      const landing = [first - 7, first + 5].find(inRange)
      if (landing !== undefined && pedal(PEDAL.iiV)) {
        this.pin = { landing }
        this.pedalInto = next.chord
        return 'pedal'
      }
    }
    return 'walk'
  }

  chooseNotes() {
    this.prepNextBar()
    // the second bar of a sweep carries on the way the first went
    if (this.gesture && this.gesture.kind === 'sweep' && !this.gesture.lead && this.lastBar && this.lastBar.direction) {
      this.direction = this.lastBar.direction
    }
    if (this.barIdx === 0 && this.line.planCry) { this.line.planCry() }
    this.plannedDirection = this.direction
    this.noteChooser = new NoteChooser(
      this.lastChord,
      this.nextChord,
      this.lastBar && this.lastBar.nextBarFirstNote,
      this.notes,
      this.key,
      this.direction,
      this.nextBarFirstNoteCallback
    )
    this.noteChooser.barChords = this.chords
    // the bar being led into says where on the neck to land
    this.noteChooser.register = (this.nextBar || this).ctx.register
    this.chosenFirstNote = this.firstNote()
    const first = Note.midi(this.chosenFirstNote)

    this.pin = null
    let mode = this.chooseMode(first)
    // the landing is settled once: a bar replayed whole brings its own, a
    // plan may fix it, and otherwise it is remembered or chosen fresh
    let recalled = null
    if (mode === 'walk') {
      this.pin = this.plannedFigure(first)
      recalled = this.recall(first, this.pin)
    }
    if (recalled && recalled.midis) {
      this.noteChooser.landing = Note.fromMidi(recalled.next)
    } else if (this.pin && this.pin.landing !== undefined) {
      this.noteChooser.landing = Note.fromMidi(this.pin.landing)
    } else {
      this.noteChooser.landing = this.rememberedLanding()
    }
    const target = this.noteChooser.runNextBarFirstNote()
    const goal = Note.midi(target)
    // the way the bar really goes, whatever the phrase's arc asked for
    this.direction = goal > first ? 'up' : goal < first ? 'down' : this.noteChooser.direction

    if (mode === 'two') { return this.writeTwoFeel(target) }
    const special = (mode === 'hemiola2' && this.writeHemiolaEnd(first, goal)) ||
      (mode === 'hemiola' && this.writeHemiola()) ||
      (mode === 'pedal' && this.writePedal(first, goal))
    if (special) {
      this.beat4Midi = Note.midi(this.beats[3].note)
      return
    }
    this.pedalInto = undefined

    if (recalled && recalled.midis) {
      this.replayed = recalled.tier
      this.setMidis(recalled.midis)
    } else {
      this.chooseWalk(recalled ? recalled.beat2 : undefined)
    }
    this.chooseSpice(first, goal)
    const midis = this.beats.map(b => Note.midi(b.note))
    this.beat4Midi = midis[3]
    this.shape = [midis[1] - midis[0], midis[2] - midis[1], midis[3] - midis[2]].join(',')
    const reserved = this.beats.map((b, i) => (b.fill || b.silent || b.hit) ? i : null).filter(i => i !== null)
    planFills(this, this.stopTime ? [0, 1, 2, 3] : reserved)
    this.markBeats(midis, goal)
    if (this.memory) { this.memory.remember(this.memoryKey, this, midis, goal, this.tunePos) }
  }

  // what the next bar and the dynamics need to know about how this bar ends
  // and where its high point is, and the little articulations that follow
  // from the notes: a breath before a leap into a new section, a crisp
  // beat 2 before a leap into the second chord of a hot bar
  markBeats(midis, goal) {
    const ctx = this.ctx
    const last = this.beats[3].fill
    this.lastFill = last
    this.leadsOut = !!(last && LEADS.includes(last.kind))
    const line = this.line
    const high = Math.max(...midis)
    if (this.barIdx === 0 || line.peak === undefined) { line.peak = -Infinity }
    this.peakBeat = undefined
    if (this.barIdx > 0 && high > line.peak && typeof ctx.register === 'number' && high >= ctx.register + 4) {
      this.peakBeat = midis.indexOf(high)
    }
    line.peak = Math.max(line.peak, high)
    if (ctx.sectionEnd && !last && Math.abs(goal - midis[3]) >= 5) { this.beats[3].breath = true }
    if (this.chord2 && !this.beats[1].fill && ctx.energy >= 0.6 && Math.abs(midis[2] - midis[1]) >= 5) { this.beats[1].crisp = true }
  }

  // beats 2-4 scored and picked toward the next bar; `beat2`, a note to
  // open with again (midi), is kept if a line can be made from it
  chooseWalk(beat2) {
    // shapes of the last two bars, so this bar doesn't copy them
    const recentShapes = [this.lastBar, this.lastBar && this.lastBar.lastBar]
      .filter(b => b && b.shape).map(b => b.shape)
    const source = this.sequenceFrom
    const pin = this.pin || {}
    const context = {
      ...this.resolution(),
      prev: this.lastBar ? this.lastBar.beat4Midi : undefined,
      direction: this.direction,
      register: this.ctx.register,
      pins: { beat2, beat3: pin.beat3 },
      sequenceShape: source && source.shape && source.walking ? source.shape : undefined,
      tuneShapes: this.memory ? this.memory.shapes(this.tunePos) : undefined
    }
    const [beat2Note, beat3, beat4] = this.noteChooser.chooseBeats(recentShapes, context)
    const pick = this.noteChooser.pick
    this.cell = pick && pick.cell
    if (beat2 !== undefined) { this.replayed = pick && pick.pinned ? 'varied' : false }
    this.setBeats([this.chosenFirstNote, beat2Note, beat3, beat4])
  }

  // How strongly the next bar's beat 1 is an arrival: { change, resolve,
  // motion } where motion is how far the next root lies above this one (in
  // semitones, 0-11) and resolve is 2 coming home (the next section or
  // chorus, or a dominant resolving to the tonic), 1 for any other dominant
  // resolving (down a 5th, or down a half step from a tritone sub), else 0.
  resolution() {
    const from = this.lastChord
    const to = this.nextChord
    const change = from !== to
    const c = Chord.get(from)
    const down = (Note.chroma(c.tonic) - Note.chroma(Chord.get(to).tonic) + 12) % 12
    const motion = (12 - down) % 12
    if (!change) { return { change, resolve: 0, motion } }
    const sectionStart = !this.nextBar || this.nextBar.line.section !== this.line.section
    const resolving = c.type === 'dominant seventh' && (down === 7 || down === 1)
    const toTonic = Note.chroma(Chord.get(to).tonic) === Note.chroma(this.key)
    if (sectionStart || (resolving && toTonic)) { return { change, resolve: 2, motion } }
    return { change, resolve: resolving ? 1 : 0, motion }
  }

  // The spice rack's moves on a walking bar, tried in turn; at most one
  // happens, and only where the tune has room for it (see Delights.js).
  chooseSpice(first, goal) {
    if (!this.delights) { return }
    const ctx = this.ctx
    const midis = this.beats.map(b => Note.midi(b.note))
    const next = this.nextBar
    const leading = ctx.sectionEnd || ctx.role === 'blues_pivot' || ctx.role === 'turnaround' || ctx.role === 'modulate'

    // stop-time: one hit, two beats of air, and a pickup back in
    const top = ctx.barInChorus <= 1 && ctx.chorus > 0
    const bluesTurn = ctx.blues && ctx.barInChorus === 10
    if (!this.tiedIn && ctx.energy >= SPICE_ENERGY.stoptime && (top || bluesTurn)) {
      const under = this.chordAt(3)
      const pickup = fillNotes('run', midis[3], goal, under) || fillNotes('approach', midis[3], goal, under)
      if (pickup && this.spice('stoptime', SPICE.stoptime)) {
        this.stopTime = true
        this.beats[0].hit = true
        this.beats[1].rest = this.beats[2].rest = true
        this.beats[3].fill = { kind: pickup.length > 1 ? 'run' : 'approach', midis: pickup, notes: pickup.map(m => this.spellInto(m)) }
        return
      }
    }

    // swung eighths through beats 3 and 4, by half steps into the arrival
    if (leading && ctx.sectionEnd && ctx.energy >= SPICE_ENERGY.walkin) {
      // the run carries on the way beat 3 was already going
      const runs = [1, -1].filter(d => (goal - 3 * d - midis[2]) * d > 0)
        .map(d => [goal - 3 * d, goal - 2 * d, goal - d])
        .filter(run => run.every(inRange) && Math.abs(run[0] - midis[2]) <= 5)
      if (runs.length && this.spice('walkin', SPICE.walkin)) {
        const [and3, beat4, and4] = runs[0]
        this.beats[2].fill = { kind: 'walkin', midis: [and3], notes: [this.spell(Note.fromMidi(and3), 2)] }
        this.beats[3].chooseNote(this.spellInto(beat4))
        this.beats[3].fill = { kind: 'walkin', midis: [and4], notes: [this.spellInto(and4)] }
        return
      }
    }

    // the arrival pushed onto the "and" of 4 and held over the barline;
    // only inside a chorus, where the next bar can be told not to play it
    if (leading && next && !next.twoFeel && ctx.energy >= SPICE_ENERGY.tie && goal !== midis[3] &&
        this.spice('tie', SPICE.tie * (knobs.syncopation || 1))) {
      this.beats[3].fill = { kind: 'tie', midis: [goal], notes: [this.spellInto(goal)] }
      next.tiedIn = true
      this.tiesNext = true
    }
  }

  // a note on its way into the next bar, spelled for where it is going
  spellInto(midi) {
    return musicUtils.spell(Note.fromMidi(midi), this.key, this.nextChord)
  }

  // A pedal: the root on 1 and 3 with something between, then a half step
  // into the next bar; false (and the bar walks instead) if that half step
  // is more than a 5th from the root. Under a ii on its way to a V, the V's
  // root from beat 2 on.
  writePedal(first, goal) {
    this.pedalDynamics = utils.randFromArray(PEDAL_DYNAMICS)
    if (this.pin && this.pedalInto) {
      const v = this.pin.landing
      const octave = [v + 12, v - 12].find(m => inRange(m) && Math.abs(m - first) <= 12)
      this.pedal = true
      this.setMidis([first, v, octave !== undefined && chance(50) ? octave : v, v])
      return true
    }
    const below = goal > first || goal === first
    const approach = [goal + (below ? -1 : 1), goal + (below ? 1 : -1)].find(m => inRange(m) && Math.abs(m - first) <= 7)
    if (approach === undefined) { return false }
    const names = Object.keys(PEDAL_SHAPES)
    const shape = pickWeighted(names, names.map(n => PEDAL_SHAPES[n].weight))
    const c = Chord.get(this.chord)
    const seventh = c.type === 'major seventh' || c.type === 'sixth' ? 3 : 2
    const between = {
      drive: [first],
      bounce: [first + 12, first - 12],
      pulse: [first + 7, first - 5],
      counter: [first - seventh, first + 12 - seventh]
    }[shape].find(inRange)
    this.pedal = true
    this.setMidis([first, between === undefined ? first : between, first, approach])
    // now and then beat 4 fills on its way out
    if (chance(PEDAL.launch)) {
      const notes = fillNotes('run', approach, goal, this.chord) || fillNotes('repeat', approach, goal, this.chord)
      this.beats[3].fill = { kind: notes.length > 1 ? 'run' : 'repeat', midis: notes, notes: notes.map(m => this.spellInto(m)) }
    }
    return true
  }

  // Three against four: root, 5th, 7th going round under two bars of one
  // dominant, leaned on every third beat. This is the first bar; it tells
  // the next to finish the figure.
  writeHemiola() {
    this.hemiola = true
    this.accents = [0, 3]
    this.setMidis(this.hemiolaFigure)
    if (this.nextBar) {
      this.nextBar.hemiolaIn = { seventh: this.hemiolaFigure[2] }
      this.startsHemiola = true
    }
    return true
  }

  // the second bar: 5th, 7th, then two notes walking into the next bar;
  // false (and the bar walks) if they can't be reached
  writeHemiolaEnd(first, goal) {
    const seventh = this.hemiolaIn.seventh
    const ends = [1, -1].map(d => [goal - 2 * d, goal - d])
      .filter(([a, b]) => inRange(a) && inRange(b) && a !== seventh && Math.abs(a - seventh) <= 7)
      .sort((x, y) => Math.abs(x[0] - seventh) - Math.abs(y[0] - seventh))
    if (!ends.length || !inRange(seventh) || seventh === first) { return false }
    this.hemiola = true
    this.accents = [2]
    this.setBeats([this.chosenFirstNote, Note.fromMidi(seventh), this.spellInto(ends[0][0]), this.spellInto(ends[0][1])])
    return true
  }

  // half notes: beat 1, then the 5th or 3rd (or the second chord's root) on
  // beat 3, with an occasional pickup into beat 3 or the next bar. The last
  // bar in two may walk beats 3 and 4 into the four-feel; others may bounce
  // (beat 3 played early, on the "and" of 2, and held) or walk beat 4 up.
  writeTwoFeel(target) {
    const first = this.chosenFirstNote
    const mid = Note.fromMidi(Math.round((Note.midi(first) + Note.midi(target)) / 2))
    let options
    if (this.chord2) {
      options = [Chord.get(this.chord2).tonic]
    } else {
      const tones = Chord.get(this.chord).notes
      options = utils.chooseWithProbabilities(['fifth', 'third'], [70, 30]) === 'fifth'
        ? [tones[2], tones[1]] : [tones[1], tones[2]]
    }
    let beat3 = options.map(pc => musicUtils.foldIntoRange(musicUtils.nearest(pc, mid)))
      .find(n => Note.midi(n) !== Note.midi(first))
    if (!beat3) { beat3 = musicUtils.foldIntoRange(Note.transpose(first, '5P')) }
    this.setBeats([first, first, beat3, beat3])
    this.beats[1].held = true
    this.beats[3].held = true

    const pickupInto = (goal, from) => {
      const below = Note.midi(goal) > Note.midi(from)
      return musicUtils.foldIntoRange(Note.transpose(goal, below ? '-2m' : '2m'))
    }
    const walkBeat4 = () => {
      this.beats[3].held = false
      this.beats[3].chooseNote(this.spell(pickupInto(target, beat3), 3))
    }
    this.beat4Midi = Note.midi(this.beats[3].note)
    if (this.walkIn === 'half') {
      walkBeat4()
      this.beat4Midi = Note.midi(this.beats[3].note)
      return
    }
    const roll = utils.random() * 100
    if (roll < TWO_FEEL.bounce) {
      this.beats[1].pickup = this.beats[2].note
      this.beats[1].bounce = true
      this.beats[2].tiedIn = true
      return
    }
    if (roll < TWO_FEEL.bounce + TWO_FEEL.walkUp) {
      walkBeat4()
      this.beat4Midi = Note.midi(this.beats[3].note)
      return
    }
    const pickup = (pct) => chance(scaled(pct, 'pickups'))
    if (pickup(PICKUP_CHANCE.beat2)) { this.beats[1].pickup = this.spell(pickupInto(beat3, first), 2) }
    if (pickup(PICKUP_CHANCE.beat4)) { this.beats[3].pickup = this.spell(pickupInto(target, beat3), 3) }
  }

  generate() {
    Array(4).fill(1).map((_, beatIdx) => {
      let beat = new Beat(this, beatIdx)
      // just pass in the root note on this pass
      // actual note choosing logic on gather pass
      beat.generate(this.notes[beatIdx])
      this.beats.push(beat)
    })
  }

  // Fresh beats and note choices, keeping the chords, the plan (arc,
  // gesture, story) and the links. What this bar asked of the next one is
  // taken back; what the bar before asked of this one (a tie into it, the
  // end of a hemiola) stands, since that bar may already have been played.
  regenerate() {
    this.beats = []
    this.pedal = this.replayed = this.hemiola = this.stopTime = this.swell = this.clicheOn = false
    this.twoFeel = !!this.line.twoFeel
    if (this.plannedDirection) { this.direction = this.plannedDirection }
    if (this.memory) { this.memory.forget(this) }
    if (this.nextBar && this.tiesNext) { this.nextBar.tiedIn = false }
    if (this.nextBar && this.startsHemiola) { this.nextBar.hemiolaIn = null }
    this.tiesNext = this.startsHemiola = false
    this.shape = this.cell = this.nextBarFirstNote = this.mood = undefined
    this.accents = this.pedalDynamics = this.pedalInto = this.peakBeat = this.beat4Midi = undefined
    this.lastFill = this.leadsOut = this.walkIn = this.pin = this.hemiolaFigure = undefined
    this.generate()
  }

  gather() {
    // where this bar's beat numbers start, so it can be regenerated in place
    this.firstBeatNumber = this.line.section.song.beatCounter
    this.chooseNotes()
    return this.beats.map(function(beat) {
      return beat.gather()
    })
  }
}

export default Bar
