// What a bassist remembers of the tune they're playing. Coming back to the
// same harmony (a bar's chords and the chord after it), FiloBass players
// land on the same beat 1 about three times in four and play the very same
// bar about two times in five; that recall is a lot of what makes a line
// sound like it belongs to the tune rather than to the moment.
//
// The memory holds every walking bar played, keyed by its harmony, for as
// long as the tune stays in one key. A figure played more often is
// recalled more often, so habits form. Recall is fuzzy: the bar may come
// back as it was, with its opening kept and a new ending, or an octave away.
import utils from './utils.js'

// Percent chances, when the harmony has been heard before:
//   landing  of landing on a beat 1 played there before
//   exact    of replaying a bar that started on this note
//   varied   of keeping such a bar's beat 2 and writing a new ending
//   shifted  of replaying, an octave away, a bar that started on this note's
//            octave (when the tune is hot); otherwise it may come back varied
export const RECALL = { landing: 60, exact: 26, varied: 22, shifted: 30, shiftedVaried: 20 }
// how hot the tune must be for a whole bar to come back in another octave
export const SHIFT_ENERGY = 0.72

const chance = (percent) => utils.random() * 100 < percent

class Memory {
  constructor() {
    this.figures = new Map()
  }

  static key(chords, nextChord) {
    return `${chords.join(' ')}>${nextChord}`
  }

  // midis: the bar's four beats; next: the next bar's first note; pos: the
  // bar's place in the tune, so a bar only recalls what came before it
  remember(key, bar, midis, next, pos) {
    if (!this.figures.has(key)) { this.figures.set(key, []) }
    const figure = { bar, midis, next }
    if (pos !== undefined) { figure.pos = pos }
    this.figures.get(key).push(figure)
  }

  // drop what a bar played, before it is written again
  forget(bar) {
    this.figures.forEach((list, key) => this.figures.set(key, list.filter(f => f.bar !== bar)))
  }

  // the figures on this harmony played before bar `pos` (all, if no pos)
  heard(key, pos) {
    const list = this.figures.get(key) || []
    return pos === undefined ? list : list.filter(f => f.pos === undefined || f.pos < pos)
  }

  // a beat 1 played before on this harmony (midi), or null
  landing(key, pos) {
    const list = this.heard(key, pos)
    if (!list.length || !chance(RECALL.landing)) { return null }
    return utils.randFromArray(list).midis[0]
  }

  // A bar played before on this harmony from `first` or its octave:
  // { tier: 'exact' | 'varied' | 'shifted', figure, shift } where shift is
  // the semitones (0, 12 or -12) from the figure to here; or null.
  // `energy` opens the octave-shifted replay, `noReplay` rules out a whole
  // bar (after one was just replayed), leaving the varied tier.
  recall(key, first, { pos, energy = 0, noReplay = false } = {}) {
    const list = this.heard(key, pos).filter(f => (f.midis[0] - first) % 12 === 0 && Math.abs(f.midis[0] - first) <= 12)
    if (!list.length) { return null }
    const same = list.filter(f => f.midis[0] === first)
    const roll = utils.random() * 100
    const from = (figures, tier) => {
      const figure = utils.randFromArray(figures)
      return { tier, figure, shift: first - figure.midis[0] }
    }
    if (same.length) {
      if (roll < RECALL.exact) { return noReplay ? null : from(same, 'exact') }
      return roll < RECALL.exact + RECALL.varied ? from(same, 'varied') : null
    }
    if (roll < RECALL.shifted) { return energy > SHIFT_ENERGY && !noReplay ? from(list, 'shifted') : null }
    return roll < RECALL.shifted + RECALL.shiftedVaried ? from(list, 'varied') : null
  }

  // the bar shapes played in this tune before bar `pos`
  shapes(pos) {
    const set = new Set()
    this.figures.forEach(list => list.forEach(f => {
      if (pos === undefined || f.pos === undefined || f.pos < pos) {
        set.add([f.midis[1] - f.midis[0], f.midis[2] - f.midis[1], f.midis[3] - f.midis[2]].join(','))
      }
    }))
    return set
  }
}

export default Memory
