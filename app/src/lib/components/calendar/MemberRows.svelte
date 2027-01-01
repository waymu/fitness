<script lang="ts">
  // 編集's members: a row a member (its name's field and ✕, 44px), ＋ メンバーを追加, and a small まとめて追加 box (the
  // paste box: 追加 takes its sound names, the flagged ones stay in it). A member keeps its id through a rename, so its
  // marks stay with it (the note says so). A twin, a name past 16 characters or an empty one in coral (the kit's invalid
  // field, aria-invalid; they block 保存).
  import { tick } from 'svelte';
  import { CAL_MEMBERS_MAX } from '#lib/contract/calendar.ts';
  import { t } from '#lib/i18n/index.ts';
  import Phrases from '../ui/Phrases.svelte';
  import Icon from '../ui/Icon.svelte';
  import MemberPaste from './MemberPaste.svelte';
  import { pastedNames, rowProblems, takeBulk, type MemberRow } from './api.ts';

  let { rows = $bindable(), bulk = $bindable() }: { rows: MemberRow[]; bulk: string } = $props();

  const problems = $derived(rowProblems(rows));
  let box: HTMLElement | undefined = $state();
  let n = 0;
  const key = () => `n${++n}`;

  async function add() {
    if (rows.length >= CAL_MEMBERS_MAX) return;
    const k = key();
    rows = [...rows, { k, name: '' }];
    await tick();
    box?.querySelector<HTMLInputElement>(`[data-cal-member="${k}"] input`)?.focus();
  }
  const remove = (k: string) => (rows = rows.filter((r) => r.k !== k));
  let bulkOpen = $state(false);
  /** (names left in it, 保存's flagged ones: kept in sight) */
  const bulkShown = $derived(bulkOpen || bulk.trim() !== '');
  const addBulk = () => ({ rows, bulk } = takeBulk(rows, bulk, key));
</script>

<div class="rows" bind:this={box}>
  <p class="note"><Phrases text={t('cal.renameNote')} /></p>
  <ul class="list" data-cal-members={rows.length}>
    {#each rows as r, i (r.k)}
      <li class="row" data-cal-member={r.k} data-cal-member-id={r.id}>
        <input class="input" type="text" enterkeyhint="next" autocomplete="off" aria-label={t('cal.memberName', { n: i + 1 })} aria-invalid={!!problems[i]} bind:value={r.name} data-sfx="none" />
        <button type="button" class="icon-btn" aria-label={t('cal.removeMember', { name: r.name || t('cal.memberName', { n: i + 1 }) })} data-cal-member-del data-sfx="tick" onclick={() => remove(r.k)}><Icon name="close" size={20} /></button>
        {#if problems[i]}<small class="pb" data-cal-member-pb={problems[i]}>{t(`cal.pb.${problems[i]}`)}</small>{/if}
      </li>
    {/each}
  </ul>
  <button type="button" class="btn small paper" aria-disabled={rows.length >= CAL_MEMBERS_MAX} data-cal-add-member data-sfx="tick" onclick={() => void add()}><Icon name="plus" />{t('cal.addMember')}</button>
  <button type="button" class="sec-label fold" aria-expanded={bulkShown} data-cal-bulk-open data-sfx="tick" onclick={() => (bulkOpen = !bulkShown)}>{t('cal.bulk')}<span class="chev" aria-hidden="true"></span></button>
  {#if bulkShown}
    <div class="bulk" data-cal-bulk>
      <MemberPaste bind:text={bulk} before={rows.map((r) => r.name)} label={t('cal.paste')} rows={3} />
      <button type="button" class="btn small" aria-disabled={!pastedNames(bulk).length} data-cal-bulk-add data-sfx="confirm" onclick={addBulk}>{t('cal.bulkAdd')}</button>
    </div>
  {/if}
</div>

<style>
  .rows { display: grid; gap: 8px; }
  .note { margin: 0; font: 600 var(--fs-s)/1.45 var(--font-body); color: var(--text-soft); }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .row { display: grid; grid-template-columns: 1fr var(--hit); align-items: center; gap: 4px; }
  .row .input { min-height: var(--hit); }
  .pb { grid-column: 1 / -1; font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--coral-text); }
  .btn { margin: 0; justify-self: start; }
  .bulk { display: grid; gap: 8px; }
</style>
