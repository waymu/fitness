<script lang="ts">
  // カレンダー's sheet, the menu tile's page (docs/calendar.md): three levels, the list (CalendarList), a calendar
  // (LinkCard over calboard/Board, a 空き予定 one's over calboard/AvailBoard marking our row; ⋯ 編集 · 削除, 削除 asked
  // first: it takes everyone's marks) and the form (CalendarForm). Online only (the relay's actions, never queued);
  // read again at each opening.
  import { untrack } from 'svelte';
  import '#lib/i18n/calendar.ts';
  import { calDataOf, calShareDays, type CalDef, type CalMarks } from '#lib/contract/calendar.ts';
  import { calSync, type CalSync } from '#lib/calendar/sync.svelte.ts';
  import Board from '../calboard/Board.svelte';
  import AvailBoard from '../calboard/AvailBoard.svelte';
  import { availMember } from '#lib/calendar/avail.ts';
  import FullTitle from '../calboard/FullTitle.svelte';
  import { appIO, calStore } from './appIO.ts';
  import type { ShareRow } from '#lib/contract/share.ts';
  import { localDateAt } from '#lib/time/dates.ts';
  import { t } from '#lib/i18n/index.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { minuteNow } from '#lib/time/clock.ts';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import { online } from '#lib/ui-state/online.svelte.ts';
  import { cue } from '#lib/sound/cues.ts';
  import Sheet from '../ui/Sheet.svelte';
  import ConfirmSheet from '../ui/ConfirmSheet.svelte';
  import NavBar from '../ui/NavBar.svelte';
  import ToolButton from '../ui/ToolButton.svelte';
  import LoadError from '../ui/LoadError.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import CalendarList from './CalendarList.svelte';
  import CalendarForm from './CalendarForm.svelte';
  import LinkCard from './LinkCard.svelte';
  import { delCal, getCal, listCals, liveOf, type CalListed } from './api.ts';
  import { failText, makeShare } from '../shares/api.ts';

  let { open = $bindable() }: { open: boolean } = $props();

  const now = $derived(minuteNow().getTime());
  const thisMonth = $derived(localDateAt(now).slice(0, 7));

  type Level = { k: 'cal'; id: string } | { k: 'form'; id: string | null };
  /** A read that failed (null: none; what's there shown, else 読み込み中…). */
  type Failed = 'offline' | 'failed' | null;
  const failedOf = (r: { error: string }): Failed => (r.error === 'offline' ? 'offline' : 'failed');
  let sheet: { guard(run: () => void): void; close(): void } | undefined = $state();
  let form: { submit(): void; dirty(): boolean } | undefined = $state();
  let body: HTMLElement | undefined = $state();
  let root: HTMLElement | undefined = $state();

  let cals = $state.raw<CalListed[] | null>(null);
  let listFailed = $state<Failed>(null);
  /** The calendar open (its level's): as `cal_get` read it, its link the newest live one. */
  let shown = $state.raw<{ cal: CalDef; marks: CalMarks; share: ShareRow | null } | null>(null);
  let shownFailed = $state<Failed>(null);

  const titleOf = (id: string | null) => (id && (shown?.cal.id === id ? shown.cal.title : cals?.find((c) => c.id === id)?.title)) || '';
  const levels: NavLevels<Level> = new NavLevels<Level>({
    scroller: () => body,
    root: () => root,
    title: (l) => (!l ? t('cal.title') : l.k === 'cal' ? titleOf(l.id) : l.id ? t('cal.editTitle') : t('cal.new')),
    dirty: (l) => l.k === 'form' && !!form?.dirty(),
    ask: (run) => (sheet ? sheet.guard(run) : run())
  });
  const top = $derived(levels.top);

  async function load() {
    listFailed = null;
    if (!online.current) return void (listFailed = 'offline');
    const r = await listCals();
    if (r.ok) cals = r.cals;
    else listFailed = failedOf(r);
  }
  /** The open calendar's board (its marks saved as they're tapped: lib/calendar/sync.svelte.ts), one a calendar. */
  let sync = $state.raw<CalSync | null>(null);
  function stop() {
    sync?.dispose();
    sync = null;
  }
  /** The board for `shown`: made for a calendar newly read, else handed what was just read (no second cal_get). */
  function board() {
    const d = shown && calDataOf({ ...shown.cal, marks: shown.marks });
    if (!d) return;
    if (sync?.data.id === d.id) return void sync.adopt(d);
    stop();
    // (a disposed board's late gone is no word on the calendar shown now)
    const made: CalSync = calSync(appIO(d.id, () => void (sync === made && gone(d.id))), d, calStore(d.id));
    sync = made;
    // (a 空き予定 one: our one row is the name marking, always)
    const one = d.opts.type === 'avail' ? availMember(d) : null;
    if (one && made.me !== one) made.setMe(one);
  }
  const avail = $derived(shown?.cal.opts.type === 'avail');
  /** The calendar `id`'s page (or its form) is the one shown: a reply for any other is dropped. */
  const showing = (id: string) => !!top && top.id === id;
  // (closed, or back on the list: the board's saving and polling stop; its unsent marks stay in its store)
  $effect(() => {
    if (!open || !top) untrack(stop);
  });
  $effect(() => () => untrack(stop));

  async function read(id: string) {
    shownFailed = null;
    if (!online.current) return void (shownFailed = 'offline');
    const r = await getCal(id);
    // (‹ before it landed, or another calendar opened since: not this one's page any more)
    if (top?.k !== 'cal' || top.id !== id) return;
    if (r.ok) {
      shown = { cal: r.cal, marks: r.marks, share: r.share };
      board();
    } else if (r.error === 'bad_request' && r.detail === 'gone') gone(id);
    else shownFailed = failedOf(r);
  }
  // Each opening: the list read again, at the list's level.
  $effect(() => {
    if (open) untrack(() => (levels.reset(), (shown = null), void load()));
  });

  /** A calendar gone (削除, here or on another phone): its board stopped, its kept name and unsent marks dropped from
   *  this phone, out of the list; its page or form left for the list. True when it was the one shown. */
  function drop(id: string): boolean {
    if (sync?.data.id === id) stop();
    calStore(id).clear();
    cals = (cals ?? []).filter((c) => c.id !== id);
    if (shown?.cal.id === id) shown = null;
    if (!showing(id)) return false;
    levels.backTo(0);
    return true;
  }
  /** Deleted meanwhile (another phone's 削除: found opening it, saving its form, or by its board): said if shown. */
  const gone = (id: string) => void (drop(id) && toasts.show(t('cal.gone'), 2600, { low: true }));
  /** The list's row of a calendar as it now is (a new one first). */
  function put(cal: CalDef, share: ShareRow | null) {
    const row: CalListed = { ...cal, share };
    cals = cals?.some((c) => c.id === cal.id) ? cals.map((c) => (c.id === cal.id ? row : c)) : [row, ...(cals ?? [])];
  }
  function openCal(id: string) {
    if (shown?.cal.id !== id) shown = null;
    levels.go({ k: 'cal', id }, `[data-cal-row="${id}"]`);
    void read(id);
  }
  const newCal = () => levels.go({ k: 'form', id: null }, cals?.length ? '[data-cal-add]' : '[data-cal-new]');
  function saved(cal: CalDef, share: ShareRow | null) {
    const edited = shown?.cal.id === cal.id ? shown : null;
    shown = { cal, marks: edited?.marks ?? {}, share };
    shownFailed = null;
    put(cal, share);
    // (a new one: its page in the form's place, ‹ back to the list; an edit: back to its page; the form left while it
    // saved: no move)
    if (top?.k === 'form' && edited) levels.backTo(levels.depth - 1);
    else if (top?.k === 'form') levels.swap({ k: 'cal', id: cal.id });
    if (!showing(cal.id)) return;
    // (a new one's board from what the save answered; an edit's page read again, its board with it)
    if (edited) void read(cal.id);
    else board();
  }
  /** The calendar read again after a stale save (the form's): the page under it, and its board, as it now is. */
  function refreshed(cal: CalDef, marks: CalMarks, share: ShareRow | null) {
    shown = { cal, marks, share };
    put(cal, share);
    if (sync?.data.id === cal.id) board();
  }

  let linkBusy = $state(false);
  async function makeLink() {
    const s = shown;
    if (!s || linkBusy) return;
    linkBusy = true;
    const r = await makeShare({ kind: 'calendar', ref: s.cal.id, days: calShareDays(s.cal.months, Date.now()) });
    linkBusy = false;
    if (!r.ok) return void toasts.show(failText(r, t, { cap: 'cal.linkCap', offline: 'cal.offline', other: 'cal.saveFailed' }), 2600, { low: true });
    // (another calendar opened meanwhile: its link only the list's; the page shown is that one's)
    if (shown?.cal.id === s.cal.id) shown = { ...shown, share: r.row };
    put(s.cal, r.row);
  }

  // ---- ⋯ 編集 · 削除, and 削除's ask
  let actsOpen = $state(false);
  let delOpen = $state(false);
  function act(id: string) {
    if (!shown) return;
    if (id === 'edit') levels.go({ k: 'form', id: shown.cal.id }, '[data-cal-more]');
    else if (id === 'delete') delOpen = true;
  }
  async function remove() {
    const s = shown;
    delOpen = false;
    if (!s) return;
    const r = await delCal(s.cal.id);
    if (!r.ok) return void toasts.show(t(r.error === 'offline' ? 'cal.delOffline' : 'cal.delFailed'), 2600, { low: true });
    drop(s.cal.id);
    toasts.show(t('cal.deleted'), 2600, { low: true });
  }

  const close = () => (sheet ? sheet.close() : (open = false));
</script>

<!-- a read failed (もう一度 reads again), else on its way -->
{#snippet wait(failed: Failed, retry: () => void)}
  {#if failed === 'offline'}<LoadError offline onretry={retry} data-cal-offline />
  {:else if failed}<LoadError onretry={retry} data-cal-failed />
  {:else}<p class="none" aria-busy="true"><Phrases text={t('cal.loading')} /></p>{/if}
{/snippet}

{#snippet tools()}
  {#if !top && cals?.length}
    <ToolButton icon="plus" label={t('cal.new')} sfx="open" data-cal-add onclick={newCal} />
  {:else if top?.k === 'cal' && shown}
    <ToolButton icon="more" label={t('cal.acts', { title: shown.cal.title })} popup sfx="open" data-cal-more onclick={() => (actsOpen = true)} />
  {/if}
{/snippet}

<Sheet bind:this={sheet} bind:open tunes label={t('cal.title')} variant="full" name="calendar"
  verb={top?.k === 'form' ? { label: t(top.id ? 'cal.save' : 'cal.create'), onclick: () => form?.submit(), hook: 'cal-save' } : undefined}>
  <div class="cs" data-calendar data-level={top?.k ?? 'list'} bind:this={root}>
    <div class="top"><NavBar pad title={levels.title} depth={levels.depth} backTo={levels.under} onback={() => (cue('back'), levels.back())} sfx="self"
      closes={t('cal.title')} onclose={close} trailing={tools} /></div>
    <div class="scroll sheet-scroll" bind:this={body}>
      <div class="lvls">
        {#key levels.key}
          <div class="lvl" in:levelMotion={levels} out:levelMotion={levels}>
            {#if top?.k === 'form'}
              <CalendarForm bind:this={form} base={top.id ? shown : null} {thisMonth} onsaved={saved} onfresh={refreshed} ongone={gone} />
            {:else if top?.k === 'cal'}
              {#if shown && !shownFailed}
                <FullTitle title={shown.cal.title} {root} />
                {#if avail || sync?.mode !== 'input'}<LinkCard share={liveOf(shown.share, now)} title={shown.cal.title} busy={linkBusy} onmake={() => void makeLink()} />{/if}
                {#if sync}{#if avail}<AvailBoard {sync} edit />{:else}<Board {sync} />{/if}{/if}
              {:else}
                {@render wait(shownFailed, () => void read(top.id))}
              {/if}
            {:else if cals && !listFailed}
              <CalendarList {cals} {now} onopen={openCal} onnew={newCal} />
            {:else}
              {@render wait(listFailed, () => void load())}
            {/if}
          </div>
        {/key}
      </div>
    </div>
  </div>
</Sheet>

<ActionSheet bind:open={actsOpen} name="cal.acts" title={shown?.cal.title ?? ''} onpick={act}
  groups={[[{ id: 'edit', label: t('cal.edit'), icon: 'edit', hook: 'cal-act-edit' }], [{ id: 'delete', label: t('cal.delete'), icon: 'trash', danger: true, hook: 'cal-act-delete', swap: true }]]} />
<!-- 削除: it takes the link and everyone's marks, and can't be undone (a confirm, not an undo) -->
<ConfirmSheet bind:open={delOpen} name="cal.delete" title={t('cal.delAsk', { title: shown?.cal.title ?? '' })} verb={t('cal.delete')} danger focusNo yes="cal-delete-yes" onyes={() => void remove()}>
  <p class="ask" data-cal-delete-ask><Phrases text={t('cal.delBody')} /></p>
</ConfirmSheet>

<style>
  .cs { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .top { flex: none; background-color: var(--surface); }
  .scroll { flex: 1; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; padding: 6px 12px 24px; }
  .lvls { position: relative; display: flex; flex-direction: column; }
  .lvl { display: grid; align-content: start; gap: 14px; }
  .none { margin: 0 4px; font: 700 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); }
  .ask { margin: 0; padding: 4px 16px 12px; }
</style>
