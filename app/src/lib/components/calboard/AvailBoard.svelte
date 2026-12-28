<script lang="ts">
  // A 空き予定 calendar's board (docs/calendar.md "空き予定"): our one row, ○ or ✕ a day, large, no counts. The app's
  // page marks it (`edit`: a tap cycles ○ → ✕ → 未入力, この月をまとめて under it, the saving's status line under the
  // month); the friends' link only shows it. Top to bottom: the month stepper, 月…日, the month's grid (7 columns), the key
  // (○ 空いてる n日 · ✕ 予定あり n日), the month's holidays, then (marking) the hint and the chips. `fish`: the fish theme
  // (the viewer's, lib/calendar/fish.ts loaded with its link): its colours, each day's fish, flowers on the days outside
  // the month. `month`: the one stepped to (bindable: the fish scene's sea follows it). `pad`: the page's sides.
  import '#lib/i18n/calboard.ts';
  import type { CalMark } from '#lib/contract/calendar.ts';
  import { calDates } from '#lib/contract/calendar.ts';
  import { AVAIL_NEXT, availCount, availMark } from '#lib/calendar/avail.ts';
  import { calWeeks, dayCol, shownMonth } from '#lib/calendar/grid.ts';
  import { jpHoliday } from '#lib/calendar/jpHolidays.ts';
  import { dayName } from '#lib/calendar/summary.ts';
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { md } from '#lib/i18n/format.ts';
  import { monthLabel } from '#lib/i18n/month.ts';
  import { pick } from '#lib/i18n/pair.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import AvailDay from './AvailDay.svelte';
  import BulkFill from './BulkFill.svelte';
  import Mark from './Mark.svelte';
  import MonthStepper from './MonthStepper.svelte';
  import SaveStatus from './SaveStatus.svelte';

  type FishKit = typeof import('#lib/calendar/fish.ts');
  interface Props { sync: CalSync; edit?: boolean; pad?: boolean; month?: string | null; fish?: FishKit | null }
  let { sync, edit = false, pad = false, month = $bindable(null), fish = null }: Props = $props();
  const L = $derived(i18n.locale);
  const today = $derived(dayKey(minuteNow()));
  const data = $derived(sync.data);
  const shown = $derived(shownMonth(data.months, month, today));
  const weeks = $derived(calWeeks(shown));
  const n = $derived(availCount(data, shown));
  const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
  const holidays = $derived(calDates([shown]).flatMap((d) => { const h = jpHoliday(d); return h ? [`${md(d)} ${pick(h, L)}`] : []; }));

  const word = (v: CalMark | '') => (v === 'a' ? t('calboard.mark.a') : v ? t(`calboard.avail.${v}`) : t(edit ? 'calboard.mark.none' : 'calboard.avail.none'));
  const label = (d: string, v: CalMark | '') => t('calboard.avail.day', { date: d === today ? `${dayName(d)}${t('calboard.today')}` : dayName(d), mark: word(v) });
  const tap = (d: string) => sync.set(d, AVAIL_NEXT[availMark(data, d)]);
</script>

<div class="board" class:pad class:fish={!!fish} data-cal-board data-cal-type="avail" data-mode={edit ? 'input' : 'view'}>
  <MonthStepper months={data.months} month={shown} label={monthLabel(shown, { long: true })} onstep={(m) => (month = m)}>{#if edit}<SaveStatus {sync} />{/if}</MonthStepper>
  <div class="cal">
    <div class="wk" aria-hidden="true">{#each WEEK as w (w)}<span class:sat={w === 6} class:sun={w === 7}>{L === 'ja' ? t(`weekday.${w}`) : t(`weekday.${w}`).slice(0, 2)}</span>{/each}</div>
    <div class="grid" data-cal-grid>
      {#each weeks as wk, wi (wi)}
        <div class="week">
          {#each wk as d, ci (ci)}
            {#if d}
              {@const v = availMark(data, d)}
              <AvailDay date={d} mark={v} col={dayCol(d)} holiday={!!jpHoliday(d)} today={d === today} past={d < today} label={label(d, v)} {edit}
                onclick={() => tap(d)} fish={fish?.fishSrc(d, true)} />
            {:else if fish}
              <span class="blank" aria-hidden="true"><svg viewBox="0 0 40 40"><g fill="none" stroke={fish.FLOWERS[(wi + ci) % fish.FLOWERS.length]} stroke-width="2.5">
                {#each [0, 72, 144, 216, 288] as a (a)}<ellipse cx="20" cy="9" rx="6" ry="9" transform="rotate({a} 20 20)" />{/each}<circle cx="20" cy="20" r="4" /></g></svg></span>
            {:else}<span></span>{/if}
          {/each}
        </div>
      {/each}
    </div>
  </div>
  <p class="key" data-cal-key>
    <span data-key="o"><span class="mk o"><Mark v="o" /></span>{t('calboard.avail.o')}{#if n.o}<b>{t('calboard.avail.days', { n: n.o })}</b>{/if}</span>
    <span data-key="x"><span class="mk x"><Mark v="x" /></span>{t('calboard.avail.x')}{#if n.x}<b>{t('calboard.avail.days', { n: n.x })}</b>{/if}</span>
  </p>
  {#if holidays.length}<p class="hol" data-cal-holidays><Phrases text={t('calboard.holidays', { list: holidays.join(' · ') })} /></p>{/if}
  {#if edit}
    <div class="tools">
      <p class="hint" data-cal-hint><span class="tap">{t('calboard.tap')} <Mark v="o" /> → <Mark v="x" /> → {t('calboard.mark.none')}</span></p>
      <BulkFill {sync} month={shown} kinds={['weekdays-o', 'weekends-o', 'empty-x', 'clear']} />
    </div>
  {/if}
</div>

<style>
  .board { display: flex; flex-direction: column; }
  .pad { padding: 0 calc(12px + var(--safe-right)) calc(var(--safe-bottom) + 32px) calc(12px + var(--safe-left)); }
  .wk { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; height: 20px; margin: 4px 0; align-items: center; text-align: center; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .wk .sat { color: var(--sky-text); }
  .wk .sun { color: var(--coral-text); }
  .grid { display: grid; gap: 4px; }
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 4px; height: 58px; }
  .key { margin: 12px 0 0; display: flex; justify-content: center; flex-wrap: wrap; gap: 4px 16px; font: 700 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); }
  .key > span { display: inline-flex; align-items: center; gap: 4px; }
  .key b { font-weight: inherit; color: var(--text); }
  .mk { display: flex; font-size: 18px; }
  .mk.o { color: var(--leaf-text); }
  .hol { margin: 8px 0 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); text-align: center; }
  .tools { display: grid; justify-items: center; gap: 14px; margin-top: 14px; }
  .hint { margin: 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); }
  .tap { display: inline-flex; align-items: center; gap: 4px; }

  /* ---- the fish theme: the month in the sign's brown, the weekdays and the days on the month's grid lines (2px), the key
     a white pill, ○ rose and ✕ navy */
  .fish { --fish-font: 'Hiragino Maru Gothic ProN', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', system-ui, sans-serif; font-family: var(--fish-font); }
  .fish :global(.step h3) { font-family: var(--fish-font); font-weight: 800; color: #5a3a1e; }
  .fish .cal { margin-top: 8px; display: grid; gap: 2px; overflow: hidden; border: 2px solid var(--grid-line, #a8d8ee); border-radius: 14px; background: var(--grid-line, #a8d8ee); }
  .fish .wk { gap: 2px; height: auto; margin: 0; font: 800 var(--fs-s)/1 var(--fish-font); color: #1f3a6b; }
  .fish .wk span { padding: 6px 0; background: var(--head-bg, #e8f6fc); }
  .fish .wk .sat { color: #2a56a8; background: #eef4ff; }
  .fish .wk .sun { color: #d8344a; background: #fff0f2; }
  .fish .grid, .fish .week { gap: 2px; }
  .fish .week { height: auto; grid-template-rows: auto; }
  .blank { display: grid; place-items: center; min-height: 68px; aspect-ratio: 1 / 1.1; background: #fff; }
  .blank svg { width: 46%; max-width: 44px; opacity: .8; }
  .fish .key { align-self: center; margin-top: 10px; padding: 6px 14px; border: 2px solid #e3d3ab; border-radius: 999px; background: #fff; color: #5c5040; font-family: var(--fish-font); }
  .fish .key b { color: #1f3a6b; }
  .fish .mk.o { color: #e8506a; }
  .fish .mk.x { color: #2a56a8; }
  .fish .hol { color: #d8344a; font-family: var(--fish-font); font-weight: 700; }
</style>
