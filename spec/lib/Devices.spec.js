// The things that span more than one beat or bar: ties over the barline,
// stop-time, hemiolas, pedals, two-feel craft, and rewriting a line that
// is already partly played. Checked over many seeded choruses.
import { Chord, Note } from 'tonal'
import { generateSongs } from 'scripts/metrics.js'
import SongWriter from 'src/lib/SongWriter.js'
import { COOLDOWN } from 'src/lib/Delights.js'
import utils from 'src/lib/utils.js'

afterEach(() => utils.seed(null))

const songs = generateSongs(150, 11)
const bars = songs.flatMap(sw => sw.bars())
const some = (list) => expect(list.length).toBeGreaterThan(0)

it('holds a tied note over the barline: the next bar does not play its beat 1', () => {
  const tying = bars.filter(bar => bar.beats[3].fill && bar.beats[3].fill.kind === 'tie')
  some(tying)
  tying.forEach(bar => {
    const next = bar.nextBar
    expect(next).toBeTruthy()
    expect(next.tiedIn).toBe(true)
    // the held note is the next bar's beat 1, which stays in the line
    expect(bar.beats[3].fill.notes).toEqual([next.beats[0].note])
    expect(next.beats[0].events()).toEqual([null])
    expect(next.beats[0].display()).toEqual([{ text: '–' }])
    expect(next.beats[0].beatNumbers).toEqual([])
    const tied = bar.beats[3].events()[2]
    expect(tied).toMatchObject({ tied: true, role: 'skip' })
  })
  // and no bar is tied into without a tie
  bars.filter(bar => bar.tiedIn).forEach(bar => expect(bar.lastBar.beats[3].fill.kind).toEqual('tie'))
})

it('stops time: a hit, two beats of air, and a pickup', () => {
  const stops = bars.filter(bar => bar.stopTime)
  some(stops)
  stops.forEach(bar => {
    expect(bar.beats[0].events()[0].ring).toBeGreaterThan(1)
    expect(bar.beats[1].events()).toEqual([null])
    expect(bar.beats[2].events()).toEqual([null])
    expect(bar.beats[1].display()).toEqual([{ text: '·' }])
    expect(bar.beats[3].fill).toBeTruthy()
    // the notes are still there for the harmony
    bar.beats.forEach(b => expect(Note.midi(b.note)).not.toBe(null))
  })
})

it('plays a hemiola over two bars of one dominant', () => {
  const starts = bars.filter(bar => bar.startsHemiola)
  some(starts)
  starts.forEach(bar => {
    const next = bar.nextBar
    expect(Chord.get(bar.chord).type).toEqual('dominant seventh')
    expect(next.chord).toEqual(bar.chord)
    const m = bar.beats.map(b => Note.midi(b.note))
    expect(m[0]).toEqual(m[3])
    expect(Note.midi(next.beats[0].note)).toEqual(m[1])
    if (next.hemiola) { expect(Note.midi(next.beats[1].note)).toEqual(m[2]) }
  })
})

it('pedals on a root, never twice in a few bars unless one runs into the next', () => {
  const pedals = bars.filter(bar => bar.pedal)
  some(pedals)
  pedals.forEach(bar => {
    const m = bar.beats.map(b => Note.midi(b.note))
    expect(m[0] % 12).toEqual(Note.chroma(Chord.get(bar.chord).tonic))
    const before = bar.lastBar
    if (before && before.pedal) { expect(before.pedalInto).toEqual(bar.chord) }
  })
  // each kind of pedal bar turns up
  expect(new Set(pedals.map(bar => bar.beats.map(b => Note.midi(b.note)).slice(0, 3).map((v, i, a) => v - a[0]).join())).size).toBeGreaterThan(3)
})

it('walks out of two-feel, bounces, and walks beat 4 up, each some of the time', () => {
  const lastInTwo = bars.filter((bar, i) => bar.line.twoFeel && bars[i + 1] && !bars[i + 1].line.twoFeel)
  const whole = lastInTwo.filter(bar => bar.walkIn === 'whole')
  const half = lastInTwo.filter(bar => bar.walkIn === 'half')
  some(whole); some(half); some(lastInTwo.filter(bar => !bar.walkIn))
  whole.forEach(bar => {
    expect(bar.twoFeel).toBe(false)
    expect(bar.beats.every(b => !b.held)).toBe(true)
  })
  half.forEach(bar => {
    expect(bar.beats[1].held).toBe(true)
    expect(bar.beats[3].held).toBeFalsy()
  })
  const bounces = bars.filter(bar => bar.beats[1].bounce)
  some(bounces)
  bounces.forEach(bar => {
    expect(bar.beats[1].pickup).toEqual(bar.beats[2].note)
    expect(bar.beats[2].events()).toEqual([null])
    expect(bar.beats[1].events()[2].tied).toBe(true)
  })
})

it('shows what it plays: every numbered note on the score is a sounding event', () => {
  songs.slice(0, 40).forEach(sw => {
    const events = sw.flatten(sw.notes).flat().filter(e => e)
    expect(events.map(e => e.beat)).toEqual(events.map((_, i) => i))
    const shown = sw.bars().flatMap(bar => bar.beats.flatMap(b => b.display())).filter(item => item.beat !== undefined)
    expect(shown.map(item => [item.beat, item.text])).toEqual(events.map(e => [e.beat, e.note]))
  })
})

it('plans gestures and sequences, and uses them only some of the time', () => {
  const kinds = new Set(bars.filter(bar => bar.gesture).map(bar => bar.gesture.kind))
  expect([...kinds].sort()).toEqual(['cliche', 'iiV', 'sweep'])
  const sequenced = bars.filter(bar => bar.sequenceOf)
  const answering = sequenced.filter(bar => bar.sequenceFrom)
  some(answering)
  expect(answering.length).toBeLessThan(sequenced.length * 0.6)
  // never more than three bars of one motif
  bars.forEach(bar => expect(bar.sequenceRun || 0).toBeLessThanOrEqual(2))
})

// two choruses, the second queued behind the first as the player has them
function pair(seed, form) {
  utils.seed(seed)
  const first = new SongWriter(0, null, form)
  first.generate()
  first.notes = first.gather()
  const second = new SongWriter(0, first)
  second.generate()
  second.notes = second.gather()
  return [first, second]
}
const noteNames = (sw) => sw.flatten(sw.notes).map(beat => beat.map(e => e && e.note))
const spiceOk = (delights) => {
  const events = delights.events.slice().sort((a, b) => a.pos - b.pos)
  events.forEach((e, i) => {
    if (!i) { return }
    expect(e.pos - events[i - 1].pos).toBeGreaterThanOrEqual(COOLDOWN)
    expect(e.kind).not.toEqual(events[i - 1].kind)
  })
}

it('rewrites from inside a phrase or at the chorus seam, with a chorus queued behind', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const form = ['blues', 'rhythm changes', 'AABA', 'modal'][seed % 4]
    const [first, second] = pair(seed, form)
    const count = first.bars().length
    const from = [count - 1, 6, 9, 1][seed % 4]
    const before = noteNames(first)
    const kept = first.bars()[from].beats[0].note
    first.regenerateFrom(from)
    second.continueFrom(first)
    expect(noteNames(first).slice(0, from * 4)).toEqual(before.slice(0, from * 4))
    expect(first.bars()[from].beats[0].note).toEqual(kept)
    expect(second.bars()[0].beats[0].note).toEqual(first.bars().at(-1).nextBarFirstNote)
    ;[first, second].forEach(sw => {
      const events = sw.flatten(sw.notes).flat().filter(e => e)
      expect(events.map(e => e.beat)).toEqual(events.map((_, i) => i))
      events.forEach(e => expect(Note.midi(e.note)).not.toBe(null))
    })
    spiceOk(first.delights)
    // each bar is remembered once, however often it was written
    const filed = [...first.memory.figures.values()].flat().map(f => f.bar)
    expect(new Set(filed).size).toEqual(filed.length)
  }
})

it('keeps a tie the bar before the cut already played', () => {
  let checked = 0
  for (let seed = 1; seed <= 400 && checked < 3; seed++) {
    utils.seed(seed)
    const sw = new SongWriter(0, null, 'blues')
    sw.chorusInKey = 1
    sw.generate()
    sw.notes = sw.gather()
    const at = sw.bars().findIndex(bar => bar.tiedIn)
    if (at < 1) { continue }
    checked++
    sw.regenerateFrom(at)
    const bar = sw.bars()[at]
    expect(bar.tiedIn).toBe(true)
    expect(sw.flatten(sw.notes)[at * 4]).toEqual([null])
    // but a tie the rewritten bar itself had made is taken back
    sw.regenerateFrom(at - 1)
    const again = sw.bars()[at - 1].beats[3].fill
    expect(sw.bars()[at].tiedIn).toBe(!!(again && again.kind === 'tie'))
  }
  expect(checked).toEqual(3)
})

it('only remembers what was played earlier, so a queued chorus cannot be recalled', () => {
  const [first, second] = pair(21, 'blues')
  const late = second.bars()[4]
  const key = late.memoryKey
  expect(first.memory.heard(key, late.tunePos).every(f => f.pos < late.tunePos)).toBe(true)
  const early = first.bars()[4]
  expect(first.memory.heard(early.memoryKey, early.tunePos).some(f => f.bar === late)).toBe(false)
})
