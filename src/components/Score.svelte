<script>
  import StaffLine from './StaffLine.svelte'

  export let songWriter
  export let currentBeatNumber
  export let view = 'notes'
</script>

<div class='score'>
  <div class='header'>
    <div class='form'>
      {songWriter.formName} in {songWriter.key}
      · chorus {songWriter.chorusInKey + 1} of {songWriter.chorusesInKey}
    </div>
    <div class='view-toggle' role='group' aria-label='Score view'>
      {#each [['notes', 'Notes'], ['sheet', 'Sheet'], ['both', 'Both']] as [mode, label]}
        <button
          type='button'
          class='view-btn'
          class:active={view === mode}
          aria-pressed={view === mode}
          on:click={() => view = mode}
        >{label}</button>
      {/each}
    </div>
  </div>
  {#each songWriter.sections() as section, sectionIdx}
    <div class='section'>
      {section.part}
      {#if section.twoFeel}<span class='feel'>two-feel, then walking</span>{/if}
    </div>
    {#each section.lines as line, lineIdx}
      {#if view !== 'sheet'}
        <div class='line'>
          {#each line.bars as bar}
            <div class='bar-group'>
              <div class='chord'>{bar.chords.join('  ')}{#if bar.pedal}<span class='feel'> pedal</span>{/if}</div>
              <div class='bar' class:green={bar.direction == 'up'} class:yellow={bar.direction == 'down'}>
                {#each bar.beats as beat, i}
                  <span class='beat'>
                    {#each beat.display() as item}
                      <span class:small={item.small} class:red={item.beat !== undefined && item.beat === currentBeatNumber}>{item.text}</span>
                    {/each}
                    {#if i != bar.beats.length - 1} | {/if}
                  </span>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      {/if}
      {#if view !== 'notes'}
        <StaffLine
          {line}
          key={songWriter.key}
          showTimeSig={sectionIdx === 0 && lineIdx === 0}
          showChords={view === 'sheet'}
          notesVersion={songWriter.notes}
          {currentBeatNumber}
        />
      {/if}
    {/each}
  {/each}
</div>

<style>
  .score {
    padding-top: 20px;
    max-width: 800px;
    margin-left: auto;
    margin-right: auto;
    text-align: left;
  }

  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .form {
    font-size: 0.9em;
    color: #555;
  }

  .view-toggle {
    display: inline-flex;
    border: 1px solid #555;
    border-radius: 4px;
    overflow: hidden;
  }

  .view-btn {
    border: none;
    border-right: 1px solid #555;
    border-radius: 0;
    background: none;
    color: #333;
    padding: 0.2rem 0.6rem;
    font-size: 0.8em;
    cursor: pointer;
    margin: 0;
  }

  .view-btn:last-child {
    border-right: none;
  }

  .view-btn:hover {
    background: rgba(0, 0, 0, 0.05);
  }

  .view-btn.active {
    background: #333;
    color: #fff;
  }

  .section {
    padding-top: 20px;
    padding-bottom: 10px;
    font-weight: bold;
    text-transform: uppercase;
  }

  .feel {
    font-weight: normal;
    text-transform: none;
    font-size: 0.8em;
    color: #777;
    padding-left: 0.5em;
  }

  .line {
    padding-top: 20px;
    padding-bottom: 20px;
    display: flex;
    flex-wrap: wrap
  }

  .beat {
    padding-right: 4px;
  }

  .small {
    font-size: 0.7em;
    padding-left: 1px;
  }

  .bar {
    padding-top: 4px;
  }

  .bar-group {
    flex: 1 1 25%;
  }

  @media (max-width: 640px) {
    .bar-group {
      flex: 0 0 50%;
      padding-bottom: 0.5rem;
    }
  }

  .red {
    color: red;
  }

  .green {
    color: #027041;
  }

  .yellow {
    color: #cca843;
  }
</style>
