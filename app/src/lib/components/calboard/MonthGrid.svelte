<script lang="ts">
  // A board's month (Board, AvailBoard): 月…日 (土 sky, 日 coral) over the weeks, 7 columns, Monday first, 58 px rows (a
  // five-week month above the fold at 375×667; `row` taller for a cell's three lines). Each day drawn by `cell`; a day
  // of the months around it left empty. Under it, one rhythm for both boards: the board's key (`key`, its spans), then
  // the month's holidays (the one cue for them beside the colour).
  import '#lib/i18n/calboard.ts';
  import type { Snippet } from 'svelte';
  import { calWeeks } from '#lib/calendar/grid.ts';
  import { monthHolidays } from '#lib/calendar/summary.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  let { month, row = 58, cell, key = null }: { month: string; row?: number; cell: Snippet<[string]>; key?: Snippet | null } = $props();
  const holidays = $derived(monthHolidays(month));
  const weeks = $derived(calWeeks(month));
  const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
</script>

<div class="cal">
  <div class="wk" aria-hidden="true">{#each WEEK as n (n)}<span class:sat={n === 6} class:sun={n === 7}>{i18n.locale === 'ja' ? t(`weekday.${n}`) : t(`weekday.${n}`).slice(0, 2)}</span>{/each}</div>
  <div class="grid" data-cal-grid>
    {#each weeks as w, wi (wi)}
      <div class="week" style:height="{row}px">
        {#each w as d, ci (ci)}
          {#if d}{@render cell(d)}{:else}<span></span>{/if}
        {/each}
      </div>
    {/each}
  </div>
</div>
{#if key}<p class="key" data-cal-key>{@render key()}</p>{/if}
{#if holidays}<p class="hol" data-cal-holidays><Phrases text={t('calboard.holidays', { list: holidays })} /></p>{/if}

<style>
  .wk { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; height: 20px; margin-top: 4px; align-items: center; text-align: center; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .wk .sat { color: var(--sky-text); }
  .wk .sun { color: var(--coral-text); }
  .grid { display: grid; gap: 4px; }
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 4px; }
  .key { margin: 10px 0 0; display: flex; justify-content: center; flex-wrap: wrap; gap: 4px 16px; font: 700 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); }
  .key > :global(span) { display: inline-flex; align-items: center; gap: 6px; }
  .key + .hol { margin-top: 4px; }
  .hol { margin: 10px 0 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); text-align: center; }

</style>
