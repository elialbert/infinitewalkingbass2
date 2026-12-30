<script>
  import * as Tone from 'tone'
  import SongWriter from './../lib/SongWriter.js'
  import { articulate } from './../lib/Articulation.js'
  import { setKnobs, personaSummary, applyStyle, styleValues, DEFAULT_STYLE, KNOB_KEYS, STYLES } from './../lib/Knobs.js'
  import { BassRig, DEFAULT_SETTINGS as SOUND_DEFAULTS } from './../audio/BassRig.js'
  import { PRESETS } from './../audio/settings.js'
  import Score from './Score.svelte'
  import Dials from './Dials.svelte'
  import Lines from './Lines.svelte'
  window.Tone = Tone

  // Each Sequence slot is one walking beat, so Transport swing would push
  // beats 2 and 4 late. Swung skip notes and triplets are written into the
  // beat subdivisions instead.
  Tone.getTransport().swing = 0

  const rig = new BassRig()

  // Each walking beat is one Sequence slot. Slots are '8n' long, so the
  // quarter-note tempo shown in the UI is twice the Transport bpm.
  const SLOT = '8n'
  // every beat is split into three triplet eighths on the schedule, whether
  // or not it uses them, so a bar can be rewritten after it is scheduled
  const GRID = 3

  // the sound and feel dials, plus the line's style and its dials
  const LINE_KEYS = ['style', ...KNOB_KEYS]
  const DEFAULT_SETTINGS = { ...SOUND_DEFAULTS, style: DEFAULT_STYLE, ...styleValues(DEFAULT_STYLE) }
  // the engine is sent the sound, not the line
  const soundOnly = (s) => Object.fromEntries(Object.entries(s).filter(([k]) => !KNOB_KEYS.includes(k)))
  const transport = Tone.getTransport()
  const draw = Tone.getDraw()

  // only dials moved off their defaults are saved, so a retuned default
  // still reaches anyone who never touched that dial
  const STORAGE_KEY = 'iwb-dials-changed'
  function loadSettings() {
    let saved = {}
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}
    } catch (e) {}
    // dials that have since been retired are dropped
    const known = Object.entries(saved).filter(([k, v]) => k in DEFAULT_SETTINGS && typeof v === typeof DEFAULT_SETTINGS[k])
    const loaded = { ...DEFAULT_SETTINGS, ...Object.fromEntries(known) }
    // a voice saved before the modelled bass replaced the synth
    if (!PRESETS[loaded.preset]) { loaded.preset = DEFAULT_SETTINGS.preset }
    if (!STYLES[loaded.style]) { loaded.style = DEFAULT_STYLE }
    // a style saved before the line dials came back: set them from it
    if (!KNOB_KEYS.some(k => k in saved)) { return applyStyle(loaded, loaded.style) }
    return loaded
  }
  function saveSettings(s) {
    const changed = Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== DEFAULT_SETTINGS[k]))
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(changed)) } catch (e) {}
  }

  let settings = loadSettings()
  let dialsOpen = false
  let linesOpen = false
  // before the first chorus is written, so it hears the saved dials
  setKnobs(settings)

  $: transport.bpm.value = settings.tempo / 2
  $: {
    rig.apply(soundOnly(settings))
    saveSettings(settings)
  }
  // only the feel dials change note lengths; moving any other dial keeps
  // the lengths already drawn
  const FEEL_KEYS = ['legato', 'shortChance', 'popChance', 'tripletLegato']
  $: feelKey = FEEL_KEYS.map(k => settings[k]).join()
  $: rearticulate(feelKey)

  // a moved line dial (or a new style, which moves them all) rewrites the
  // line from the next bar on, after a moment
  $: knobKey = KNOB_KEYS.map(k => settings[k]).join()
  let knobTimer
  let lastKnobKey
  $: if (knobKey !== lastKnobKey) {
    const first = lastKnobKey === undefined
    lastKnobKey = knobKey
    setKnobs(settings)
    clearTimeout(knobTimer)
    if (!first) { knobTimer = setTimeout(regenerateLive, 200) }
  }

  let playing = false
  let started = false
  // why there is no sound, if the engine could not be started
  let loadError = ''

  // which bassist the player is leaning toward, for the dials panel
  let drift = ''

  // the chorus on screen, and the score beat sounding now
  let sw = writeChorus(null)
  let currentBeatNumber = -1
  // each chorus leans a little further toward its tune's bassist (the
  // chorus carries that with it: see SongWriter's persona)
  function writeChorus(prev) {
    const song = new SongWriter(0, prev)
    drift = personaSummary(song.persona)
    song.generate()
    song.notes = song.gather()
    return song
  }

  // choruses scheduled but not yet finished; their note lengths are worked
  // out again whenever a feel dial moves, so changes are heard right away,
  // and their unplayed bars are rewritten when a generator dial moves
  const live = new Set()
  function rearticulate() {
    live.forEach(song => { song.articulated = articulate(song.beats, settings) })
  }

  function prepare(song) {
    song.beats = song.flatten(song.notes)
    song.articulated = articulate(song.beats, settings)
  }

  // Rewrite what hasn't played yet: the sounding chorus from the bar after
  // next (the next beat may already be on its way to the speakers), then
  // every chorus queued after it, each continuing from the one before.
  // Before Play, the chorus on screen is simply written again.
  function regenerateLive() {
    if (!started) {
      sw = writeChorus(null)
      return
    }
    const slotTicks = Tone.Time(SLOT).toTicks()
    const now = transport.ticks
    const songs = [...live].filter(song => song.endTick > now).sort((a, b) => a.startTick - b.startTick)
    songs.forEach((song, k) => {
      if (k > 0) {
        song.continueFrom(songs[k - 1])
      } else {
        const nextBeat = Math.floor((now - song.startTick) / slotTicks) + 1
        song.regenerateFrom(nextBeat < 0 ? 0 : Math.floor(nextBeat / 4) + 1)
      }
      prepare(song)
    })
    sw = sw
  }

  // Schedule `song` to start at transport tick `start`. When it begins, the
  // next chorus is written and scheduled for the tick right after this one's
  // last slot, so the beat never stops between choruses.
  function scheduleChorus(song, start) {
    prepare(song)
    live.add(song)
    // the sequence carries positions on the triplet grid; the event is
    // looked up as it plays, so rewritten bars are heard
    const slots = song.beats.map((_, b) => Array.from({ length: GRID }, (_, i) => ({ b, i })))
    const end = start + slots.length * Tone.Time(SLOT).toTicks()
    song.startTick = start
    song.endTick = end
    const sequence = new Tone.Sequence((time, { b, i }) => {
      const events = song.articulated[b]
      const event = events.length === GRID ? events[i] : (i === 0 ? events[0] : null)
      if (!event) { return }
      const sounds = rig.play(event, time, Tone.Time(SLOT).toSeconds())
      // update the score when the note sounds (where its own timing puts
      // it), not when it is scheduled
      draw.schedule(() => {
        sw = song
        currentBeatNumber = event.beat
      }, sounds)
    }, slots, SLOT)
    sequence.loop = false
    sequence.start(`${start}i`)
    transport.scheduleOnce(() => scheduleChorus(writeChorus(song), end), `${start}i`)
    transport.scheduleOnce(() => {
      sequence.dispose()
      live.delete(song)
    }, `${end + Tone.Time(SLOT).toTicks()}i`)
  }

  async function togglePlay() {
    if (playing) {
      playing = false
      transport.pause()
      rig.stop()
      tellPhone()
      return
    }
    // before anything is awaited: a phone lets sound start only from a touch
    rig.wake()
    await Tone.start()
    try {
      await rig.load()
    } catch (e) {
      loadError = e.message || String(e)
      return
    }
    loadError = ''
    if (!started) {
      started = true
      scheduleChorus(sw, 0)
    }
    playing = true
    transport.start()
    tellPhone()
  }

  // The lock screen's player: what is playing, and its play and pause keys.
  function tellPhone() {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) { return }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Infinite Walking Bass', artist: 'walking, forever' })
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
      navigator.mediaSession.setActionHandler('play', () => { if (!playing) { togglePlay() } })
      navigator.mediaSession.setActionHandler('pause', () => { if (playing) { togglePlay() } })
    } catch (e) {}
  }

  // A phone may suspend the sound while the page is hidden and not give it
  // back by itself: ask again when the page is looked at.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && playing) {
      rig.wake()
      Tone.start()
    }
  })
</script>

<div class="controls">
  <button type="button" class="play-btn" on:click={togglePlay}>{playing ? 'Pause' : 'Play'}</button>
  <button type="button" class="play-btn"
    aria-expanded={dialsOpen} on:click={() => dialsOpen = !dialsOpen}>
    Sound {dialsOpen ? '▴' : '▾'}
  </button>
  <button type="button" class="play-btn"
    aria-expanded={linesOpen} on:click={() => linesOpen = !linesOpen}>
    Lines {linesOpen ? '▴' : '▾'}
  </button>
</div>
{#if loadError}
  <p class="load-error" role="alert">The bass could not start: {loadError}</p>
{/if}
{#if dialsOpen}
  <Dials bind:settings {rig} defaults={DEFAULT_SETTINGS} lineKeys={LINE_KEYS}></Dials>
{/if}
{#if linesOpen}
  <Lines bind:settings {drift}></Lines>
{/if}
{#if sw}
  <Score songWriter={sw} {currentBeatNumber}></Score>
{/if}

<style>
  .controls {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: stretch;
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .play-btn {
    border: 1px solid #555;
    border-radius: 4px;
    background: none;
    color: #333;
    padding: 0.4rem 1.2rem;
    font-size: 0.9em;
    cursor: pointer;
    margin: 0;
  }
  .play-btn:hover {
    background: rgba(0, 0, 0, 0.05);
  }
  .play-btn:active {
    background: rgba(0, 0, 0, 0.1);
  }
  .load-error {
    color: #a33;
    font-size: 0.9em;
  }
</style>
