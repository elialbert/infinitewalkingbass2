<script>
  import { layoutStaffLine, accidentalShapes } from './../lib/notation.js'

  export let line
  export let key
  export let showTimeSig = false
  export let showChords = true
  export let notesVersion = null
  export let currentBeatNumber = -1

  function buildLayout(l, k, ts, _v) {
    return layoutStaffLine(l, k, ts)
  }

  $: layout = buildLayout(line, key, showTimeSig, notesVersion)
  $: topY = layout.staffLines[0]
  $: bottomY = layout.staffLines[layout.staffLines.length - 1]
  $: viewBox = showChords ? `0 0 ${layout.width} ${layout.height}` : `0 22 ${layout.width} ${layout.height - 22}`
</script>

<svg class="staff-line" {viewBox} role="img" aria-label="Bass clef notation">
  {#if showChords}
    {#each layout.chords as chord}
      <text class="chord-label" x={chord.x} y={chord.y}>
        {chord.text}{#if chord.pedal}<tspan class="pedal"> pedal</tspan>{/if}
      </text>
    {/each}
  {/if}

  {#each layout.staffLines as y}
    <line class="staff" x1="2" y1={y} x2="794" y2={y} />
  {/each}

  <line class="barline" x1="2" y1={topY} x2="2" y2={bottomY} />
  {#each layout.barlines as barline}
    <line class="barline" x1={barline.x} y1={topY} x2={barline.x} y2={bottomY} />
  {/each}

  <g class="clef">
    <circle cx={layout.clef.x - 5} cy={layout.clef.fy} r="2.5" fill="#222" />
    <path
      d="M {layout.clef.x - 5} {layout.clef.fy} C {layout.clef.x - 5} {layout.clef.fy - 8}, {layout.clef.x + 2} {layout.clef.fy - 10}, {layout.clef.x + 6} {layout.clef.fy - 7} C {layout.clef.x + 10} {layout.clef.fy - 4}, {layout.clef.x + 10} {layout.clef.fy + 5}, {layout.clef.x + 4} {layout.clef.fy + 12} C {layout.clef.x} {layout.clef.fy + 17}, {layout.clef.x - 4} {layout.clef.fy + 20}, {layout.clef.x - 7} {layout.clef.fy + 21}"
      fill="none" stroke="#222" stroke-width="2.1" stroke-linecap="round" />
    <circle cx={layout.clef.x + 12} cy={layout.clef.fy - 4} r="1.5" fill="#222" />
    <circle cx={layout.clef.x + 12} cy={layout.clef.fy + 4} r="1.5" fill="#222" />
  </g>

  <g class="key-sig">
    {#each layout.keySig as item}
      {@const shapes = accidentalShapes(item.acc, item.x, item.y)}
      {#each shapes.lines as ln}
        <line x1={ln.x1} y1={ln.y1} x2={ln.x2} y2={ln.y2} stroke="currentColor" stroke-width={ln.w} />
      {/each}
      {#each shapes.paths as d}
        <path {d} fill="none" stroke="currentColor" stroke-width="1.35" />
      {/each}
    {/each}
  </g>

  {#if layout.timeSig}
    <text class="time-sig" x={layout.timeSig.x} y={layout.timeSig.topY}>4</text>
    <text class="time-sig" x={layout.timeSig.x} y={layout.timeSig.bottomY}>4</text>
  {/if}

  {#each layout.notes as note}
    {#each note.ledgerYs as ly}
      <line class="ledger" x1={note.x - 8} y1={ly} x2={note.x + 8} y2={ly} />
    {/each}
  {/each}

  {#each layout.beams as beam}
    <line class="beam" x1={beam.x1} y1={beam.y1} x2={beam.x2} y2={beam.y2} />
    {#if beam.tripletLabel}
      <text class="triplet" x={beam.tripletLabel.x} y={beam.tripletLabel.y}>3</text>
    {/if}
  {/each}

  {#each layout.rests as rest}
    <path class="rest"
      d="M {rest.x - 2} {rest.y - 9} L {rest.x + 3} {rest.y - 3} L {rest.x - 2} {rest.y + 2} L {rest.x + 3} {rest.y + 7} C {rest.x - 3} {rest.y + 4}, {rest.x - 5} {rest.y + 9}, {rest.x} {rest.y + 12}" />
  {/each}

  {#each layout.notes as note}
    {@const active = note.beat !== undefined && note.beat === currentBeatNumber}
    {@const shapes = note.shownAcc ? accidentalShapes(note.shownAcc, note.accX, note.y) : null}
    <g class="staff-note" class:active class:ghost={note.ghost} data-beat={note.beat}>
      {#if shapes}
        {#each shapes.lines as ln}
          <line x1={ln.x1} y1={ln.y1} x2={ln.x2} y2={ln.y2} stroke="currentColor" stroke-width={ln.w} />
        {/each}
        {#each shapes.paths as d}
          <path {d} fill="none" stroke="currentColor" stroke-width="1.35" />
        {/each}
      {/if}

      <ellipse
        cx={note.x}
        cy={note.y}
        rx={note.ghost ? 3.7 : 4.5}
        ry={note.ghost ? 2.6 : 3.2}
        transform="rotate(-20 {note.x} {note.y})"
        fill={note.duration === 'half' ? '#fff' : 'currentColor'}
        stroke={note.duration === 'half' ? 'currentColor' : 'none'}
        stroke-width={note.duration === 'half' ? 1.7 : 0} />

      {#if note.tie}
        <path d="M {note.tie.x1} {note.tie.y} Q {(note.tie.x1 + note.tie.x2) / 2} {note.tie.y + note.tie.bend}, {note.tie.x2} {note.tie.y}"
          fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
      {/if}

      {#if note.dot}
        <circle cx={note.dot.x} cy={note.dot.y} r="1.5" fill="currentColor" />
      {/if}

      {#if note.stem}
        <line x1={note.stem.x} y1={note.stem.y1} x2={note.stem.x} y2={note.stem.y2}
          stroke="currentColor" stroke-width="1.3" />
      {/if}

      {#if note.flag}
        {#if note.flag.up}
          <path d="M {note.flag.x} {note.flag.y} C {note.flag.x + 2} {note.flag.y + 5}, {note.flag.x + 7} {note.flag.y + 8}, {note.flag.x + 5} {note.flag.y + 15}"
            fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        {:else}
          <path d="M {note.flag.x} {note.flag.y} C {note.flag.x + 2} {note.flag.y - 5}, {note.flag.x + 7} {note.flag.y - 8}, {note.flag.x + 5} {note.flag.y - 15}"
            fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        {/if}
      {/if}
    </g>
  {/each}
</svg>

<style>
  .staff-line {
    display: block;
    width: 100%;
    height: auto;
    margin-bottom: 0.4rem;
    overflow: visible;
  }

  .staff {
    stroke: #999;
    stroke-width: 1;
  }

  .barline {
    stroke: #555;
    stroke-width: 1.2;
  }

  .ledger {
    stroke: #555;
    stroke-width: 1.1;
  }

  .rest {
    fill: none;
    stroke: #222;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .key-sig {
    color: #222;
  }

  .time-sig {
    font-size: 16px;
    font-weight: bold;
    font-family: Georgia, serif;
    text-anchor: middle;
    fill: #222;
  }

  .chord-label {
    font-size: 14px;
    fill: #222;
  }

  .chord-label .pedal {
    font-size: 11px;
    fill: #777;
  }

  .beam {
    stroke: #222;
    stroke-width: 3.1;
    stroke-linecap: butt;
  }

  .triplet {
    font-size: 11px;
    font-style: italic;
    font-weight: bold;
    text-anchor: middle;
    fill: #333;
  }

  .staff-note {
    color: #222;
  }

  .staff-note.ghost {
    opacity: 0.72;
  }

  .staff-note.active {
    color: red;
    opacity: 1;
  }
</style>
