<script lang="ts">
  // A 空き予定 calendar's board (docs/calendar.md "空き予定"): our one row, ○ or ✕ a day, large, no counts. The app's
  // page marks it (`edit`: a tap cycles ○ → ✕ → 未入力, この月をまとめて under it, the saving's status line under the
  // month); the friends' link only shows it. Top to bottom: the month stepper, the month (MonthGrid), the key (○ 空いてる
  // n日 · ✕ 予定あり n日), the month's holidays, then (marking) the hint and the chips (BulkFill). `fish`: the fish theme
  // (the viewer's, lib/calendar/fish.ts loaded with its link): its colours, each day's fish, flowers on the days outside
  // the month (the font and the sea's colours FishScene's). `month`: the one stepped to (bindable: the fish scene's sea
  // follows it).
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

  type FishKit = typeof import('#lib/calendar/fish.ts');
  interface Props { sync: CalSync; edit?: boolean; month?: string | null; fish?: FishKit | null }
  let { sync, edit = false, month = $bindable(null), fish = null }: Props = $props();
  const today = $derived(dayKey(minuteNow()));
  const data = $derived(sync.data);
  const shown = $derived(shownMonth(data.months, month, today));
  const n = $derived(availCount(data, shown));
  const holidays = $derived(monthHolidays(shown));

  const word = (v: CalMark | '') => (v === 'a' ? t('calboard.mark.a') : v ? t(`calboard.avail.${v}`) : t(edit ? 'calboard.mark.none' : 'calboard.avail.none'));
</script>

<div class="board" class:fish={!!fish} data-cal-board data-cal-type="avail" data-mode={edit ? 'input' : 'view'}>
  <MonthStepper months={data.months} month={shown} label={monthLabel(shown, { long: true })} onstep={(m) => (month = m)}>{#if edit}<SaveStatus {sync} />{/if}</MonthStepper>
  <MonthGrid month={shown} fish={!!fish}>
    {#snippet cell(d)}
      {@const v = availMark(data, d)}
      <AvailDay date={d} {today} mark={v} label={t('calboard.avail.day', { date: dayName(d, today), mark: word(v) })} {edit}
        onclick={() => sync.set(d, AVAIL_NEXT[v])} fish={fish?.fishSrc(d, true)} />
    {/snippet}
    {#snippet blank(i)}
      {#if fish}
        <span class="blank" aria-hidden="true"><svg viewBox="0 0 40 40"><g fill="none" stroke={fish.FLOWERS[i % fish.FLOWERS.length]} stroke-width="2.5">
          {#each [0, 72, 144, 216, 288] as a (a)}<ellipse cx="20" cy="9" rx="6" ry="9" transform="rotate({a} 20 20)" />{/each}<circle cx="20" cy="20" r="4" /></g></svg></span>
      {:else}<span></span>{/if}
    {/snippet}
  </MonthGrid>
  <p class="key" data-cal-key>
    <span data-key="o"><span class="mk o"><Mark v="o" /></span>{t('calboard.avail.o')}{#if n.o}<b>{t('calboard.avail.days', { n: n.o })}</b>{/if}</span>
    <span data-key="x"><span class="mk x"><Mark v="x" /></span>{t('calboard.avail.x')}{#if n.x}<b>{t('calboard.avail.days', { n: n.x })}</b>{/if}</span>
  </p>
  {#if holidays}<p class="hol" data-cal-holidays><Phrases text={t('calboard.holidays', { list: holidays })} /></p>{/if}
  {#if edit}<BulkFill {sync} month={shown} cycle={['o', 'x']} kinds={['weekdays-o', 'weekends-o', 'empty-x', 'clear']} />{/if}
</div>

<style>
  .board { display: flex; flex-direction: column; }
  .key { margin: 12px 0 0; display: flex; justify-content: center; flex-wrap: wrap; gap: 4px 16px; font: 700 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); }
  .key > span { display: inline-flex; align-items: center; gap: 4px; }
  .key b { font-weight: inherit; color: var(--text); }
  .mk { display: flex; font-size: 18px; }
  .mk.o { color: var(--leaf-text); }
  .hol { margin: 8px 0 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); text-align: center; }

  /* ---- the fish theme: the month in the sign's brown, the key a white pill, ○ rose and ✕ navy */
  .fish :global(.step h3) { font-family: var(--fish-font); font-weight: 800; color: #5a3a1e; }
  .blank { display: grid; place-items: center; min-height: 68px; aspect-ratio: 1 / 1.1; background: #fff; }
  .blank svg { width: 46%; max-width: 44px; opacity: .8; }
  .fish .key { align-self: center; margin-top: 10px; padding: 6px 14px; border: 2px solid #e3d3ab; border-radius: 999px; background: #fff; color: #5c5040; font-family: var(--fish-font); }
  .fish .key b { color: #1f3a6b; }
  .fish .mk.o { color: #e8506a; }
  .fish .mk.x { color: #2a56a8; }
  .fish .hol { color: #d8344a; font-family: var(--fish-font); font-weight: 700; }
</style>
