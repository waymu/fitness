<script lang="ts">
  // A board's one status line (docs/calendar.md "The board"), under its month (MonthStepper's children, laid over the
  // row's foot): only what's wrong, offline (n日 unsent) or failed (もう一度); a tap's own result is on the grid at once.
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  let { sync }: { sync: CalSync } = $props();
</script>

<p class="status" role="status" data-cal-status={sync.status}>
  {#if sync.status === 'offline'}{t('calboard.status.offline', { n: sync.unsent })}
  {:else if sync.status === 'failed'}{t('calboard.status.failed')} · <button type="button" class="retry" data-cal-retry data-sfx="tick" onclick={() => sync.retry()}>{t('calboard.status.retry')}</button>{/if}
</p>

<style>
  .status { position: absolute; left: 0; right: 0; bottom: 0; margin: 0; display: flex; align-items: center; justify-content: center; gap: 4px; white-space: nowrap;
    font: 600 var(--fs-s)/14px var(--font-ui); color: var(--text-soft); }
  .status[data-cal-status='failed'] { color: var(--coral-text); }
  .retry { appearance: none; border: 0; background: none; padding: 0 6px; position: relative; height: 14px; font: inherit; color: var(--text); text-decoration: underline; cursor: pointer; }
  /* (its hit 44 tall, the line kept 14) */
  .retry::after { content: ''; position: absolute; inset: -15px 0; }
</style>
