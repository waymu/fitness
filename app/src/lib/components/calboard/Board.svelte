<script lang="ts">
  // The calendar board (docs/calendar.md "The board"): the friends' viewer's page and the app's カレンダー sheet's, over
  // a CalSync (lib/calendar/sync.svelte.ts: the data, the name, the mode, the saving). The results are the home; input a
  // task entered from the who row (入力する / 入力を変更, or a name picked) and left by 完了 in the same place, which
  // sends what's waiting and says 「n日を入力しました」 (or, offline, that they go once back online) in a quiet snackbar;
  // left any other way nothing is lost (the saving's own); 完了, the focus stays on the slot. Top to bottom: the who row,
  // the month stepper (its one status line), the month (MonthGrid), its holidays (the one cue for them beside the
  // colour), then input: the hint (till my first mark) and この月をまとめて (BulkFill); results: 候補日 and 入力状況's
  // one row. A day tapped: input, my mark cycles; results, its detail. No column per person anywhere: counts, the
  // detail's chips, the searchable picker.
  import '#lib/i18n/calboard.ts';
  import { tick, untrack } from 'svelte';
  import { calDates, type CalMark } from '#lib/contract/calendar.ts';
  import { shownMonth } from '#lib/calendar/grid.ts';
  import { bestDays, dayName, dayTally, daysMarked, monthHolidays, myMark, type DayTally } from '#lib/calendar/summary.ts';
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { monthLabel } from '#lib/i18n/month.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import BestDays from './BestDays.svelte';
  import BulkFill from './BulkFill.svelte';
  import DayCell from './DayCell.svelte';
  import DayDetail from './DayDetail.svelte';
  import MonthGrid from './MonthGrid.svelte';
  import MonthStepper from './MonthStepper.svelte';
  import NamePick from './NamePick.svelte';
  import Progress from './Progress.svelte';
  import SaveStatus from './SaveStatus.svelte';
  import WhoRow from './WhoRow.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  let { sync }: { sync: CalSync } = $props();
  const today = $derived(dayKey(minuteNow()));
  const data = $derived(sync.data);
  const dates = $derived(calDates(data.months));
  let stepped = $state<string | null>(null);
  const month = $derived(shownMonth(data.months, stepped, today));
  const name = $derived(data.members.find((m) => m.id === sync.me)?.name ?? null);
  const input = $derived(sync.mode === 'input' && !!sync.me);
  const holidays = $derived(monthHolidays(month));
  const best = $derived(input ? [] : bestDays(data, dates, today));
  const marked = $derived(daysMarked(data.marks[sync.me ?? '']));

  let picking = $state(false);
  let detail = $state(false);
  let day = $state('');

  let el = $state<HTMLElement>();

  const word = (v: CalMark | '') => t(v ? `calboard.mark.${v}` : 'calboard.mark.none');
  function labelOf(d: string, mine: CalMark | '', n: DayTally) {
    const date = dayName(d, today);
    if (input) return t('calboard.day.input', { date, mark: word(mine) });
    return t('calboard.day.results', { date, counts: n.none === data.members.length ? t('calboard.nobody') : t('calboard.counts', { ...n }) });
  }

  /** The focus on `sel` once drawn (the button tapped may be gone: never lost to the page). */
  const focusOn = (sel: string) => void tick().then(() => el?.querySelector<HTMLElement>(sel)?.focus());
  function pickName(id: string | null) {
    sync.setMe(id);
    // (名前を外す: 名前を選んで入力 back)
    if (!id) focusOn('[data-cal-pick]');
  }
  function edit() {
    saying = null;
    sync.edit();
  }
  /** 完了's days, said once what was waiting has gone (or couldn't); not state: the effect below only follows the status. */
  let saying: number | null = null;
  /** 完了: the results, what's waiting sent now (the focus kept on the slot, 入力を変更 now). */
  function done() {
    const n = marked;
    sync.done();
    if (sync.status === 'saving') saying = n;
    else say(sync.status, n);
    focusOn('[data-cal-edit]');
  }
  /** Sent: 「n日を入力しました」, none marked nothing; offline: they go once back online; failed: the status line's
   *  もう一度 says it. */
  function say(st: CalSync['status'], n: number) {
    if (st === 'offline' && sync.unsent) toasts.show(t('calboard.sentOffline', { n: sync.unsent }), 4000, { low: true });
    else if (st !== 'failed' && n) toasts.show(t('calboard.sent', { n }), 2600, { low: true });
  }
  $effect(() => {
    const st = sync.status;
    if (saying === null || st === 'saving') return;
    const n = saying;
    saying = null;
    untrack(() => say(st, n));
  });
  function openDay(d: string) {
    day = d;
    detail = true;
  }
</script>

<div class="board" data-cal-board data-mode={sync.mode} bind:this={el}>
  <WhoRow {name} {input} marked={marked > 0} onpick={() => (picking = true)} onedit={edit} ondone={done} />
  <MonthStepper months={data.months} {month} label={monthLabel(month, { long: true })} onstep={(m) => (stepped = m)}><SaveStatus {sync} /></MonthStepper>
  <MonthGrid {month}>
    {#snippet cell(d)}
      {@const n = dayTally(data, d)}
      {@const mine = myMark(data, sync.me, d)}
      <DayCell date={d} {today} mode={input ? 'input' : 'results'} tally={n} {mine} label={labelOf(d, mine, n)} onclick={() => (input ? sync.tap(d) : openDay(d))} />
    {/snippet}
  </MonthGrid>
  {#if holidays}<p class="hol" data-cal-holidays><Phrases text={t('calboard.holidays', { list: holidays })} /></p>{/if}
  {#if input}
    <BulkFill {sync} {month} hint={!marked} />
  {:else}
    <div class="below">
      <BestDays days={best} onopen={openDay} />
      <Progress {data} />
    </div>
  {/if}
</div>

<NamePick bind:open={picking} {data} me={sync.me} onpick={pickName} />
{#if day}<DayDetail bind:open={detail} date={day} {dates} {data} me={sync.me} title={dayName(day)} onset={(v) => sync.set(day, v)} ongo={(d) => (day = d)} />{/if}

<style>
  .board { display: flex; flex-direction: column; }
  .hol { margin: 10px 0 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); text-align: center; }
  .below { display: grid; gap: 20px; margin-top: 18px; }
</style>
