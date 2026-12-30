// The spice rack: the rare things a bassist does that make a listener look
// up. Each is uncommon on its own; this keeps them uncommon together, with
// a budget per chorus, a few bars of plain walking between any two, and
// never the same one twice running. It outlives the tune, so those rules
// hold across a key change too.
//
//   tie       a note pushed onto the "and" of 4 and held over the barline
//   walkin    swung eighths through beats 3 and 4 into an arrival
//   stoptime  one hit, two beats of air, and a pickup back in
//   hemiola   a three-beat figure over two bars of one chord
//   reharm    a turnaround played on borrowed chords
//   cry       a phrase sung high on the neck
import utils from './utils.js'

export const SPICES = ['tie', 'walkin', 'stoptime', 'hemiola', 'reharm', 'cry']
// bars of plain walking between two spice moves
export const COOLDOWN = 4

class Delights {
  constructor() {
    // { pos, kind, fixed } with pos counted in bars since the player started
    this.events = []
  }

  // drop what was played from bar `pos` on, before it is written again;
  // a reharmonized turnaround is in the chart and stays
  forgetFrom(pos) {
    this.events = this.events.filter(e => e.pos < pos || e.fixed)
  }

  // the move played last before `pos`
  lastBefore(pos) {
    return this.events.filter(e => e.pos < pos).sort((a, b) => a.pos - b.pos).pop()
  }

  // May `kind` happen at bar `pos`, in a chorus that runs from `start` to
  // `end` and may hold `budget` moves? Moves written later in time (a queued
  // chorus about to be rewritten) don't count, except those in the chart.
  allowed(kind, pos, { start, end, budget }) {
    const known = this.events.filter(e => e.pos <= pos || e.fixed)
    if (known.some(e => Math.abs(e.pos - pos) < COOLDOWN)) { return false }
    const last = this.lastBefore(pos)
    if (last && last.kind === kind) { return false }
    const next = known.filter(e => e.pos > pos).sort((a, b) => a.pos - b.pos)[0]
    if (next && next.kind === kind) { return false }
    return known.filter(e => e.pos >= start && e.pos < end).length < budget
  }

  record(kind, pos, fixed = false) {
    this.events.push({ kind, pos, fixed })
  }

  // roll for `kind` at `pos` (percent chance); true if it is to be played
  offer(kind, pos, chorus, chance) {
    if (!this.allowed(kind, pos, chorus)) { return false }
    if (utils.random() * 100 >= chance) { return false }
    this.record(kind, pos)
    return true
  }
}

export default Delights
