<script lang="ts">
  // The board's who row (docs/calendar.md "The board"): no name yet, one wide primary button 名前を選んで入力; with one,
  // the name (▾: the picker; 入力中 over it while marking) and one slot that enters and leaves the task in the same
  // place: 入力する (green; no marks yet) or 入力を変更 in the results, 完了 (green) while marking. One button whose words
  // change, so the focus stays on it across 完了.
  import { t } from '#lib/i18n/index.ts';

  interface Props { name: string | null; input: boolean; marked: boolean; onpick: () => void; onedit: () => void; ondone: () => void }
  let { name, input, marked, onpick, onedit, ondone }: Props = $props();
</script>

<div class="row">
  {#if name === null}
    <button type="button" class="btn" aria-haspopup="dialog" data-cal-pick data-sfx="tick" onclick={onpick}>{t('calboard.pick')}</button>
  {:else}
    <button type="button" class="me" aria-haspopup="dialog" aria-label={t('calboard.who', { name })} data-cal-me data-sfx="tick" onclick={onpick}>
      <span class="nm">{#if input}<small aria-hidden="true">{t('calboard.marking')}</small>{/if}<b>{name}</b></span><span class="chev down" aria-hidden="true"></span>
    </button>
    <button type="button" class="btn small go" class:paper={!input && marked} data-cal-done={input || undefined} data-cal-edit={input ? undefined : marked ? 'change' : 'new'}
      data-sfx={input ? 'confirm' : 'tick'} onclick={input ? ondone : onedit}>{t(input ? 'calboard.done' : marked ? 'calboard.change' : 'calboard.edit')}</button>
  {/if}
</div>

<style>
  .row { display: flex; align-items: center; gap: 8px; height: 52px; }
  .row .btn { margin: 0; min-height: 44px; }
  .me {
    appearance: none; border: 0; flex: 1; min-width: 0; height: 44px; padding: 0 10px 0 14px; display: flex; align-items: center; gap: 6px;
    border-radius: var(--r-btn); background: var(--ctl); color: var(--text); box-shadow: var(--sh-ctl-s); cursor: pointer;
    font: 700 var(--fs-body)/1.15 var(--font-ui); text-align: start;
  }
  .nm { flex: 1; min-width: 0; display: grid; }
  .nm > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nm b { font-weight: inherit; }
  .nm small { font: 600 var(--fs-s)/1.1 var(--font-ui); color: var(--text-soft); }
  .me:active { box-shadow: var(--sh-ctl-s-press); transform: translateY(2px); }
  /* (the slot one width whatever it says: entering and leaving from the same place) */
  .go { flex: none; min-width: 112px; padding: 0 14px; white-space: nowrap; }
</style>
