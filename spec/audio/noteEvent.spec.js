import { toNote } from '../../src/audio/noteEvent.js'
import { DEFAULT_SETTINGS, PRESETS, engineValues } from '../../src/audio/settings.js'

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
  it('sends the numeric dials and the preset as numbers', () => {
    const values = engineValues({ ...DEFAULT_SETTINGS, preset: 'gut', style: 'hardbop' })
    expect(values.sustain).toBe(DEFAULT_SETTINGS.sustain)
    expect(values.sustainScale).toBe(PRESETS.gut.sustainScale)
    expect(Object.values(values).every(v => typeof v === 'number')).toBe(true)
  })

  it('falls back to the upright for a voice that no longer exists', () => {
    expect(engineValues({ ...DEFAULT_SETTINGS, preset: 'classic' }).bodyScale).toBe(PRESETS.upright.bodyScale)
  })
})
