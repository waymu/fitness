<script lang="ts">
  // A board's month (Board, AvailBoard): 月…日 (土 sky, 日 coral) over the weeks, 7 columns, Monday first, 58 px rows (a
  // whole month above the fold at 375×667). Each day drawn by `cell`; a day of the months around it by `blank` (its place
  // counted from the top left), else left empty. `fish`: the fish theme's look, the weekdays and the days on the month's
  // grid lines (2px; FishScene's seaVars).
  import type { Snippet } from 'svelte';
  import { calWeeks } from '#lib/calendar/grid.ts';
  import { i18n, t } from '#lib/i18n/index.ts';

  let { month, cell, blank, fish = false }: { month: string; cell: Snippet<[string]>; blank?: Snippet<[number]>; fish?: boolean } = $props();
  const weeks = $derived(calWeeks(month));
  const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
</script>

<div class="cal" class:fish>
  <div class="wk" aria-hidden="true">{#each WEEK as n (n)}<span class:sat={n === 6} class:sun={n === 7}>{i18n.locale === 'ja' ? t(`weekday.${n}`) : t(`weekday.${n}`).slice(0, 2)}</span>{/each}</div>
  <div class="grid" data-cal-grid>
    {#each weeks as w, wi (wi)}
      <div class="week">
        {#each w as d, ci (ci)}
          {#if d}{@render cell(d)}{:else if blank}{@render blank(wi + ci)}{:else}<span></span>{/if}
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
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 4px; height: 58px; }

  .fish { margin-top: 8px; display: grid; gap: 2px; overflow: hidden; border: 2px solid var(--grid-line); border-radius: 14px; background: var(--grid-line); }
  .fish .wk { gap: 2px; height: auto; margin: 0; font: 800 var(--fs-s)/1 var(--fish-font); color: #1f3a6b; }
  .fish .wk span { padding: 6px 0; background: var(--head-bg); }
  .fish .wk .sat { color: #2a56a8; background: #eef4ff; }
  .fish .wk .sun { color: #d8344a; background: #fff0f2; }
  .fish .grid, .fish .week { gap: 2px; }
  .fish .week { height: auto; grid-template-rows: auto; }
</style>
