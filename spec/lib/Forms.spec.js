import utils from 'src/lib/utils.js'
import Forms, { FORMS } from 'src/lib/Forms.js'
import { Chord } from 'tonal'

afterEach(() => utils.setRandom(null))

const barCount = (sections) => sections.reduce((n, s) => n + s.bars.length, 0)

it('builds each form with the right length', () => {
  utils.setRandom(() => 0.99) // no substitutions
  expect(barCount(Forms.build('blues', 'F'))).toEqual(12)
  expect(barCount(Forms.build('minor blues', 'C'))).toEqual(12)
  expect(barCount(Forms.build('rhythm changes', 'Bb'))).toEqual(32)
  expect(barCount(Forms.build('AABA', 'Eb'))).toEqual(32)
  expect(barCount(Forms.build('ABA', 'C', ['Dm7', 'G7', 'CMaj7'], ['Dm7', 'G7', 'CMaj7', 'Am7']))).toEqual(28)
})

it('writes a jazz blues in the key, with two-chord bars', () => {
  utils.setRandom(() => 0.99)
  const [blues] = Forms.build('blues', 'F')
  expect(blues.bars[0]).toEqual(['F7'])
  expect(blues.bars[3]).toEqual(['Cm7', 'F7'])
  expect(blues.bars[11]).toEqual(['Gm7', 'C7'])
})

it('substitutes a tritone dominant for a V7 resolving down a fifth', () => {
  utils.setRandom(() => 0) // every substitution fires
  const bars = Forms.substitute([['Dm7'], ['G7'], ['CMaj7']], 'C')
  expect(bars.flat()).toContain('Db7')
})

it('leaves the home dominant of a blues alone', () => {
  utils.setRandom(() => 0)
  const bars = Forms.substitute([['F7'], ['Bb7']], 'F')
  expect(bars[0]).toEqual(['F7'])
})

it('can side-slip a two-bar ii-V up a half step', () => {
  // first draw skips the tritone sub, the second fires the side-slip
  const draws = [0.99, 0]
  utils.setRandom(() => draws.length ? draws.shift() : 0.99)
  const bars = Forms.substitute([['Dm7'], ['G7'], ['CMaj7']], 'C')
  expect(bars[0]).toEqual(['Ebm7', 'Ab7'])
  expect(bars[1]).toEqual(['Dm7', 'G7'])
})

it('only picks forms it knows', () => {
  for (let i = 0; i < 20; i++) {
    expect(Object.keys(FORMS)).toContain(Forms.chooseForm())
  }
})

it('builds the newer forms, and can reach every form', () => {
  utils.setRandom(() => 0.99)
  const [bird] = Forms.build('bird blues', 'F')
  expect(bird.bars.length).toEqual(12)
  expect(bird.bars[1]).toEqual(['Em7b5', 'A7'])
  expect(barCount(Forms.build('minor standard', 'G'))).toEqual(32)
  const modal = Forms.build('modal', 'D')
  expect(barCount(modal)).toEqual(32)
  expect(modal.map(s => s.part)).toEqual(['a', 'a', 'b', 'a'])
  expect(modal[2].bars[0]).toEqual(['Ebm7'])
  utils.setRandom(null)
  utils.seed(3)
  const seen = new Set(Array.from({ length: 400 }, () => Forms.chooseForm()))
  utils.seed(null)
  expect(seen.size).toEqual(Object.keys(FORMS).length)
})

it('leaves the chart alone when asked, and its first chord always', () => {
  utils.setRandom(() => 0) // every substitution fires
  const plain = Forms.build('minor standard', 'C', null, null, false)
  expect(plain[0].bars[0]).toEqual(['Dm7'])
  expect(plain[0].bars[1]).toEqual(['G7'])
  const dressed = Forms.build('minor standard', 'C', null, null, { chance: 1.5, advanced: true })
  expect(dressed[0].bars[0][0]).toEqual('Dm7')
  expect(Forms.substitute([['Dm7'], ['G7'], ['CMaj7']], 'C', 1, { keepFirst: true })[0]).toEqual(['Dm7'])
})

it('adds a passing diminished and the backdoor on later choruses', () => {
  // no tritone sub, no side-slip; then every later move fires
  const fire = (skip) => { let n = 0; utils.setRandom(() => n++ < skip ? 0.99 : 0) }
  fire(0) // two-chord bars with no resolving dominant: nothing drawn before
  const rhythm = Forms.substitute([['CMaj7', 'Am7'], ['Dm7', 'G7']], 'C', 1, { advanced: true })
  expect(rhythm[0]).toEqual(['CMaj7', 'C#o7'])
  fire(2)
  const backdoor = Forms.substitute([['Dm7'], ['G7'], ['CMaj7']], 'C', 1, { advanced: true })
  expect(backdoor.slice(0, 2)).toEqual([['Fm7'], ['Bb7']])
  fire(2)
  expect(Forms.substitute([['Dm7'], ['G7'], ['CMaj7']], 'C', 1)).toEqual([['Dm7'], ['G7'], ['CMaj7']])
})

it('borrows a turnaround that still leads home', () => {
  utils.setRandom(() => 0)
  expect(Forms.turnaround('C', false)).toEqual([['CMaj7', 'EbMaj7'], ['AbMaj7', 'DbMaj7']])
  expect(Forms.turnaround('F', true)).toEqual([['F7', 'Ab7'], ['Db7', 'Gb7']])
})
