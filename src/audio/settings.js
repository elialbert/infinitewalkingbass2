// Everything the dials panel can turn. The feel settings are read by
// Articulation.js and noteEvent.js; the tone and mix settings go to the
// sound engine (dsp/), which knows them by these same names.
export const DEFAULT_SETTINGS = {
  tempo: 134,
  preset: 'upright',
  octave: 0,           // 0 is real upright pitch; +1 for small speakers
  // feel
  legato: 0.92,
  shortChance: 0,      // off by default; the dial can bring them back
  popChance: 80,       // skips whose beat note is stopped short
  tripletLegato: 0.6,  // how much of its slot a note inside a triplet rings
  laidBack: 8,         // ms behind the beat
  humanize: 6,         // ms of random timing spread
  dynamics: 1,         // 0 flattens accents, 2 exaggerates them
  ghost: 1,            // level of ghosted fills and two-feel pickups
  // tone: the string and the finger
  attack: 0.5,         // 0 the soft pad of the finger, 1 a hard pull
  position: 0.2,       // where the string is pulled, from the bridge (0) to its middle (0.5)
  sustain: 4,          // seconds a stopped low A takes to die away
  highRing: 0.5,       // seconds its overtones take
  bite: 8,             // cents a hard note starts sharp
  fingerNoise: 0.3,    // the thump and hiss of the pluck
  body: 0.7,           // how much wooden box over the bare string
  sympathetic: 0.3,    // the open strings humming along
  intonation: 3,       // cents a stopped note may be off
  low: 0, mid: 0, high: 0,
  // room and master
  room: 0.18,
  roomSize: 1.2,
  compression: 4,
  volume: 0
}

// Voices: the dials keep their values, a preset scales what they do.
export const PRESETS = {
  // steel strings, a microphone on the body
  upright: { sustainScale: 1, highScale: 1, thumpScale: 1, bodyScale: 1 },
  // gut strings set high: a thud and not much ring
  gut: { sustainScale: 0.4, highScale: 0.45, thumpScale: 1.8, bodyScale: 1.2 },
  // the pickup alone, no box
  pickup: { sustainScale: 1.4, highScale: 1.3, thumpScale: 0.3, bodyScale: 0 }
}

// the settings the engine takes, as plain numbers
export function engineValues(settings) {
  const values = { ...(PRESETS[settings.preset] || PRESETS.upright) }
  Object.entries(settings).forEach(([k, v]) => { if (typeof v === 'number') { values[k] = v } })
  return values
}

export default { DEFAULT_SETTINGS, PRESETS, engineValues }
