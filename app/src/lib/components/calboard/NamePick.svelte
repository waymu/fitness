<script lang="ts">
  // 名前を選ぶ (docs/calendar.md "The viewer"): a paper sheet of the names we set, nothing to type in but a search, so a
  // friend only ever picks one of ours (a pick: input). With a name kept, first 名前を外す (a shared phone; closing the
  // sheet is "just looking"); a search (16 px) past 8 names, matched after NFKC and case-folding (calNameKey); 52 px
  // rows, each saying whether that name has answered (入力済み leaf, 未入力 soft: the board's one word on who has), ✓ on
  // the pick. The list scrolls inside.
  // Searching (the keyboard up, or a search typed), 名前を外す steps aside for more rows; with the keyboard up the search
  // and the list fit the part above it (--kb-h) and are kept there as one (data-kb-scroll). (Never on the field's blur:
  // a tap on a name blurs it first, and the rows mustn't move under the finger.) A pick closes it (navNoDraft: the
  // search is no draft).
  import { calNameKey, type CalData } from '#lib/contract/calendar.ts';
  import { rowMarked } from '#lib/calendar/summary.ts';
  import { t } from '#lib/i18n/index.ts';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Sheet from '#lib/components/ui/Sheet.svelte';

  let { open = $bindable(), data, me, onpick }: { open: boolean; data: CalData; me: string | null; onpick: (id: string | null) => void } = $props();
  const SEARCH_FROM = 8;
  let q = $state('');
  $effect(() => {
    if (open) q = '';
  });
  const searching = $derived(q.trim() !== '');
  const hits = $derived.by(() => {
    const k = calNameKey(q.trim());
    return k ? data.members.filter((m) => calNameKey(m.name).includes(k)) : data.members;
  });
  const pick = (id: string | null) => {
    open = false;
    onpick(id);
  };
</script>

<Sheet bind:open title={t('calboard.pick.title')} name="cal-name">
  <div class="pick" class:searching class:roomy={searching || me === null} data-cal-names data-kb-scroll>
    {#if me !== null}
      <button type="button" class="row view" data-cal-name="" data-sfx="tick" onclick={() => pick(null)}><span class="nm">{t('calboard.pick.none')}</span></button>
    {/if}
    {#if data.members.length > SEARCH_FROM}
      <label class="search"><Icon name="search" size={18} /><input class="input" type="search" bind:value={q} placeholder={t('calboard.pick.search')} aria-label={t('calboard.pick.search')} enterkeyhint="search" autocomplete="off" data-sfx="none" data-cal-search /></label>
    {/if}
    <ul class="list">
      {#each hits as m (m.id)}
        {@const done = rowMarked(data.marks[m.id])}
        <li><button type="button" class="row" aria-current={me === m.id || undefined} data-cal-name={m.id} data-sfx="tick" onclick={() => pick(m.id)}>
          <span class="nm">{m.name}</span><span class="st" class:done data-cal-answered={done ? 'yes' : 'no'}>{t(done ? 'calboard.pick.done' : 'calboard.none')}</span><span class="ck">{#if me === m.id}<Icon name="check" size={20} />{/if}</span>
        </button></li>
      {:else}
        <li class="none">{t('calboard.pick.noHit')}</li>
      {/each}
    </ul>
  </div>
</Sheet>

<style>
  .pick { display: grid; gap: 8px; }
  .row {
    appearance: none; border: 0; width: 100%; min-height: 52px; padding: 0 14px; display: flex; align-items: center; gap: 10px;
    background: var(--card); color: var(--text); text-align: start; cursor: pointer; font: 700 var(--fs-body)/1.2 var(--font-ui);
  }
  .row:active { background: var(--hl); }
  .view { border-radius: var(--r-row); box-shadow: var(--sh-lip-s); color: var(--text-soft); }
  .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .st { flex: none; font: 500 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .st.done { font-weight: 700; color: var(--leaf-text); }
  .ck { flex: none; width: 20px; display: flex; color: var(--leaf-text); }
  .search { position: sticky; top: 64px; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 0 12px; border-radius: var(--r-row); background: var(--card); box-shadow: inset 0 0 0 2px var(--edge); color: var(--text-soft); }
  .search input { flex: 1; min-width: 0; border: 0; background: none; box-shadow: none; padding: 12px 0; font-size: var(--fs-input); color: var(--text); outline: none; }
  .list {
    list-style: none; margin: 0; padding: 0; border-radius: var(--r-row); box-shadow: var(--sh-lip-s); overflow: hidden auto; overscroll-behavior: contain;
    --room: min(70vh, calc(var(--vh-fill) - var(--ui-top) - 220px)); max-height: var(--room);
  }
  /* (searching, or no name to forget: 名前を外す's 60 px the list's; the keyboard up: what's above it, less the title bar and the search) */
  .searching .view, :global(dialog[data-kb-open]) .view { display: none; }
  .roomy .list { max-height: calc(var(--room) + 60px); }
  :global(dialog[data-kb-open]) .list { max-height: max(104px, calc(var(--kb-h) - 140px)); }
  .list li + li { border-top: 1.5px dashed var(--stitch); }
  .none { padding: 16px; text-align: center; font-size: var(--fs-s); color: var(--text-soft); background: var(--card); }
</style>
