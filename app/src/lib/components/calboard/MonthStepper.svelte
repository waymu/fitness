<script lang="ts">
  // The board's month (docs/calendar.md "The board"): ‹ 2027年1月 › (said when stepped) with the kit's discs (32 in a 44
  // hit; an end's glyph faded); a
  // gold dot on a disc (`cue`) when a 候補日 lies that way (said in its label). Under the label `children`: the board's
  // one status line when something's wrong, laid over the row's foot (the month stays put, nothing under it moves).
  import type { Snippet } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import { monthLabel } from '#lib/i18n/month.ts';
  import Icon from '#lib/components/ui/Icon.svelte';

  interface Props { months: readonly string[]; month: string; cue?: { prev: boolean; next: boolean }; onstep: (m: string) => void; children?: Snippet }
  let { months, month, cue, onstep, children }: Props = $props();
  const i = $derived(months.indexOf(month));
  const say = (k: 'prev' | 'next') => t(`calboard.month.${k}`) + (cue?.[k] ? t('calboard.bestThere') : '');
</script>

<div class="step" data-month={month}>
  <button type="button" class="disc" aria-label={say('prev')} aria-disabled={i <= 0 || undefined} data-month-prev data-cue={cue?.prev || undefined} data-sfx="tick" onclick={() => i > 0 && onstep(months[i - 1])}><Icon name="back" size={20} />{#if cue?.prev}<i class="cue" aria-hidden="true"></i>{/if}</button>
  <div class="mid">
    <h3 aria-live="polite">{monthLabel(month, { long: true })}</h3>
    {@render children?.()}
  </div>
  <button type="button" class="disc" aria-label={say('next')} aria-disabled={i >= months.length - 1 || undefined} data-month-next data-cue={cue?.next || undefined} data-sfx="tick" onclick={() => i < months.length - 1 && onstep(months[i + 1])}><Icon name="chevron-right" size={20} />{#if cue?.next}<i class="cue" aria-hidden="true"></i>{/if}</button>
</div>

<style>
  .step { display: flex; align-items: center; justify-content: space-between; gap: 4px; height: 44px; }
  /* (the month always centred: the status line laid over the row's foot, never moving it) */
  .mid { flex: 1; min-width: 0; align-self: stretch; position: relative; display: grid; place-items: center; }
  h3 { margin: 0; font: 700 var(--fs-talk)/1.1 var(--font-ui); }
  .cue { position: absolute; top: 5px; right: 5px; width: 10px; height: 10px; border-radius: 50%; background: var(--c-yuzu); box-shadow: 0 0 0 1.5px var(--c-yuzu-lip); }
</style>
