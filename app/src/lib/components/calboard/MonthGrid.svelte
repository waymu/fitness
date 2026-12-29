<script lang="ts">
  // A board's month (Board, AvailBoard): 月…日 (土 sky, 日 coral) over the weeks, 7 columns, Monday first, 58 px rows (a
  // whole month above the fold at 375×667; `row` taller for a cell's three lines). Each day drawn by `cell`; a day of
  // the months around it left empty.
  import type { Snippet } from 'svelte';
  import { calWeeks } from '#lib/calendar/grid.ts';
  import { i18n, t } from '#lib/i18n/index.ts';

  let { month, row = 58, cell }: { month: string; row?: number; cell: Snippet<[string]> } = $props();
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

<style>
  .wk { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; height: 20px; margin-top: 4px; align-items: center; text-align: center; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .wk .sat { color: var(--sky-text); }
  .wk .sun { color: var(--coral-text); }
  .grid { display: grid; gap: 4px; }
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 4px; }

</style>
