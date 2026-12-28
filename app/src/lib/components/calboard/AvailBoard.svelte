<script lang="ts">
  // A 空き予定 calendar's board in the app (docs/calendar.md "空き予定"): our one row, ○ or ✕ a day, large, no counts;
  // a tap cycles ○ → ✕ → 未入力 (the board's saving: its status line under the month). Top to bottom: the month stepper,
  // the month (MonthGrid), the key (○ 参加できる n日 · ✕ 参加できない n日: the friends' page's words), the month's holidays,
  // then the hint and この月をまとめて (BulkFill). Friends see it on their own page (pub/calendar/AvailPage).
  import '#lib/i18n/calboard.ts';
  import type { CalMark } from '#lib/contract/calendar.ts';
  import { AVAIL_NEXT, availCount, availMark } from '#lib/calendar/avail.ts';
  import { shownMonth } from '#lib/calendar/grid.ts';
  import { dayName, monthHolidays } from '#lib/calendar/summary.ts';
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { monthLabel } from '#lib/i18n/month.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import AvailDay from './AvailDay.svelte';
  import BulkFill from './BulkFill.svelte';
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
  const holidays = $derived(monthHolidays(shown));

  const word = (v: CalMark | '') => t(v ? `calboard.mark.${v}` : 'calboard.mark.none');
</script>

<div class="board" data-cal-board data-cal-type="avail" data-mode="input">
  <MonthStepper months={data.months} month={shown} label={monthLabel(shown, { long: true })} onstep={(m) => (month = m)}><SaveStatus {sync} /></MonthStepper>
  <MonthGrid month={shown}>
    {#snippet cell(d)}
      {@const v = availMark(data, d)}
      <AvailDay date={d} {today} mark={v} label={t('calboard.avail.day', { date: dayName(d, today), mark: word(v) })} edit onclick={() => sync.set(d, AVAIL_NEXT[v])} />
    {/snippet}
  </MonthGrid>
  <p class="key" data-cal-key>
    <span data-key="o"><span class="mk o"><Mark v="o" /></span>{t('calboard.mark.o')}{#if n.o}<b>{t('calboard.avail.days', { n: n.o })}</b>{/if}</span>
    <span data-key="x"><span class="mk"><Mark v="x" /></span>{t('calboard.mark.x')}{#if n.x}<b>{t('calboard.avail.days', { n: n.x })}</b>{/if}</span>
  </p>
  {#if holidays}<p class="hol" data-cal-holidays><Phrases text={t('calboard.holidays', { list: holidays })} /></p>{/if}
  <BulkFill {sync} month={shown} cycle={['o', 'x']} kinds={['weekdays-o', 'weekends-o', 'empty-x', 'clear']} />
</div>

<style>
  .board { display: flex; flex-direction: column; }
  .key { margin: 12px 0 0; display: flex; justify-content: center; flex-wrap: wrap; gap: 4px 16px; font: 700 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); }
  .key > span { display: inline-flex; align-items: center; gap: 4px; }
  .key b { font-weight: inherit; color: var(--text); }
  .mk { display: flex; font-size: 18px; }
  .mk.o { color: var(--leaf-text); }
  .hol { margin: 8px 0 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); text-align: center; }
</style>
