<script lang="ts">
  // 入力状況 (docs/calendar.md "The board", results): one row, 入力済み 21 / 30人 · 未入力 9人 ›, opening a paper sheet of
  // the names still to answer (chips); everyone in, 全員入力済みです and no sheet.
  import type { CalData } from '#lib/contract/calendar.ts';
  import { answered } from '#lib/calendar/summary.ts';
  import { t } from '#lib/i18n/index.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import Sheet from '#lib/components/ui/Sheet.svelte';
  import NameChips from './NameChips.svelte';

  let { data }: { data: CalData } = $props();
  const a = $derived(answered(data));
  let open = $state(false);
</script>

<div class="card dense" data-cal-progress>
  {#if a.todo.length}
    <button type="button" class="row" aria-haspopup="dialog" data-cal-todo-open data-sfx="open" onclick={() => (open = true)}>
      <span class="l"><Phrases text={t('calboard.answered', { n: a.done.length, m: data.members.length })} /></span>
      <span class="r">{t('calboard.todo', { n: a.todo.length })}</span>
      <span class="chev" aria-hidden="true"></span>
    </button>
  {:else}
    <div class="row"><span class="l"><Phrases text={t('calboard.everyone')} /></span></div>
  {/if}
</div>

<Sheet bind:open title={t('calboard.todo', { n: a.todo.length })} name="cal-todo">
  <div class="todo" data-cal-todo><NameChips names={a.todo} /></div>
</Sheet>

<style>
  .l { flex: 1; min-width: 0; font: 700 var(--fs-body)/1.3 var(--font-ui); }
  .r { flex: none; font: 600 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .todo { padding-bottom: 8px; }
</style>
