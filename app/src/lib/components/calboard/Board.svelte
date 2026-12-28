<script lang="ts">
  // The calendar board (docs/calendar.md "The board"): the friends' viewer's page and the app's カレンダー sheet's, over
  // a CalSync (lib/calendar/sync.svelte.ts: the data, the name, the mode, the saving). The results are the home; input a
  // task entered from the who row (入力する / 入力を変更, or a name picked) and left by 完了 in the same place, which
  // sends what's waiting and says 「n日を入力しました」 (or, offline, that they go once back online) in a quiet snackbar;
  // left any other way nothing is lost (the saving's own); 完了, the focus stays on the slot. Top to bottom: the who row, the month stepper (its one status line under the month when something's wrong: offline, failed),
  // 月…日, the month's grid (7 columns, 58 px rows: a whole month above the fold at 375×667), the month's holidays (the
  // one cue for them beside the colour), then input: the hint (till my first mark) and この月をまとめて's chips; results:
  // 候補日 and 入力状況's one row. A day tapped: input, my mark cycles; results, its detail. No column per person anywhere:
  // counts, the detail's chips, the searchable picker. `pad`: the page's sides (12 px and the safe areas), where nothing
  // round it pads.
  import '#lib/i18n/calboard.ts';
  import { tick, untrack } from 'svelte';
  import { calDates, type CalMark } from '#lib/contract/calendar.ts';
  import { calWeeks, dayCol, shownMonth } from '#lib/calendar/grid.ts';
  import { jpHoliday } from '#lib/calendar/jpHolidays.ts';
  import { bestDays, dayName, dayTally, daysMarked, myMark } from '#lib/calendar/summary.ts';
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { md } from '#lib/i18n/format.ts';
  import { monthLabel } from '#lib/i18n/month.ts';
  import { pick } from '#lib/i18n/pair.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import BestDays from './BestDays.svelte';
  import BulkFill from './BulkFill.svelte';
  import DayCell from './DayCell.svelte';
  import DayDetail from './DayDetail.svelte';
  import Mark from './Mark.svelte';
  import MonthStepper from './MonthStepper.svelte';
  import NamePick from './NamePick.svelte';
  import Progress from './Progress.svelte';
  import SaveStatus from './SaveStatus.svelte';
  import WhoRow from './WhoRow.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  let { sync, pad = false }: { sync: CalSync; pad?: boolean } = $props();
  const L = $derived(i18n.locale);
  const today = $derived(dayKey(minuteNow()));
  const data = $derived(sync.data);
  const dates = $derived(calDates(data.months));
  let stepped = $state<string | null>(null);
  const month = $derived(shownMonth(data.months, stepped, today));
  const weeks = $derived(calWeeks(month));
  const name = $derived(data.members.find((m) => m.id === sync.me)?.name ?? null);
  const input = $derived(sync.mode === 'input' && !!sync.me);
  const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
  const holidays = $derived(calDates([month]).flatMap((d) => { const h = jpHoliday(d); return h ? [`${md(d)} ${pick(h, L)}`] : []; }));
  const best = $derived(input ? [] : bestDays(data, dates, today));
  const marked = $derived(daysMarked(data.marks[sync.me ?? '']));
  /** The hint till my first mark: then it has done its job. */
  const hint = $derived(input && !marked);

  let picking = $state(false);
  let detail = $state(false);
  let day = $state('');

  let el = $state<HTMLElement>();

  const word = (v: CalMark | '') => t(v ? `calboard.mark.${v}` : 'calboard.mark.none');
  /** A day's spoken name: its date, （今日） today. */
  const spoken = (d: string) => (d === today ? `${dayName(d)}${t('calboard.today')}` : dayName(d));
  function labelOf(d: string, mine: CalMark | '', n: ReturnType<typeof dayTally>) {
    if (input) return t('calboard.day.input', { date: spoken(d), mark: word(mine) });
    return t('calboard.day.results', { date: spoken(d), counts: n.none === data.members.length ? t('calboard.nobody') : t('calboard.counts', { ...n }) });
  }

  function tapDay(d: string) {
    if (!input) return openDay(d);
    sync.tap(d);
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
  /** 完了's days, said once what was waiting has gone (or couldn't). */
  let saying = $state<number | null>(null);
  /** 完了: the results, what's waiting sent now (the focus kept on the slot, 入力を変更 now). */
  function done() {
    saying = marked;
    sync.done();
    focusOn('[data-cal-edit]');
  }
  // (sent: 「n日を入力しました」, none marked nothing; offline: they go once back online; failed: the status line's
  // もう一度 says it)
  $effect(() => {
    const st = sync.status, n = saying;
    if (n === null || st === 'saving') return;
    saying = null;
    const u = untrack(() => sync.unsent);
    if (st === 'offline' && u) toasts.show(t('calboard.sentOffline', { n: u }), 4000, { low: true });
    else if (st !== 'failed' && n) toasts.show(t('calboard.sent', { n }), 2600, { low: true });
  });
  function openDay(d: string) {
    day = d;
    detail = true;
  }
</script>

<div class="board" class:pad data-cal-board data-mode={sync.mode} bind:this={el}>
  <WhoRow {name} {input} marked={marked > 0} onpick={() => (picking = true)} onedit={edit} ondone={done} />
  <MonthStepper months={data.months} {month} label={monthLabel(month, { long: true })} onstep={(m) => (stepped = m)}><SaveStatus {sync} /></MonthStepper>
  <div class="wk" aria-hidden="true">{#each WEEK as n (n)}<span class:sat={n === 6} class:sun={n === 7}>{L === 'ja' ? t(`weekday.${n}`) : t(`weekday.${n}`).slice(0, 2)}</span>{/each}</div>
  <div class="grid" data-cal-grid>
    {#each weeks as w, wi (wi)}
      <div class="week">
        {#each w as d, ci (ci)}
          {#if d}
            {@const n = dayTally(data, d)}
            {@const mine = myMark(data, sync.me, d)}
            <DayCell date={d} mode={input ? 'input' : 'results'} tally={n} {mine} col={dayCol(d)} holiday={!!jpHoliday(d)} today={d === today} past={d < today}
              label={labelOf(d, mine, n)} onclick={() => tapDay(d)} />
          {:else}<span></span>{/if}
        {/each}
      </div>
    {/each}
  </div>
  {#if holidays.length}<p class="hol" data-cal-holidays><Phrases text={t('calboard.holidays', { list: holidays.join(' · ') })} /></p>{/if}
  {#if input}
    <div class="tools">
      {#if hint}
        <p class="hint" data-cal-hint><span class="tap">{t('calboard.tap')}
          <Mark v="o" /> → <Mark v="a" /> → <Mark v="x" /> → {t('calboard.mark.none')}</span></p>
      {/if}
      <BulkFill {sync} {month} />
    </div>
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
  .pad { padding: 0 calc(12px + var(--safe-right)) calc(var(--safe-bottom) + 32px) calc(12px + var(--safe-left)); }
  .wk { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; height: 20px; margin-top: 4px; align-items: center; text-align: center; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .wk .sat { color: var(--sky-text); }
  .wk .sun { color: var(--coral-text); }
  .grid { display: grid; gap: 4px; }
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 4px; height: 58px; }
  .hol { margin: 10px 0 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); text-align: center; }
  .tools { display: grid; justify-items: center; gap: 14px; margin-top: 14px; }
  .hint { margin: 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); }
  .tap { display: inline-flex; align-items: center; gap: 4px; }
  .below { display: grid; gap: 20px; margin-top: 18px; }
</style>
