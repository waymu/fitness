<script lang="ts">
  // A day on a 空き予定 board (docs/calendar.md "空き予定"): its number top-left (土 sky, 日・祝 coral, today ringed) and
  // our mark large in the middle, ○ or ✕ (Mark: the shape tells them apart, the colour helps), a ○ day tinted; none, an
  // empty cell. Marking (`edit`): a button, a tap the next mark; else a picture with its words. A past day faint.
  import type { CalMark } from '#lib/contract/calendar.ts';
  import { dayTone } from '#lib/calendar/grid.ts';
  import Mark from './Mark.svelte';

  interface Props { date: string; today: string; mark: CalMark | ''; label: string; edit: boolean; onclick: () => void }
  let { date, today, mark, label, edit, onclick }: Props = $props();
</script>

<svelte:element this={edit ? 'button' : 'div'} type={edit ? 'button' : undefined} role={edit ? undefined : 'img'} class={['day', dayTone(date)]}
  class:past={date < today} class:today={date === today} data-day={date} data-mark={mark || 'none'} aria-label={label}
  data-sfx={edit ? 'tick' : undefined} onclick={edit ? onclick : undefined}>
  <span class="n">{Number(date.slice(8))}</span>
  {#if mark}<span class="mk"><Mark v={mark} /></span>{/if}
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
  .today .n { box-shadow: inset 0 0 0 1.5px currentColor; }
  .mk { display: flex; font-size: 26px; }
  [data-mark='o'] .mk { color: var(--leaf-text); }
  [data-mark='a'] .mk { color: var(--gold-text); }
  [data-mark='x'] .mk { color: var(--text-soft); }
  .past .mk { opacity: .55; }

</style>
