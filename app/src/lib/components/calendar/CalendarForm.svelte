<script lang="ts">
  // カレンダー's form (its sheet's last level; the sheet's verb 作成 / 保存 calls `submit`): 種類 (a new calendar's only:
  // 日程調整 | 空き予定, a line under it saying what it is; fixed once made), タイトル, 月（6か月まで）, then a 日程調整
  // one's members (new: the paste box, MemberPaste; 編集: MemberRows, ids kept through a rename) or a 空き予定 one's
  // 呼びかけ (the name its link greets, the greeting said under it) and 見た目 (魚のテーマ, a switch). A problem (no
  // title, no month, no member, a name in coral) is said under the form on 作成, nothing sent; 保存 dropping members who
  // have marks asks first. Someone else's save in between (`stale`): the calendar read again and said, this form's
  // changes kept where theirs didn't touch the same part, else the form as the calendar now is.
  import { untrack } from 'svelte';
  import '#lib/i18n/calboard.ts';
  import { CAL_NAME_MAX, CAL_TITLE_MAX, calName, type CalDef, type CalMarks, type CalType } from '#lib/contract/calendar.ts';
  import type { ShareRow } from '#lib/contract/share.ts';
  import { t } from '#lib/i18n/index.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import ConfirmSheet from '../ui/ConfirmSheet.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import { guardForm } from '../ui/discard.svelte.ts';
  import MonthChips from './MonthChips.svelte';
  import MemberPaste from './MemberPaste.svelte';
  import MemberRows from './MemberRows.svelte';
  import { getCal, pastedNames, rowProblems, saveCal, takeBulk, type CalDraft, type MemberRow } from './api.ts';
  import { failText } from '../shares/api.ts';
  import { rowMarked } from '#lib/calendar/summary.ts';

  interface Base { cal: CalDef; marks: CalMarks }
  interface Props {
    /** The calendar edited (null: a new one). */
    base: Base | null;
    thisMonth: string;
    onsaved: (cal: CalDef, share: ShareRow | null) => void;
    /** The calendar read again after a stale save (the page under it shows it too). */
    onfresh: (cal: CalDef, marks: CalMarks, share: ShareRow | null) => void;
    /** The calendar was deleted meanwhile. */
    ongone: (id: string) => void;
  }
  let { base: start, thisMonth, onsaved, onfresh, ongone }: Props = $props();

  const rowsOf = (cal: CalDef): MemberRow[] => cal.members.map((m) => ({ k: m.id, id: m.id, name: m.name }));
  let base = $state.raw<Base | null>(untrack(() => start));
  let title = $state(untrack(() => start?.cal.title ?? ''));
  let months = $state<string[]>(untrack(() => [...(start?.cal.months ?? [])]));
  let paste = $state('');
  let rows = $state<MemberRow[]>(untrack(() => (start ? rowsOf(start.cal) : [])));
  let type = $state<CalType>(untrack(() => start?.cal.opts.type ?? 'poll'));
  let to = $state(untrack(() => start?.cal.opts.to ?? ''));
  let fish = $state(untrack(() => start?.cal.opts.theme === 'fish'));
  /** 編集's まとめて追加 box (only ever holding names in a 日程調整 one's 編集). */
  let bulk = $state('');
  let busy = $state(false);
  /** Drawn (‹ ✕ unmount it while a save's re-read is out: nothing is then said or written for a form not there). */
  let live = true;
  $effect(() => () => void (live = false));
  /** 作成 tapped with a problem: it's said. */
  let tried = $state(false);

  const editing = $derived(!!base);
  const avail = $derived(type === 'avail');
  const toName = $derived(calName(to));

  type Parts = Omit<CalDraft, 'id' | 'upd'>;
  const PARTS = ['title', 'months', 'members', 'opts'] as const;
  type Part = (typeof PARTS)[number];
  /** A new calendar's parts before anything's typed. */
  const EMPTY: Parts = { title: '', months: [], members: [], opts: { type: 'poll', theme: 'plain', to: '' } };
  /** What 作成 / 保存 sends (the names cleaned as the relay cleans them). */
  const draft = (): Parts => ({
    title: title.trim(),
    months,
    members: avail ? [] : editing ? rows.map((r) => (r.id ? { id: r.id, name: calName(r.name) } : { name: calName(r.name) })) : pastedNames(paste).map((c) => ({ name: c.name })),
    opts: avail ? { type, theme: fish ? 'fish' : 'plain', to: toName } : { type, theme: 'plain', to: '' }
  });
  /** The parts `a` changes from `b` (compared as text; a 空き予定 one's members never: its one row is the relay's). */
  function changes(a: Parts, b: Parts): Part[] {
    const key = (p: Parts) => [p.title, p.months.join(), JSON.stringify(p.opts.type === 'avail' ? [] : p.members.map((m) => [m.id, m.name])), JSON.stringify(p.opts)];
    const ka = key(a), kb = key(b);
    return PARTS.filter((_, i) => ka[i] !== kb[i]);
  }

  export const dirty = (): boolean => changes(draft(), base?.cal ?? EMPTY).length > 0 || bulk.trim() !== '';
  guardForm(dirty);

  /** What stops 作成 / 保存, in words (null: nothing). */
  const problem = $derived.by(() => {
    if (!title.trim()) return 'cal.need.title';
    if (!months.length) return 'cal.need.months';
    if (avail) return null;
    const names = editing ? rowProblems(rows) : pastedNames(paste).map((c) => c.problem);
    if (names.some(Boolean)) return 'cal.need.fix';
    if (bulk.trim()) return 'cal.need.bulk';
    if (!names.length) return 'cal.need.members';
    return null;
  });

  /** Members who go and have marks (保存 asks first). */
  const goneMarked = $derived.by(() => {
    const b = base;
    return b && !avail ? b.cal.members.filter((m) => !rows.some((r) => r.id === m.id) && rowMarked(b.marks[m.id])) : [];
  });
  let asking = $state(false);

  let bulkN = 0;
  export function submit(): void {
    if (busy) return;
    // (names still in まとめて追加: the sound ones go in as rows, never lost to 保存; the flagged stay in it, said)
    if (bulk.trim()) ({ rows, bulk } = takeBulk(rows, bulk, () => `b${++bulkN}`));
    tried = true;
    if (problem) return;
    if (goneMarked.length) asking = true;
    else void send();
  }
  async function send() {
    asking = false;
    busy = true;
    const was = base;
    const r = await saveCal({ ...draft(), ...(was ? { id: was.cal.id, upd: was.cal.upd } : {}) });
    const why = r.ok || r.error !== 'bad_request' ? undefined : r.detail;
    // (stale: busy till it's read again, else a second 保存 sends the old upd and comes back stale too)
    if (was && why === 'stale') {
      await stale(was);
      return void (busy = false);
    }
    busy = false;
    if (r.ok) onsaved(r.cal, r.share);
    else if (was && why === 'gone') ongone(was.cal.id);
    else toasts.show(failText(r, t, { cap: 'cal.cap', offline: 'cal.offline', other: 'cal.saveFailed' }), 2600, { low: true });
  }
  /** Someone else saved first: read it again; this form's changes kept where theirs didn't change the same part,
   *  else the form as the calendar now is. */
  async function stale(was: Base) {
    const r = await getCal(was.cal.id);
    if (!r.ok) return void (live && toasts.show(t('cal.saveFailed'), 2600, { low: true }));
    // (the form gone: the page under still shows the calendar as it now is)
    if (!live) return onfresh(r.cal, r.marks, r.share);
    const theirs = changes(r.cal, was.cal), mine = changes(draft(), was.cal);
    const clash = mine.some((k) => theirs.includes(k));
    const take = (k: Part) => clash || !mine.includes(k);
    if (take('title')) title = r.cal.title;
    if (take('months')) months = [...r.cal.months];
    if (take('members')) rows = rowsOf(r.cal);
    if (take('opts')) ((to = r.cal.opts.to), (fish = r.cal.opts.theme === 'fish'));
    base = { cal: r.cal, marks: r.marks };
    tried = false;
    onfresh(r.cal, r.marks, r.share);
    toasts.show(t('cal.stale'), 4000);
  }
</script>

<form class="form" data-cal-form={editing ? 'edit' : 'new'} data-cal-type={type} onsubmit={(e) => (e.preventDefault(), submit())} aria-busy={busy}>
  {#if !editing}
    <section class="sec" aria-labelledby="cal-f-type">
      <h3 id="cal-f-type" class="sec-label">{t('cal.fType')}</h3>
      <Segmented items={[{ id: 'poll', label: t('cal.type.poll') }, { id: 'avail', label: t('cal.type.avail') }]} value={type} label={t('cal.fType')} attr="cal-type" onpick={(v) => (type = v)} />
      <p class="note" data-cal-type-note><Phrases text={t(avail ? 'cal.type.availNote' : 'cal.type.pollNote')} /></p>
    </section>
  {/if}
  <section class="sec">
    <label class="fld">
      <span class="sec-label">{t('cal.fTitle')}</span>
      <input class="input" type="text" required enterkeyhint="done" maxlength={CAL_TITLE_MAX} placeholder={t(avail ? 'cal.fTitleHintAvail' : 'cal.fTitleHint')} bind:value={title} data-cal-title data-sfx="none" />
    </label>
    {#if avail}<p class="note" data-cal-title-note><Phrases text={t('cal.titleNoteAvail')} /></p>{/if}
  </section>
  <section class="sec" aria-labelledby="cal-f-months">
    <h3 id="cal-f-months" class="sec-label">{t('cal.fMonths')}</h3>
    <MonthChips bind:value={months} {thisMonth} />
  </section>
  {#if avail}
    <section class="sec">
      <label class="fld">
        <span class="sec-label">{t('cal.fTo')}</span>
        <input class="input" type="text" enterkeyhint="done" maxlength={CAL_NAME_MAX} placeholder={t('cal.fToHint')} bind:value={to} data-cal-to data-sfx="none" />
      </label>
      <p class="note" data-cal-hi><Phrases text={toName ? t('cal.toNote', { line: t('calboard.hi', { name: toName }) }) : t('cal.toNone')} /></p>
    </section>
    <section class="sec" aria-labelledby="cal-f-look">
      <h3 id="cal-f-look" class="sec-label">{t('cal.fLook')}</h3>
      <button type="button" class="prow" role="switch" aria-checked={fish} data-cal-fish data-sfx={fish ? 'toggle-off' : 'toggle-on'} onclick={() => (fish = !fish)}>
        <span class="prl">{t('cal.fish')}<small>{t('cal.fishNote')}</small></span>
        <span class="sw" aria-hidden="true"><i></i></span>
      </button>
    </section>
  {:else}
    <section class="sec" aria-labelledby="cal-f-members">
      <h3 id="cal-f-members" class="sec-label">{t('cal.fMembers')}</h3>
      {#if editing}<MemberRows bind:rows bind:bulk />{:else}<MemberPaste bind:text={paste} label={t('cal.paste')} />{/if}
    </section>
  {/if}
  {#if tried && problem}<p class="pb" role="alert" data-cal-problem={problem}><Phrases text={t(problem)} /></p>{/if}
</form>

<ConfirmSheet bind:open={asking} name="cal.remove" title={t('cal.removeAsk', { names: goneMarked.map((m) => m.name).join('、') })} verb={t('cal.save')} danger focusNo yes="cal-remove-yes" onyes={() => void send()}>
  <p class="ask" data-cal-remove-ask><Phrases text={t('cal.removeNote')} /></p>
</ConfirmSheet>

<style>
  .form { display: grid; gap: 18px; }
  .sec { display: grid; gap: 8px; }
  .fld { display: grid; gap: 8px; }
  .sec-label { margin: 0; }
  .pb { margin: 0; font: 700 var(--fs-s)/1.4 var(--font-ui); color: var(--coral-text); }
  .note { margin: 0 4px; font: 600 var(--fs-s)/1.45 var(--font-body); color: var(--text-soft); }
  .ask { margin: 0; padding: 4px 16px 12px; }
</style>
