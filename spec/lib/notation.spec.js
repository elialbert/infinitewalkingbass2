import {
  parseWrittenPitch,
  ledgerSteps,
  keySignature,
  layoutStaffLine,
  accidentalShapes,
  STAFF_TOP_STEP,
  STAFF_BOTTOM_STEP,
  MIDDLE_STEP
} from 'src/lib/notation.js'
import SongWriter from 'src/lib/SongWriter.js'
import utils from 'src/lib/utils.js'
import { FORMS } from 'src/lib/Forms.js'

describe('notation', () => {
  describe('parseWrittenPitch', () => {
    it('writes upright bass notes one octave above sounding pitch on bass clef', () => {
      // Sounding E1 is written E2 (one ledger line below bass staff)
      const e1 = parseWrittenPitch('E1')
      expect(e1.writtenOct).toBe(2)
      expect(e1.step).toBe(16)
      expect(ledgerSteps(e1.step)).toEqual([16])

      // Sounding G1 is written G2 (bottom line of bass staff)
      const g1 = parseWrittenPitch('G1')
      expect(g1.step).toBe(STAFF_BOTTOM_STEP)
      expect(ledgerSteps(g1.step)).toEqual([])

      // Sounding D2 is written D3 (middle line of bass staff)
      const d2 = parseWrittenPitch('D2')
      expect(d2.step).toBe(MIDDLE_STEP)

      // Sounding A2 is written A3 (top line of bass staff)
      const a2 = parseWrittenPitch('A2')
      expect(a2.step).toBe(STAFF_TOP_STEP)

      // Sounding F3 is written F4 (two ledger lines above bass staff)
      const f3 = parseWrittenPitch('F3')
      expect(f3.writtenOct).toBe(4)
      expect(f3.step).toBe(31)
      expect(ledgerSteps(f3.step)).toEqual([28, 30])
    })

    it('preserves accidentals and diatonic letter spelling', () => {
      const fSharp = parseWrittenPitch('F#2')
      expect(fSharp.letter).toBe('F')
      expect(fSharp.acc).toBe('#')
      expect(fSharp.pitchKey).toBe('F3')

      const gFlat = parseWrittenPitch('Gb2')
      expect(gFlat.letter).toBe('G')
      expect(gFlat.acc).toBe('b')
      expect(gFlat.step).toBe(fSharp.step + 1)
    })
  })

  describe('keySignature', () => {
    it('returns no accidentals for C', () => {
      const ks = keySignature('C')
      expect(ks.items).toEqual([])
      expect(ks.map).toEqual({})
    })

    it('places sharps and flats on standard bass clef staff positions', () => {
      const d = keySignature('D')
      expect(d.items.map(i => `${i.letter}${i.acc}:${i.step}`)).toEqual(['F#:24', 'C#:21'])
      expect(d.map).toEqual({ F: '#', C: '#' })

      const bb = keySignature('Bb')
      expect(bb.items.map(i => `${i.letter}${i.acc}:${i.step}`)).toEqual(['Bb:20', 'Eb:23'])
      expect(bb.map).toEqual({ B: 'b', E: 'b' })
    })
  })

  describe('layoutStaffLine', () => {
    function makeLine({ twoFeel = false, beats }) {
      const bar = (idx) => ({
        chords: idx === 1 ? ['Dm7', 'G7'] : ['Cmaj7'],
        pedal: idx === 2,
        twoFeel,
        beats: beats(idx)
      })
      return { bars: [0, 1, 2, 3].map(bar) }
    }

    it('lays out quarter notes, chords, barlines, and beat numbers for walking bars', () => {
      let beatNum = 0
      const line = makeLine({
        beats: () => ['C2', 'E2', 'G2', 'B2'].map(note => ({
          note,
          held: false,
          fill: null,
          pickup: null,
          beatNumbers: [beatNum++]
        }))
      })
      const layout = layoutStaffLine(line, 'C', true)
      expect(layout.timeSig).not.toBeNull()
      expect(layout.staffLines.length).toBe(5)
      expect(layout.barlines.length).toBe(4)
      expect(layout.chords.length).toBe(5) // 1 + 2 + 1 + 1
      expect(layout.notes.length).toBe(16)
      expect(layout.notes.every(n => n.duration === 'quarter')).toBe(true)
      expect(layout.notes.map(n => n.beat)).toEqual(Array.from({ length: 16 }, (_, i) => i))
      expect(layout.beams).toEqual([])
    })

    it('tracks measure-scoped accidentals against the key signature', () => {
      // Key of G has F# in key signature
      const line = makeLine({
        beats: (barIdx) => {
          const notes = barIdx === 0
            ? ['F#2', 'F2', 'F#2', 'G2'] // F# (in sig: none), F natural ('n'), F# again ('#'), G (none)
            : ['F#2', 'G2', 'A2', 'B2']  // new bar resets to key sig, so F# needs no accidental
          return notes.map((note, i) => ({
            note, held: false, fill: null, pickup: null, beatNumbers: [barIdx * 4 + i]
          }))
        }
      })
      const layout = layoutStaffLine(line, 'G', false)
      expect(layout.timeSig).toBeNull()
      expect(layout.notes.slice(0, 4).map(n => n.shownAcc)).toEqual([null, 'n', '#', null])
      expect(layout.notes[4].shownAcc).toBeNull()
    })

    it('lays out two-feel half notes and dotted-quarter + pickup eighth', () => {
      const line = makeLine({
        twoFeel: true,
        beats: (barIdx) => [
          { note: 'C2', held: false, beatNumbers: [barIdx * 2] },
          { note: 'C2', held: true, pickup: barIdx === 0 ? 'F#2' : null, beatNumbers: barIdx === 0 ? [99] : [] },
          { note: 'G2', held: false, beatNumbers: [barIdx * 2 + 1] },
          { note: 'G2', held: true, pickup: null, beatNumbers: [] }
        ]
      })
      const layout = layoutStaffLine(line, 'C', false)
      // Bar 0: dotted-quarter + eighth pickup + half = 3 notes; bars 1..3: 2 half notes each = 6 notes
      expect(layout.notes.length).toBe(9)
      expect(layout.notes[0].duration).toBe('dotted-quarter')
      expect(layout.notes[0].dot).not.toBeNull()
      expect(layout.notes[1].duration).toBe('eighth')
      expect(layout.notes[1].beat).toBe(99)
      expect(layout.notes[1].flag).not.toBeNull()
      expect(layout.notes[2].duration).toBe('half')
      expect(layout.notes[3].duration).toBe('half')
    })

    it('lays out swung eighth skips and triplet fills with beams and non-overlapping x positions', () => {
      const line = makeLine({
        beats: () => [
          { note: 'C2', held: false, fill: { kind: 'octave', notes: ['C3'] }, beatNumbers: [0, 1] },
          { note: 'D2', held: false, fill: { kind: 'run', notes: ['Eb2', 'E2'] }, beatNumbers: [2, 3, 4] },
          { note: 'F2', held: false, fill: null, beatNumbers: [5] },
          { note: 'G2', held: false, fill: null, beatNumbers: [6] }
        ]
      })
      const layout = layoutStaffLine(line, 'C', false)
      // Bar 0 alone has 2 + 3 + 1 + 1 = 7 notes; bars 1..3 have 7 each = 28 notes
      expect(layout.notes.length).toBe(28)
      expect(layout.beams.length).toBe(8) // 2 beamed groups per bar * 4 bars
      expect(layout.beams[0].tripletLabel).toBeNull()
      expect(layout.beams[1].tripletLabel).not.toBeNull()
      expect(layout.notes[1].ghost).toBe(true) // octave fill is ghosted
      // All notes in the bar are strictly increasing in X with room for noteheads
      const bar0Notes = layout.notes.slice(0, 7)
      for (let i = 1; i < bar0Notes.length; i++) {
        expect(bar0Notes[i].x - bar0Notes[i - 1].x).toBeGreaterThanOrEqual(11)
      }
      // Triplet note with an accidental (Eb2) has room before it
      expect(bar0Notes[3].shownAcc).toBe('b')
      expect(bar0Notes[3].x - bar0Notes[2].x).toBeGreaterThanOrEqual(21)
    })

    it('draws rests, and tied notes that are not struck again', () => {
      const plain = (note, n) => ({ note, held: false, fill: null, pickup: null, beatNumbers: [n] })
      const line = { bars: [
        // stop-time: a hit, two beats of air, a pickup back in
        { chords: ['C7'], beats: [
          plain('C2', 0), { note: 'E2', rest: true, beatNumbers: [] }, { note: 'G2', rest: true, beatNumbers: [] },
          { note: 'A2', held: false, fill: { kind: 'tie', notes: ['Bb2'] }, beatNumbers: [1, 2] }] },
        // tied in over the barline
        { chords: ['F7'], tiedIn: true, beats: [
          { note: 'Bb2', beatNumbers: [] }, plain('A2', 3), plain('G2', 4), plain('F2', 5)] },
        // the two-feel bounce: beat 3 early, on the "and" of 2, and held
        { chords: ['Bb7'], twoFeel: true, beats: [
          { note: 'Bb1', held: false, beatNumbers: [6] }, { note: 'Bb1', held: true, pickup: 'F2', bounce: true, beatNumbers: [7] },
          { note: 'F2', tiedIn: true, beatNumbers: [] }, { note: 'F2', held: true, beatNumbers: [] }] },
        // in two, with beat 4 walked up
        { chords: ['Eb7'], twoFeel: true, beats: [
          { note: 'Eb2', held: false, beatNumbers: [8] }, { note: 'Eb2', held: true, beatNumbers: [] },
          { note: 'G2', held: false, beatNumbers: [9] }, { note: 'A2', held: false, beatNumbers: [10] }] }
      ] }
      const layout = layoutStaffLine(line, 'C', false)
      expect(layout.rests.length).toBe(2)
      expect(layout.notes.filter(n => !n.tied).map(n => n.beat)).toEqual(Array.from({ length: 11 }, (_, i) => i))
      const tied = layout.notes.filter(n => n.tied)
      expect(tied.map(n => [n.noteName, n.duration, n.shownAcc])).toEqual([['Bb2', 'quarter', null], ['F2', 'half', null]])
      expect(tied.every(n => n.tie && n.beat === undefined)).toBe(true)
      // the bounce is a real note, the note before it a dotted quarter
      const bounce = layout.notes.find(n => n.beat === 7)
      expect(bounce.ghost).toBe(false)
      expect(layout.notes.find(n => n.beat === 6).duration).toBe('dotted-quarter')
      // beat 3 of the last bar is only a quarter when beat 4 walks
      expect(layout.notes.slice(-3).map(n => n.duration)).toEqual(['half', 'quarter', 'quarter'])
    })

    it('builds vector shapes for accidentals', () => {
      expect(accidentalShapes('#', 10, 62).lines.length).toBe(4)
      expect(accidentalShapes('b', 10, 62).paths.length).toBe(1)
      expect(accidentalShapes('n', 10, 62).lines.length).toBe(4)
      expect(accidentalShapes('bb', 10, 62).paths.length).toBe(2)
      expect(accidentalShapes('##', 10, 62).lines.length).toBe(2)
    })

    it('lays out every line of a generated SongWriter chorus across keys and forms', () => {
      utils.seed(12)
      for (const form of Object.keys(FORMS)) {
       for (let chorus = 0; chorus < 12; chorus++) {
        const sw = new SongWriter(chorus, null, form)
        sw.generate()
        sw.notes = sw.gather()
        const expectedBeats = sw.flatten(sw.notes).flat().filter(Boolean).map(e => e.beat)
        const renderedBeats = []
        sw.sections().forEach((section, sIdx) => {
          section.lines.forEach((line, lIdx) => {
            const layout = layoutStaffLine(line, sw.key, sIdx === 0 && lIdx === 0)
            layout.notes.forEach(n => {
              expect(Number.isFinite(n.x)).toBe(true)
              expect(Number.isFinite(n.y)).toBe(true)
              expect(n.y).toBeGreaterThanOrEqual(20)
              expect(n.y).toBeLessThanOrEqual(105)
              if (!n.tied) { renderedBeats.push(n.beat) }
            })
            // every bar adds up to four beats
            const lengths = { half: 2, 'dotted-quarter': 1.5, quarter: 1, eighth: 0.5 }
            expect(layout.notes.reduce((sum, n) => sum + (n.triplet ? 1 / 3 : lengths[n.duration]), 0) + layout.rests.length).toBeCloseTo(16)
          })
        })
        expect(renderedBeats).toEqual(expectedBeats)
       }
      }
      utils.seed(null)
    })
  })
})
