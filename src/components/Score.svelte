<script>
  import StaffLine from './StaffLine.svelte'

  export let songWriter
  export let currentBeatNumber
  // 'notes' (the default), 'sheet' or 'both': the staff is laid out only
  // when it is asked for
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
          <!-- a bar is four equal columns, one per beat; a chord sits over
               the beats it covers (two each in a two-chord bar) -->
          <div class='bar-group'>
            <div class='chords'>
              <span class='chord' class:whole={!bar.chord2}>
                {bar.chord}{#if bar.pedal}<span class='feel'>pedal</span>{/if}
              </span>
              {#if bar.chord2}<span class='chord'>{bar.chord2}</span>{/if}
            </div>
            <div class='bar' class:green={bar.direction == 'up'} class:yellow={bar.direction == 'down'}>
              {#each bar.beats as beat}
                <span class='beat'>
                  {#each beat.display() as item}
                    <span class:small={item.small} class:red={item.beat !== undefined && item.beat === currentBeatNumber}>{item.text}</span>
                  {/each}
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
    padding-top: 12px;
    padding-bottom: 12px;
    display: flex;
    flex-wrap: wrap;
    row-gap: 14px;
  }

  .bar-group {
    flex: 0 0 25%;
    min-width: 0;
    box-sizing: border-box;
    padding: 0 6px 0 8px;
    border-left: 1px solid #bbb;
  }

  .chords, .bar {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    column-gap: 4px;
  }

  .chord {
    grid-column: span 2;
    font-weight: 600;
    font-size: 0.9em;
    color: #333;
    white-space: nowrap;
  }

  .chord.whole {
    grid-column: span 4;
  }

  .bar {
    padding-top: 4px;
  }

  /* fill notes follow their beat's note, and drop under it if the column is
     too narrow, so every beat keeps its place under its chord */
  .beat {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 2px;
    min-width: 0;
  }

  .small {
    font-size: 0.7em;
  }

  @media (max-width: 640px) {
    .bar-group {
      flex: 0 0 50%;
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
