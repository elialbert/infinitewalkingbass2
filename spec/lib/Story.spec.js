import utils from 'src/lib/utils.js'
import Story, { ARCHETYPES } from 'src/lib/Story.js'
import Delights, { COOLDOWN } from 'src/lib/Delights.js'

afterEach(() => utils.setRandom(null))

const info = (over = {}) => ({
  chorus: 1, sectionIdx: 0, part: 'blues', barInChorus: 0, barsInChorus: 12,
  barInSection: 0, barsInSection: 12, lastChorus: false, twoFeel: false, ...over
})

describe('Story', () => {
  it('draws an archetype and a chapter per section of each chorus, repeatably', () => {
    utils.seed(7)
    const a = new Story('blues', 4, 1)
    utils.seed(7)
    const b = new Story('blues', 4, 1)
    expect(Object.keys(ARCHETYPES)).toContain(a.archetype)
    expect(a.chapters.length).toEqual(4)
    expect(a.chapters).toEqual(b.chapters)
    expect(new Story('AABA', 2, 4).chapters.length).toEqual(8)
  })

  it('tells different stories from different draws', () => {
    const seen = new Set()
    for (let seed = 1; seed <= 40; seed++) {
      utils.seed(seed)
      seen.add(new Story('blues', 4, 1).archetype)
    }
    expect(seen.size).toBeGreaterThanOrEqual(4)
  })

  it('raises the register and the energy together, within the neck', () => {
    utils.seed(3)
    const story = new Story('blues', 4, 1)
    story.chapters[0].energy = 0.2
    story.chapters[3].energy = 0.95
    const calm = story.barContext(info({ chorus: 0, barInChorus: 5 }))
    const hot = story.barContext(info({ chorus: 3, barInChorus: 5 }))
    expect(hot.energy).toBeGreaterThan(calm.energy)
    expect(hot.register).toBeGreaterThan(calm.register + 3)
    ;[calm, hot].forEach(c => {
      expect(c.register).toBeGreaterThanOrEqual(36)
      expect(c.register).toBeLessThanOrEqual(50)
    })
  })

  it('knows what a bar is for', () => {
    utils.seed(3)
    const story = new Story('blues', 4, 1)
    story.chapters.forEach(c => { c.energy = 0.5 })
    expect(story.barContext(info({ barInChorus: 3 })).role).toEqual('blues_pivot')
    expect(story.barContext(info({ barInChorus: 10 })).role).toEqual('turnaround')
    expect(story.barContext(info({ barInChorus: 11, lastChorus: true }))).toMatchObject({ role: 'modulate', tension: 1 })
    expect(story.barContext(info({ barInChorus: 1, twoFeel: true })).role).toEqual('head')
    expect(story.barContext(info({ barInChorus: 5 })).role).toEqual('develop')
    expect(story.barContext(info({ chorus: 0, barInChorus: 5 })).role).toEqual('establish')
    story.chapters[1].energy = 0.9
    expect(story.barContext(info({ barInChorus: 5 })).role).toEqual('climax')
    const aaba = new Story('AABA', 2, 4)
    expect(aaba.barContext(info({ sectionIdx: 2, part: 'b', barInChorus: 17, barsInChorus: 32, barInSection: 1, barsInSection: 8 })).role).toEqual('bridge')
  })

  it('plays the head in two, and nothing else unless the band drops back', () => {
    utils.seed(5)
    const story = new Story('blues', 4, 1)
    story.dropsToTwo = false
    expect(story.twoFeelLines(0, 0)).toBeGreaterThanOrEqual(1)
    expect(story.twoFeelLines(1, 0)).toEqual(0)
    expect(new Story('AABA', 2, 4).twoFeelLines(0, 2)).toEqual(0)
  })
})

describe('Delights', () => {
  const chorus = { start: 0, end: 32, budget: 2 }

  it('keeps moves apart, and never the same one twice running', () => {
    const d = new Delights()
    d.record('tie', 10)
    expect(d.allowed('walkin', 10 + COOLDOWN - 1, chorus)).toBe(false)
    expect(d.allowed('walkin', 10 + COOLDOWN, chorus)).toBe(true)
    expect(d.allowed('tie', 20, chorus)).toBe(false)
    expect(d.allowed('walkin', 10, chorus)).toBe(false)
  })

  it('spends a budget per chorus', () => {
    const d = new Delights()
    d.record('tie', 2)
    d.record('walkin', 10)
    expect(d.allowed('cry', 20, chorus)).toBe(false)
    expect(d.allowed('cry', 36, { start: 32, end: 64, budget: 2 })).toBe(true)
  })

  it('rolls only when a move is allowed, and records it', () => {
    utils.setRandom(() => 0)
    const d = new Delights()
    expect(d.offer('tie', 5, chorus, 10)).toBe(true)
    expect(d.offer('walkin', 6, chorus, 100)).toBe(false)
    utils.setRandom(() => 0.99)
    expect(d.offer('walkin', 12, chorus, 10)).toBe(false)
    expect(d.events).toEqual([{ kind: 'tie', pos: 5, fixed: false }])
  })

  it('takes back what is rewritten, but not what is in the chart', () => {
    const d = new Delights()
    d.record('tie', 4)
    d.record('reharm', 10, true)
    d.record('walkin', 16)
    d.forgetFrom(8)
    expect(d.events.map(e => e.kind)).toEqual(['tie', 'reharm'])
    // the turnaround ahead still keeps other moves away, and its own kind
    expect(d.allowed('cry', 8, chorus)).toBe(false)
    expect(d.allowed('reharm', 5, { ...chorus, budget: 9 })).toBe(false)
  })
})
