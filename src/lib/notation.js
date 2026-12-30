import { Note } from 'tonal'

export const VIEWBOX_WIDTH = 800
export const VIEWBOX_HEIGHT = 114
export const STAFF_TOP = 54
export const STEP_Y = 4
export const STAFF_TOP_STEP = 26    // A3 (bass clef top line)
export const F_LINE_STEP = 24       // F3 (bass clef 4th line)
export const MIDDLE_STEP = 22       // D3 (bass clef middle line)
export const STAFF_BOTTOM_STEP = 18 // G2 (bass clef bottom line)
export const STAFF_END_X = 794
export const STEM_LENGTH = 26

const LETTER_INDEX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 }
const GHOSTED_FILLS = ['repeat', 'octave']

const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B']
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F']
const SHARP_STEPS = { F: 24, C: 21, G: 25, D: 22, A: 19, E: 23, B: 20 }
const FLAT_STEPS = { B: 20, E: 23, A: 19, D: 22, G: 18, C: 21, F: 17 }

const KEY_SIGNATURES = {
  C: { type: null, count: 0 },
  G: { type: '#', count: 1 },
  D: { type: '#', count: 2 },
  A: { type: '#', count: 3 },
  E: { type: '#', count: 4 },
  B: { type: '#', count: 5 },
  'F#': { type: '#', count: 6 },
  'C#': { type: '#', count: 7 },
  F: { type: 'b', count: 1 },
  Bb: { type: 'b', count: 2 },
  Eb: { type: 'b', count: 3 },
  Ab: { type: 'b', count: 4 },
  Db: { type: 'b', count: 5 },
  Gb: { type: 'b', count: 6 },
  Cb: { type: 'b', count: 7 }
}

export function stepY(step) {
  return STAFF_TOP + (STAFF_TOP_STEP - step) * STEP_Y
}

// Upright bass sounds an octave lower than written, so sounding E1-F3
// sits cleanly on bass clef as E2-F4.
export function parseWrittenPitch(noteName) {
  if (!noteName) { return null }
  const parsed = Note.get(noteName)
  if (parsed.empty || parsed.oct === undefined || !parsed.letter) { return null }
  const writtenOct = parsed.oct + 1
  const step = writtenOct * 7 + LETTER_INDEX[parsed.letter]
  return {
    noteName,
    letter: parsed.letter,
    acc: parsed.acc || '',
    writtenOct,
    step,
    pitchKey: `${parsed.letter}${writtenOct}`,
    y: stepY(step)
  }
}

export function ledgerSteps(step) {
  const steps = []
  if (step <= 16) {
    for (let s = 16; s >= step; s -= 2) { steps.push(s) }
  } else if (step >= 28) {
    for (let s = 28; s <= step; s += 2) { steps.push(s) }
  }
  return steps
}

export function keySignature(key) {
  const spec = KEY_SIGNATURES[key] || KEY_SIGNATURES.C
  if (!spec.type || spec.count === 0) {
    return { items: [], map: {} }
  }
  const order = spec.type === '#' ? SHARP_ORDER : FLAT_ORDER
  const steps = spec.type === '#' ? SHARP_STEPS : FLAT_STEPS
  const map = {}
  const items = order.slice(0, spec.count).map(letter => {
    map[letter] = spec.type
    const step = steps[letter]
    return { letter, acc: spec.type, step, y: stepY(step) }
  })
  return { items, map }
}

function resolveBarAccidental(pitch, barState, keyAcc) {
  const expected = barState.has(pitch.pitchKey)
    ? barState.get(pitch.pitchKey)
    : (keyAcc[pitch.letter] || '')
  if (pitch.acc === expected) { return null }
  barState.set(pitch.pitchKey, pitch.acc)
  return pitch.acc === '' ? 'n' : pitch.acc
}

function makeNoteEntry(noteName, beat, duration, ghost, barState, keyAcc) {
  const pitch = parseWrittenPitch(noteName)
  if (!pitch) { return null }
  return {
    ...pitch,
    beat,
    duration,
    ghost,
    tied: false,
    shownAcc: resolveBarAccidental(pitch, barState, keyAcc),
    ledgerYs: ledgerSteps(pitch.step).map(stepY)
  }
}

// A note held over from the one before it (a tie across the barline, or
// the two-feel bounce): nothing is plucked, so it has no beat number, and
// it takes its accidental from the note it is tied to.
function makeTiedEntry(noteName, duration) {
  const pitch = parseWrittenPitch(noteName)
  if (!pitch) { return null }
  return {
    ...pitch,
    beat: undefined,
    duration,
    ghost: false,
    tied: true,
    shownAcc: null,
    ledgerYs: ledgerSteps(pitch.step).map(stepY)
  }
}

// a beat is silent when its note is tied in or it is a rest (see Beat.js);
// plain objects in the specs have neither
function isSilent(beat, beatIdx, bar) {
  return !!(beat.tiedIn || beat.rest || (beatIdx === 0 && bar.tiedIn))
}

// Convert a Bar's 4 beats into per-beat rhythmic groups with bar-scoped accidentals.
function collectBarBeats(bar, keyAcc) {
  const barState = new Map()
  const slots = [[], [], [], []]
  let lastSingleEntry = null

  bar.beats.forEach((beat, beatIdx) => {
    const nums = beat.beatNumbers || []
    // a note rings through the next beat when that beat is held: a half
    // note, whether the bar is in two or walks its other half
    const next = bar.beats[beatIdx + 1]
    const length = next && next.held && !isSilent(next, beatIdx + 1, bar) ? 'half' : 'quarter'

    if (isSilent(beat, beatIdx, bar)) {
      if (beat.rest) {
        slots[beatIdx].push({ type: 'rest', notes: [] })
        return
      }
      const entry = makeTiedEntry(beat.note, length)
      if (entry) {
        lastSingleEntry = entry
        slots[beatIdx].push({ type: 'single', notes: [entry] })
      }
      return
    }

    if (beat.held) {
      if (beat.pickup) {
        if (lastSingleEntry && lastSingleEntry.duration === 'half') {
          lastSingleEntry.duration = 'dotted-quarter'
        }
        // the bounce is beat 3 played early and held, a full note; any
        // other pickup is a short one
        const entry = makeNoteEntry(beat.pickup, nums[0], 'eighth', !beat.bounce, barState, keyAcc)
        if (entry) {
          slots[beatIdx].push({ type: 'pickup', notes: [entry] })
        }
      }
      return
    }

    if (length === 'half') {
      const entry = makeNoteEntry(beat.note, nums[0], 'half', false, barState, keyAcc)
      if (entry) {
        lastSingleEntry = entry
        slots[beatIdx].push({ type: 'single', notes: [entry] })
      }
      return
    }

    if (beat.fill && beat.fill.notes && beat.fill.notes.length > 0) {
      const main = makeNoteEntry(beat.note, nums[0], 'eighth', false, barState, keyAcc)
      const ghost = beat.fill.notes.length === 1 && GHOSTED_FILLS.includes(beat.fill.kind)
      const fills = beat.fill.notes
        .map((n, i) => makeNoteEntry(n, nums[i + 1], 'eighth', ghost, barState, keyAcc))
        .filter(Boolean)
      const notes = [main, ...fills].filter(Boolean)
      notes.forEach(n => { n.triplet = notes.length >= 3 })
      if (notes.length > 0) {
        slots[beatIdx].push({
          type: notes.length >= 3 ? 'triplet' : notes.length === 2 ? 'eighth-pair' : 'single',
          notes
        })
      }
      return
    }

    const entry = makeNoteEntry(beat.note, nums[0], 'quarter', false, barState, keyAcc)
    if (entry) {
      lastSingleEntry = entry
      slots[beatIdx].push({ type: 'single', notes: [entry] })
    }
  })

  return slots
}

function minBeatWidth(slotGroups) {
  if (!slotGroups.length) { return 24 }
  const group = slotGroups[0]
  if (group.type === 'rest') { return 24 }
  if (group.type === 'single' || group.type === 'pickup') {
    return group.notes[0].shownAcc ? 32 : 26
  }
  const gaps = group.notes.slice(1).reduce((sum, n) => sum + (n.shownAcc ? 21 : 12), 0)
  return 16 + gaps
}

function distributeBeatWidths(slots, innerWidth) {
  const mins = slots.map(minBeatWidth)
  const totalMin = mins.reduce((a, b) => a + b, 0)
  const extra = Math.max(0, innerWidth - totalMin)
  return mins.map(m => m + extra / slots.length)
}

function positionGroupNotes(group, beatLeft, beatW) {
  const notes = group.notes
  if (group.type === 'pickup') {
    notes[0].x = beatLeft + beatW * 0.55
    return
  }
  if (notes.length === 1) {
    notes[0].x = beatLeft + Math.min(beatW * 0.28, 12)
    return
  }

  const x0 = beatLeft + 4
  const maxRight = beatLeft + beatW - 8
  const minGaps = notes.slice(1).map(n => (n.shownAcc ? 21 : 12))
  const totalMinGap = minGaps.reduce((a, b) => a + b, 0)
  const availSpan = Math.max(totalMinGap, maxRight - x0)
  const surplus = availSpan - totalMinGap
  notes[0].x = x0
  for (let i = 1; i < notes.length; i++) {
    notes[i].x = notes[i - 1].x + minGaps[i - 1] + surplus / (notes.length - 1)
  }
}

function finalizeSingleNote(note, isPickup) {
  const stemUp = note.step < MIDDLE_STEP
  const stemX = note.x + (stemUp ? 4.0 : -4.0)
  const stemY2 = note.y + (stemUp ? -STEM_LENGTH : STEM_LENGTH)
  return {
    ...note,
    accX: note.shownAcc ? note.x - 10 : null,
    dot: note.duration === 'dotted-quarter'
      ? { x: note.x + 8, y: note.step % 2 === 0 ? note.y - 2 : note.y }
      : null,
    stem: { x: stemX, y1: note.y + (stemUp ? -1 : 1), y2: stemY2 },
    // the end of a tie, drawn on the side away from the stem
    tie: note.tied
      ? { x1: note.x - 17, x2: note.x - 6, y: note.y + (stemUp ? 5 : -5), bend: stemUp ? 5 : -5 }
      : null,
    flag: isPickup ? { x: stemX, y: stemY2, up: stemUp } : null
  }
}

function finalizeBeamedGroup(group) {
  const notes = group.notes
  const steps = notes.map(n => n.step)
  const stemUp = (Math.min(...steps) + Math.max(...steps)) < 2 * MIDDLE_STEP
  const stemOffset = stemUp ? 4.0 : -4.0

  const first = notes[0]
  const last = notes[notes.length - 1]
  const x0 = first.x + stemOffset
  const xn = last.x + stemOffset
  const rawY0 = first.y + (stemUp ? -STEM_LENGTH : STEM_LENGTH)
  const rawYn = last.y + (stemUp ? -STEM_LENGTH : STEM_LENGTH)
  const dy = Math.max(-8, Math.min(8, rawYn - rawY0))
  const span = Math.max(1, xn - x0)

  let yStart = rawY0
  notes.forEach(n => {
    const t = (n.x + stemOffset - x0) / span
    if (stemUp) {
      yStart = Math.min(yStart, n.y - 18 - t * dy)
    } else {
      yStart = Math.max(yStart, n.y + 18 - t * dy)
    }
  })

  const positionedNotes = notes.map(n => {
    const sx = n.x + stemOffset
    const t = (sx - x0) / span
    return {
      ...n,
      accX: n.shownAcc ? n.x - 10 : null,
      dot: null,
      tie: null,
      stem: { x: sx, y1: n.y + (stemUp ? -1 : 1), y2: yStart + t * dy },
      flag: null
    }
  })

  const midY = yStart + dy * 0.5
  const beam = {
    x1: x0 - 0.5,
    y1: yStart,
    x2: xn + 0.5,
    y2: yStart + dy,
    tripletLabel: group.type === 'triplet'
      ? { x: (x0 + xn) / 2, y: midY + (stemUp ? -6 : 13) }
      : null
  }

  return { notes: positionedNotes, beam }
}

// Compute the complete SVG layout for one 4-bar Line in `key`.
export function layoutStaffLine(line, key, showTimeSig = false) {
  const staffLines = [26, 24, 22, 20, 18].map(stepY)
  const ks = keySignature(key)
  const keySigStartX = 36
  const keySig = ks.items.map((item, i) => ({ ...item, x: keySigStartX + i * 9 }))
  const afterKeyX = keySigStartX + keySig.length * 9 + (keySig.length ? 4 : 0)
  const timeSig = showTimeSig ? { x: afterKeyX + 8, topY: 67, bottomY: 83 } : null
  const barsStartX = afterKeyX + (showTimeSig ? 22 : 4)

  const bars = line.bars || []
  const barCount = Math.max(1, bars.length)
  const barWidth = (STAFF_END_X - barsStartX) / barCount
  const barPadLeft = 17
  const barPadRight = 7
  const innerWidth = barWidth - barPadLeft - barPadRight

  const chords = []
  const barlines = []
  const notes = []
  const beams = []
  const rests = []

  bars.forEach((bar, barIdx) => {
    const barX = barsStartX + barIdx * barWidth
    const slots = collectBarBeats(bar, ks.map)
    const beatWidths = distributeBeatWidths(slots, innerWidth)

    const beatLefts = []
    let cursor = barX + barPadLeft
    for (let b = 0; b < 4; b++) {
      beatLefts.push(cursor)
      cursor += beatWidths[b]
    }

    if (bar.chords && bar.chords.length > 0) {
      chords.push({
        text: bar.chords[0],
        pedal: !!bar.pedal,
        x: beatLefts[0] - 4,
        y: 16
      })
      if (bar.chords[1]) {
        chords.push({
          text: bar.chords[1],
          pedal: false,
          x: beatLefts[2] - 4,
          y: 16
        })
      }
    }

    slots.forEach((groups, beatIdx) => {
      groups.forEach(group => {
        if (group.type === 'rest') {
          rests.push({ x: beatLefts[beatIdx] + Math.min(beatWidths[beatIdx] * 0.28, 12), y: stepY(MIDDLE_STEP) })
          return
        }
        positionGroupNotes(group, beatLefts[beatIdx], beatWidths[beatIdx])
        if (group.type === 'single' || group.type === 'pickup') {
          notes.push(finalizeSingleNote(group.notes[0], group.type === 'pickup'))
        } else {
          const res = finalizeBeamedGroup(group)
          notes.push(...res.notes)
          beams.push(res.beam)
        }
      })
    })

    barlines.push({ x: barIdx === barCount - 1 ? STAFF_END_X : barX + barWidth })
  })

  return {
    width: VIEWBOX_WIDTH,
    height: VIEWBOX_HEIGHT,
    staffLines,
    clef: { x: 15, fy: stepY(F_LINE_STEP) },
    keySig,
    timeSig,
    barlines,
    chords,
    notes,
    beams,
    rests
  }
}

function singleAccidentalShapes(acc, x, y) {
  if (acc === '#') {
    return {
      lines: [
        { x1: x - 1.8, y1: y - 6, x2: x - 1.8, y2: y + 6, w: 1.1 },
        { x1: x + 1.6, y1: y - 6, x2: x + 1.6, y2: y + 6, w: 1.1 },
        { x1: x - 4, y1: y - 1.4, x2: x + 3.8, y2: y - 2.9, w: 1.8 },
        { x1: x - 4, y1: y + 2.9, x2: x + 3.8, y2: y + 1.4, w: 1.8 }
      ],
      paths: []
    }
  }
  if (acc === 'b') {
    return {
      lines: [{ x1: x - 2.2, y1: y - 8.5, x2: x - 2.2, y2: y + 4.2, w: 1.2 }],
      paths: [`M ${x - 2.2} ${y - 0.8} C ${x + 3.4} ${y - 2.4}, ${x + 3.4} ${y + 2.4}, ${x - 2.2} ${y + 4}`]
    }
  }
  if (acc === 'n') {
    return {
      lines: [
        { x1: x - 2, y1: y - 6.5, x2: x - 2, y2: y + 2.5, w: 1.1 },
        { x1: x + 2, y1: y - 2.5, x2: x + 2, y2: y + 6.5, w: 1.1 },
        { x1: x - 2, y1: y - 1.6, x2: x + 2, y2: y - 2.6, w: 1.8 },
        { x1: x - 2, y1: y + 2.6, x2: x + 2, y2: y + 1.6, w: 1.8 }
      ],
      paths: []
    }
  }
  if (acc === '##' || acc === 'x') {
    return {
      lines: [
        { x1: x - 2.6, y1: y - 2.6, x2: x + 2.6, y2: y + 2.6, w: 1.4 },
        { x1: x - 2.6, y1: y + 2.6, x2: x + 2.6, y2: y - 2.6, w: 1.4 }
      ],
      paths: []
    }
  }
  return { lines: [], paths: [] }
}

// Vector strokes for '#', 'b', 'n', '##', 'bb' centered at (x, y).
export function accidentalShapes(acc, x, y) {
  if (acc === 'bb') {
    const left = singleAccidentalShapes('b', x - 2.8, y)
    const right = singleAccidentalShapes('b', x + 2.2, y)
    return {
      lines: [...left.lines, ...right.lines],
      paths: [...left.paths, ...right.paths]
    }
  }
  return singleAccidentalShapes(acc, x, y)
}

export default {
  VIEWBOX_WIDTH,
  VIEWBOX_HEIGHT,
  STAFF_TOP,
  STEP_Y,
  STAFF_TOP_STEP,
  F_LINE_STEP,
  MIDDLE_STEP,
  STAFF_BOTTOM_STEP,
  stepY,
  parseWrittenPitch,
  ledgerSteps,
  keySignature,
  layoutStaffLine,
  accidentalShapes
}
