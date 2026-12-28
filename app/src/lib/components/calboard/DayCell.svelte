<script lang="ts">
  // A day on the board (docs/calendar.md "The board"): a button, its day number top-left (土 sky, 日・祝 coral, today
  // ringed), and one thing in the middle. Results: the ○ count (◎ when everyone answered ○; a soft 0 when some
  // answered and none can; blank when nobody answered), the cell tinted in three steps of the ○ share. Input: my mark
  // drawn (Mark: ○ leaf, △ gold, ✕ soft ink; the shape, not the colour, tells them apart), the cell tinted by it. Two
  // sizes a cell: 13 and 20–22. A past day a faint flat cell (no tint), its count drawn soft, still markable.
  import type { CalMark } from '#lib/contract/calendar.ts';
  import { dayTone } from '#lib/calendar/grid.ts';
  import { allIn, tintOf, type DayTally } from '#lib/calendar/summary.ts';
  import Mark from './Mark.svelte';

  interface Props { date: string; today: string; mode: 'input' | 'results'; tally: DayTally; mine: CalMark | ''; label: string; onclick: () => void }
  let { date, today, mode, tally, mine, label, onclick }: Props = $props();
  const past = $derived(date < today);
  const answered = $derived(tally.o + tally.a + tally.x > 0);
  const tint = $derived(mode === 'results' && !past && tally.o ? tintOf(tally) : 0);
</script>

<button type="button" class={['day', dayTone(date)]} class:past data-day={date} data-tint={tint || undefined}
  data-mine={mode === 'input' ? mine || 'none' : undefined} aria-label={label} data-sfx="tick" {onclick}>
  <span class="n" class:today={date === today}>{Number(date.slice(8))}</span>
  {#if mode === 'results'}
    {#if answered}<b class="big" class:zero={!tally.o} data-count>{allIn(tally) ? '◎' : tally.o}</b>{/if}
  {:else if mine}
    <span class="mark"><Mark v={mine} /></span>
  {/if}
</button>

<style>
  .day {
    appearance: none; border: 0; margin: 0; padding: 18px 0 0; position: relative; min-width: 0; height: 100%;
    display: flex; align-items: center; justify-content: center;
    border-radius: 10px; background: var(--card); color: var(--text); cursor: pointer; overflow: hidden;
    font-variant-numeric: tabular-nums; -webkit-tap-highlight-color: transparent;
    transition: background-color 120ms;
  }
  .day[data-tint='1'], .day[data-mine='o'] { background: color-mix(in srgb, var(--c-leaf) 16%, var(--card)); }
  .day[data-tint='2'] { background: color-mix(in srgb, var(--c-leaf) 28%, var(--card)); }
  .day[data-tint='3'] { background: color-mix(in srgb, var(--c-leaf) 40%, var(--card)); }
  .day[data-mine='a'] { background: color-mix(in srgb, var(--c-yuzu) 22%, var(--card)); }
  /* (a past day a faint flat cell: no fill, a light edge, so the grid stays a grid and no tint is mistaken) */
  .day.past { background: transparent; box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c-edge) 14%, transparent); }
  .n { position: absolute; top: 4px; left: 4px; min-width: 20px; height: 20px; padding: 0 3px; box-sizing: border-box; border-radius: 10px;
    display: grid; place-items: center; font: 600 var(--fs-s)/1 var(--font-num); color: var(--text-soft); }
  .sat .n { color: var(--sky-text); }
  .red .n { color: var(--coral-text); }
  .n.today { box-shadow: inset 0 0 0 1.5px currentColor; }
  .past .n { color: var(--text-soft); }
  .big { font: 700 20px/1 var(--font-num); }
  /* (answered and none can: a soft 0, apart from a day nobody answered, blank; a past day's count soft) */
  .big.zero, .past .big { color: var(--text-soft); }
  .big.zero { font-weight: 600; }
  .mark { display: flex; font-size: 22px; }
  [data-mine='o'] .mark { color: var(--leaf-text); }
  [data-mine='a'] .mark { color: var(--gold-text); }
  [data-mine='x'] .mark { color: var(--text-soft); }
  .day:active { background: var(--hl); }
</style>
