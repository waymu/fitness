<script lang="ts">
  // A day on a board (docs/calendar.md "The board"; 空き予定's too, input only): a button, its day number top-left (土
  // sky, 日・祝 coral, today ringed), and the day's answers. Results: with a few members (`people`, NAMED_MAX at most), a line each under the
  // number, their mark then their short name (未入力 a soft dash), in the members' order, so a week reads across a line;
  // with more, the ○ count in the middle (◎ when everyone answered ○; a soft 0 when some answered and none can; blank
  // when nobody answered). Either way the cell tinted in three steps of the ○ share, and a 候補日 (`best`) ringed in
  // gold, its number on a gold pill. Input: my mark drawn (Mark: ○ leaf, △ gold, ✕ soft ink; the shape, not the colour,
  // tells them apart), the cell tinted by it. A past day a faint flat cell (no tint), its answers drawn soft, still
  // markable. The fish theme (`fish`: the day's fish, an <img> of fish.ts's): it top-right, beside the number, clear of
  // the lines and the count.
  import type { CalMark } from '#lib/contract/calendar.ts';
  import { dayTone } from '#lib/calendar/grid.ts';
  import { allIn, tintOf, type DayTally } from '#lib/calendar/summary.ts';
  import Mark from './Mark.svelte';

  interface Person { name: string; v: CalMark | '' }
  interface Props {
    date: string; today: string; mode: 'input' | 'results'; mine: CalMark | ''; label: string; onclick: () => void;
    /** Results only: the day's counts, the few members' lines, a 候補日. */
    tally?: DayTally; people?: readonly Person[] | null; best?: boolean;
    fish?: string | null;
  }
  const NONE: DayTally = { o: 0, a: 0, x: 0, none: 0 };
  let { date, today, mode, mine, label, onclick, tally = NONE, people = null, best = false, fish = null }: Props = $props();
  const past = $derived(date < today);
  const answered = $derived(tally.o + tally.a + tally.x > 0);
  const tint = $derived(mode === 'results' && !past && tally.o ? tintOf(tally) : 0);
  const named = $derived(mode === 'results' && !!people);
</script>

<button type="button" class={['day', dayTone(date)]} class:past class:named data-day={date} data-tint={tint || undefined} data-best={(mode === 'results' && best) || undefined}
  data-mine={mode === 'input' ? mine || 'none' : undefined} aria-label={label} data-sfx="tick" {onclick}>
  <span class="n" class:today={date === today}>{Number(date.slice(8))}</span>
  {#if fish}<img class="fish" src={fish} alt="" decoding="async" />{/if}
  {#if mode === 'results'}
    {#if people}
      <span class="ppl" aria-hidden="true">
        {#each people as p, i (i)}<span class="p" data-v={p.v || 'none'}><span class="pm">{#if p.v}<Mark v={p.v} />{:else}<i></i>{/if}</span><span class="pn">{p.name}</span></span>{/each}
      </span>
    {:else if answered}<b class="big" class:zero={!tally.o} data-count>{allIn(tally) ? '◎' : tally.o}</b>{/if}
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
    transition: background-color var(--dur-quick);
  }
  .day[data-tint='1'], .day[data-mine='o'] { background: color-mix(in srgb, var(--c-leaf) 16%, var(--card)); }
  .day[data-tint='2'] { background: color-mix(in srgb, var(--c-leaf) 28%, var(--card)); }
  .day[data-tint='3'] { background: color-mix(in srgb, var(--c-leaf) 40%, var(--card)); }
  .day[data-mine='a'] { background: color-mix(in srgb, var(--c-yuzu) 22%, var(--card)); }
  /* (a past day a faint flat cell: no fill, a light edge, so the grid stays a grid and no tint is mistaken) */
  .day.past { background: transparent; box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c-edge) 14%, transparent); }
  /* (候補日: a gold ring round the cell and its number on a gold pill, apart from today's thin ring and the tint) */
  .day[data-best] { box-shadow: inset 0 0 0 2.5px var(--c-yuzu-lip); }
  .n { position: absolute; top: 4px; left: 4px; min-width: 20px; height: 20px; padding: 0 3px; box-sizing: border-box; border-radius: var(--r-pill);
    display: grid; place-items: center; font: 600 var(--fs-s)/1 var(--font-num); color: var(--text-soft); }
  .sat .n { color: var(--sky-text); }
  .red .n { color: var(--coral-text); }
  .n.today { box-shadow: inset 0 0 0 1.5px currentColor; }
  .past .n { color: var(--text-soft); }
  [data-best] .n { background: var(--c-yuzu); color: var(--c-ink); font-weight: 700; }
  .big { font: 700 20px/1 var(--font-num); }
  /* (answered and none can: a soft 0, apart from a day nobody answered, blank; a past day's count soft) */
  .big.zero, .past .big { color: var(--text-soft); }
  .big.zero { font-weight: 600; }
  .mark { display: flex; font-size: 22px; }
  [data-mine='o'] .mark { color: var(--leaf-text); }
  [data-mine='a'] .mark { color: var(--gold-text); }
  [data-mine='x'] .mark { color: var(--text-soft); }
  .past .mark { opacity: .6; }
  /* (a few members: a 13 px line each under the number, the mark first so the marks line up; a name cut, never the mark) */
  .named { padding: 24px 2px 0 4px; align-items: flex-start; justify-content: flex-start; }
  .ppl { display: grid; width: 100%; min-width: 0; }
  .p { display: flex; align-items: center; gap: 2px; min-width: 0; height: 13px; font: 700 var(--fs-s)/1 var(--font-ui); }
  .pm { flex: none; width: 13px; display: grid; place-items: center; font-size: var(--fs-s); }
  .pm i { width: 8px; height: 2px; border-radius: 1px; background: currentColor; opacity: .45; }
  .pn { min-width: 0; overflow: hidden; white-space: nowrap; }
  [data-v='o'] .pm { color: var(--leaf-text); }
  [data-v='a'] .pm { color: var(--gold-text); }
  [data-v='x'] .pm, [data-v='none'] { color: var(--text-soft); }
  [data-v='none'] .pn { font-weight: 500; }
  .past .p { opacity: .6; }
  .fish { position: absolute; top: 2px; right: 2px; display: block; width: min(38%, 20px); height: auto; aspect-ratio: 120 / 136; pointer-events: none; }
  .past .fish { opacity: .6; }
  .day:active { background: var(--hl); }
</style>
