<script lang="ts">
  // The form's months (月（6か月まで）): a chip a month, six to a row under a heading a year (this year's and next's; a
  // past month only when it's chosen, or was when the form opened), each a toggle (aria-pressed, 44px). A seventh pick
  // takes nothing and says so under the chips.
  import { untrack } from 'svelte';
  import { CAL_MONTHS_MAX } from '#lib/contract/calendar.ts';
  import { t } from '#lib/i18n/index.ts';
  import { monthName } from '#lib/i18n/month.ts';
  import { cue } from '#lib/sound/cues.ts';
  import Phrases from '../ui/Phrases.svelte';

  let { value = $bindable(), thisMonth }: { value: string[]; thisMonth: string } = $props();

  const pad = (n: number) => String(n).padStart(2, '0');
  /** (a past month unpicked stays in sight: tapped again, it's back) */
  const opened = untrack(() => [...value]);
  /** The years shown and their months: this year from this month on, next year whole; a chosen month of any other
   *  time where it falls. */
  const years = $derived.by(() => {
    const y0 = Number(thisMonth.slice(0, 4));
    const all = new Set([...[0, 1].flatMap((d) => Array.from({ length: 12 }, (_, i) => `${y0 + d}-${pad(i + 1)}`)).filter((m) => m >= thisMonth), ...opened, ...value]);
    const by = new Map<string, string[]>();
    for (const m of [...all].sort()) by.set(m.slice(0, 4), [...(by.get(m.slice(0, 4)) ?? []), m]);
    return [...by];
  });
  let full = $state(false);
  function flip(m: string) {
    if (value.includes(m)) {
      value = value.filter((x) => x !== m);
      full = false;
    } else if (value.length >= CAL_MONTHS_MAX) {
      full = true;
      return cue('boop');
    } else value = [...value, m].sort();
    cue('tick');
  }
</script>

<div class="months" data-cal-months={value.length}>
  {#each years as [y, ms] (y)}
    <h4 class="sec-label" id="cal-yr-{y}">{t('cal.year', { y })}</h4>
    <div class="grid" role="group" aria-labelledby="cal-yr-{y}">
      {#each ms as m (m)}
        <button type="button" class="chip big" aria-pressed={value.includes(m)} data-cal-month={m} data-sfx="self" onclick={() => flip(m)}>{monthName(Number(m.slice(5, 7)))}</button>
      {/each}
    </div>
  {/each}
  {#if full}<p class="hint" role="status" data-cal-months-max><Phrases text={t('cal.fMonthsMax')} /></p>{/if}
</div>

<style>
  .months { display: grid; gap: 6px; }
  .sec-label { margin: 4px 4px 0; }
  .grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
  /* (the kit's toggle chip, yuzu when chosen; six to a row: no side padding of its own) */
  .chip { min-width: 0; padding: 0; font-size: var(--fs-s); font-variant-numeric: tabular-nums; }
  .hint { margin: 0; font: 700 var(--fs-s)/1.35 var(--font-ui); color: var(--coral-text); }
</style>
