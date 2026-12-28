<script lang="ts">
  // The input's foot (docs/calendar.md "The board"), under the grid: the hint (タップで and `cycle`, a tap's marks in
  // turn), then この月をまとめて, a heading and chips that say what they do to the month shown (未入力を○ · 平日を○ · 土日を○ ·
  // 消す; a 空き予定 board's `kinds` 平日を○ · 土日を○ · 未入力を✕ · 消す), one batch each, then a 取り消す snackbar
  // (undoBanner) that takes it back. (Inline, never a lone button at the foot: that read as "save".)
  import type { CalMark } from '#lib/contract/calendar.ts';
  import type { CalFill, CalSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { undoBanner } from '#lib/ui-state/toast.svelte.ts';
  import Mark from './Mark.svelte';

  interface Props { sync: CalSync; month: string; hint?: boolean; cycle?: readonly CalMark[]; kinds?: readonly CalFill[] }
  let { sync, month, hint = true, cycle = ['o', 'a', 'x'], kinds = ['empty-o', 'weekdays-o', 'weekends-o', 'clear'] }: Props = $props();

  function fill(kind: CalFill) {
    const before = sync.data;
    sync.fill(kind, month);
    if (sync.data !== before) undoBanner(t('calboard.filled'), () => sync.undo());
  }
</script>

<div class="tools">
  {#if hint}
    <p class="hint" data-cal-hint><span class="tap">{t('calboard.tap')} {#each cycle as v (v)}<Mark {v} />{' → '}{/each}{t('calboard.mark.none')}</span></p>
  {/if}
  <section class="quick" aria-labelledby="cal-quick" data-cal-bulk>
    <h3 id="cal-quick" class="sec-label">{t('calboard.quick')}</h3>
    <div class="chips">
      {#each kinds as k (k)}
        <button type="button" class="chip s" data-action={k} data-sfx="tick" onclick={() => fill(k)}>{t(`calboard.fill.${k}`)}</button>
      {/each}
    </div>
  </section>
</div>

<style>
  .tools { display: grid; justify-items: center; gap: 14px; margin-top: 14px; }
  .hint { margin: 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); }
  .tap { display: inline-flex; align-items: center; gap: 4px; }
  .quick { display: grid; gap: 8px; justify-items: center; }
  h3 { margin: 0; }
  .chips { justify-content: center; }
</style>
