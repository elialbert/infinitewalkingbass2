import utils from './utils.js'

// Live generator controls. Each is a multiplier on the tuned constant it
// names (1 = as tuned), except chromatic, a score bonus per outside note
// (0 = as tuned). The player picks a style; the generator reads the knobs
// as it writes each bar.
export const KNOB_DEFAULTS = {
  fills: 1,      // Fills MOODS fill chances
  pedals: 1,     // Bar PEDAL_CHANCE
  pickups: 1,    // Bar PICKUP_CHANCE (two-feel)
  adventure: 1,  // WalkScorer temperature: higher strays further from the top pick
  chromatic: 0   // WalkScorer bonus (or, below 0, penalty) per outside note
}

export const KNOB_KEYS = Object.keys(KNOB_DEFAULTS)

// Pre-tuned sets of knobs: choosing a style in the Lines panel sets every
// line dial, and they can be moved on from there. Hard bop is the
// generator as tuned.
export const STYLES = {
  relaxed: { label: 'Relaxed', about: 'fewer fills, more pedals, close to the changes',
    fills: 0.55, pedals: 1.5, pickups: 0.6, adventure: 0.8, chromatic: -0.3 },
  hardbop: { label: 'Hard bop', about: 'the line as tuned', ...KNOB_DEFAULTS },
  cooking: { label: 'Cooking', about: 'busier, further out, more chromatic',
    fills: 1.5, pedals: 0.7, pickups: 1.5, adventure: 1.2, chromatic: 0.2 }
}
export const DEFAULT_STYLE = 'hardbop'

// a style's knobs alone
export function styleValues(name) {
  const style = STYLES[name] || STYLES[DEFAULT_STYLE]
  return Object.fromEntries(KNOB_KEYS.map(k => [k, style[k]]))
}

// `settings` with a style chosen: its name, and every line dial set by it
export function applyStyle(settings, name) {
  return { ...settings, style: STYLES[name] ? name : DEFAULT_STYLE, ...styleValues(name) }
}

// Over a long listen the line wanders: each new chorus nudges one knob a
// step past its dial, up to `max` (25%) and then back down to the dial, and
// so on. Multipliers drift by that fraction of the dial; chromatic, a bonus
// rather than a multiplier, by the same amount added on. The drift rides on
// top of the dials and is never saved.
const DRIFT = { step: 0.05, max: 0.25 }

const dials = { ...KNOB_DEFAULTS }
const drift = Object.fromEntries(Object.keys(KNOB_DEFAULTS).map(k => [k, { amount: 0, dir: 1 }]))

// Over a longer listen the player changes: each tune leans toward one of
// four bassists, a gentle set of offsets on top of the style. The five
// knobs are multiplied (chromatic added to); the rest are read directly:
//   register     semitones the line sits higher (or lower)
//   backbeat     extra weight on 2 and 4
//   layback      ms further behind the beat (negative: on top of it)
//   syncopation  multiplier on anticipations and ties
//   triplets     multiplier on triplet fills
//   dynamics     multiplier on how far loud and soft bars sit apart
export const PERSONA_NEUTRAL = {
  fills: 1, pedals: 1, pickups: 1, adventure: 1, chromatic: 0,
  register: 0, backbeat: 0, layback: 0, syncopation: 1, triplets: 1, dynamics: 1
}
export const PERSONAS = {
  pocket: { ...PERSONA_NEUTRAL, label: 'deep pocket', fills: 0.9, pedals: 1.5, adventure: 0.9, chromatic: -0.1, register: -2, backbeat: 0.03, layback: 2, syncopation: 0.8, triplets: 0.8 },
  bebop: { ...PERSONA_NEUTRAL, label: 'singing bebop', fills: 1.1, pedals: 0.8, adventure: 1.05, chromatic: 0.15, register: 2, triplets: 1.4 },
  bouncy: { ...PERSONA_NEUTRAL, label: 'bouncy swing', fills: 1.15, pedals: 0.9, pickups: 1.3, backbeat: 0.01, layback: -2, syncopation: 1.6, triplets: 0.9 },
  modern: { ...PERSONA_NEUTRAL, label: 'spacious modern', fills: 0.85, pedals: 1.6, adventure: 1.15, chromatic: 0.05, backbeat: -0.01, dynamics: 1.3 }
}
// how far the player moves toward the tune's bassist with each chorus
const PERSONA_STEP = 0.3
const PERSONA_KEYS = Object.keys(PERSONA_NEUTRAL)

let persona = { ...PERSONA_NEUTRAL }

// what the generator reads: the dials plus the drift, leaning on the persona
export const knobs = { ...PERSONA_NEUTRAL }

function update() {
  Object.keys(KNOB_DEFAULTS).forEach(k => {
    const d = drift[k].amount
    knobs[k] = k === 'chromatic' ? dials[k] + d + persona[k] : dials[k] * (1 + d) * persona[k]
  })
  PERSONA_KEYS.filter(k => !(k in KNOB_DEFAULTS)).forEach(k => { knobs[k] = persona[k] })
}

// a player to start from: no leaning yet, and a bassist to lean toward
// (pass a random source that is already seeded for a repeatable choice)
export function newPersona(random = utils.random) {
  const names = Object.keys(PERSONAS)
  return { vector: { ...PERSONA_NEUTRAL }, target: names[Math.floor(random() * names.length)] }
}

// the player one chorus later; with `retarget`, heading for another bassist
export function stepPersona(state, retarget = false) {
  let target = state.target
  if (retarget) {
    const others = Object.keys(PERSONAS).filter(n => n !== target)
    target = others[Math.floor(utils.random() * others.length)]
  }
  const goal = PERSONAS[target]
  const vector = Object.fromEntries(PERSONA_KEYS.map(k => [k, state.vector[k] + (goal[k] - state.vector[k]) * PERSONA_STEP]))
  return { vector, target }
}

// lean the knobs on a persona's vector (nothing: no leaning)
export function setPersona(vector) {
  persona = { ...PERSONA_NEUTRAL, ...(vector || {}) }
  update()
}

// e.g. "deep pocket, 51%": the bassist the player is heading for and how
// far along
export function personaSummary(state) {
  if (!state) { return '' }
  const goal = PERSONAS[state.target]
  const moved = PERSONA_KEYS.filter(k => goal[k] !== PERSONA_NEUTRAL[k])
    .map(k => (state.vector[k] - PERSONA_NEUTRAL[k]) / (goal[k] - PERSONA_NEUTRAL[k]))
  const share = moved.length ? moved.reduce((a, b) => a + b, 0) / moved.length : 0
  return `${goal.label}, ${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`
}

// set the knobs from a settings object: its `style`, then any knob values
// given directly (the analyzer's --knobs); other keys are ignored
export function setKnobs(values = {}) {
  const style = STYLES[values.style] || STYLES[DEFAULT_STYLE]
  Object.keys(KNOB_DEFAULTS).forEach(k => {
    dials[k] = values[k] ?? style[k]
  })
  update()
}

// move one knob, picked at random, a step along its drift
export function stepDrift() {
  const d = drift[utils.randFromArray(Object.keys(KNOB_DEFAULTS))]
  d.amount = Math.round((d.amount + d.dir * DRIFT.step) * 100) / 100
  if (d.amount >= DRIFT.max) { d.amount = DRIFT.max; d.dir = -1 }
  if (d.amount <= 0) { d.amount = 0; d.dir = 1 }
  update()
}

export function resetDrift() {
  Object.values(drift).forEach(d => { d.amount = 0; d.dir = 1 })
  update()
}

// the knobs drifted off their dials, e.g. "adventure +10%, chromatic +0.05"
export function driftSummary() {
  return Object.keys(KNOB_DEFAULTS).filter(k => drift[k].amount > 0).map(k => {
    const d = drift[k].amount
    return k === 'chromatic' ? `${k} +${d.toFixed(2)}` : `${k} +${Math.round(d * 100)}%`
  }).join(', ')
}

// a percent chance scaled by a knob, kept within 0-100
export function scaled(percent, knob) {
  return Math.max(0, Math.min(100, percent * knobs[knob]))
}

export default { knobs, setKnobs, applyStyle, styleValues, KNOB_KEYS, stepDrift, resetDrift, driftSummary, scaled, newPersona, stepPersona, setPersona, personaSummary, KNOB_DEFAULTS, STYLES, DEFAULT_STYLE, PERSONAS }
