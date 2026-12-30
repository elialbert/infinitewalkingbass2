// The shape of a whole tune. Each tune (the choruses played in one key)
// draws one of a few narrative archetypes, a loose curve of energy over its
// choruses, and every bar reads from it how hot the band is, where on the
// neck the line is centered and what the bar is for. Nothing here writes a
// note: the plan only leans on the choices made bar by bar, and it is drawn
// at random, so no two tunes tell the same story.
import utils from './utils.js'
import { knobs } from './Knobs.js'
import { FORMS } from './Forms.js'

// energy at four points along the tune, 0 (a quiet head) to 1 (shouting)
export const ARCHETYPES = {
  slowBurn: { label: 'Slow burn', weight: 30, energy: [0.25, 0.5, 0.78, 0.95], register: 0 },
  wavePeak: { label: 'Wave and peak', weight: 25, energy: [0.3, 0.7, 0.45, 0.92], register: 0 },
  earlyFire: { label: 'Early fire', weight: 15, energy: [0.55, 0.85, 0.65, 0.4], register: 0 },
  deepPocket: { label: 'Deep pocket', weight: 15, energy: [0.25, 0.4, 0.55, 0.6], register: -2 },
  twoStage: { label: 'Two-stage lift', weight: 15, energy: [0.25, 0.45, 0.85, 0.88], register: 0 }
}

// the center of the line, in midi: REGISTER.low at no energy, rising by
// REGISTER.span at full energy, kept between C2 and D3
const REGISTER = { low: 36.5, span: 8, min: 36, max: 50 }
// how much a chapter's energy strays from its curve, and the chance a hot
// chapter stays cool after all
const JITTER = 0.12
const COOL = { above: 0.7, chance: 0.12, factor: 0.65 }

// what a bar outside any story reads
export const NEUTRAL = { energy: 0.5, tension: 0.3, role: 'develop', sectionStart: false, sectionEnd: false }

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

function pickWeighted(values, weights) {
  let r = utils.random() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < values.length; i++) {
    r -= weights[i]
    if (r < 0) { return values[i] }
  }
  return values[values.length - 1]
}

// a point on a four-point curve, `at` from 0 to 3
function sample(curve, at) {
  const i = Math.min(curve.length - 2, Math.floor(at))
  return curve[i] + (curve[i + 1] - curve[i]) * (at - i)
}

class Story {
  // a tune of `choruses` choruses, each of `sections` sections
  constructor(formName, choruses, sections) {
    this.formName = formName
    this.choruses = choruses
    this.sections = sections
    const names = Object.keys(ARCHETYPES)
    this.archetype = pickWeighted(names, names.map(n => ARCHETYPES[n].weight))
    const arch = ARCHETYPES[this.archetype]
    // a chapter is one section of one chorus: a four-chorus blues has four,
    // a two-chorus AABA eight
    const count = choruses * sections
    this.chapters = Array.from({ length: count }, (_, k) => {
      let energy = sample(arch.energy, count > 1 ? k / (count - 1) * 3 : 0) + (utils.random() - 0.5) * JITTER
      const cool = utils.random() < COOL.chance
      if (cool && energy > COOL.above) { energy *= COOL.factor }
      // a bridge moves somewhere else on the neck: usually up, sometimes down
      const up = utils.random() < 0.65
      const bridgeShift = up ? 3 + Math.floor(utils.random() * 3) : -4
      return { energy: clamp(energy, 0.05, 1), bridgeShift }
    })
    // the head is in two for eight bars; a tune that starts hot may walk after four
    const shortHead = utils.random() < 0.5
    this.headLines = this.archetype === 'earlyFire' && shortHead ? 1 : 2
    // now and then the band drops back into two when the energy falls
    this.dropsToTwo = utils.random() < 0.1
  }

  chapter(chorus, sectionIdx) {
    const k = clamp(chorus * this.sections + sectionIdx, 0, this.chapters.length - 1)
    return this.chapters[k]
  }

  // how many 4-bar lines of a section are played in two
  twoFeelLines(chorus, sectionIdx) {
    if (sectionIdx !== 0) { return 0 }
    if (chorus === 0) { return this.headLines }
    const k = chorus * this.sections
    const fell = this.chapters[k] && this.chapters[k - 1] && this.chapters[k].energy < this.chapters[k - 1].energy - 0.08
    return this.dropsToTwo && fell ? 2 : 0
  }

  // the mean energy of a chorus
  chorusEnergy(chorus) {
    const own = this.chapters.slice(chorus * this.sections, (chorus + 1) * this.sections)
    return own.length ? own.reduce((a, c) => a + c.energy, 0) / own.length : 0.5
  }

  // What a bar reads. info: { chorus, sectionIdx, part, barInChorus,
  // barsInChorus, barInSection, barsInSection, lastChorus, twoFeel }
  //   energy    0 calm to 1 shouting
  //   register  the midi the line is centered on
  //   tension   0 to 1: how much the bar wants to go somewhere
  //   role      head | establish | develop | bridge | blues_pivot |
  //             turnaround | climax | modulate
  barContext(info) {
    const chapter = this.chapter(info.chorus, info.sectionIdx)
    const blues = !!(FORMS[this.formName] && FORMS[this.formName].blues)
    const bridge = info.part === 'b'
    const finalA = this.sections > 1 && info.sectionIdx === this.sections - 1 && !bridge
    let energy = chapter.energy
    if (bridge && info.barInSection >= info.barsInSection - 4) { energy += 0.06 }
    if (finalA) { energy += 0.08 }
    energy = clamp(energy, 0, 1)

    let role
    let tension = 0.2 + 0.3 * energy
    if (info.lastChorus && info.barInChorus === info.barsInChorus - 1) {
      role = 'modulate'; tension = 1
    } else if (blues && info.barInChorus === 3) {
      role = 'blues_pivot'; tension = 0.85
    } else if (info.barInChorus >= info.barsInChorus - 2) {
      role = 'turnaround'; tension = 0.9
    } else if (this.sections > 1 && info.barInSection >= info.barsInSection - 2) {
      role = 'turnaround'; tension = 0.7
    } else if (info.twoFeel) {
      role = 'head'
    } else if (bridge) {
      role = 'bridge'; tension = info.barInSection >= info.barsInSection - 4 ? 0.75 : 0.6
    } else if (energy >= 0.8) {
      role = 'climax'
    } else {
      role = info.chorus === 0 ? 'establish' : 'develop'
    }

    const arch = ARCHETYPES[this.archetype]
    const register = clamp(
      REGISTER.low + REGISTER.span * energy + arch.register + (knobs.register || 0) + (bridge ? chapter.bridgeShift : 0),
      REGISTER.min, REGISTER.max)
    return {
      energy, register, tension, role,
      chorus: info.chorus, part: info.part, blues,
      barInChorus: info.barInChorus,
      sectionStart: info.barInSection === 0,
      sectionEnd: info.barInSection === info.barsInSection - 1
    }
  }
}

export default Story
