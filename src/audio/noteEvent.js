import { Note } from 'tonal'

// durations the generator writes for ghosted fills and two-feel pickups
const GHOST_DURATIONS = ['32n', '16t']

// One articulated event (see Articulation.js) as the engine wants it: how
// late, which pitch, how hard and for how long. The page and the offline
// renderer both come through here, so a render is what the page plays.
//   delay    seconds after the event's place on the grid
//   midi     the written pitch; the engine applies the octave dial
//   seconds  until the note is let go
// `random` is a () => [0, 1) source for the timing spread.
export function toNote(event, settings, beatSeconds, random = Math.random) {
  const s = settings
  let velocity = 0.8 + (event.velocity - 0.8) * s.dynamics
  if (GHOST_DURATIONS.includes(event.duration)) { velocity *= s.ghost }
  velocity = Math.max(0.02, Math.min(1, velocity))
  const delay = (s.laidBack + (random() * 2 - 1) * s.humanize) / 1000
  // leave room for the next note's timing spread, so a note meant to stop
  // before the next one does
  let length = (event.length ?? 0.95) * beatSeconds
  if (event.gap) { length = Math.min(length, event.gap * beatSeconds - (2 * s.humanize + 8) / 1000) }
  return { delay, midi: Note.midi(event.note), velocity, seconds: Math.max(0.03, length), mute: !!event.mute }
}

export default { toNote }
