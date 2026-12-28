<script lang="ts">
  // この月をまとめて (docs/calendar.md "The board", input): under the grid, a heading and four chips that say what they do
  // to the month shown, 未入力を○ · 平日を○ · 土日を○ · 消す (a 空き予定 board's `kinds`: 平日を○ · 土日を○ · 未入力を✕ · 消す),
  // one batch each, then a 取り消す snackbar (undoBanner) that takes it back. (Inline, never a lone button at the foot:
  // that read as "save".)
  import type { CalFill, CalSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { undoBanner } from '#lib/ui-state/toast.svelte.ts';

  let { sync, month, kinds = ['empty-o', 'weekdays-o', 'weekends-o', 'clear'] }: { sync: CalSync; month: string; kinds?: readonly CalFill[] } = $props();

  function fill(kind: CalFill) {
    const before = sync.data;
    sync.fill(kind, month);
    if (sync.data !== before) undoBanner(t('calboard.filled'), () => sync.undo());
  }
</script>

<section class="quick" aria-labelledby="cal-quick" data-cal-bulk>
  <h3 id="cal-quick" class="sec-label">{t('calboard.quick')}</h3>
  <div class="chips">
    {#each kinds as k (k)}
      <button type="button" class="chip s" data-action={k} data-sfx="tick" onclick={() => fill(k)}>{t(`calboard.fill.${k}`)}</button>
    {/each}
  </div>
</section>

<style>
  .quick { display: grid; gap: 8px; justify-items: center; }
  h3 { margin: 0; }
  .chips { justify-content: center; }
</style>
