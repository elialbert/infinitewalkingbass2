import { Note } from 'tonal'

// durations the generator writes for ghosted fills and two-feel pickups
const GHOST_DURATIONS = ['32n', '16t']

// The pocket: where a note sits against the grid, apart from the player's
// dials. In ms unless said otherwise.
//   swing     how far into the beat the swung "and" falls, by tempo: deeper
//             than a triplet at a slow tempo, straighter at a fast one
//   beat1     beat 1 settles back; 2 and 4 pull forward
//   twoFeel   half notes lie further back
//   hot       a bar above this energy plays on top of the beat, up to
//             `drive` ms early at full energy
//   drift     the share of the Humanize dial that wanders slowly from note
//             to note; the rest is each note's own jitter
const POCKET = {
  swing: [[100, 0.70], [134, 2 / 3], [200, 0.60]],
  beat1: 2, backbeat: -2.5, twoFeel: 4,
  hot: 0.8, drive: 5,
  drift: 0.6,
  margin: 8
}

// the swing ratio at a tempo: a line through the POCKET.swing points
export function swingRatio(bpm) {
  const points = POCKET.swing
  if (bpm <= points[0][0]) { return points[0][1] }
  for (let i = 1; i < points.length; i++) {
    const [b0, r0] = points[i - 1]
    const [b1, r1] = points[i]
    if (bpm <= b1) { return r0 + (r1 - r0) * (bpm - b0) / (b1 - b0) }
  }
  return points[points.length - 1][1]
}

// Seconds an event sits after its place on the grid, from what the
// generator says about it (see Beat.tags): which beat, two-feel, how hot
// the bar is, the player's own lean, and for a swung "and" the tempo. Zero
// for an event that says nothing. The dials are added in toNote.
export function pocket(event, settings, beatSeconds) {
  let ms = event.layback || 0
  let seconds = 0
  if (event.role === 'skip') {
    seconds = (swingRatio(60 / beatSeconds) - 2 / 3 + (settings.swingBias ?? 0)) * beatSeconds
  } else if (event.at !== undefined) {
    if (event.at === 0) { ms += POCKET.beat1 }
    if (event.at % 2 === 1) { ms += POCKET.backbeat }
    if (event.two) { ms += POCKET.twoFeel }
    if (event.energy > POCKET.hot) { ms -= POCKET.drive * (event.energy - POCKET.hot) / (1 - POCKET.hot) }
  }
  return seconds + ms * (settings.pocket ?? 1) / 1000
}

// the part of an event's lateness that is its own: the pocket, and its
// share of the Humanize spread if it has drawn one (see Articulation.js)
function offset(event, settings, beatSeconds) {
  const spread = event.drift === undefined ? 0
    : (POCKET.drift * event.drift + (1 - POCKET.drift) * event.jitter) * settings.humanize / 1000
  return pocket(event, settings, beatSeconds) + spread
}

// One articulated event (see Articulation.js) as the engine wants it: how
// late, which pitch, how hard and for how long. The page and the offline
// renderer both come through here, so a render is what the page plays.
//   delay    seconds after the event's place on the grid
//   midi     the written pitch; the engine applies the octave dial
//   seconds  until the note is let go
// The timing spread comes from the draws the event carries; `random`, a
// () => [0, 1) source, is used only for an event that carries none.
export function toNote(event, settings, beatSeconds, random = Math.random) {
  const s = settings
  let velocity = 0.8 + (event.velocity - 0.8) * s.dynamics
  if (GHOST_DURATIONS.includes(event.duration)) { velocity *= s.ghost }
  velocity = Math.max(0.02, Math.min(1, velocity))
  const drawn = event.drift !== undefined
  const own = offset(event, s, beatSeconds) + (drawn ? 0 : (random() * 2 - 1) * s.humanize / 1000)
  const delay = s.laidBack / 1000 + own
  // stop before the next note starts, wherever its own timing puts it; if
  // that isn't known, leave room for the widest spread it could have
  let length = (event.length ?? 0.95) * beatSeconds
  if (event.gap) {
    const room = drawn && event.follow && event.follow.drift !== undefined
      ? event.gap * beatSeconds + offset(event.follow, s, beatSeconds) - own - POCKET.margin / 1000
      : event.gap * beatSeconds - (2 * s.humanize + POCKET.margin) / 1000 - Math.max(0, pocket(event, s, beatSeconds))
    length = Math.min(length, room)
  }
  return { delay, midi: Note.midi(event.note), velocity, seconds: Math.max(0.03, length), mute: !!event.mute }
}

export default { toNote, pocket, swingRatio }
