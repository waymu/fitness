<script lang="ts">
  // A day on a 空き予定 board (docs/calendar.md "空き予定"): its number top-left (土 sky, 日・祝 coral, today ringed) and
  // our mark large in the middle, ○ or ✕ (Mark: the shape tells them apart, the colour helps), a ○ day tinted; none, an
  // empty cell. Marking (`edit`, the app): a button, a tap the next mark; else (the friends' link) a picture with its
  // words. `fish`: the fish theme's (AvailBoard `fish`), the day's fish (an <img> of its SVG) in its corner, the theme's
  // colours. A past day faint.
  import type { CalMark } from '#lib/contract/calendar.ts';
  import Mark from './Mark.svelte';

  interface Props {
    date: string;
    mark: CalMark | '';
    /** 0 Monday … 6 Sunday. */
    col: number;
    holiday: boolean;
    today: boolean;
    past: boolean;
    label: string;
    edit: boolean;
    onclick?: () => void;
    /** The fish theme's fish of the day (an image's src: lib/calendar/fish.ts fishSrc). */
    fish?: string;
  }
  let { date, mark, col, holiday, today, past, label, edit, onclick, fish }: Props = $props();
</script>

<svelte:element this={edit ? 'button' : 'div'} type={edit ? 'button' : undefined} role={edit ? undefined : 'img'} class="day" class:fish={fish !== undefined}
  class:past class:sat={col === 5} class:red={col === 6 || holiday} class:now={today} data-day={date} data-mark={mark || 'none'} aria-label={label}
  data-sfx={edit ? 'tick' : undefined} onclick={edit ? onclick : undefined}>
  <span class="n" class:today>{Number(date.slice(8))}</span>
  {#if mark}<span class="mk"><Mark v={mark} /></span>{/if}
  {#if fish}<img class="fishy" src={fish} alt="" decoding="async" />{/if}
</svelte:element>

<style>
  .day {
    appearance: none; border: 0; margin: 0; padding: 16px 0 0; position: relative; min-width: 0; height: 100%; box-sizing: border-box;
    display: flex; align-items: center; justify-content: center;
    border-radius: 10px; background: var(--card); color: var(--text); overflow: hidden;
    font-variant-numeric: tabular-nums; -webkit-tap-highlight-color: transparent; transition: background-color 120ms;
  }
  button.day { cursor: pointer; }
  button.day:active { background: var(--hl); }
  .day[data-mark='o'] { background: color-mix(in srgb, var(--c-leaf) 22%, var(--card)); }
  .day[data-mark='a'] { background: color-mix(in srgb, var(--c-yuzu) 22%, var(--card)); }
  .day.past { background: transparent; box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c-edge) 14%, transparent); }
  .n { position: absolute; top: 4px; left: 4px; min-width: 20px; height: 20px; padding: 0 3px; box-sizing: border-box; border-radius: 10px;
    display: grid; place-items: center; font: 600 var(--fs-s)/1 var(--font-num); color: var(--text-soft); }
  .sat .n { color: var(--sky-text); }
  .red .n { color: var(--coral-text); }
  .n.today { box-shadow: inset 0 0 0 1.5px currentColor; }
  .mk { display: flex; font-size: 26px; }
  [data-mark='o'] .mk { color: var(--leaf-text); }
  [data-mark='a'] .mk { color: var(--gold-text); }
  [data-mark='x'] .mk { color: var(--text-soft); }
  .past .mk { opacity: .55; }

  /* ---- the fish theme (umeway's page): white cells on the month's grid lines, 土日祝 tinted, today a yellow ring, ○
     rose and ✕ navy drawn large on the left, the day's fish in the right corner */
  .day.fish { border-radius: 0; padding: 0; height: auto; min-height: 68px; aspect-ratio: 1 / 1.1; justify-content: flex-start; background: #fff; color: #1f3a6b; }
  .day.fish.sat { background: #eef4ff; }
  .day.fish.red { background: #fff0f2; }
  .day.fish.past { box-shadow: none; }
  .day.fish.now { box-shadow: inset 0 0 0 3px #f5b400; }
  .fish .n { top: 3px; left: 4px; min-width: 0; height: auto; padding: 0; font: 800 clamp(13px, 3.4vw, 17px)/1 var(--fish-font); color: #1f3a6b; }
  .fish.sat .n { color: #2a56a8; }
  .fish.red .n { color: #d8344a; }
  .fish .n.today { box-shadow: none; }
  .fish .mk { position: absolute; z-index: 1; left: 30%; top: 56%; translate: -50% -50%; font-size: clamp(22px, 6.6vw, 34px); }
  .fish .mk :global(.mk) { stroke-width: 3.2; }
  .fish[data-mark='o'] .mk { color: #e8506a; }
  .fish[data-mark='x'] .mk { color: #2a56a8; }
  .fishy { position: absolute; right: 1px; bottom: 0; width: 52%; height: auto; aspect-ratio: 120 / 136; pointer-events: none; }
  .fish.past .fishy { opacity: .55; }
</style>
