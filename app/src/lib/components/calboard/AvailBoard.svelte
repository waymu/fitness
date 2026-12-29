<script lang="ts">
  // A 空き予定 calendar's board in the app (docs/calendar.md "空き予定"): our one row, ○ or ✕ a day (DayCell's input
  // cell), no counts; a tap cycles ○ → ✕ → 未入力 (the board's saving: its status line under the month). Top to bottom:
  // the month stepper, the month (MonthGrid: under it the key, ○ 参加できる n日 · ✕ 参加できない n日, the friends' page's
  // words, and the holidays), then the hint and この月をまとめて (BulkFill). Friends see it on their own page
  // (pub/calendar/AvailPage).
  import '#lib/i18n/calboard.ts';
  import { AVAIL_NEXT, availCount, availMark } from '#lib/calendar/avail.ts';
  import { shownMonth } from '#lib/calendar/grid.ts';
  import { dayName, markWord } from '#lib/calendar/summary.ts';
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import BulkFill from './BulkFill.svelte';
  import DayCell from './DayCell.svelte';
  import Mark from './Mark.svelte';
  import MonthGrid from './MonthGrid.svelte';
  import MonthStepper from './MonthStepper.svelte';
  import SaveStatus from './SaveStatus.svelte';

  let { sync }: { sync: CalSync } = $props();
  let month = $state<string | null>(null);
  const today = $derived(dayKey(minuteNow()));
  const data = $derived(sync.data);
  const shown = $derived(shownMonth(data.months, month, today));
  const n = $derived(availCount(data, shown));
</script>

<div class="board" data-cal-board data-cal-type="avail" data-mode="input">
  <MonthStepper months={data.months} month={shown} onstep={(m) => (month = m)}><SaveStatus {sync} /></MonthStepper>
  <MonthGrid month={shown} key={keyLine}>
    {#snippet cell(d)}
      {@const v = availMark(data, d)}
      <DayCell date={d} {today} mode="input" mine={v} label={t('calboard.avail.day', { date: dayName(d, today), mark: markWord(v) })} onclick={() => sync.set(d, AVAIL_NEXT[v])} />
    {/snippet}
  </MonthGrid>
  <BulkFill {sync} month={shown} cycle={['o', 'x']} kinds={['weekdays-o', 'weekends-o', 'empty-x', 'clear']} />
</div>

{#snippet keyLine()}
  <span data-key="o"><span class="mk o"><Mark v="o" /></span>{t('calboard.mark.o')}{#if n.o}<b>{t('calboard.avail.days', { n: n.o })}</b>{/if}</span>
  <span data-key="x"><span class="mk"><Mark v="x" /></span>{t('calboard.mark.x')}{#if n.x}<b>{t('calboard.avail.days', { n: n.x })}</b>{/if}</span>
{/snippet}

<style>
  .board { display: flex; flex-direction: column; }
  .mk { display: flex; font-size: 18px; }
  .mk.o { color: var(--leaf-text); }
  b { font-weight: inherit; color: var(--text); }
</style>
