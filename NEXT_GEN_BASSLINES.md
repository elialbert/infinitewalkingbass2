# Next-Gen Walking Basslines: Architecture & Implementation Plan

> **Purpose:** A deep-dive diagnosis of the current walking bassline generator (`src/lib/`, plus its timing/dynamics interface in `src/audio/noteEvent.js` and `src/components/Player.svelte`) and a phased, builder-ready plan to elevate **groove**, **cohesion**, **story**, **excitement**, and **delight**—while rigorously preserving the essential randomness, ever-changingness, and hard-bop authenticity of the algorithm.

---

## 1. Executive Summary & Guiding Philosophy

### What Is Already Great
The current generator (`src/lib/`) is remarkably well-engineered. It already has:
- **Whole-bar harmonic/melodic scoring** via `WalkScorer` (`src/lib/WalkScorer.js`), sampling beats 2–4 with a softmax temperature tuned against the FiloBass corpus (10,963 real hard-bop bars).
- **Tune-scoped memory** (`src/lib/Memory.js`), **bursty fills with triplets & arpeggios** (`src/lib/Fills.js`), **real jazz forms with two-chord bars & basic substitutions** (`src/lib/Forms.js`), **two-feel heads & pedals** (`src/lib/Bar.js`), **note-length articulation** (`src/lib/Articulation.js`), **live regeneration** (`SongWriter.regenerateFrom`), and **deterministic seeding** (`utils.seed`) backed by quantitative corpus metrics (`scripts/metrics.js`, `spec/lib/musicality.spec.js`).

### Why It Still Hits a Musical Ceiling
When you listen past the first 16–32 bars, the line sounds *statistically correct* (it hits almost every FiloBass single-bar histogram target!) yet feels **emotionally flat, locally myopic, and mechanically steady**:
1. **Bar-by-bar myopia:** Each bar optimizes beats 2–4 in isolation, blind to the incoming beat 4, the 4-bar phrase arc, multi-bar harmonic units (2-bar chords, ii–V–Is), and harmonic function in the key.
2. **No macro story:** Chorus 2, Chorus 3, and Chorus 4 of a blues—and the A sections vs. the Bridge of an AABA—share identical energy, register targets, fill density, dynamics, and harmonic adventurousness.
3. **Blunt memory vs. missing motifs:** `Memory` copy-pastes entire bars verbatim in the exact same octave (often 3–4 bars in a row), while `WalkScorer`'s `sameShape` penalty actively suppresses intentional motivic sequencing across harmonic sequences.
4. **Flat groove mechanics:** Dynamics are fixed (`0.8 / 0.9 ± 0.04`) for the entire song; timing humanization is i.i.d. white noise (`±6 ms`); swing is rigidly locked to 66.7% at every tempo; there are no tied syncopations, no rhythmic breath/space, and pedals fire on only **0.6%** of bars.
5. **Several concrete scoring bugs** (detailed below) create jerky beat-4 octave jumps, clumsy split-bar transitions, and out-of-key chord scales.

### The Core Principle: *Hierarchical Probabilistic Intent*
How do great jazz bassists (Paul Chambers, Ray Brown, Sam Jones, Ron Carter, Christian McBride) create **story, cohesion, groove, and excitement** without ever playing the same chorus twice?

**Loose macro plans + improvised micro realization + a budgeted rare-event spice rack.**

To guarantee we **never** turn the generator into a predictable backing track:
- **Every macro plan is stochastic.** A tune draws a random *Narrative Archetype* (e.g., *Slow Burn*, *Early Peak & Release*, *Two Waves*, *Simmer & Shout*, *Cool Pocket*) rather than following one fixed energy curve.
- **Plans bias probabilities; they never hardcode melodies.** Phrase arcs, chorus energy, and section identity supply *soft scoring weights and register gravity* to `WalkScorer` and `NoteChooser`—the softmax still picks freely every bar.
- **Cohesion uses fuzzy recall, not verbatim looping.** Memory shifts from mostly verbatim clones to *varied recall* (keep the opening gesture, re-improvise the ending), *octave-shifted climax recall*, and *short-lived motivic echoes* that dissolve after 2–3 bars.
- **Delight uses a cooldown-gated "Spice Rack."** Each high-impact jazz bassism (tied Charleston syncopation, 2-beat swung eighth-note walk-in, stop-time breath, Lady Bird turnaround, hemiola, high-register cry) is individually rare (2–10% when contextually eligible) with a per-chorus budget and cooldown, so you never hear the same trick twice in a row—yet something genuinely ear-catching happens every ~8–16 bars.

---

## 2. Deep-Dive Diagnosis of the Current Codebase

Below are the 8 concrete technical and musical bottlenecks found by inspecting every file in `src/lib/`, `src/audio/`, `src/components/`, and running `npm run analyze -- --print 4` across multiple seeds.

### Finding 1 — Bug: Beat-4 Octave-Jump Loophole in `WalkScorer`
- **Where:** `src/lib/WalkScorer.js` lines 137 & 166–175.
- **What happens:** `b1→b2` and `b2→b3` are capped at `±7` semitones, while `b3→b4` allows up to `±12`. In `score()`:
  ```js
  if (a >= 5 && this.isChordTone(notes[i], i) && this.isChordTone(notes[i + 1], i + 1)) { s += W.chordToneLeap } // +1.0
  ...
  else if (a === 12) { s += W.octave } // -0.1
  ```
  An octave jump (`a === 12`) between two chord tones receives **`+0.9` net bonus**—*higher than a stepwise move (`+0.6`)*!
- **Observed in output (seed 1 & 2):**
  - `CMaj7: C2 D2 E2 E3 -> A2` (jumps `E2 → E3` on beat 4)
  - `Dm7 G7: D2 F2 B2 B1 -> C2` (drops `B2 → B1` on beat 4)
  - `D7 B7: D3 E3 D#3 D#2 -> E2` (drops `D#3 → D#2` on beat 4)
  - `G7 E7: G2 F2 E2 E3 -> A2`
- **Musical impact:** Random octave jerks on beat 4 shatter melodic smoothness and groove. (An *intentional* octave pop on beat 2 or on a pedal root is great; a beat-4 octave jump on a 3rd or leading tone purely to satisfy approach distance is not.)

### Finding 2 — Bug: Split-Bar (`[chord1, chord2]`) Beat 2→3 Has Zero Approach Scoring
- **Where:** `src/lib/WalkScorer.js` lines 135–165, 191.
- **What happens:** On a 2-chord bar (all of Rhythm Changes A sections, every turnaround, every side-slip), beat 2→beat 3 IS a chord-change approach—yet `WalkScorer` only computes approach bonuses for `b4 -> target`, never `b2 -> b3`. Also, `matchCell()` immediately returns `[null, false]` when `this.split` is true, and outside `b2` allows leaping up to a major 3rd (`Math.abs(b2 - first) <= 4`) into a chromatic note (`Dm7 G7: A1 Gb1 G1 A1`).
- **Musical impact:** Two-chord bars—the bread and butter of bebop turnarounds and Rhythm Changes—feel noticeably clunkier than single-chord bars.

### Finding 3 — `Line.planArc()` (`bar.direction`) Is Mostly Illusory
- **Where:** `src/lib/Line.js` lines 65–76; `src/lib/Bar.js` lines 104–113; `src/lib/NoteChooser.js` lines 61–98; `src/lib/WalkScorer.js`.
- **What happens:** `Line.planArc()` picks a 4-bar directional arc (`['up','up','down','down']`, etc.) and `Score.svelte` even colors every bar green/yellow by `bar.direction`. However:
  1. `WalkScorer` **never receives `direction`**, so beats 2–4 ignore it completely (observed: `CMaj7 down: C2 D2 E2 E3 -> A2` climbing an octave on a `down` bar; `G7 up: G2 F2 E2 Eb2 -> D2` descending on an `up` bar).
  2. When `Memory.landing()` fires (60% of bars after chorus 1), `NoteChooser.runNextBarFirstNote()` skips `placeInDirection` entirely, so `direction` isn't used even for beat 1!
- **Musical impact:** 4-bar phrases lack true contour architecture; lines meander around the median (`E2`) instead of climbing purposefully toward phrase peaks and settling cleanly into landings.

### Finding 4 — Zero Cross-Barline Continuity (`prevBeat4` Unseen)
- **Where:** `src/lib/Bar.js` lines 104–133; `src/lib/WalkScorer.js`.
- **What happens:** `WalkScorer` only sees `[first, b2, b3, b4]` and `target`. It does not know `prevBeat4` (the note entering `first`) or the incoming interval/direction.
- **Musical impact:**
  - **Barline bounce-backs:** `... F#2 | G2 F#2 ...` (retreating immediately to the chromatic approach note just resolved from).
  - **Unpenalized double leaps across the barline:** `extraLeap` only checks within a bar, so leaping a 5th into beat 1 and leaping another 5th onto beat 2 goes unpenalized.
  - **Lost momentum:** A strong chromatic ascent into beat 1 has no gentle inertia to carry forward onto beat 2.

### Finding 5 — Key-Blind Chord Scales
- **Where:** `src/lib/WalkScorer.js` lines 16–28 (`MODE` table).
- **What happens:** Every `minor seventh` is mapped to `dorian` and every `dominant seventh` to `mixolydian`, ignoring the chord's role in the key and what follows it.
- **Observed in output:**
  - Over `Em7` (`IIIm7` in C major, AABA chorus 2): `E2 G2 B2 C#3 -> A2`. `WalkScorer` treats `C#` (and `F#`) as *inside* notes of `Em7` in C major, so it leaps freely from `C#3` to `A2`!
  - Over `G7 -> Cm7` in C minor blues: `G7` uses bright `G mixolydian` (`E natural`, `A natural`) rather than minor-resolving dominant color (`Eb`/`Ab` as idiomatic passing/color tones).
  - Over `VI7 -> IIm7` (`A7 -> Dm7` in C major): treats `F#` as inside instead of `F` natural (which belongs to the key and pulls strongly into `Dm7`).
- **Musical impact:** Subtle harmonic "wrong-color" moments that weaken cohesion with the tune's key center.

### Finding 6 — Flat Macro-Story, Flat Dynamics & Invisible Pedals
- **Where:** `src/lib/SongWriter.js`, `src/lib/Section.js`, `src/lib/Bar.js` lines 155–176, `src/lib/Beat.js` line 9, `src/lib/Knobs.js`.
- **What happens:**
  - `Beat.js` dynamics are literally `{ downbeat: 0.8, backbeat: 0.9, jitter: 0.08 }` for every bar of every chorus—no phrase swells, no chorus builds, no arrival accents, no contour shaping.
  - `Section` and `SongWriter` pass almost zero form context into note/fill generation (aside from `twoFeel` on the first 8 bars of chorus 1 and `resolve = 2` on section boundaries). A Bridge (`b`) behaves identically to an A section (`a`). Chorus 4 of a blues has the same energy and register as Chorus 2.
  - `Bar.isPedal()` fires on only **0.6% of bars** because it requires a 2-bar static dominant seventh (which doesn't even exist in `blues`, `minor blues`, or `AABA`!). When it does fire, `choosePedal()` plays three flat identical roots (`A2 A2 A2 F2`) with zero fills or dynamic build.
  - `Forms.substitute()` runs at the same probability on Chorus 1 (head) as Chorus 4 (climax).
  - Two-feel heads (`Bar.chooseTwoFeel()`) snap abruptly from strict half notes on bar 8 directly into four-feel walking on bar 9, with no walk-in transition.

### Finding 7 — Blunt Verbatim `Memory` vs. Missing Motivic Sequencing
- **Where:** `src/lib/Memory.js`, `src/lib/Bar.js` lines 69–92, `src/lib/WalkScorer.js` line 183.
- **What happens:**
  - `Memory.recall()` (45%) replays `[b1, b2, b3, b4, next]` note-for-note in the exact same octave. In seed 2's AABA Chorus 2, 4 consecutive bridge bars (`Gm7 | C7 | FMaj7 | FMaj7 | Fm7`) were verbatim `MEM` clones from Chorus 1; in seed 1's Rhythm Changes, `CMaj7 Am7` played `C2 Bb1 A1 B1` four times straight.
  - Meanwhile, `Memory.landing()` (60%) locks beat 1 to the exact MIDI pitch from Chorus 1, preventing Chorus 3–4 from naturally rising into a higher register.
  - Conversely, when harmony actually moves sequentially (`E7 | E7 | A7 | A7 | D7 | D7 | G7 | G7` or `Em7 A7 | Dm7 G7`), `WalkScorer` penalizes matching the previous bar's contour (`sameShape: -1.5`), suppressing one of jazz bass's strongest cohesion tools: **motivic sequencing**.

### Finding 8 — Flat Microtiming, Isolated Fills & Uncontextualized Rhythm
- **Where:** `src/lib/Fills.js`, `src/lib/Beat.js`, `src/lib/Articulation.js`, `src/audio/noteEvent.js`, `src/components/Player.svelte`.
- **What happens:**
  - `noteEvent.js` adds pure white noise (`(random() * 2 - 1) * humanize`) around a constant `laidBack` offset. Real pocket microtiming has beat-position structure (2 & 4 buoyancy), tempo-adaptive swing ratio (deeper ~70% at slow blues tempos, tighter ~60% at fast bop tempos—currently locked to rigid 66.7% triplets via `GRID = 3`), energy-coupled push/layback, and smooth bar-to-bar drift.
  - `Fills.js` uses a blind 2-state Markov chain (`calm`/`busy`) unaware of chorus number, form position (bar 1 vs. turnaround), split bars, or register. It occasionally places two identical `repeat` fills back-to-back or an `arpeggio` on beat 3 that leaps up and plunges a tritone down to beat 4.
  - `Fills` has no **tied syncopations** (every `anticipation` re-strikes beat 1), no **2-beat swung eighth-note walk-ins**, and no **space/stop-time**.
  - `Articulation.js` turned `shortChance` off (`0`) because random short notes sounded choppy—leaving walking lines without musical breathing/punctuation before register jumps or cadential pickups.

---

## 3. Architecture & Coordination Boundaries

> **Critical Constraint — Parallel Sound Agent:** Another agent is actively modifying `dsp/`, `public/bass.wasm`, `scripts/render.js`, and `src/audio/settings.js`.

To ensure zero merge friction and clean separation of concerns:
1. **Do NOT modify `dsp/` or `public/bass.wasm`.** Everything in this plan works cleanly through the existing 5-parameter note interface (`time`, `midi`, `velocity`, `seconds`, `mute`) in `src/audio/noteEvent.js` and `src/audio/BassRig.js`.
2. **Keep `src/audio/settings.js` untouched until/unless adding a new dial**, and keep any new setting optional with safe defaults inside `noteEvent.js` / `Articulation.js` (`settings.swingBias ?? 0`, etc.) so `render.js` and existing tests work seamlessly even without changing `settings.js`.
3. **Preserve all core engine contracts:**
   - All randomness MUST go through `utils.random()` so `utils.seed(n)` remains 100% reproducible.
   - `SongWriter.regenerateFrom(from)` and `SongWriter.continueFrom(prev)` MUST continue to work cleanly (remembering to roll back any per-bar state like `Memory`, `Story` cursor, or `Delights` cooldowns from bar `from` onward!).
   - `Beat.display()`, `beatNumbers`, and `GRID = 3` in `Player.svelte` remain compatible (note: tied syncopations and swung eighth-note lines fit natively into `GRID = 3`—just return `[null]` on the tied beat!).
   - Existing `SongWriter(songIdx)` key-cycling tests (`spec/lib/SongWriter.spec.js`) remain green.

---

## 4. Phased Implementation Plan

The plan is structured into **6 independently shippable, testable phases**, ordered from highest foundational leverage to richest musical storytelling and delight. Each phase can be landed, measured with `npm run analyze`, and auditioned via `npm run render`.

---

### Phase 1: Musical Foundation — Clean Voice Leading, Real Phrase Arcs & Key-Function Harmony
**Primary pillars:** *Cohesion, Groove*  
**Files:** `src/lib/WalkScorer.js`, `src/lib/NoteChooser.js`, `src/lib/Bar.js`, `src/lib/Line.js`

#### 1.1 Fix `WalkScorer` Scoring Bugs
- **Fix the beat-4 octave jump loophole (`WalkScorer.js`):**
  - Change the `chordToneLeap` guard from `a >= 5` to `a >= 5 && a < 12` so an octave jump (`a === 12`) never collects the `+1.0` arpeggio bonus.
  - Set `octave` penalty to `-0.8` (or allow a small bonus only when jumping *from root to root* or *5th to 5th* on beat 1→2, NOT on beat 3→4 into a barline).
  - Tighten `b3→b4` candidate generation from `Math.abs(b4 - b3) > 12` to `Math.abs(b4 - b3) > 7` (matching `b1→b2` and `b2→b3`), except optionally allowing `±12` only when `b3 % 12 === this.rootChroma` and `b3 !== first`.
- **Tighten outside beat-2 entry leaps (`WalkScorer.js` line 131):**
  - Currently `!this.isInside(b2, 1)` allows `Math.abs(b2 - first) <= 4` (leaping a major 3rd into a chromatic note, e.g. `A1 -> Gb1 -> G1`). Restrict chromatic `b2` entry to `Math.abs(b2 - first) <= 2` (stepwise chromatic passing tone), OR `Math.abs(b2 - first) <= 3` only when approaching `b3` by half step in the *opposite* direction (an enclosure like `A1 -> F#1 -> G1` is slightly nicer only as a rare enclosure, whereas `<= 2` keeps 95% of chromatic `b2`s silky smooth).

#### 1.2 Cross-Barline Continuity (`prevBeat4` & Incoming Momentum)
- Pass `prevBeat4` (MIDI of `this.lastBar.beats[3].note`, or carried over in `lastBarSummary()` across choruses!) into `WalkScorer.score(..., context)`.
- Add three lightweight scoring terms:
  - **`barlineBounceBack` (`-0.9`):** Penalize `b2 === prevBeat4` when `prevBeat4 !== first` and `Math.abs(first - prevBeat4) <= 2` (prevents `... F#2 | G2 F#2 ...` yo-yoing across the barline).
  - **`barlineDoubleLeap` (`-0.7`):** If `Math.abs(first - prevBeat4) >= 5` AND `Math.abs(b2 - first) >= 5`, penalize consecutive big leaps across the barline (unless continuing a clean triad arpeggio in the same direction).
  - **`barlineMomentum` (`+0.25`):** When `prevBeat4 -> first` was a half-step approach (`±1`) and `b2 - first` continues in the same direction by step or 3rd (`1..4` semitones), award a gentle continuation bonus so chromatic drive flows naturally *through* beat 1.

#### 1.3 Make `Line.planArc()` Real (Soft Contour & Register Guidance)
- Pass `direction` (`'up'` / `'down'`) and an optional `targetRegister` (MIDI, from Phase 3's Story context; defaults to `Note.midi('E2')`) in `context` to `WalkScorer.score()`.
- Add a **soft** contour alignment score (not a hard constraint, so reversals still hit FiloBass's ~35%!):
  - Measure net bar midpoint/trajectory: `midOffset = ((b2 + b3) / 2) - ((first + target) / 2)` and `firstStep = Math.sign(b2 - first)`.
  - Award `+0.25` (`arcBias`) when the bar's internal arch or opening step aligns with `context.direction` (e.g., on an `'up'` bar, arching above the chord-to-chord baseline; on a `'down'` bar, dipping below it).
  - When `Bar` flips `noteChooser.direction` at range boundaries (`TURN_UP_BELOW` / `TURN_DOWN_ABOVE`), write `this.direction = this.noteChooser.direction` back to `Bar` so `Score.svelte` and subsequent bars stay honest.

#### 1.4 Split-Bar (`[chord1, chord2]`) Voice Leading & Expanded Vocabulary
- **Beat 2→3 approach scoring (`WalkScorer.js`):** When `this.split` is true, score `splitApproach = Math.abs(b3 - b2)` just like `b4 -> target`:
  - `splitApproach === 1`: `+1.1` (silky chromatic lead into Chord 2!)
  - `splitApproach === 2`: `+0.6` (whole step into Chord 2)
  - `splitApproach === 5 || 7`: `+0.4` (dominant/fifth pull into Chord 2)
  - `splitApproach > 5 && splitApproach !== 7`: `-1.0`
- **Split-bar cells:** Add a `SPLIT_CELLS` table (patterns for `[b1, b2 | b3, b4]` such as `R1 -> 3rd1 | R2 -> approach`, `R1 -> 5th1 | R2 -> approach`, `R1 -> halfStepToR2 | R2 -> halfStepToNext`) with a modest bonus (`+0.5`) so 2-chord turnarounds snap with authentic bop grammar.
- **Expand single-chord `CELLS` (`WalkScorer.js`):** Add non-root and idiomatic hard-bop cells so bars starting on 3rd, 5th, or blues roots have rich vocabulary:
  - `'1-b3-3-5'` (bluesy major/dom climb)
  - `'1-5-6-b7'` (classic Ray Brown dominant climb)
  - `'1-b7-6-b6'` (blues/dominant chromatic descent to 5)
  - `'5-3-2-1'` (lyrical descending triad from 5th)
  - `'3-5-6-7'` (ascending from 3rd)
  - `'1-3-2-b2'` / `'1-5-#4-4'` (enclosure setups)
  - `'5-6-b7-7'` (classic 5-to-octave walk-up)

#### 1.5 Function-Aware Chord Scales
- Pass `key` and `nextChord` into `WalkScorer` (via `Bar.js`) to derive harmonic function before choosing the `inside` pitch-class set:
  - **`minor seventh`:**
    - `IIm7` (root = key + 2 semitones): `dorian` (unchanged)
    - `IIIm7` (root = key + 4 semitones): `phrygian` (keeps all notes strictly diatonic to the major key—no rogue `C#`/`F#` over `Em7` in C!)
    - `VIm7` (root = key + 9 semitones): `aeolian` (uses `F` natural over `Am7` in C major instead of `F#`)
    - `Im7` in minor blues/modal: `dorian` or `aeolian` (prefer `aeolian` when followed by `bVI7` or `IVm7`!)
  - **`dominant seventh`:**
    - Resolving down a 5th to a **minor** chord (`V7 -> Im7`, `VI7 -> IIm7`, `III7 -> VIm7`): add `b9` and `b13` as valid resolving color tones (still requiring half-step resolution if outside basic Mixolydian so `metrics.js`'s `outsideUnresolved` stays at `0%`!), while mildly penalizing natural 13 (`#6` clash against minor target's `b3`).
    - Resolving down a half step (tritone sub, e.g., `Db7 -> CMaj7`): use `lydian dominant` (`#4` = `G` natural, which is the 5th of `CMaj7`—gorgeous!).
- **Metric check:** Verify `spec/lib/musicality.spec.js` passes cleanly; `outsideUnresolved` remains `0.0%`.

---

### Phase 2: Groove Engine — Pocket Microtiming, Dynamic Phrasing, Musical Breath & Two-Feel Craft
**Primary pillars:** *Groove, Excitement, Delight*  
**Files:** `src/lib/Beat.js`, `src/lib/Articulation.js`, `src/lib/Bar.js`, `src/audio/noteEvent.js`, `src/components/Player.svelte`

#### 2.1 Structured Pocket Microtiming (Zero Scheduler Grid Changes!)
Notice that `src/audio/noteEvent.js` ALREADY computes a per-note `delay` (in seconds) applied at sample accuracy by `BassRig.play()`. We can dramatically upgrade pocket feel by adding an optional `timingOffset` (in **fraction of a beat**, or ms) on each event emitted by `Beat.js` / `Articulation.js`, read inside `toNote()`:

1. **Tempo-Adaptive Swing Ratio:**
   - The `Tone.Sequence` grid places skip notes at `2/3` (`0.667` of a beat).
   - In `toNote(event, settings, beatSeconds)`: compute target swing ratio from `bpm = 60 / beatSeconds`:
     - Slow (`<= 100 bpm`): `0.70` (deep, relaxed pocket skip: `+0.033 * beatSeconds`)
     - Medium (`134 bpm`): `0.667` (native triplet: `0` shift)
     - Up-tempo (`>= 200 bpm`): `0.60` (tighter bop skip: `-0.067 * beatSeconds`), linearly interpolated between breakpoints!
   - Tag swung-eighth skip notes (`event.role === 'skip'`) so `toNote` shifts ONLY skip notes (leaving true 3-note triplets evenly spaced, with optional subtle forward push on the 3rd triplet note into the beat!).
2. **Beat-Position Pocket Feel (2 & 4 Buoyancy):**
   - Walking quarters on beats 2 & 4 (`beatIdx === 1 || beatIdx === 3`) lean slightly *forward* (`-2` to `-3 ms` relative to beats 1 & 3) so the backbeat pulls the time forward, while beat 1 settles firmly into the pocket (`+2 ms`).
   - Two-feel half notes lay slightly further back (`+4 ms`) for warm, spacious gravitas; high-energy climax bars lean slightly on top of the beat (`-3` to `-5 ms`) for unmistakable forward drive!
3. **Correlated Groove Wave Instead of Pure White Noise:**
   - Replace pure i.i.d. uniform jitter with a blend of **AR(1) smoothed drift** (e.g., `wave = 0.7 * prevWave + 0.3 * rand`, bounded to `±humanize * 0.6`) plus small local jitter (`±humanize * 0.4`). The time now *breathes* like a human pulse instead of rattling beat-to-beat.
   - Keep `toNote()` backward-compatible with `spec/audio/noteEvent.spec.js` (when `event.timingOffset` is omitted and `humanize === 0`, behavior is identical!).

#### 2.2 Expressive Dynamic Architecture (`Beat.js`)
Replace static `{ downbeat: 0.8, backbeat: 0.9, jitter: 0.08 }` with a **multi-factor dynamic model** (still bounded cleanly in `[0.35, 0.98]` and scaled by the existing `settings.dynamics` and `settings.ghost` dials):
1. **Chorus & Section Energy Baseline:** `baseVel = 0.72 + 0.16 * energy` (quiet head ~`0.74`, cooking climax ~`0.88`).
2. **Backbeat Pocket Push:** `+0.08` on beats 2 & 4 (stronger `+0.10` in high energy, softer `+0.04` in two-feel).
3. **Contour-Coupled Dynamics:** Rising intervals (`midi > prevMidi`) get a gentle swell (`+0.02..+0.04`); reaching the highest note in a 4-bar phrase gets a natural lyrical lean (`+0.04`); dropping to a low root (`<= A1`) gets warm, authoritative weight (`+0.05` on beat 1!).
4. **Harmonic-Gravity Arrival Accents:**
   - Section start / `resolve === 2` landing on beat 1: `+0.06` authority accent.
   - Second chord root on beat 3 of a split bar: `+0.04` clarity accent.
   - Surprise reharmonization (tritone sub, side-slip, turnaround sub): `+0.04` wink.
5. **Skip-Note "da-DUM!" Pairing:**
   - When beat `i` has an `anticipation` or `approach` skip note, soften the skip slightly (`0.48–0.56`) and boost the *target* beat `i+1` by `+0.06`. This contrast creates immediate acoustic head-nodding snap.
6. **Triplet Rake & Pedal Shaping:**
   - Triplet arpeggios/runs: shape velocities `[beat, 0.56, 0.68]` (strong start -> light middle rake -> leaning 3rd note into the target!).
   - Pedal bars: crescendo across the bar (`[0.76, 0.82, 0.88, 0.92]`) or rhythmic bounce (`[0.86, 0.68, 0.88, 0.78]`).

#### 2.3 Musical Articulation & Breath (`Articulation.js`)
Re-introduce **purposeful, context-driven articulation** (keeping `shortChance: 0` off for random clips so it never sounds choppy!):
- **Register-Reset Breath:** When jumping `>= 7` semitones into a beat-1 section arrival or turnaround, clip the preceding beat 4 slightly (`length: 0.72, mute: true`) to mirror a real left-hand shift and let the arrival *pop* out of a sliver of space.
- **Turnaround Crispness:** On split-bar beat 2→3 leaps or chromatic skips in high-energy bars, allow subtle detachment (`0.78–0.84` legato) for extra rhythmic bounce.
- **Tied-Syncopation Support:** When an event has `event.tied = true` (from Phase 5's Charleston push), `Articulation.js` sees the following `null` beat automatically (`gap = 1.333` beats!) and lets it ring warmly across the barline (`length = gap * s.legato, mute: false`)! Zero hacks needed—`articulate()` ALREADY computes `gap = after.start - onset.start`!

#### 2.4 Upgrade Two-Feel Craft (`Bar.chooseTwoFeel`)
- **Transition Walk-In (Bar 8 / Final Bar of Two-Feel):** On the last bar of a two-feel section (`!nextBar.twoFeel`), 75% of the time walk beats 3–4 (or all 4 beats!) into the four-feel section, with a gentle crescendo—telegraphing the gear shift just like a live rhythm section!
- **Broken Two-Feel Bounce:** Occasionally (15–20% of non-transition two-feel bars), place the beat-3 note early on the swung "and" of 2 and tie it across beat 3 (the iconic Ray Brown / Scott LaFaro `"BOOM ... ba-BOOM!"` two-feel).
- **1–3–4 Walk-Up:** Occasionally (20% of bars), add a walking quarter note on beat 4 stepping into the next bar's root (`1 - 3 4 | 1`) for forward motion without breaking the spacious half-note feel.

---

### Phase 3: Story Architecture — Narrative Archetypes, Chorus Arcs & Section Identity
**Primary pillars:** *Story, Excitement, Cohesion*  
**Files:** New `src/lib/Story.js`, plus integration in `src/lib/SongWriter.js`, `src/lib/Section.js`, `src/lib/Line.js`, `src/lib/Bar.js`, `src/lib/Forms.js`

#### 3.1 New Module: `src/lib/Story.js`
Just like `Memory` is created once per tune (key) in `SongWriter` and passed from chorus to chorus in `planNext()`, create a tune-scoped `Story` instance per tune.

When a new tune begins (`chorusInKey === 0`), `Story` probabilistically selects a **Narrative Archetype** (weighted by form length and random draw):

| Archetype | Weight | Energy Curve Across Choruses (0..1) | Register Trajectory | Feel Character |
|---|---|---|---|---|
| **Slow Burn** | 30% | `0.25 → 0.50 → 0.78 → 0.95` | Low/mid → climbs each chorus → peak on final chorus | Classic Miles/Coltrane build to shout chorus |
| **Wave & Peak** | 25% | `0.30 → 0.70 → 0.45 → 0.92` | Mid → high on C2 → drops to deep low pocket on C3 → roars back on C4 | Dramatic breath before final climax |
| **Early Fire** | 15% | `0.55 → 0.85 → 0.65 → 0.40` | Comes out walking hot (optional shorter 4-bar two-feel!) → cools into intimate ending | Surprise inversion; great variety! |
| **Deep Pocket** | 15% | `0.25 → 0.40 → 0.55 → 0.60` | Anchored lower (`G1–C3`), spacious, heavy groove | Ray Brown cool blues / smoky club vibe |
| **Two-Stage Lift** | 15% | `0.25 → 0.45 → 0.85 → 0.88` | Calm first half, sustained high-energy ride on second half | Driving hard-bop intensity |

*(For 2-chorus forms like AABA and Rhythm Changes, the archetype maps cleanly across the **8 sections** `[A1, A2, B1, A3 | A1', A2', B2, A3']` so a 2-chorus standard ALSO tells a full 8-chapter story!)*

#### 3.2 Per-Bar `storyContext`
For every bar, `Story.barContext(song, section, line, bar)` computes:
```js
{
  energy,          // 0.0 (calm head) .. 1.0 (shout peak)
  targetRegister,  // MIDI ~36 (C2) .. 50 (D3): soft gravity center for NoteChooser & WalkScorer
  tension,         // 0.0 .. 1.0: spikes on bridges, bar 4->5 of blues, pre-cadence turnarounds, modulation bar
  role,            // 'head' | 'establish' | 'develop' | 'bridge' | 'blues_pivot' | 'turnaround' | 'climax' | 'modulate'
  allowTwoFeel     // true on chorus 1 head, AND rarely (10% chance) on a Wave&Peak drop-down section!
}
```

#### 3.3 Section & Form-Aware Storytelling
Use `storyContext.role` and form structure so sections actually *feel* distinct:
- **A1 vs. A2 vs. Bridge (`b`) vs. A3:**
  - **Bridge (`b`):** Shift register center (`+3` to `+5` semitones higher OR deliberately drop `-4` semitones low for contrast—chosen stochastically per chorus!), elevate `tension`, boost pedal eligibility on 2-bar dominants and the final `V7`, and slightly raise fill density in bars 5–8 of the bridge to launch into A3.
  - **Final A (`A3`) / Shout Chorus:** Peak energy (`+0.15`), higher dynamic presence, higher likelihood of octave-shifted recall (Phase 4) and cadence spice (Phase 5).
- **Blues 4+4+4 Structure:**
  - **Bar 4 (`Vm7 I7` → `IV7`):** Mark as `blues_pivot` (`tension = 0.85`). Reward strong chromatic walk-up into `IV7`, gentle dynamic swell, and higher chance of a beat-4 pickup/fill!
  - **Bar 6 → 7 (`#IVo7 → I7`):** 45% of the time (when not in two-feel), **target the 5th of `I7` on beat 1 of bar 7** (`I7/5` slash-bass!) so the bass executes the iconic chromatic climb `IV → #IV → 5` (`F → F# → G` in C)!
  - **Bars 9–12 (`IIm7 | V7 | I7 VI7 | IIm7 V7`):** Mark bars 11–12 as `turnaround` (`tension = 0.9`): prime zone for turnaround clichés, rhythmic kicks, or a dynamic swell into the next chorus!
- **Modulation Bar (`lastChorusInKey`, final bar):** Mark as `modulate` (`tension = 1.0`). Always give strong forward resolution energy into the new key, followed by the dramatic *release* into Chorus 1's low, warm two-feel head!

#### 3.4 Progressive Reharmonization (`Forms.js`)
Pass `chorusInKey` (and `energy`) into `Forms.build()` / `Forms.substitute()`:
- **Chorus 1 (`chorusInKey === 0`):** Scale substitution chance by `0.4×`—establish the tune's real harmony first so the listener has a home base!
- **Chorus 2:** `1.0×` (current rates: tritone subs, side-slips).
- **Chorus 3–4 (or high `energy > 0.7`):** `1.5×`, plus unlock **chorus-3+ reharms**:
  - Passing diminished (`IMaj7 | IIm7` → `[IMaj7, #Io7] | [IIm7]`)
  - Backdoor resolution (`IIm7 | V7 | IMaj7` → `IVm7 | bVII7 | IMaj7` occasionally on a non-final A!)
  - Lady Bird / Tadd Dameron turnaround (see Phase 5 Spice Rack).

---

### Phase 4: True Cohesion — Fuzzy/Varied Memory, Multi-Bar Gestures & Motivic Sequencing
**Primary pillars:** *Cohesion, Story, Delight*  
**Files:** `src/lib/Memory.js`, `src/lib/Bar.js`, `src/lib/NoteChooser.js`, `src/lib/WalkScorer.js`, `src/lib/Line.js`

#### 4.1 Upgrade `Memory.js` from Verbatim Cloning to 3-Tier Fuzzy Recall
Right now `Memory` causes 3–4 bar verbatim copy-pastes and locks octaves across choruses. Upgrade it so a tune sounds **cohesive yet constantly evolving**:

1. **Octave-Flexible `rememberedLanding()`:**
   - Instead of only returning the exact MIDI pitch from Chorus 1, inspect `storyContext.targetRegister`.
   - If the stored `midi` is far from `targetRegister` (`Math.abs(midi - targetRegister) > 6`) and `midi ± 12` is in range and closer to `targetRegister`, transpose the remembered landing by `±12`!
   - Result: Chorus 3 still lands on the tune's signature pitch class (cohesion!), *but in the higher climax octave* (story + excitement!).
2. **3-Tier Bar Recall (replaces single 45% verbatim replay):**
   - Never verbatim-replay more than **1 bar in a row** (`if (this.lastBar?.replayed) skip exact replay`), eliminating multi-bar copy-paste blocks!
   - When harmony + starting pitch class match memory:
     - **Tier A — Exact Recall (~18–22%):** Same 4 beats (keeps tune identity).
     - **Tier B — Varied Recall (~22–26%):** Lock **beat 1 & beat 2** (the recognizable opening motif!) from memory, then run `WalkScorer` for **beats 3–4** toward the *new* bar's target note/register! Same opening signature, fresh twist at the end!
     - **Tier C — Octave-Shifted Climax Recall (~8–12% when `energy > 0.72`):** Replay a memorable bar from Chorus 1 shifted **up an octave (`+12`)** if every note fits in `[E1, F3]`. Hearing Chorus 1's humble `G1 A1 B1 C2` return on Chorus 4 as a soaring `G2 A2 B2 C3` is pure musical goosebumps!
   - **Memory Entry Scoring:** Store the bar's `cell` or interval `shape` in `Memory` too, so even if a bar starts on a different note, `WalkScorer` can give a small `+0.3` "tune fingerprint" bonus to recurring cells from earlier in this tune.

#### 4.2 2-Bar Gesture Planner (Held Chords & ii–V Chains)
Before individual bars run `WalkScorer`, let `Line` inspect adjacent pairs `(bar[i], bar[i+1])` and optionally attach a **2-bar gesture hint** (~45% probability when eligible—so it stays varied, never formulaic!):
- **Held 2-Bar Chord** (e.g., `E7 | E7`, `FMaj7 | FMaj7`, `Im7 | Im7` in minor blues or modal):
  - *8-Beat Climb / Descent:* Pin the midpoint beat 1 (`bar[i+1]` beat 1) to the **5th or 6th/b7** in the arc direction so beats 1–8 form one continuous sweep (`R 2 3 5 | 6 b7 7 8` or `R 3 5 6 | b7 6 5 3`), instead of bouncing back to root on bar 2!
  - *Descending Line Cliché (on `Im7 | Im7` or `IMaj7 | IMaj7`):* Target `1` on bar 1 beat 1, `7` or `b7` on bar 1 beat 3 / bar 2 beat 1, walking down `1 → 7 → b7 → 6` (classic *In Walked Bud* / *My Funny Valentine* / minor blues bass magic!).
  - *Pedal + Launch:* Bar 1 plays a living pedal (Phase 5), Bar 2 launches into an energetic walk toward the next chord!
- **2-Bar `IIm7 | V7` Cadence:**
  - Occasionally link `IIm7` beat 1 (`R`) → `V7` beat 1 (`3rd` or `5th` instead of root!) to create a **continuous scalar/chromatic 8-beat line** straight through the ii–V into I (e.g., `D2 E2 F2 F#2 | G2 A2 B2 C#3 | D3` or `D2 C2 B1 Bb1 | A1 G1 F#1 F1 | E1`).

#### 4.3 Motivic Sequencer Across Harmonic Sequences
- **Detect harmonic sequences** in `Line` / `Bar`:
  - Two adjacent bars moving by the same root interval and chord quality (e.g., `E7 | E7 | A7 | A7 | D7 | D7 | G7 | G7` in Rhythm Changes B, or `Em7 A7 | Dm7 G7`, or side-slipped `Ebm7 Ab7 | Dm7 G7`, or Blues `I7 | IV7`).
- **Flip `sameShape` into a Motivic Sequence Bonus:**
  - With ~35–45% probability when entering a detected harmonic sequence (and capped at a run of 2–3 bars so it *always* breaks before getting mechanical!), set `bar.sequenceTargetShape = prevBar.shape` (or `prev2Bar.shape` for 2-bar units like `E7|E7 → A7|A7`!).
  - In `WalkScorer.score()`:
    - When `context.sequenceShape && shape === context.sequenceShape`, **replace** the `-1.5` `sameShape` penalty with a **`+1.4` `sequenceEcho` bonus**!
    - Also allow carrying a **rhythmic fill motif** (e.g., a skip on beat 2) across 2 sequential bars when `sequenceActive` is true, then deliberately clearing it on bar 3 or 4!
- **Result:** On Rhythm Changes' bridge or a chain of ii–Vs, the bassist will suddenly lock into a gorgeous 2- or 3-bar transposed motif, then break out of it on the turnaround—pure *cohesion* and *delight*!

---

### Phase 5: Excitement & Delight — Context-Aware Fills, Living Pedals & The "Spice Rack"
**Primary pillars:** *Excitement, Delight, Groove*  
**Files:** `src/lib/Fills.js`, `src/lib/Bar.js`, `src/lib/Beat.js`, new `src/lib/Delights.js`

#### 5.1 Energy- & Form-Aware Fills (`Fills.js`)
Upgrade `planFills(bar)` while keeping overall corpus fill rate right around ~26–32%:
1. **Couple `MOODS` to `storyContext.energy`:**
   - Instead of fixed `{ calm: 8%, busy: 72% }` everywhere, scale transition probabilities and fill chances smoothly with `energy` and `role`:
     - Low energy (`0.25`): more likely to stay `calm`, fewer multi-fill bars (`count` leans strongly to `1`).
     - High energy (`0.85`): easier entry into `busy`, higher chance of 2-fill bars and triplets.
     - `turnaround` / `blues_pivot` / `modulate` bars: boost **beat 4** fill weight (`2×`) so fills actually *launch* you across major form boundaries!
     - Split bars (`bar.chord2`): trim beat-1 fill weight (`0.6×`) so fast 2-chord bars stay crisp rather than muddy.
2. **Eliminate Clumsy Fill Combinations:**
   - Never place two identical `repeat` fills on consecutive beats (`3:repeat, 4:repeat`).
   - Never place an `anticipation` on beat `i` followed immediately by a `scoop` run repeating the same pitch on beat `i+1`.
   - Tighten `arpeggio` exit distance from `<= 7` to `<= 5` semitones (preferring `<= 3`) so a beat-3 triplet arpeggio never leaps up and crashes down a tritone onto beat 4!
3. **Add `diatonicRun` & `chromaticTurn` Fill Variants:**
   - In `run`, add a 4th shape: **scale step run** (two scale notes stepping cleanly into `next`, e.g. `C2 → [D2, E2] → F2`!)—currently `run` only does `chromatic`, `enclosure`, and `scoop`.

#### 5.2 Living Pedals (`Bar.js`)
Expand pedals from `0.6%` to a deeply satisfying **~3–6% of bars**, and make them *groove*:
- **Expanded Eligibility:**
  1. Static 2-bar dominant (existing Rhythm Changes B / ABA).
  2. **Dominant V-pedal across `IIm7 | V7`** (especially bars 7–8 of a bridge, or bars 9–10 of a blues in a high-energy chorus!): hold the V root under `IIm7` and `V7` (e.g., `G` under `Dm7 | G7`), building huge tension before resolving to `I`!
  3. **Tonic pedal on Bar 1–2 of a Blues or Modal form** (first 1–2 bars of a new walking chorus: deep low-register pedal establishing the pocket before breaking into a full walk!).
- **4 Pedal Templates** (chosen stochastically instead of always `[R, R, R, approach]`):
  1. **Classic Drive:** `[R, R, R, half-step approach]` with building crescendo + optional beat-4 skip/triplet fill!
  2. **Octave Bounce:** `[R, R+12 (or R-12), R, approach]` — bouncy, Ray Brown / Paul Chambers groove!
  3. **Root-Fifth Pulse:** `[R, 5th, R, approach]` — woody, swinging anchor.
  4. **Pedal-Point Counterline:** `[R, b7/6, R, approach]` — alternating pedal root with upper guide tones!
- Allow `planFills()` to add a tasteful ghost skip or beat-4 launch fill on pedal bars!

#### 5.3 The Rare-Event "Spice Rack" (`src/lib/Delights.js`)
Create a clean, tune-scoped `Delights` coordinator (passed along in `Story` / `SongWriter`, rolled back cleanly on `regenerateFrom`) with a **budget and cooldown**:
- **Budget:** At most **1–2 spice moments per chorus** (0–1 in calm choruses, 1–2 in climax choruses), with a minimum **4-bar cooldown** between any two spice events and a **never-repeat-last-kind** rule!
- **6 High-Delight Jazz Bassisms:**

| Spice Move | Eligible Context | How It Works | Why It Delights |
|---|---|---|---|
| **1. Tied Charleston Syncopation** | Approaching a section start, `blues_pivot` (bar 4→5), or `turnaround`, `energy >= 0.4` | Beat 4 plays `[b4, null, target]` with `tied: true`; **next bar's beat 1 becomes `[null]`** (held across the barline, beat 2 resumes walking!). Fits natively in `GRID = 3` and `Articulation.js`! | Pure electric groove; makes the listener's head snap! |
| **2. 2-Beat Swung Eighth-Note Walk-In** | Beats 3–4 of a `turnaround`, `bridge` end, or `modulate` bar, `energy >= 0.6` | Uses `GRID = 3` across 2 beats: Beat 3 `[n1, null, n2]`, Beat 4 `[n3, null, n4]` → Beat 1 `target`—a silky 5-note swung-eighth bebop run (scalar or chromatic into `target`, velocity-shaped)! | Instant double-time excitement without breaking tempo! |
| **3. Stop-Time / Breath Break** | Rare (~8% per tune): Bar 1–2 of a shout chorus OR Bar 11 of a blues turnaround | Hit beat 1 hard (`vel 0.94`, ring `1.4` beats, `mute: true`), rest beats 2–3 (`[null]`), then rip a beat-4 triplet pickup (`[null]` or crisp quarter + triplet run) straight back into the walk! | Shocking, joyous contrast after minutes of steady walking! |
| **4. 3-Against-4 Hemiola** | 2-bar dominant (`E7 | E7`) or turnaround at `energy >= 0.65` | A 3-beat repeating melodic/accent pattern across 2 bars (`[1-2-3 | 1-2-3 | 1-2]` — e.g., `R - 5 - b7 | R - 5 - b7 | 6 - #6 -> R2`), with beat accents shifted onto the 3-beat cycle (`0, 3, 6`)! | Classic Sam Jones / Ray Brown rhythmic tension & release! |
| **5. Surprise Turnaround Reharm** | Bars 11–12 of Blues or Bars 31–32 of AABA/Rhythm Changes on Chorus 2+ | Swap standard `I VI7 | IIm7 V7` for a **Lady Bird / Tadd Dameron turnaround** (`IMaj7 bIIIMaj7 | bVIMaj7 bIIMaj7`) or **Descending Chromatic Dominants** (`I7 bVII7 | VI7 bVI7` → `I` or `IIIm7 bIII7 | IIm7 bII7`)! | Instant jazz-ear grin; completely changes the gravity of the last 2 bars! |
| **6. High-Register Melodic Cry** | 4-bar climax phrase (`energy >= 0.8`, e.g., Bridge B2 or Blues chorus 4 line 1) | Temporarily shift `targetRegister` up to `C3–E3` (`MIDI 48–52`) with boosted `step` & lyrical chord-tone weights and smoother legato (`0.96`), then glide back down to `G1–C2` on the next line! | Singing cello-like upper-neck moment that makes the return to the low strings feel *huge*! |

*Score UI note:* In `Score.svelte`, a tied beat (`held` / `tied`) renders cleanly with `'–'` (just like two-feel held beats already do!), and a stop-time rest can render `'·'`—minimal, clean, zero layout disruption!

---

### Phase 6: Infinite Horizon — Expanded Forms, Smart Modulations & Evolving Bassist Personas
**Primary pillars:** *Story, Delight, Ever-Changingness*  
**Files:** `src/lib/Forms.js`, `src/lib/SongWriter.js`, `src/lib/Knobs.js`, `src/lib/musicUtils.js`

#### 6.1 Expand Form Repertoire (`Forms.js`)
Keep all 5 existing forms (`blues`, `minor blues`, `rhythm changes`, `AABA`, `ABA`) and add **3–4 distinct harmonic worlds** so a 30-minute listening session keeps revealing fresh musical landscapes:
1. **`bird blues` (12 bars, 4 choruses, weight 12):**
   `I7 | VIIm7b5 III7 | VIm7 II7 | Vm7 I7 | IV7 | IVm7 bVII7 | IIIm7 VI7 | bIIIm7 bVI7 | IIm7 | V7 | I7 VI7 | IIm7 V7`  
   *(With Phase 1's split-bar approaches + Phase 4's motivic sequencer, Bird Blues will sound jaw-dropping!)*
2. **`minor standard` (Autumn Leaves / Circle AABA, 32 bars, 2 choruses, weight 15):**
   `A: IIm7 | V7 | IMaj7 | IVMaj7 | VIIm7b5 | III7 | VIm7 | VIm7`  
   `B: VIIm7b5 | III7 | VIm7 | VIm7 | IIm7 | V7 | IMaj7 | VIIm7b5 III7`  
   *(Rich circle-of-fifths motion + relative minor lyricism—totally different emotional palette from major AABA!)*
3. **`modal` (So What / Impressions AABA, 32 bars, 2 choruses, weight 12):**
   `A: Im7` × 8 (with occasional `bIIm7` passing color on bar 8), `B: bIIm7` × 8, `A: Im7` × 8.  
   *(Showcases 2-bar gestures, pedals, descending line clichés, high-register climbs, and rhythmic pocket without rapid chord changes!)*
4. **Optional `blues w/ bridge` or `ABAC standard` (16/32 bars, weight 10):** Adds fresh asymmetrical phrasing beyond AABA!

#### 6.2 Evolving Bassist Personas (Upgrading `Knobs.stepDrift()`)
Currently `Knobs.stepDrift()` nudges 1 of 5 multipliers by `+5%` up to `+25%` every chorus—barely audible and directionless.
Upgrade long-horizon drift so over a 10–60 minute listen, the player subtly drifts between **4 Bassist Personas** (as gentle offsets layered *on top* of the user's chosen `style`, keeping `setKnobs()` and `Knobs.spec.js` compatible or clearly updated):
- **Deep Pocket (Ray Brown):** slightly lower register bias (`-2` semitones), stronger backbeat dynamics, deeper swing layback (`+2 ms`), more triadic cells & pedals, moderate fills.
- **Singing Bebop (Paul Chambers):** slightly higher register bias (`+2` semitones), more chromaticism & enclosures, more triplet runs/arpeggios, lyrical upper-register phrases.
- **Bouncy Swing (Sam Jones):** crisp skip-pops, more anticipations & tied syncopations, slightly on top of the beat (`-2 ms`), energetic split-bar bounce.
- **Spacious Modern (Ron Carter):** more pedals, wider dynamic range, slightly higher adventure temperature, cleaner space & occasional half-time/two-feel contrast.

Every **new tune** (key change), smoothly interpolate toward a randomly chosen target persona (never snapping abruptly!), and display the current subtle vibe in `driftSummary()` for `?dials=1` users!

#### 6.3 Varied Modulations (Preserving `SongWriter(songIdx)` Contract)
- Today `SongWriter.planNext()` always steps `(this.keyIdx + 1) % KEYS.length` (always up a 5th: `C → G → D → A...`).
- Keep `new SongWriter(songIdx)` deterministic for unit tests, while allowing `planNext()` (when not pinned, or via a tune-transition weight) to occasionally modulate by **up a 4th** (classic jazz key change!), **up a half step** (electrifying shout-chorus modulation!), or **minor 3rd**, instead of *always* going up a 5th—still tracking recently played keys so all 12 keys get visited before repeating! *(Note: update `SongWriter.spec.js` only if changing default `planNext()` key order, OR keep `C → G` deterministic when `prev.keys` order is tested and add a dedicated modulation option.)*

---

## 5. Protecting Randomness & Ever-Changingness (Anti-Cliché Guardrails)

The builder agent should enforce these **5 invariants** during implementation and tuning:

1. **No Mandatory Scripts:** Every structural device (two-feel walk-in, `#IVo7 → I7/5` climb, 2-bar gesture, motivic sequence, pedal, spice move) MUST be probabilistic (typically 10–55%), never 100%. Even Chorus 4 of a blues should *sometimes* stay cool and deep instead of shouting!
2. **Preserve Softmax Diversity:** `WalkScorer`'s `distinctShapes` (currently ~1,279 across 300 choruses) should stay **> 1,000**, and `topShapeShare` MUST stay **< 6%**. Never crank any single cell/figure/arc bonus so high that it collapses the softmax into a greedy argmax.
3. **Cooldowns & Anti-Loop Caps:**
   - Never verbatim-replay two bars in a row (`Memory`).
   - Never sequence a shape for more than 3 bars in a row (`Motivic Sequencer`).
   - Never fire two `Delights` spice moves within 4 bars of each other, or the same spice kind twice in a row.
4. **Never Let Macro Overpower Harmony:** `Story` register gravity and `Line` arc bias must remain gentle (`±0.25..0.4` score weight, vs. `+1.7` for half-step approach and `+2.5` for split root), so the bassline *always* honors the chords first.
5. **Seed Reproducibility:** Every new random draw (Narrative Archetype, 2-bar gesture, Spice Rack, Persona drift, AR(1) microtiming in `render.js`) MUST use `utils.random()`.

---

## 6. Verification, Metrics & Listening Plan

### 6.1 Keep Existing FiloBass Guardrails Healthy (`scripts/metrics.js` & `spec/lib/musicality.spec.js`)
Run `npm test` and `npm run analyze` after every phase. All core hard-bop metrics must stay green:
- `invalidNotes === 0`, `outOfRange === 0%`, `awkwardSpelling === 0%`
- `beat1ChordToneOnChange === 100%`, `beat1RootOnChange` in `68–88%` *(note: `#IVo7 → I7/5` and 2-bar ii–V voice-leading will bring root-on-change slightly down from 79% toward ~74%, still right in the FiloBass 70–90% sweet spot!)*
- `outsideBeats23 < 12%`, `outsideUnresolved < 2%` (target `0%`)
- `approachHalfStep` `48–65%`, `approachLeap < 2%`, `leapsOverFifth < 3%` (will *drop* cleanly once the beat-4 octave bug is fixed!)
- `contourReversal` `28–42%`, `oneDirectionBars < 42%`, `topShapeShare < 6%`
- `fillBars` `22–34%`, `fillAfterFill > fillBars + 0.1`, `quietWindows > 0.12`
- **Expected metric shift to update deliberately in Phase 4:** `recallSameBar` (verbatim note-for-note bar match) will intentionally drop from ~36% to ~18–25% as verbatim cloning is replaced by **varied recall**—add a companion `recallVariedBar` (same beat 1–2 opening or same cell on returning harmony) and verify `recallSameBar + recallVariedBar` sits cleanly in `35–55%`!

### 6.2 New Quantitative Metrics to Add to `scripts/metrics.js`
Add a `nextGen(songWriters)` report block to `npm run analyze` measuring all 5 target pillars:

| Pillar | New Metric | Target |
|---|---|---|
| **Cohesion** | `barlineBounceBack` (`b2 === prevBeat4` after step into `b1`) | `< 4%` (down from current baseline) |
| **Cohesion** | `beat4OctaveJumps` (`|b4 - b3| === 12`) | `< 0.5%` |
| **Cohesion** | `splitBeat2Approach` (split bars where `|b3 - b2| <= 2` or `5/7`) | `> 75%` |
| **Cohesion** | `arcAlignment` (bars whose internal contour matches `bar.direction`) | `> 60%` (currently near ~50% random!) |
| **Cohesion** | `sequenceEchoRate` (shape match across sequential harmony vs. non-sequential) | `> 2×` non-sequential rate |
| **Cohesion** | `recallVariedOrExact` (verbatim + beat-1-2 varied + octave-shifted recall) | `35–55%` (with verbatim `<= 25%` and max 1 consecutive verbatim bar!) |
| **Story** | `chorusRegisterDelta` (mean register spread between lowest & highest chorus of a 4-chorus tune) | `>= 3.5` semitones |
| **Story** | `chorusDynamicRange` (p95 − p5 velocity across a tune) | `>= 0.18` (currently ~`0.12`, purely backbeat) |
| **Story** | `bridgeContrast` (abs register or fill-rate delta between `b` and `a` sections) | Measurable non-zero separation |
| **Story / Groove** | `pedalBars` | `3–6%` (up from `0.6%`) |
| **Groove** | `tiedSyncopations` | `1–3%` of bars |
| **Groove** | `twoFeelWalkIns` (% of two-feel→walking transitions with a bar-8 walk-in) | `50–80%` |
| **Excitement / Delight** | `spiceRate` & `spiceDiversity` (unique spice kinds used across 30 choruses, zero consecutive repeats) | `1–2` per chorus, all 6 kinds active, `0` back-to-back repeats |

### 6.3 Audition / Listening Loop (After Every Phase)
Before closing each phase, render and listen across multiple forms, tempos, and styles:
```sh
npm run analyze -- --print 4 --songs 300 --seed 1
npm run render -- --songs 4 --seed 1 --tempo 134 --out /tmp/phase_med.wav
npm run render -- --songs 4 --seed 2 --tempo 96 --style relaxed --out /tmp/phase_slow_blues.wav
npm run render -- --songs 4 --seed 3 --tempo 210 --style cooking --out /tmp/phase_fast_bop.wav
```
Listen specifically for:
- **Phase 1:** Do beat-4 leaps vanish? Do Rhythm Changes turnarounds glide effortlessly? Do `Em7` in C and minor blues `V7` sound harmonically locked-in?
- **Phase 2:** Does your head nod immediately? Do slow blues skips feel lazily deep and fast bop skips crisp? Do phrases breathe dynamically? Does bar 8 of a two-feel head *launch* into walking?
- **Phase 3:** By chorus 3–4 of a blues, do you feel genuine momentum and climax—and a sigh of relief when it modulates into a warm two-feel head?
- **Phase 4:** Does Chorus 2 feel like *the same tune* without sounding copy-pasted? Do Rhythm Changes bridges and ii–V chains occasionally lock into thrilling transposed motifs?
- **Phase 5:** Every 8–16 bars, did something make you smile—a Charleston push across the barline, a crisp pedal bounce, a 2-beat swung eighth-note walk-in, a surprise Lady Bird turnaround, or a brief stop-time break?
- **Phase 6:** After 10 minutes of continuous background play, does it still feel alive, varied, and surprising?

---

## 7. Quick-Reference File Roadmap for the Builder

| Phase | Files Modified / Created | Dependencies |
|---|---|---|
| **1. Foundation** | `src/lib/WalkScorer.js`, `src/lib/NoteChooser.js`, `src/lib/Bar.js`, `src/lib/Line.js`, `src/lib/SongWriter.js` (carry `prevBeat4`) | None — start here! |
| **2. Groove** | `src/lib/Beat.js`, `src/lib/Articulation.js`, `src/lib/Bar.js` (two-feel), `src/audio/noteEvent.js` | Independent of Phase 1 (can even run right after Phase 1) |
| **3. Story** | **New** `src/lib/Story.js`, `src/lib/SongWriter.js`, `src/lib/Section.js`, `src/lib/Line.js`, `src/lib/Bar.js`, `src/lib/Forms.js` | Uses Phase 1 `targetRegister` & Phase 2 dynamics |
| **4. Cohesion** | `src/lib/Memory.js`, `src/lib/Line.js`, `src/lib/Bar.js`, `src/lib/WalkScorer.js`, `src/lib/NoteChooser.js` | Uses Phase 3 `storyContext` |
| **5. Excitement & Delight** | **New** `src/lib/Delights.js`, `src/lib/Fills.js`, `src/lib/Bar.js`, `src/lib/Beat.js`, `src/lib/Forms.js`, `src/components/Score.svelte` (optional rest glyph) | Uses Phase 2 tied/timing hooks & Phase 3 `storyContext` |
| **6. Infinite Horizon** | `src/lib/Forms.js`, `src/lib/Knobs.js`, `src/lib/SongWriter.js`, `scripts/metrics.js`, `spec/lib/musicality.spec.js` | Builds on Phases 1–5 |

---

## 8. Code review addendum

These corrections take precedence where they conflict with the phase instructions above. The baseline is commit `870d218`. All 147 Jest tests passed and the analyzer ran for 300 choruses each at seeds 1, 2, and 3 with the default style.

### Phase 1 — Scoring and harmonic context

- **Separate the octave fix from the hard cap.** The `+0.9` chord-tone octave loophole is real. The same guard also rewards 8–11 semitone leaps, and rewards chord-tone leaps across a split even when the notes belong to different chords. Limit the arpeggio reward to intervals and harmony that constitute an arpeggio. Try the score change before deciding on a hard beat-4 cap. Exercise edge-of-range arrivals and split bars to catch an empty candidate pool. The legacy `NoteChooser.chooseBeats()` fallback uses chord-one tones for beat 3, does its own octave placement, and bypasses scorer constraints. Any intentional octave exception must use the harmony on beats 3–4, which is `byBeat[2]`/`byBeat[3]` in a split bar. The two proposed `A1 → Gb1/F#1 → G1` spellings describe the same three-semitone entry and half-step reversal. A three-semitone enclosure exception would preserve that example.
- **Apply context before generating candidates.** `WalkScorer` builds `byBeat` in its constructor and calls `candidates()` before `score()`. On a split, chord one looks ahead to chord two and chord two looks ahead to the next bar. Use local function and the actual destination, with the form key as a default. A dominant going down a fifth has a destination root **five semitones up modulo 12**, as in `Forms.substitute()`. The existing `down === 7` in `Bar.resolution()` expresses the same relation. `A7 → Dm7` takes F natural as ♭13. When ♭9/♭13 should resolve by step, carry that rule separately from the inside-note set. Adding a pitch to `inside` alone removes the existing candidate resolution check. `NoteChooser` also has a separate randomized scale for a held-chord landing, so use the functional context there if those landings should change.
- **Choose a consistent interpretation of cell degrees.** `degrees()` currently maps `3`, `6`, and `7` relative to the quality or mode, and `b3` lowers the *actual* third. New tokens such as `b7`, `b6`, `b2`, and `#4` are undefined today. Unknown tokens can survive as `undefined` or `NaN`, and the distinct-pitch filter removes intentional repeats such as the existing `1-3-2-1`. Specify absolute altered degrees versus chord-relative degrees, then check that the cells can actually match valid candidates. When two cells share their opening, `matchCell()` currently exits at the first three-note match and can miss a later full match.
- **Respect who owns the landing.** The outgoing bar picks the next beat 1. For register and gesture targets, give that picker the *destination* bar's context. Normalize the usable direction after the boundary rules and `placeInDirection()` have run. Keep the planned arc available separately if it will be scored or measured. Writing an effective direction to one bar updates its score color, while each later bar keeps the direction assigned by `Line.planArc()`. Memory's 60% applies only to an eligible lookup, and the stored figure can come from any earlier walking bar on that harmony.
- **Define the incoming note explicitly.** Add the previous beat-4 **main** MIDI to `lastBarSummary()` if scoring the quarter-note skeleton, and guard missing values at startup. For audible continuity metrics, use the previous *sounding onset*, which may be a fill, a two-feel pickup, or a sustained note from beat 3. A tied anticipation can make that onset the arrival itself. `Bar.resolution().resolve` describes the **outgoing** cadence and returns zero on unchanged harmony. A beat-1 arrival accent needs its own incoming section or cadence flag.

### Phase 2 — Timing, articulation, and the score

- **Use the same time calculation live and offline.** `GRID = 3` supports a quarter, a swung pair, and a true triplet. The browser's beat is `Tone.Time(SLOT)` at half the displayed BPM. Tag swung offbeats explicitly, including held-beat pickups and each offbeat of a swung walk-in. Compute the effective gap from both onsets' offsets, or reserve for their worst-case difference. The cap in `toNote()` currently budgets only for random jitter and a fixed margin, so it cannot protect a tightened offbeat from the previous note or an advanced downbeat from a late skip. Schedule score highlights from the same timestamp sent to the worklet. `Player.svelte` currently highlights at raw grid time and `BassRig.play()` applies the delay separately.
- **Draw timing variation once per event or beat.** `BassRig.play()` currently uses `toNote()`'s `Math.random` default, while `render.js` injects a seeded RNG. An AR(1) roll stored with the beat or event lets both paths use the same ordered drift. Keep the mapping to seconds pure and preserve the played prefix's rolls on rearticulation or regeneration. Preserve existing volume scaling through `toNote()`, where ghosts are recognized by duration tags. A softer ordinary lead currently gets dynamics scaling without ghost scaling.
- **Plan accents before emitting their events.** `Bar.gather()` emits a bar's events immediately after picking its notes, so the highest pitch of an entire phrase is still unknown. Use the planned peak for a single-pass accent, or use a later phrase pass if the accent must follow the actual pitches. Carry a beat-4 skip's target accent into the next bar, including through the chorus summary when it crosses a seam.
- **Represent held notes and rests in the event stream and display.** `[null]` uses the right playback slot, but `Beat.events()` and `Beat.display()` need the same explicit hold, rest, and pickup information so displayed notes and `beatNumbers` still agree. Keep a valid structural beat-1 pitch for inherited landings and harmony checks when the onset is tied across the barline. A two-feel walk-in must alter the held slots and event generation together. Two-feel already has optional late pickups on beats 2 and 4, and its last bar can end at a section boundary or at the end of the first eight bars in the same section.
- **Look across chorus boundaries before enabling cross-chorus ties.** A slot-2 anticipation to the following bar's beat 2 spans `1 + 1/3` beats on the nominal grid. `articulate()` currently truncates its final gap at the end of its input. Its optional `next` argument supplies a pitch for release logic, and neither live nor offline callers pass it. Supply the next sounding onset's position as well as its pitch or initially restrict ties to one chorus. Give a tie priority over clipping and explicitly ensure it rings through the suppressed downbeat after timing offsets and length caps. A stop-time hit needs an explicit length and release so the generic long-gap lift rule cannot replace its intended articulation.

### Phases 3–5 — Planning order, live edits, and rhythmic devices

- **Set harmony and eligibility before the gather pass.** `SongWriter.generate()` builds the form, applies its final modulation ii–V, and creates the bar objects. `gather()` then chooses pitches in order. Plan multi-bar gestures from those bar objects after they are linked and before an outgoing bar chooses the first affected landing. Reserve the modulation bar and cadence before applying turnaround reharmonization, and use the same planned opening chord for the incoming chorus's chart and the outgoing target if new substitutions can change bar 1. `Forms.build(..., false)` is the current lookahead contract. Keep the boolean call working if adding options. `Forms.substitute()` runs per section after Roman conversion and `ABA` currently bypasses it.
- **Treat queued choruses as part of regeneration.** The player generates a successor when the current chorus starts. Same-tune choruses share `Memory`. `regenerateFrom()` removes only its own suffix, so the initial rewrite can see a still-queued future chorus's old figures before `continueFrom()` removes them. Invalidate affected figures and per-bar state for the full queued suffix before rewriting in order, or make lookups use only entries from earlier chronological positions. Keep the played prefix, its beat numbers, and any landing or tie already committed by it. Test a cut inside a phrase and one at a chorus boundary. When a two-bar effect reaches across the cut, carry its committed consequences forward. `lastBarSummary()` currently lacks replay, tie, and cooldown state. Key resets and chorus budgets must still honor the stated cross-boundary cooldown and last-kind rules if those rules are global.
- **Validate recalled figures and compete for the landing once.** Exact recall currently bypasses `NoteChooser.chooseBeats()` and replaces the outgoing target with the stored fifth MIDI value. For a recalled or octave-shifted figure, validate the incoming MIDI, playable range, current harmony, and outgoing target against the current plan. Fall back to varied recall or the regular walk when they disagree. For varied recall, translate the beat-2 hint by the same octave as the incoming pitch, validate it in candidate generation, and retry without it if it leaves no candidates. Memory's key is both chords of this bar plus the **first** chord of the next bar. Actual figure matches can also arise from fresh scoring, so a cap on the explicit exact-recall event and a count of all exact matches are different checks.
- **Validate examples against the intended harmony.** The written ascending ii–V example starts on the root over G7 and lands on D, outside the C tonic triad. Use the actual V chord's third or fifth and a chord tone of the actual resolution when validating that gesture. Rhythm Changes' bridge has a V7 held for two bars and then a return to A. Eligibility for a ii–V pedal or any other harmonic device should follow the built chords, especially after substitutions. A V root over the preceding ii on beat 1 is generally outside the ii chord tones. If keeping the full pedal, record that deliberate exception separately in the strong-beat metric. To keep the existing strict landing invariant, begin the ii bar on a chord tone and enter the pedal later.
- **Choose one owner for each rhythmic override.** `chooseTwoFeel()` and successful `choosePedal()` return before the regular shape, mood, and fill pass. Give pedal fills and spice moves a deliberate path through event generation. Reserve affected slots before generic fills and inspect adjoining bars when enforcing adjacent-fill rules. `planFills()` chooses slots out of beat order, and `scoop` is currently an internal `run` shape with no subtype available to the caller. Apply the same constraints to fallbacks, and handle a slot with no valid fill. Count desirable fill clustering separately from consecutive identical fills.

### Phase 6 — Forms and long-horizon drift

- `utils.chooseWithProbabilities()` draws an integer from 1 to 100. Existing form weights already sum to 100, so appending positive weights makes the new forms unreachable under the current chooser. Normalize the weights or sample by their total. With `A × 8, B × 8, A × 8` the proposed modal description gives 24 bars. A 32-bar AABA needs two eight-bar A sections before B and another after it. `Section.lineCount` rounds up while `Line.generate()` always emits four bars, so any expanded form with a partial phrase also needs generation bounded by the actual section length.
- `stepDrift()` rises to 25% and then walks back down. Its current caller is the browser, and `generateSongs()` used by analyze and render omits it. Persona tuning needs a deterministic path shared across those consumers, with reset or per-session state for seeded runs and enough time for the interpolation to be heard. The drift summary is displayed in the **Sound** panel today. Preserve the default C → G continuation covered by `SongWriter.spec.js` unless deliberately changing that contract. A varied traversal needs a recently visited set and a fallback candidate when the three suggested intervals all point to used keys.

### Verification corrections

- **Fix the audition path before using the four-chorus WAVs.** The existing `render.js` queues every note before processing. The current engine and checked-in WASM cap the pending queue at 256 notes, and the three commands in §6.3 generate **535, 334, and 533** onsets respectively. The success message counts submissions, including dropped notes. A local WASM probe confirmed that the 257th pending note was dropped and the same note sounded when queued after processing a block. Coordinate the fix to `scripts/render.js` with its current owner. Queue and render bounded chunks on one continuous clock and verify that the final chorus contains its expected onsets. The default hard-bop example also covers two different two-chorus forms. Use a pinned form and a complete tune when checking chorus 3–4 or a specific bridge.
- **Fix the analyzer's RNG restoration if extending the report.** `rhythm()` saves `utils.random`, which is a forwarding wrapper, and then installs it as its own backing generator with `setRandom(previous)`. A subsequent `utils.random()` call after `analyze()` was reproduced throwing `RangeError`. Pass a local seeded RNG to the articulation metrics or restore the actual backing source. Keep analysis and rendering from consuming the generator's draws as a side effect.
- **Separate current baselines, regression checks, and new tuning goals.** At 300 choruses per seed, the existing analyzer reported 1,227–1,357 distinct shapes, 24.5–27.6% fill bars, 35.3–36.7% exact bar matches, and 0.38–0.62% pedals, all in Rhythm Changes or ABA. A cross-chorus quarter-note probe found beat-4 octaves in 4.79–5.44% of walking bars and bounce-backs on 9.85–10.17% of stepwise walking-to-walking entries, or 7.53–7.76% of all walking-to-walking entries. The proposed split-approach measure already reads **83.3–83.6%** with interval magnitudes 1, 2, 5, or 7, so the proposed >75% is a floor. Report stepwise and fourth/fifth approaches separately to detect improvement. For story dynamics, use primary-onset velocities or compare per-chorus primary-onset summaries. The full event stream already has a p95−p5 spread near 0.28 because it includes pickups and fills.
- **Use explicit denominators.** Current `approachLeap` is structurally zero on normal scorer output because `APPROACHES` caps the final interval at seven semitones. It excludes chorus seams and is distinct from the beat-4 octave rate. Keep the analyzer's independent reference scale and add a separate functional-color resolution check. `outsideUnresolved` is currently a fraction of *all* beats 2–3. Its report label implies a fraction of outside beats. `recallSameBar` measures any four-note match on previously heard harmony and files the full next bar's chord list, while `Memory` files just its first chord. Keep the baseline comparable when changing that definition, define mutually exclusive exact/varied/shifted buckets, and deliberately update the existing `recallSameBar > 0.25` assertion in Phase 4 to match the new recall target.
- **Measure the performance as well as the walking skeleton.** Check pitch validity, range, and strong-beat harmony on sounded events. The current rhythm metrics assume plain walking beats have a sounding event and will throw on a bare `[null]`. Count ties, rests, pedals, and walk-ins explicitly. Measure spice rates and coverage by eligible bars and complete tunes across seeds. With a cap of two per chorus, a 32-bar chorus can average at most one capped event per 16 bars, and calm choruses can have zero.
