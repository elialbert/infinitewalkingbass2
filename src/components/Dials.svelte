<script>
  import { onMount } from 'svelte'
  import { STYLES } from './../lib/Knobs.js'
  import { PRESETS, VOICE_KEYS, applyPreset } from './../audio/settings.js'

  export let settings
  export let rig
  export let defaults
  // the bassist the player is leaning toward as the tunes go by
  export let drift = ''

  const pct = v => `${Math.round(v)}%`
  const share = v => pct(v * 100)
  const ms = v => `${v > 0 ? '+' : ''}${v} ms`
  const msec = v => `${v} ms`
  const db = v => `${v > 0 ? '+' : ''}${v} dB`
  const x = v => `×${Number(v).toFixed(2)}`
  const secs = v => `${Number(v).toFixed(2)} s`
  const hz = v => v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${v} Hz`
  const cents = v => `${v} ¢`

  const groups = [
    {
      name: 'Time',
      dials: [
        { key: 'tempo', label: 'Tempo', min: 80, max: 320, step: 2, fmt: v => `${v} bpm` },
        { key: 'laidBack', label: 'Laid back', min: -20, max: 40, step: 1, fmt: ms,
          hint: 'behind (+) or on top of (−) the beat' },
        { key: 'humanize', label: 'Humanize', min: 0, max: 25, step: 1, fmt: v => `±${v} ms` }
      ]
    },
    {
      name: 'Feel',
      dials: [
        { key: 'legato', label: 'Legato', min: 0.4, max: 1, step: 0.01, fmt: share,
          hint: 'how much of the beat a note rings' },
        { key: 'shortChance', label: 'Short notes', min: 0, max: 40, step: 1, fmt: pct,
          hint: 'notes clipped short, mostly before a leap' },
        { key: 'popChance', label: 'Skip pop', min: 0, max: 100, step: 1, fmt: pct,
          hint: 'skips whose beat note is stopped short, leaving space' },
        { key: 'tripletLegato', label: 'Triplet legato', min: 0.3, max: 1, step: 0.01, fmt: share,
          hint: 'how much of its slot a triplet note rings' },
        { key: 'dynamics', label: 'Accents', min: 0, max: 2.5, step: 0.05, fmt: x },
        { key: 'ghost', label: 'Ghost notes', min: 0, max: 1.5, step: 0.05, fmt: x }
      ]
    },
    {
      name: 'Finger',
      dials: [
        { key: 'attack', label: 'Pluck', min: 0, max: 1, step: 0.01, fmt: share,
          hint: 'the soft pad of the finger, up to a hard pull: brighter and snappier' },
        { key: 'position', label: 'Pluck place', min: 0.06, max: 0.45, step: 0.01, fmt: share,
          hint: 'how far from the bridge the string is pulled: near is nasal, far is round and hollow' },
        { key: 'variety', label: 'Variety', min: 0, max: 1.5, step: 0.05, fmt: share,
          hint: 'how unlike one pluck is to the next: 0 is a machine' },
        { key: 'touch', label: 'Touch', min: 0.3, max: 2.5, step: 0.05, fmt: x,
          hint: 'how much louder an accented note is' },
        { key: 'velBright', label: 'Accent bite', min: 0, max: 1.5, step: 0.05, fmt: x,
          hint: 'how much brighter an accented note is' }
      ]
    },
    {
      name: 'Pluck noise',
      dials: [
        { key: 'thump', label: 'Thump', min: 0, max: 1.5, step: 0.01, fmt: share,
          hint: 'the thud of the finger letting go, through the body' },
        { key: 'thumpTone', label: 'Thump tone', min: 120, max: 900, step: 10, fmt: hz },
        { key: 'thumpLength', label: 'Thump length', min: 4, max: 40, step: 1, fmt: msec },
        { key: 'click', label: 'Click', min: 0, max: 1, step: 0.01, fmt: share,
          hint: 'the fingertip\'s tick; Variety makes each one different' },
        { key: 'clickTone', label: 'Click tone', min: 500, max: 4000, step: 50, fmt: hz },
        { key: 'clickLength', label: 'Click length', min: 1, max: 12, step: 0.5, fmt: msec },
        { key: 'hiss', label: 'String noise', min: 0, max: 1.5, step: 0.05, fmt: share,
          hint: 'skin on string: noise that rings at the note\'s own pitch' }
      ]
    },
    {
      name: 'String',
      dials: [
        { key: 'sustain', label: 'Ring', min: 0.3, max: 8, step: 0.1, fmt: secs,
          hint: 'how long a held note takes to die away' },
        { key: 'highRing', label: 'Overtone ring', min: 0.05, max: 1.5, step: 0.01, fmt: secs,
          hint: 'how long the brightness of a note lasts: short is old strings, long is new' },
        { key: 'openRing', label: 'Open strings', min: 1, max: 3, step: 0.1, fmt: x,
          hint: 'how much longer and brighter an open string rings than a stopped one' },
        { key: 'bloom', label: 'Thud', min: 0, max: 1, step: 0.01, fmt: share,
          hint: 'share of each note that dies early: more is thud, less is ring' },
        { key: 'bloomTime', label: 'Thud length', min: 0.1, max: 1, step: 0.01, fmt: share,
          hint: 'how early that share dies, against the ring' },
        { key: 'registerTilt', label: 'Low notes ring', min: 0, max: 1, step: 0.05, fmt: x,
          hint: 'how much longer low notes ring than high ones' },
        { key: 'growl', label: 'Growl', min: 0, max: 1, step: 0.01, fmt: share,
          hint: 'the string rattling on the fingerboard while it swings wide' },
        { key: 'shimmer', label: 'Shimmer', min: 0, max: 6, step: 0.1, fmt: cents,
          hint: 'slow movement in the overtones of a long note' },
        { key: 'bite', label: 'String bite', min: 0, max: 60, step: 1, fmt: cents,
          hint: 'how sharp a hard note starts' },
        { key: 'scoop', label: 'Slide in', min: 0, max: 40, step: 1, fmt: cents,
          hint: 'now and then a note slides up into pitch' },
        { key: 'drift', label: 'Pitch drift', min: 0, max: 10, step: 0.5, fmt: cents,
          hint: 'the pitch wandering a little as a note rings' },
        { key: 'intonation', label: 'Intonation', min: 0, max: 15, step: 1, fmt: v => `±${v} ¢`,
          hint: 'how far off a stopped note may be: there are no frets' }
      ]
    },
    {
      name: 'Body',
      dials: [
        { key: 'octave', label: 'Octave', min: -1, max: 2, step: 1, fmt: v => v > 0 ? `+${v}` : `${v}` },
        { key: 'body', label: 'Box', min: 0, max: 2, step: 0.05, fmt: share,
          hint: 'how much of the wooden body is heard' },
        { key: 'string', label: 'Bare string', min: 0, max: 1.5, step: 0.05, fmt: share,
          hint: 'the string alone, as a pickup on the bridge hears it' },
        { key: 'bodySize', label: 'Size', min: 0.75, max: 1.3, step: 0.01, fmt: x,
          hint: 'a bigger box rings lower' },
        { key: 'bodyRing', label: 'Box ring', min: 0.4, max: 2.5, step: 0.05, fmt: x,
          hint: 'sharper resonances: more character, and some notes louder than others' },
        { key: 'air', label: 'Air', min: 0, max: 2, step: 0.05, fmt: share, hint: 'the air inside, near 60 Hz' },
        { key: 'wood', label: 'Wood', min: 0, max: 2, step: 0.05, fmt: share, hint: '100 to 300 Hz' },
        { key: 'honk', label: 'Honk', min: 0, max: 2, step: 0.05, fmt: share, hint: '400 to 700 Hz' },
        { key: 'presence', label: 'Presence', min: 0, max: 2, step: 0.05, fmt: share, hint: '1 kHz and up' },
        { key: 'topCut', label: 'Top', min: 600, max: 8000, step: 100, fmt: hz,
          hint: 'nothing above this is heard: lower is a microphone further away' },
        { key: 'lowCut', label: 'Bottom', min: 20, max: 120, step: 1, fmt: hz,
          hint: 'nothing below this is heard' },
        { key: 'sympathetic', label: 'Other strings', min: 0, max: 1, step: 0.05, fmt: share,
          hint: 'the open strings humming along' },
        { key: 'sympRing', label: 'Their ring', min: 0.5, max: 8, step: 0.1, fmt: secs }
      ]
    },
    {
      name: 'Tone',
      dials: [
        { key: 'drive', label: 'Drive', min: 0, max: 1, step: 0.01, fmt: share,
          hint: 'a warm overload: adds overtones a small speaker can play' },
        { key: 'low', label: 'Low', min: -12, max: 12, step: 1, fmt: db },
        { key: 'mid', label: 'Mid', min: -12, max: 12, step: 1, fmt: db },
        { key: 'midFreq', label: 'Mid at', min: 200, max: 2000, step: 10, fmt: hz },
        { key: 'high', label: 'High', min: -12, max: 12, step: 1, fmt: db },
        { key: 'compression', label: 'Squash', min: 1, max: 12, step: 0.5, fmt: v => `${v}:1` },
        { key: 'threshold', label: 'Squash from', min: -40, max: 0, step: 1, fmt: db },
        { key: 'compAttack', label: 'Squash attack', min: 1, max: 50, step: 1, fmt: msec,
          hint: 'longer lets more of each pluck through' },
        { key: 'compRelease', label: 'Squash release', min: 30, max: 600, step: 10, fmt: msec }
      ]
    },
    {
      name: 'Room',
      dials: [
        { key: 'room', label: 'Room', min: 0, max: 0.6, step: 0.01, fmt: share },
        { key: 'roomSize', label: 'Room size', min: 0.3, max: 4, step: 0.1, fmt: v => `${Number(v).toFixed(1)} s` },
        { key: 'roomTone', label: 'Room tone', min: 800, max: 8000, step: 100, fmt: hz,
          hint: 'lower is a room with curtains and people in it' },
        { key: 'roomWidth', label: 'Room width', min: 0, max: 1.5, step: 0.05, fmt: share },
        { key: 'volume', label: 'Volume', min: -24, max: 6, step: 1, fmt: db }
      ]
    }
  ]

  // Choosing a voice sets every voice dial; they can be moved on from there.
  function choosePreset(name) {
    settings = applyPreset(settings, name)
  }
  $: presetValues = applyPreset(settings, settings.preset)
  $: moved = VOICE_KEYS.filter(k => settings[k] !== presetValues[k]).length

  // The settings as text, to keep or to send to someone.
  let copied = ''
  async function copySettings() {
    const text = JSON.stringify(settings)
    try {
      await navigator.clipboard.writeText(text)
      copied = 'copied'
    } catch (e) {
      copied = 'could not copy'
    }
    setTimeout(() => { copied = '' }, 1500)
  }
  function pasteSettings() {
    const text = window.prompt('Paste settings copied from this panel:')
    if (!text) { return }
    try {
      const given = JSON.parse(text)
      const next = { ...settings }
      Object.keys(defaults).forEach(k => { if (typeof given[k] === typeof defaults[k]) { next[k] = given[k] } })
      settings = next
    } catch (e) {
      copied = 'not settings'
      setTimeout(() => { copied = '' }, 1500)
    }
  }

  function reset(keys) {
    const next = { ...settings }
    keys.forEach(k => { next[k] = defaults[k] })
    settings = next
  }

  // a scope and a level meter, drawn only while the panel is open
  let canvas
  let level = -Infinity
  onMount(() => {
    let frame
    const ctx = canvas.getContext('2d')
    const tick = () => {
      const w = canvas.width = canvas.clientWidth * devicePixelRatio
      const h = canvas.height = canvas.clientHeight * devicePixelRatio
      const values = rig.scope.getValue()
      ctx.clearRect(0, 0, w, h)
      ctx.strokeStyle = getComputedStyle(canvas).color
      ctx.lineWidth = 1.5 * devicePixelRatio
      ctx.beginPath()
      values.forEach((v, i) => {
        const px = (i / (values.length - 1)) * w
        const py = h / 2 - v * h * 0.45
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)
      })
      ctx.stroke()
      level = rig.meter.getValue()
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  })
  $: levelPct = Math.max(0, Math.min(100, ((level + 60) / 60) * 100))
</script>

<section class="dials" aria-label="Dials">
  <div class="top">
    <label class="preset" title="how busy and how outside the line plays; rewrites it from the next bar">
      <span>Style</span>
      <select bind:value={settings.style}>
        {#each Object.entries(STYLES) as [value, s]}<option {value}>{s.label}</option>{/each}
      </select>
    </label>
    <label class="preset" title={PRESETS[settings.preset]?.about || ''}>
      <span>Voice</span>
      <select value={settings.preset} on:change={e => choosePreset(e.currentTarget.value)}>
        {#each Object.entries(PRESETS) as [value, p]}<option {value}>{p.label}</option>{/each}
      </select>
    </label>
    <div class="scope-wrap">
      <canvas class="scope" bind:this={canvas}></canvas>
      <div class="meter" title="output level"><div style="width: {levelPct}%"></div></div>
    </div>
    <button type="button" class="btn" on:click={() => reset(Object.keys(defaults).filter(k => k !== 'tempo'))}>
      Reset all
    </button>
  </div>
  <p class="note voice">
    {PRESETS[settings.preset]?.about || ''}{#if moved}, with {moved} dial{moved > 1 ? 's' : ''} moved
      <button type="button" class="btn reset" on:click={() => choosePreset(settings.preset)}>back to the voice</button>{/if}
  </p>
  <div class="groups">
    {#each groups as group}
      <fieldset class="group">
        <legend>
          {group.name}
          <button type="button" class="btn reset" on:click={() => reset(group.dials.map(d => d.key))}>reset</button>
        </legend>
        {#if group.note}<p class="note">{group.note}</p>{/if}
        {#each group.dials as d}
          <label class="dial" title={d.hint || ''}>
            <span class="name">{d.label}</span>
            <input type="range" min={d.min} max={d.max} step={d.step} bind:value={settings[d.key]}
              on:dblclick={() => reset([d.key])}>
            <span class="value">{d.fmt(settings[d.key])}</span>
          </label>
        {/each}
      </fieldset>
    {/each}
  </div>
  {#if drift}<p class="note">the player is leaning toward: {drift}</p>{/if}
  <p class="tip">
    Double-click a slider to reset it. Settings are remembered in this browser.
    <button type="button" class="btn reset" on:click={copySettings}>copy settings</button>
    <button type="button" class="btn reset" on:click={pasteSettings}>paste settings</button>
    {copied}
  </p>
</section>

<style>
  .dials {
    max-width: 1000px;
    margin: 0 auto 1rem;
    border: 1px solid #555;
    border-radius: 4px;
    padding: 0.75rem;
    text-align: left;
    font-size: 0.9em;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.75rem;
  }
  .preset {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
  }
  .preset select {
    margin: 0;
  }
  /* the same outlined look as the Play and Dials buttons */
  .btn {
    border: 1px solid #555;
    border-radius: 4px;
    background: none;
    color: #333;
    padding: 0.4rem 1.2rem;
    font-size: 0.9em;
    cursor: pointer;
    margin: 0;
  }
  .btn:hover {
    background: rgba(0, 0, 0, 0.05);
  }
  .btn:active {
    background: rgba(0, 0, 0, 0.1);
  }
  .scope-wrap {
    flex: 1;
    min-width: 0;
  }
  .scope {
    display: block;
    width: 100%;
    height: 48px;
    color: #ff3e00;
    background: rgba(0, 0, 0, 0.03);
    border-radius: 2px;
  }
  .meter {
    height: 3px;
    background: rgba(0, 0, 0, 0.08);
    margin-top: 3px;
  }
  .meter div {
    height: 100%;
    background: #555;
    transition: width 60ms linear;
  }
  .groups {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.75rem;
  }
  .group {
    border: 1px solid #ccc;
    border-radius: 4px;
    margin: 0;
    padding: 0.4rem 0.6rem 0.6rem;
    min-width: 0;
  }
  .group legend {
    font-weight: bold;
    text-transform: uppercase;
    font-size: 0.85em;
    padding: 0 0.25rem;
  }
  .btn.reset {
    font-weight: normal;
    text-transform: none;
    padding: 0 0.5rem;
    margin-left: 0.25rem;
    font-size: 0.85em;
  }
  .dial {
    display: grid;
    grid-template-columns: 6.5em 1fr 5.2em;
    align-items: center;
    gap: 0.4rem;
    margin: 0.15rem 0;
  }
  .dial input {
    width: 100%;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .value {
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: #555;
    white-space: nowrap;
  }
  .note.voice {
    margin: -0.25rem 0 0.6rem;
  }
  .note {
    color: #888;
    font-size: 0.85em;
    margin: 0 0 0.25rem;
  }
  .tip {
    color: #888;
    font-size: 0.85em;
    margin: 0.6rem 0 0;
  }
  @media (max-width: 760px) {
    .groups {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 640px) {
    .top {
      flex-wrap: wrap;
    }
    .scope-wrap {
      flex-basis: 100%;
      order: 3;
    }
  }
</style>
