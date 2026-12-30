import utils from 'src/lib/utils.js'
import WalkScorer, { degrees } from 'src/lib/WalkScorer.js'
import { Note } from 'tonal'

afterEach(() => utils.setRandom(null))

const m = (n) => Note.midi(n)

it('reads chord degrees from the chord and its mode', () => {
  const d = degrees('C7')
  expect([d['2'], d['3'], d['5'], d['6'], d['7']]).toEqual([2, 4, 7, 9, 10])
  expect(degrees('Dm7')['3']).toEqual(3)
  expect(degrees('Cmaj7')['7']).toEqual(11)
})

it('only offers in-range candidates whose outside notes resolve by half step', () => {
  const ws = new WalkScorer('Dm7')
  const cands = ws.candidates(m('D2'), m('G2'))
  expect(cands.length).toBeGreaterThan(100)
  cands.forEach(([b2, b3, b4]) => {
    ;[b2, b3, b4].forEach(n => {
      expect(n).toBeGreaterThanOrEqual(m('E1'))
      expect(n).toBeLessThanOrEqual(m('F3'))
    })
    if (!ws.isInside(b2)) { expect(Math.abs(b3 - b2)).toEqual(1) }
    if (!ws.isInside(b3)) { expect(Math.abs(b4 - b3)).toEqual(1) }
  })
})

it('recognizes vocabulary cells from any starting degree', () => {
  const ws = new WalkScorer('Cmaj7')
  expect(ws.matchCell(['C2', 'D2', 'E2', 'G2'].map(m))).toEqual(['1-2-3-5', true])
  expect(ws.matchCell(['C2', 'D2', 'E2', 'F#2'].map(m))).toEqual(['1-2-3-5', false])
  expect(ws.matchCell(['G1', 'G#1', 'A1', 'B1'].map(m))).toEqual(['5-#5-6-7', true])
  // 1-2-b3-3 needs a major third
  expect(new WalkScorer('Dm7').cells.map(c => c[0])).not.toContain('1-2-b3-3')
})

it('scores a half-step approach above a leap into the next bar', () => {
  const ws = new WalkScorer('C7')
  const first = m('C2'), target = m('F2')
  const halfStep = ws.score(first, [m('D2'), m('E2'), m('F#2')], target, [])
  const leap = ws.score(first, [m('D2'), m('E2'), m('B1')], target, [])
  expect(halfStep).toBeGreaterThan(leap)
})

it('penalizes repeating a recent bar shape', () => {
  const ws = new WalkScorer('C7')
  const cand = [m('D2'), m('E2'), m('E2') + 1]
  const fresh = ws.score(m('C2'), cand, m('G2'), [])
  const repeated = ws.score(m('C2'), cand, m('G2'), ['2,2,1'])
  expect(repeated).toBeLessThan(fresh)
})

it('chooses reproducibly from the seeded random source', () => {
  utils.seed(5)
  const a = new WalkScorer('Dm7').choose(m('D2'), m('G2'))
  utils.seed(5)
  const b = new WalkScorer('Dm7').choose(m('D2'), m('G2'))
  utils.seed(null)
  expect(a).toEqual(b)
  expect(a.notes.length).toEqual(3)
})

it('walks into a resolution by half step more often than into other changes', () => {
  utils.seed(4)
  const ws = new WalkScorer('G7')
  const first = Note.midi('G1')
  const target = Note.midi('C2')
  const halfShare = (context) => {
    let half = 0
    for (let i = 0; i < 400; i++) {
      const pick = ws.choose(first, target, [], context)
      if (Math.abs(target - pick.notes[2]) === 1) { half++ }
    }
    return half / 400
  }
  expect(halfShare({ change: true, resolve: 2 })).toBeGreaterThan(halfShare({ change: true, resolve: 0 }) + 0.1)
  utils.seed(null)
})

it('does not give the arrival away on beat 3', () => {
  const ws = new WalkScorer('G7')
  const first = Note.midi('G1')
  const target = Note.midi('C2')
  const early = [Note.midi('A1'), Note.midi('C2'), Note.midi('B1')]
  const later = [Note.midi('A1'), Note.midi('B1'), Note.midi('B1') + 2]
  const s = (cand, context) => ws.score(first, cand, target, [], context)
  expect(s(early, { change: true }) - s(early, {})).toBeLessThan(0)
  expect(s(later, { change: true }) - s(later, {})).toEqual(0)
})

it('reads altered degrees from the root, whatever the chord', () => {
  expect(degrees('Dm7')['b3']).toEqual(3)
  expect(degrees('C7')['b7']).toEqual(10)
  expect(degrees('Cmaj7')['#4']).toEqual(6)
  const names = (chord) => new WalkScorer(chord).cells.map(c => c[0])
  // a cell with a note played twice running over this chord drops out
  expect(names('Dm7')).not.toContain('1-b3-3-5')
  expect(names('C7')).toContain('1-b3-3-5')
  expect(names('C7')).toContain('1-3-2-1')
  new WalkScorer('C7').cells.forEach(([, semis]) => semis.forEach(v => expect(Number.isFinite(v)).toBe(true)))
})

it('matches the new cells against bars it can actually offer', () => {
  const ws = new WalkScorer('C7')
  expect(ws.matchCell(['C2', 'G2', 'A2', 'Bb2'].map(m))).toEqual(['1-5-6-b7', true])
  expect(ws.matchCell(['G2', 'E2', 'D2', 'C2'].map(m))).toEqual(['5-3-2-1 down', true])
  // a whole cell wins over one that only shares its opening
  expect(new WalkScorer('Cmaj7').matchCell(['C2', 'E2', 'D2', 'C2'].map(m))).toEqual(['1-3-2-1', true])
  const offered = ws.candidates(m('C2'), m('B2')).map(c => c.join())
  expect(offered).toContain(['G2', 'A2', 'Bb2'].map(m).join())
})

it('never jumps more than a 5th into the barline, and no longer rewards an octave there', () => {
  const ws = new WalkScorer('Cmaj7')
  ws.candidates(m('C2'), m('A2')).forEach(([, b3, b4]) => expect(Math.abs(b4 - b3)).toBeLessThanOrEqual(7))
  // E2 to E3 on beat 4 used to outscore a step
  const octave = ws.score(m('C2'), [m('D2'), m('E2'), m('E3')], m('A2'), [])
  const step = ws.score(m('C2'), [m('D2'), m('E2'), m('G2')], m('A2'), [])
  expect(step).toBeGreaterThan(octave)
  // but an octave off the root on beat 2 is still a pop, not a jerk
  const pop = ws.score(m('C2'), [m('C3'), m('B2'), m('Bb2')], m('A2'), [])
  const jerk = ws.score(m('D2'), [m('D3'), m('B2'), m('Bb2')], m('A2'), [])
  expect(pop).toBeGreaterThan(jerk + 0.5)
})

it('brings a chromatic beat 2 in by step, or as an enclosure', () => {
  const ws = new WalkScorer('Dm7', 'G7')
  const cands = ws.candidates(m('A1'), m('C2'))
  cands.forEach(([b2, b3]) => {
    if (ws.isInside(b2, 1)) { return }
    const entry = Math.abs(b2 - m('A1'))
    expect(entry).toBeLessThanOrEqual(3)
    if (entry === 3) { expect(Math.sign(b3 - b2)).not.toEqual(Math.sign(b2 - m('A1'))) }
  })
  // A, F#, G: the enclosure is still offered
  expect(cands.some(([b2, b3]) => b2 === m('F#1') && b3 === m('G1'))).toBe(true)
  // A down a major 3rd to F... no: F is inside; Ab then G from a 4th away is not
  expect(cands.some(([b2]) => b2 === m('Ab1') - 12)).toBe(false)
})

it('approaches the second chord of a split bar like a new bar', () => {
  const ws = new WalkScorer('Dm7', 'G7')
  const s = (b2) => ws.score(m('D2'), [m(b2), m('G2'), m('B2')], m('C3'), [])
  expect(s('F#2')).toBeGreaterThan(s('F2'))
  expect(s('F2')).toBeGreaterThan(s('E2'))
  expect(ws.matchCell(['D2', 'F#2', 'G2', 'B2'].map(m), m('C3'))).toEqual(['R-half | R-half', true])
  expect(ws.matchCell(['D2', 'A2', 'G2', 'B2'].map(m), m('C3'))).toEqual(['R-5 | R-half', true])
})

it('takes each chord\'s scale from its place in the key and where it is going', () => {
  // IIIm7 in C: F and C belong, F# and C# don't
  const three = new WalkScorer('Em7', undefined, { key: 'C', nextChord: 'A7' })
  expect(three.isInside(m('F2'))).toBe(true)
  expect(three.isInside(m('F#2'))).toBe(false)
  expect(new WalkScorer('Em7').isInside(m('F#2'))).toBe(true)
  // VIm7: F natural
  expect(new WalkScorer('Am7', undefined, { key: 'C', nextChord: 'Dm7' }).isInside(m('F2'))).toBe(true)
  expect(new WalkScorer('Am7', undefined, { key: 'C', nextChord: 'Dm7' }).isInside(m('F#2'))).toBe(false)
  // IIm7 stays dorian
  expect(new WalkScorer('Dm7', undefined, { key: 'C', nextChord: 'G7' }).isInside(m('B2'))).toBe(true)
  // a tritone substitute is lydian dominant: G over Db7 into C
  expect(new WalkScorer('Db7', undefined, { key: 'C', nextChord: 'CMaj7' }).isInside(m('G2'))).toBe(true)
  expect(new WalkScorer('Db7').isInside(m('G2'))).toBe(false)
  // in a split bar the first chord looks to the second
  const split = new WalkScorer('Em7', 'A7', { key: 'C', nextChord: 'Dm7' })
  expect(split.isInside(m('F2'), 1)).toBe(true)
})

it('wants b9 and b13 on a dominant going to a minor chord, still resolved by half step', () => {
  const ws = new WalkScorer('A7', undefined, { key: 'C', nextChord: 'Dm7' })
  const plain = new WalkScorer('A7')
  const cand = [m('B1'), m('Bb1'), m('A1')]
  expect(ws.score(m('A1'), cand, m('D2'), [])).toBeGreaterThan(plain.score(m('A1'), cand, m('D2'), []))
  expect(ws.isInside(m('Bb1'))).toBe(false)
  ws.candidates(m('A1'), m('D2')).forEach(([b2, b3, b4]) => {
    if (b3 % 12 === 10) { expect(Math.abs(b4 - b3)).toEqual(1) }
    if (b2 % 12 === 10) { expect(Math.abs(b3 - b2)).toEqual(1) }
  })
})

it('reads the barline: no bouncing back, and momentum through a chromatic arrival', () => {
  const ws = new WalkScorer('G7')
  const first = m('G2'), target = m('C3')
  const back = [m('F#2'), m('A2'), m('B2')]
  expect(ws.score(first, back, target, [], { prev: m('F#2') })).toBeLessThan(ws.score(first, back, target, [], {}))
  const on = [m('A2'), m('B2'), m('B2') - 1]
  expect(ws.score(first, on, target, [], { prev: m('F#2') })).toBeGreaterThan(ws.score(first, on, target, [], {}))
})

it('leans the way the bar is heading, and toward the register, gently', () => {
  const ws = new WalkScorer('C7')
  const first = m('C2'), target = m('F2')
  const over = [m('E2'), m('G2'), m('F#2')]
  const lean = ws.score(first, over, target, [], { direction: 'up' }) - ws.score(first, over, target, [], { direction: 'down' })
  expect(lean).toBeGreaterThan(0)
  expect(lean).toBeLessThanOrEqual(0.4)
  const pull = ws.score(first, over, target, [], { register: 40 }) - ws.score(first, over, target, [], { register: 55 })
  expect(pull).toBeGreaterThan(0)
  expect(pull).toBeLessThanOrEqual(0.4)
})

it('answers a harmonic sequence with the same shape instead of avoiding it', () => {
  const ws = new WalkScorer('C7')
  const cand = [m('D2'), m('E2'), m('E2') + 1]
  const avoided = ws.score(m('C2'), cand, m('G2'), ['2,2,1'])
  const answered = ws.score(m('C2'), cand, m('G2'), ['2,2,1'], { sequenceShape: '2,2,1' })
  expect(answered).toBeGreaterThan(avoided + 2)
})

it('keeps a pinned note when a line can be made from it, and says so', () => {
  utils.seed(2)
  const ws = new WalkScorer('Dm7')
  const kept = ws.choose(m('D2'), m('G2'), [], { pins: { beat2: m('F2') } })
  expect(kept.notes[0]).toEqual(m('F2'))
  expect(kept.pinned).toBe(true)
  const dropped = ws.choose(m('D2'), m('G2'), [], { pins: { beat2: m('D3') + 12 } })
  expect(dropped.pinned).toBe(false)
  expect(dropped.notes.length).toEqual(3)
})

it('finds a line from the edges of the range, into every kind of bar', () => {
  utils.seed(6)
  const chords = [['C7'], ['Dm7', 'G7'], ['Bm7b5', 'E7'], ['F#o7'], ['EbMaj7', 'AbMaj7']]
  chords.forEach(pair => {
    const ws = new WalkScorer(pair[0], pair[1], { key: 'C', nextChord: 'CMaj7' })
    ;['E1', 'F1', 'E3', 'F3'].forEach(from => ['E1', 'C2', 'F3'].forEach(to => {
      if (Math.abs(m(from) - m(to)) > 12) { return }
      expect(ws.choose(m(from), m(to))).not.toBe(null)
    }))
  })
})
