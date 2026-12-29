<script lang="ts">
  // The members' paste box (a new calendar's way in, 編集's まとめて追加): a name a line (、 and , split too), and under
  // it the names as chips, as they'll be saved, with the count against 30; a twin, a name past 16 characters and anything
  // past the 30th in coral, saying why (they block 作成). `before`: the names already there (編集's rows).
  import { CAL_MEMBERS_MAX } from '#lib/contract/calendar.ts';
  import { t } from '#lib/i18n/index.ts';
  import Phrases from '../ui/Phrases.svelte';
  import { pastedNames } from './api.ts';

  let { text = $bindable(), before = [], label, rows = 6 }: { text: string; before?: readonly string[]; label: string; rows?: number } = $props();

  const names = $derived(pastedNames(text, before));
  const n = $derived(before.length + names.length);
</script>

<div class="paste">
  <label class="fld">
    <span class="fl">{label}</span>
    <textarea class="input" {rows} autocomplete="off" autocapitalize="off" spellcheck="false" bind:value={text} data-cal-paste data-sfx="none"></textarea>
  </label>
  <p class="hint"><Phrases text={t('cal.pasteHint')} /></p>
  {#if names.length}
    <ul class="chips" aria-label={label} data-cal-chips>
      {#each names as c, i (i)}
        <li class="nm" class:bad={!!c.problem} data-cal-chip={c.problem ?? 'ok'}>{c.name}{#if c.problem}<small> · {t(`cal.pb.${c.problem}`)}</small>{/if}</li>
      {/each}
    </ul>
  {/if}
  <p class="n" class:bad={n > CAL_MEMBERS_MAX} data-cal-count={n}><Phrases text={t('cal.count', { n, max: CAL_MEMBERS_MAX })} /></p>
</div>

<style>
  .paste { display: grid; gap: 6px; }
  .fld { display: grid; gap: 6px; }
  .fl { font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  textarea { resize: vertical; min-height: 120px; font: 600 var(--fs-input)/1.5 var(--font-body); }
  .hint { margin: 0; font: 600 var(--fs-s)/1.35 var(--font-ui); color: var(--text-soft); }
  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  /* (a name, not a control: never the kit's .chip button) */
  .nm {
    padding: 4px 10px; border-radius: var(--r-pill); background: var(--c-cream); box-shadow: inset 0 0 0 1.5px var(--stitch);
    font: 700 var(--fs-s)/1.4 var(--font-ui); color: var(--text); overflow-wrap: anywhere;
  }
  .nm.bad { color: var(--coral-text); box-shadow: inset 0 0 0 2px currentColor; }
  .nm small { font: inherit; font-weight: 500; }
  .n { margin: 0; justify-self: end; font: 700 var(--fs-s)/1.2 var(--font-num); font-variant-numeric: tabular-nums; color: var(--text-soft); }
  .n.bad { color: var(--coral-text); }
</style>
