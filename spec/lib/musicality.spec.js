// Whole-song statistics checked against what a hard bop walking line
// should look like. `npm run analyze` prints the same numbers in full.
import { analyze, generateSongs } from 'scripts/metrics.js'
import utils from 'src/lib/utils.js'

const seeds = [1, 2]
const results = seeds.map(seed => [seed, analyze(generateSongs(60, seed))])

describe.each(results)('seed %i', (seed, stats) => {
  it('only produces playable, well-spelled notes in bass range', () => {
    expect(stats.invalidNotes).toEqual(0)
    expect(stats.outOfRange).toEqual(0)
    expect(stats.awkwardSpelling).toEqual(0)
  })

  it('lands on chord tones on the strong beats', () => {
    expect(stats.beat1ChordToneOnChange).toEqual(1)
    // planned landings on a 3rd or 5th (a ii-V walked through, the blues'
    // #IV up to the 5th) take a little off the corpus's ~80%
    expect(stats.beat1RootOnChange).toBeGreaterThan(0.66)
    expect(stats.beat1RootOnChange).toBeLessThan(0.9)
    expect(stats.beat3ChordTone).toBeGreaterThan(0.55)
    expect(stats.beat3ChordTone).toBeLessThan(0.85)
  })

  it('stays inside the harmony, resolving any outside notes', () => {
    expect(stats.outsideBeats23).toBeLessThan(0.12)
    expect(stats.outsideUnresolved).toBeLessThan(0.04)
    expect(stats.colorUnresolved).toEqual(0)
    expect(stats.soundedInvalid).toEqual(0)
  })

  it('walks smoothly, approaching each bar by step or 4th/5th', () => {
    expect(stats.approachHalfStep + stats.approachWholeStep + stats.approachFourthFifth).toBeGreaterThan(0.8)
    expect(stats.approachLeap).toBeLessThan(0.04)
    expect(stats.leapsOverFifth).toBeLessThan(0.05)
    expect(stats.repeatedNotes).toBeLessThan(0.04)
    // nothing jumps an octave into the barline (it was 1 bar in 20)
    expect(stats.beat4OctaveJumps).toBeLessThan(0.005)
    expect(stats.leapsOverFifth).toBeLessThan(0.02)
    // or steps into a bar and straight back out (1 in 10)
    expect(stats.barlineBounceBack).toBeLessThan(0.06)
    expect(stats.splitBeat2Step + stats.splitBeat2FourthFifth).toBeGreaterThan(0.75)
  })

  it('shapes each bar the way its phrase is going, and answers sequences', () => {
    expect(stats.arcAlignment).toBeGreaterThan(0.58)
    expect(stats.sequenceOpening).toBeGreaterThan(2 * stats.plainOpening)
  })

  it('arpeggiates and turns around instead of running scales', () => {
    expect(stats.contourReversal).toBeGreaterThan(0.25)
    expect(stats.contourReversal).toBeLessThan(0.45)
    expect(stats.oneDirectionBars).toBeLessThan(0.45)
    expect(stats.beat2ChordTone).toBeGreaterThan(0.45)
    expect(stats.leapsInBar).toBeGreaterThan(0.2)
    // the stock climb (R +2 +3 +4) is ~5% of FiloBass bars; recall bunches
    // it up in a short sample like this one
    expect(stats.topShapeShare).toBeLessThan(0.09)
  })

  it('comes back to its own figures when the harmony comes back', () => {
    // a bar comes back whole less often than it did (it was copied 3 or 4
    // bars running); as often again it keeps its opening and ends anew
    expect(stats.recallSameBar).toBeGreaterThan(0.1)
    expect(stats.recallSameBar).toBeLessThan(0.28)
    expect(stats.recallVariedBar).toBeGreaterThan(0.1)
    expect(stats.recallVariedOrExact).toBeGreaterThan(0.3)
    expect(stats.recallVariedOrExact).toBeLessThan(0.55)
    expect(stats.replayedBarsRunning).toEqual(0)
    // the same landing, though a hotter chorus may take it an octave up
    expect(stats.recallSameBeat1).toBeGreaterThan(0.5)
    expect(stats.recallSameBeat1Class).toBeGreaterThan(0.72)
    expect(stats.stockFigureUp4).toBeGreaterThan(0.1)
  })

  it('lands the second chord of a split bar on its root, and plays heads in two', () => {
    expect(stats.splitBeat3Root).toBeGreaterThan(0.7)
    expect(stats.twoFeelBars).toBeGreaterThan(0.05)
    expect(stats.twoFeelBars).toBeLessThan(0.3)
  })

  it('walks chromatically into chord changes, most of all when resolving', () => {
    expect(stats.doubleChromatic).toBeGreaterThan(0.1)
    expect(stats.beat3OnTarget).toBeLessThan(0.07)
    expect(stats.resolutionHalfStep).toBeGreaterThan(stats.approachHalfStep)
    expect(stats.sameChordRoot).toBeLessThan(0.5)
  })

  it('fills about a quarter of the bars, in stretches, on any beat', () => {
    expect(stats.fillBars).toBeGreaterThan(0.18)
    expect(stats.fillBars).toBeLessThan(0.36)
    expect(stats.fillAfterFill).toBeGreaterThan(stats.fillBars + 0.1)
    expect(stats.quietWindows).toBeGreaterThan(0.1)
    expect(Math.max(...stats.fillByBeat)).toBeLessThan(2 * Math.min(...stats.fillByBeat))
    expect(stats.sameFillNextBar).toBeLessThan(0.1)
  })

  it('tells a story: choruses differ in register and loudness', () => {
    expect(stats.chorusRegisterDelta).toBeGreaterThan(3)
    expect(stats.tuneDynamicRange).toBeGreaterThan(0.17)
    expect(stats.chorusDynamicSpread).toBeGreaterThan(0.06)
    expect(stats.bridgeContrast).toBeGreaterThan(1)
  })

  it('pedals, ties and walks out of two now and then, not all the time', () => {
    expect(stats.pedalBars).toBeGreaterThan(0.015)
    expect(stats.pedalBars).toBeLessThan(0.07)
    expect(stats.tiedSyncopations).toBeGreaterThan(0.005)
    expect(stats.tiedSyncopations).toBeLessThan(0.05)
    expect(stats.twoFeelWalkIns).toBeGreaterThan(0.4)
    expect(stats.twoFeelWalkIns).toBeLessThan(0.95)
  })

  it('keeps the spice rare, spaced and varied', () => {
    expect(stats.spicePerChorus).toBeGreaterThan(0.4)
    expect(stats.spicePerChorus).toBeLessThanOrEqual(2)
    expect(stats.spiceRepeats).toEqual(0)
    expect(stats.spiceClosest).toBeGreaterThanOrEqual(4)
    expect(Object.keys(stats.spiceKinds).length).toBeGreaterThanOrEqual(5)
  })

  it('lets walking notes ring, with no short notes by default', () => {
    expect(stats.shortNotes).toBeLessThan(0.05)
  })
})

it('leaves the random source as it found it', () => {
  // the analyzer used to leave a source that called itself
  expect(() => utils.random()).not.toThrow()
  expect(utils.random()).toBeLessThan(1)
})

it('is reproducible for a given seed', () => {
  const a = generateSongs(3, 42).map(sw => JSON.stringify(sw.notes))
  const b = generateSongs(3, 42).map(sw => JSON.stringify(sw.notes))
  expect(a).toEqual(b)
})
