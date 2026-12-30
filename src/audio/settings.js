// Everything the sound panel can turn. The time and feel settings are read
// by the page (Articulation.js, noteEvent.js); the rest go to the sound
// engine (dsp/), which knows them by these same names and rests at these
// same values (spec/audio/engine.spec.js checks both).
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
  // the finger
  attack: 0.35,        // 0 the soft pad of the finger, 1 a hard pull
  position: 0.27,      // where the string is pulled, from the bridge (0) to its middle (0.5)
  variety: 0.6,        // how unlike one pluck is to the next
  touch: 1.2,          // how much louder a harder note is
  velBright: 0.6,      // how much brighter a harder note is
  // the string
  sustain: 2.4,        // seconds a stopped low A takes to die away
  highRing: 0.22,      // seconds its overtones take
  openRing: 1.7,       // how much longer an open string rings
  bloom: 0.5,          // share of the sound that dies early: thud against ring
  bloomTime: 0.4,      // how early, as a share of the ring
  shimmer: 1.5,        // cents between the string's two directions of swing
  registerTilt: 0.35,  // how much longer low notes ring than high ones
  growl: 0.3,          // the string rattling on the fingerboard
  bite: 8,             // cents a hard note starts sharp
  scoop: 6,            // cents a note may slide up into pitch
  drift: 2,            // cents the pitch wanders as it rings
  intonation: 4,       // cents a stopped note may be off
  // the noise of the pluck
  thump: 0.5,
  thumpTone: 300,
  thumpLength: 14,
  click: 0.12,
  clickTone: 1500,
  clickLength: 3,
  hiss: 0.3,
  // the box
  string: 0.6,         // bare string heard beside the box
  body: 1.1,
  bodySize: 1,
  bodyRing: 1,
  air: 0.8,
  wood: 1,
  honk: 0.7,
  presence: 0.5,
  topCut: 2600,
  lowCut: 30,
  sympathetic: 0.3,
  sympRing: 4,
  // the desk
  drive: 0,
  low: 0,
  mid: 0,
  midFreq: 570,
  high: 0,
  compression: 4,
  threshold: -24,
  compAttack: 5,
  compRelease: 150,
  room: 0.16,
  roomSize: 1.2,
  roomTone: 3200,
  roomWidth: 1,
  volume: 0
}

// settings the engine never hears: the page's own
export const PAGE_KEYS = ['tempo', 'preset', 'style', 'legato', 'shortChance', 'popChance', 'tripletLegato',
  'laidBack', 'humanize', 'dynamics', 'ghost']
// what a voice may set: everything the engine hears but the octave, which
// belongs to the speakers and not to the bass
export const VOICE_KEYS = Object.keys(DEFAULT_SETTINGS).filter(k => !PAGE_KEYS.includes(k) && k !== 'octave')

// Voices. Each is the default with some dials moved; choosing one sets
// every voice dial, and the dials can be moved on from there.
export const PRESETS = {
  upright: {
    label: 'Upright',
    about: 'steel strings and a microphone: the default',
    values: {}
  },
  gut: {
    label: 'Gut strings, 1950s',
    about: 'a thud and not much ring, strings set high',
    values: { sustain: 1.1, highRing: 0.12, bloom: 0.7, bloomTime: 0.3, attack: 0.3, position: 0.3, growl: 0, thump: 0.9, thumpTone: 240, click: 0.08, hiss: 0.2, body: 1.3, wood: 1.2, presence: 0.3, topCut: 1800, sympathetic: 0.15, bite: 12, volume: 2 }
  },
  growl: {
    label: 'Steel and growl',
    about: 'low strings and a long, buzzing note',
    values: { sustain: 3.2, highRing: 0.5, bloom: 0.4, bloomTime: 0.45, growl: 0.7, attack: 0.45, position: 0.22, honk: 1, presence: 0.8, topCut: 3400, thump: 0.35, shimmer: 2.5 }
  },
  club: {
    label: 'Across the room',
    about: 'heard from a table at the back',
    values: { string: 0.3, body: 1.4, topCut: 1700, click: 0.04, hiss: 0.15, thump: 0.4, room: 0.38, roomSize: 1.6, roomTone: 2400, compression: 2.5, air: 1 }
  },
  close: {
    label: 'Close microphone',
    about: 'dry, with every finger heard',
    values: { string: 0.8, body: 0.9, topCut: 4200, presence: 0.9, click: 0.25, hiss: 0.6, thump: 0.7, room: 0.04, variety: 0.8, growl: 0.4 }
  },
  soft: {
    label: 'Soft and round',
    about: 'the pad of the finger, far up the string',
    values: { attack: 0.12, position: 0.36, click: 0.02, hiss: 0.1, thump: 0.35, highRing: 0.16, sustain: 2.2, bloom: 0.45, growl: 0.1, topCut: 1900, velBright: 0.3, touch: 0.9 }
  },
  pickup: {
    label: 'Pickup and amplifier',
    about: 'the bridge pickup alone, through an amp',
    values: { string: 1.1, body: 0.25, sustain: 2.8, highRing: 0.4, bloom: 0.35, growl: 0.5, thump: 0.15, click: 0.06, topCut: 3000, mid: 2, drive: 0.15, compression: 6, room: 0.08, sympathetic: 0.15 }
  },
  fretless: {
    label: 'Fretless electric',
    about: 'no box at all, and a singing note',
    values: { string: 1.3, body: 0, sustain: 5, highRing: 0.8, openRing: 1.2, bloom: 0.2, growl: 0.85, attack: 0.5, position: 0.2, thump: 0.05, click: 0.05, hiss: 0.2, topCut: 3800, sympathetic: 0, scoop: 14, drift: 4, compression: 5, room: 0.1 }
  },
  phone: {
    label: 'For small speakers',
    about: 'overtones pushed forward so a phone can play it',
    values: { lowCut: 60, drive: 0.35, mid: 5, midFreq: 800, high: 3, low: -4, honk: 1.2, presence: 1.2, topCut: 4200, attack: 0.5, growl: 0.5, highRing: 0.35, click: 0.16, compression: 6, volume: -2 }
  }
}

// `settings` with the voice `name` chosen: every voice dial at the
// default, then the voice's own
export function applyPreset(settings, name) {
  const preset = PRESETS[name] || PRESETS.upright
  const next = { ...settings, preset: PRESETS[name] ? name : 'upright' }
  VOICE_KEYS.forEach(k => { next[k] = DEFAULT_SETTINGS[k] })
  return { ...next, ...preset.values }
}

// the settings the engine takes, as plain numbers
export function engineValues(settings) {
  const values = {}
  Object.entries(settings).forEach(([k, v]) => {
    if (typeof v === 'number' && !PAGE_KEYS.includes(k)) { values[k] = v }
  })
  return values
}

export default { DEFAULT_SETTINGS, PRESETS, PAGE_KEYS, VOICE_KEYS, applyPreset, engineValues }
