<script>
  import { STYLES, KNOB_KEYS, applyStyle, styleValues } from './../lib/Knobs.js'

  export let settings
  // the bassist the player is leaning toward as the tunes go by
  export let drift = ''

  const x = v => `×${Number(v).toFixed(2)}`
  const dials = [
    { key: 'fills', label: 'Fills', min: 0, max: 4, step: 0.05, fmt: x,
      hint: 'skip notes, ghosts and triplets between the beats' },
    { key: 'pedals', label: 'Pedals', min: 0, max: 5, step: 0.1, fmt: x,
      hint: 'bars that sit on one note under the changes' },
    { key: 'pickups', label: 'Pickups', min: 0, max: 3, step: 0.1, fmt: x,
      hint: 'short notes into the next half note, while in two' },
    { key: 'adventure', label: 'Adventure', min: 0.3, max: 3, step: 0.05, fmt: x,
      hint: 'how far the line strays from its safest choice' },
    { key: 'chromatic', label: 'Chromatic', min: -3, max: 3, step: 0.1,
      fmt: v => `${v > 0 ? '+' : ''}${Number(v).toFixed(1)}`,
      hint: 'more (+) or fewer (−) notes from outside the chord\'s scale' }
  ]

  // Choosing a style sets every line dial; they can be moved on from there.
  function chooseStyle(name) {
    settings = applyStyle(settings, name)
  }
  $: values = styleValues(settings.style)
  $: moved = KNOB_KEYS.filter(k => settings[k] !== values[k]).length
  function reset(key) {
    settings = { ...settings, [key]: values[key] }
  }
</script>

<section class="lines" aria-label="Lines">
  <div class="top">
    <label class="preset" title={STYLES[settings.style]?.about || ''}>
      <span>Style</span>
      <select value={settings.style} on:change={e => chooseStyle(e.currentTarget.value)}>
        {#each Object.entries(STYLES) as [value, s]}<option {value}>{s.label}</option>{/each}
      </select>
    </label>
    <p class="note">
      {STYLES[settings.style]?.about || ''}{#if moved}, with {moved} dial{moved > 1 ? 's' : ''} moved
        <button type="button" class="btn" on:click={() => chooseStyle(settings.style)}>back to the style</button>{/if}
    </p>
  </div>
  {#each dials as d}
    <label class="dial" title={d.hint}>
      <span class="name">{d.label}</span>
      <input type="range" min={d.min} max={d.max} step={d.step} bind:value={settings[d.key]}
        on:dblclick={() => reset(d.key)}>
      <span class="value">{d.fmt(settings[d.key])}</span>
    </label>
  {/each}
  {#if drift}<p class="note">the player is leaning toward: {drift}</p>{/if}
  <p class="note tip">
    Moving a dial rewrites the line from the next bar on. Double-click a slider to put it back where the style has it.
  </p>
</section>

<style>
  .lines {
    max-width: 520px;
    margin: 0 auto 1rem;
    border: 1px solid #555;
    border-radius: 4px;
    padding: 0.75rem;
    text-align: left;
    font-size: 0.9em;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.75rem;
    margin-bottom: 0.6rem;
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
  .btn {
    border: 1px solid #555;
    border-radius: 4px;
    background: none;
    color: #333;
    padding: 0 0.5rem;
    margin: 0 0 0 0.25rem;
    font-size: 1em;
    cursor: pointer;
  }
  .btn:hover {
    background: rgba(0, 0, 0, 0.05);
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
  .note {
    color: #888;
    font-size: 0.85em;
    margin: 0;
  }
  .tip {
    margin-top: 0.6rem;
  }
</style>
