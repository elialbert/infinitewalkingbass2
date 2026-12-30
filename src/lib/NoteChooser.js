import { Chord, Note, Scale } from 'tonal'
import utils from './utils.js'
import musicUtils from './musicUtils.js'
import WalkScorer from './WalkScorer.js'

// bar-start notes below/above these turn the line around
const TURN_UP_BELOW = Note.midi('A1')
const TURN_DOWN_ABOVE = Note.midi('C3')
// Those bounds suit a line centered here. When the tune asks for another
// register (see Story.js) they move with it, within limits, and a bar that
// starts well away from the register is likely to head back toward it.
export const HOME_REGISTER = Note.midi('F2')
const REGISTER_SHIFT = { down: -4, up: 5 }
const PULL = { beyond: 6, chance: 0.5 }

// how far the turning points move for a register (midi, or none)
export function registerShift(register) {
  if (typeof register !== 'number') { return 0 }
  return Math.round(Math.max(REGISTER_SHIFT.down, Math.min(REGISTER_SHIFT.up, register - HOME_REGISTER)))
}
// beat 1 when the chord carries on: root, 5th, 3rd or a scale note
// (FiloBass lands 35 / 38 / 6 / 21%; the root is set lower here because
// remembered landings favor it), and the percent chance a root comes back
// on the same note rather than an octave away (about 60% there)
const SAME_CHORD_TARGETS = [34, 42, 6, 18]
const SAME_ROOT_SAME_NOTE = 60

class NoteChooser {
  constructor(chord, nextChord, lastBarNextBarFirstNote, notes, key,
    direction,
    nextBarFirstNoteCallback) {
    this.chord = chord
    this.root = musicUtils.chordRoot(this.chord)
    this.chosenScale = musicUtils.chooseScale(this.chord)
    this.nextChord = nextChord
    this.lastBarNextBarFirstNote = lastBarNextBarFirstNote
    this.notes = notes
    this.key = key
    this.direction = direction || 'down'
    this.octave = musicUtils.noteOctave(lastBarNextBarFirstNote)
    this.nextBarFirstNoteCallback = nextBarFirstNoteCallback
  }

  // ascending scale notes of the current chord between two notes (inclusive)
  scaleRange(from, to) {
    return Scale.rangeOf(`${this.root} ${this.chosenScale}`)(from, to)
  }

  firstNote() {
    this.chosenFirstNote = this.lastBarNextBarFirstNote || musicUtils.appendOctaveInteger(this.notes[0], this.octave)
    return this.chosenFirstNote
  }

  // put pitch class `pc` just above (up) or just below (down) `from`;
  // if that leaves the bass range, turn the line around instead
  placeInDirection(pc, from, allowSame) {
    const place = (direction) => {
      let note = musicUtils.appendOctaveInteger(Note.pitchClass(pc), musicUtils.noteOctave(from))
      const dist = musicUtils.semiDistance(from, note)
      if (direction == 'up' && (dist < 0 || (dist == 0 && !allowSame))) {
        note = Note.transpose(note, '8P')
      }
      if (direction == 'down' && (dist > 0 || (dist == 0 && !allowSame))) {
        note = Note.transpose(note, '-8P')
      }
      return note
    }
    let note = place(this.direction)
    if (!musicUtils.inRange(note)) {
      this.direction = this.direction == 'up' ? 'down' : 'up'
      note = place(this.direction)
    }
    return musicUtils.foldIntoRange(note)
  }

  runNextBarFirstNote() {
    const newNotes = Chord.get(this.nextChord).notes
    let nextBarFirstNote

    // this.register: where the bar being led into wants the line (midi)
    const firstMidi = Note.midi(this.chosenFirstNote)
    const shift = registerShift(this.register)
    if (typeof this.register === 'number' && Math.abs(firstMidi - this.register) > PULL.beyond &&
        utils.random() < PULL.chance) {
      this.direction = firstMidi > this.register ? 'down' : 'up'
    }
    if (firstMidi <= TURN_UP_BELOW + shift) {
      this.direction = 'up'
    }
    if (firstMidi >= TURN_DOWN_ABOVE + shift) {
      this.direction = 'down'
    }

    if (this.landing) {
      // somewhere this bar's harmony has led before
      nextBarFirstNote = this.landing
    } else if (this.chord !== this.nextChord) {
      const options = [newNotes[0], newNotes[1], newNotes[2]]
      const pc = utils.chooseWithProbabilities(options, [80, 10, 10])
      nextBarFirstNote = this.placeInDirection(pc, this.chosenFirstNote, true)
    } else {
      // Same chord continues — prefer chord tones to stay grounded
      const sameChordChoice = utils.chooseWithProbabilities(
        ['root', 'fifth', 'third', 'scale'], SAME_CHORD_TARGETS)

      if (sameChordChoice !== 'scale') {
        let noteIndex = sameChordChoice === 'root' ? 0 : sameChordChoice === 'fifth' ? 2 : 1
        const same = sameChordChoice === 'root' && utils.random() * 100 < SAME_ROOT_SAME_NOTE
        nextBarFirstNote = this.placeInDirection(newNotes[noteIndex], this.chosenFirstNote, same)
      } else {
        let noteRange
        if (this.direction == 'up') {
          noteRange = this.scaleRange(Note.transpose(this.chosenFirstNote, '2m'), Note.transpose(this.chosenFirstNote, '8P'))
        } else {
          noteRange = this.scaleRange(Note.transpose(this.chosenFirstNote, '-2m'), Note.transpose(this.chosenFirstNote, '-8P'))
        }
        nextBarFirstNote = musicUtils.foldIntoRange(utils.chooseWithProbabilityDecreasing(noteRange))
      }
    }

    this.nextBarFirstNoteCallback(nextBarFirstNote)
    this.nextBarFirstNote = nextBarFirstNote
    return nextBarFirstNote
  }

  // beats 2, 3 and 4, chosen together toward the next bar's beat 1 (picked
  // here unless it already was)
  chooseBeats(recentShapes, context) {
    const target = this.nextBarFirstNote || this.runNextBarFirstNote()
    const chords = this.barChords || [this.chord]
    this.pick = new WalkScorer(chords[0], chords[1], { key: this.key, nextChord: this.nextChord }).choose(
      Note.midi(this.chosenFirstNote), Note.midi(target), recentShapes, context)
    if (this.pick) {
      return this.pick.notes.map(m => Note.fromMidi(m))
    }
    // no candidate fits (not seen in testing): the 3rd, then the root (or
    // 5th) of the chord on beat 3, then a half step from the target
    const late = Chord.get(chords[chords.length - 1]).notes
    const beat2 = musicUtils.foldIntoRange(musicUtils.nearest(this.notes[1], this.chosenFirstNote))
    let beat3 = musicUtils.foldIntoRange(musicUtils.nearest(late[0], beat2))
    if (Note.midi(beat3) === Note.midi(beat2)) { beat3 = musicUtils.foldIntoRange(musicUtils.nearest(late[2], beat2)) }
    const below = Note.transpose(target, '-2m')
    return [beat2, beat3, musicUtils.inRange(below) ? below : Note.transpose(target, '2m')]
  }
}

export default NoteChooser
