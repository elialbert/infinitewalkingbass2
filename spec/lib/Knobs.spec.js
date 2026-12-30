import utils from 'src/lib/utils.js'
import { applyStyle, styleValues, STYLES, KNOB_KEYS, knobs, setKnobs, stepDrift, resetDrift, driftSummary, setPersona, stepPersona, newPersona, personaSummary, PERSONAS, PERSONA_NEUTRAL } from 'src/lib/Knobs.js'

// 0.7 picks adventure, 0.99 chromatic (the last two knobs)
const pick = (val) => utils.setRandom(() => val)

afterEach(() => {
  utils.setRandom(null)
  resetDrift()
  setKnobs({})
})

it('drifts a multiplier up to 25% over its dial, then back down', () => {
  setKnobs({ adventure: 2 })
  pick(0.7)
  const seen = Array.from({ length: 10 }, () => { stepDrift(); return knobs.adventure })
  expect(seen.map(v => +v.toFixed(2))).toEqual([2.1, 2.2, 2.3, 2.4, 2.5, 2.4, 2.3, 2.2, 2.1, 2])
  stepDrift()
  expect(knobs.adventure).toBeCloseTo(2.1)
})

it('drifts chromatic by adding to its dial', () => {
  setKnobs({ chromatic: -1 })
  pick(0.99)
  stepDrift()
  stepDrift()
  expect(knobs.chromatic).toBeCloseTo(-0.9)
  expect(driftSummary()).toEqual('chromatic +0.10')
})

it('keeps the drift when a dial moves', () => {
  pick(0.7)
  stepDrift()
  setKnobs({ adventure: 2 })
  expect(knobs.adventure).toBeCloseTo(2.1)
  expect(knobs.fills).toEqual(1)
})

it('takes the knobs from a style, with any knob given directly on top', () => {
  setKnobs({ style: 'relaxed' })
  expect(knobs.fills).toBeLessThan(1)
  expect(knobs.chromatic).toBeLessThan(0)
  setKnobs({ style: 'cooking', fills: 2 })
  expect(knobs.fills).toEqual(2)
  expect(knobs.adventure).toBeGreaterThan(1)
  setKnobs({ style: 'nonsense' })
  expect(knobs.fills).toEqual(1)
})

describe('persona', () => {
  afterEach(() => setPersona(null))

  it('leans the knobs toward a bassist, a step each chorus, and never snaps', () => {
    let state = { vector: { ...PERSONA_NEUTRAL }, target: 'pocket' }
    const registers = []
    for (let i = 0; i < 6; i++) {
      state = stepPersona(state)
      registers.push(state.vector.register)
    }
    registers.forEach((v, i) => { if (i) { expect(v).toBeLessThan(registers[i - 1]) } })
    expect(registers[0]).toBeGreaterThan(PERSONAS.pocket.register / 2)
    expect(registers[5]).toBeGreaterThan(PERSONAS.pocket.register)
    setPersona(state.vector)
    expect(knobs.pedals).toBeGreaterThan(1)
    expect(knobs.register).toBeLessThan(0)
    expect(personaSummary(state)).toMatch(/^deep pocket, \d+%$/)
    setPersona(null)
    expect(knobs.pedals).toEqual(1)
    expect(knobs.register).toEqual(0)
  })

  it('rides on the style and the dials', () => {
    setKnobs({ fills: 2 })
    setPersona({ ...PERSONA_NEUTRAL, fills: 0.5, chromatic: 0.1 })
    expect(knobs.fills).toBeCloseTo(1)
    expect(knobs.chromatic).toBeCloseTo(0.1)
  })

  it('turns toward another bassist on a new tune', () => {
    utils.seed(4)
    const state = newPersona()
    const next = stepPersona(state, true)
    expect(next.target).not.toEqual(state.target)
    expect(Object.keys(PERSONAS)).toContain(next.target)
  })
})

it('choosing a style sets every line dial, and keeps the other settings', () => {
  const next = applyStyle({ tempo: 180, style: 'hardbop', fills: 3 }, 'cooking')
  expect(next.tempo).toBe(180)
  expect(next.style).toBe('cooking')
  KNOB_KEYS.forEach(k => expect(next[k]).toBe(STYLES.cooking[k]))
  expect(applyStyle({}, 'nonsense')).toEqual({ style: 'hardbop', ...styleValues('hardbop') })
  // the dials are what the generator hears, moved on from the style or not
  setKnobs({ ...next, pedals: 2 })
  expect(knobs.fills).toBeCloseTo(1.5)
  expect(knobs.pedals).toBeCloseTo(2)
  setKnobs({})
})
