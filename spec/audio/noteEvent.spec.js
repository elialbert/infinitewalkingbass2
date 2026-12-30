import { toNote, swingRatio } from '../../src/audio/noteEvent.js'
import { DEFAULT_SETTINGS, PRESETS, VOICE_KEYS, applyPreset, engineValues } from '../../src/audio/settings.js'

const settings = { ...DEFAULT_SETTINGS, laidBack: 10, humanize: 0 }
const mid = () => 0.5

describe('toNote', () => {
  it('gives the engine a pitch, a length in seconds and a delay', () => {
    const note = toNote({ note: 'A1', velocity: 0.8, length: 0.9, gap: 1 }, settings, 0.5, mid)
    expect(note.midi).toBe(33)
    expect(note.delay).toBeCloseTo(0.01)
    expect(note.seconds).toBeCloseTo(0.45)
    expect(note.mute).toBe(false)
  })

  it('stops a note before the next one, whatever the timing spread', () => {
    const loose = { ...settings, humanize: 20 }
    const note = toNote({ note: 'C2', velocity: 0.8, length: 1, gap: 1, mute: true }, loose, 0.5, mid)
    expect(note.seconds).toBeCloseTo(0.5 - 0.048)
    expect(note.mute).toBe(true)
  })

  it('scales accents with the dynamics dial and ghosts with the ghost dial', () => {
    const flat = toNote({ note: 'C2', velocity: 1, length: 1 }, { ...settings, dynamics: 0 }, 0.5, mid)
    expect(flat.velocity).toBeCloseTo(0.8)
    const ghost = toNote({ note: 'C2', velocity: 0.8, length: 0.2, duration: '32n' }, { ...settings, ghost: 0.5 }, 0.5, mid)
    expect(ghost.velocity).toBeCloseTo(0.4)
  })

  it('never asks for a note too short to hear', () => {
    expect(toNote({ note: 'C2', velocity: 0.8, length: 0 }, settings, 0.5, mid).seconds).toBe(0.03)
  })
})

describe('engineValues', () => {
  it('sends the engine its dials as numbers and keeps the page\'s own', () => {
    const values = engineValues({ ...DEFAULT_SETTINGS, style: 'hardbop' })
    expect(values.sustain).toBe(DEFAULT_SETTINGS.sustain)
    expect(values.tempo).toBeUndefined()
    expect(values.legato).toBeUndefined()
    expect(Object.values(values).every(v => typeof v === 'number')).toBe(true)
  })
})

describe('applyPreset', () => {
  it('sets a voice\'s dials over the defaults, whatever was there', () => {
    const mine = { ...DEFAULT_SETTINGS, tempo: 180, octave: 1, growl: 1, sustain: 7 }
    const gut = applyPreset(mine, 'gut')
    expect(gut.preset).toBe('gut')
    expect(gut.sustain).toBe(PRESETS.gut.values.sustain)
    expect(gut.growl).toBe(PRESETS.gut.values.growl)
    expect(gut.highRing).toBe(PRESETS.gut.values.highRing)
    // the page's settings and the speaker's octave are not the voice's
    expect(gut.tempo).toBe(180)
    expect(gut.octave).toBe(1)
  })

  it('goes back to the default voice exactly', () => {
    const back = applyPreset(applyPreset({ ...DEFAULT_SETTINGS }, 'fretless'), 'upright')
    expect(back).toEqual(DEFAULT_SETTINGS)
  })

  it('falls back to the upright for a voice that no longer exists', () => {
    expect(applyPreset({ ...DEFAULT_SETTINGS }, 'classic').preset).toBe('upright')
  })

  it('only moves dials that exist', () => {
    Object.values(PRESETS).forEach(p => {
      Object.keys(p.values).forEach(k => expect(VOICE_KEYS).toContain(k))
    })
  })
})

describe('the pocket', () => {
  const flat = { ...DEFAULT_SETTINGS, laidBack: 0, humanize: 0 }
  const skip = { note: 'C2', velocity: 0.6, length: 0.3, role: 'skip' }

  it('swings deeper at a slow tempo and straighter at a fast one', () => {
    expect(swingRatio(80)).toBeCloseTo(0.70)
    expect(swingRatio(134)).toBeCloseTo(2 / 3)
    expect(swingRatio(240)).toBeCloseTo(0.60)
    expect(swingRatio(117)).toBeGreaterThan(swingRatio(134))
    expect(swingRatio(167)).toBeLessThan(swingRatio(134))
    // the swung "and" moves; at the tuned tempo it stays on the triplet
    expect(toNote(skip, flat, 60 / 80, mid).delay).toBeCloseTo((0.70 - 2 / 3) * 60 / 80)
    expect(toNote(skip, flat, 60 / 134, mid).delay).toBeCloseTo(0)
    expect(toNote(skip, flat, 60 / 220, mid).delay).toBeLessThan(0)
  })

  it('sits beat 1 back, pulls 2 and 4 forward, and lays half notes back further', () => {
    const at = (tags) => toNote({ note: 'C2', velocity: 0.8, length: 0.9, energy: 0.5, ...tags }, flat, 0.5, mid).delay
    expect(at({ at: 0 })).toBeGreaterThan(at({ at: 2 }))
    expect(at({ at: 1 })).toBeLessThan(at({ at: 2 }))
    expect(at({ at: 3 })).toEqual(at({ at: 1 }))
    expect(at({ at: 0, two: true })).toBeGreaterThan(at({ at: 0 }))
    expect(at({ at: 2, energy: 1 })).toBeLessThan(at({ at: 2 }))
    expect(at({ at: 2, layback: 2 }) - at({ at: 2 })).toBeCloseTo(0.002)
    // nothing moves more than a few ms
    ;[0, 1, 2, 3].forEach(k => expect(Math.abs(at({ at: k, energy: 1, two: true }))).toBeLessThan(0.012))
  })

  it('uses the draws an event carries, so the page and a render agree', () => {
    const loose = { ...flat, humanize: 10 }
    const event = { note: 'C2', velocity: 0.8, length: 0.9, drift: 0.5, jitter: -1 }
    const once = toNote(event, loose, 0.5, () => 0.9).delay
    expect(toNote(event, loose, 0.5, () => 0.1).delay).toEqual(once)
    expect(once).toBeCloseTo((0.6 * 0.5 - 0.4) * 0.01)
  })

  it('stops a note where the next one really starts', () => {
    const loose = { ...flat, humanize: 10 }
    const next = (drift) => ({ note: 'D2', velocity: 0.8, drift, jitter: drift })
    const event = (follow) => ({ note: 'C2', velocity: 0.8, length: 1, gap: 1, drift: 0, jitter: 0, follow })
    const early = toNote(event(next(-1)), loose, 0.5, mid).seconds
    const late = toNote(event(next(1)), loose, 0.5, mid).seconds
    expect(early).toBeCloseTo(0.5 - 0.010 - 0.008)
    expect(late).toBeCloseTo(0.5)
    // a note before a tightened swung "and" ends before it
    const beforeSkip = { note: 'C2', velocity: 0.8, length: 2 / 3, gap: 2 / 3, drift: 0, jitter: 0, follow: { ...skip, drift: 0, jitter: 0 } }
    const fast = 60 / 220
    expect(toNote(beforeSkip, flat, fast, mid).seconds).toBeLessThan((2 / 3) * fast + toNote(beforeSkip.follow, flat, fast, mid).delay)
  })
})
