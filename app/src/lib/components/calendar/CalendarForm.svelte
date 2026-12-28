<script lang="ts">
  // カレンダー's form (its sheet's last level; the sheet's verb 作成 / 保存 calls `submit`): 種類 (a new calendar's only:
  // 日程調整 | 空き予定, a line under it saying what it is; fixed once made), タイトル, 月（6か月まで）, then a 日程調整 one's
  // members, or a 空き予定 one's 呼びかけ (the name its link greets: 「陽菜、会いたいよ！」, said under it) and 見た目 (魚の
  // テーマ, a switch). A new calendar's members come from the paste box (a name a line, the chips under it); 編集's are
  // rows that keep each member's id (a rename keeps its marks), with ＋ and まとめて追加. A problem (no title, no month,
  // no member, a name in coral) is said under the form on 作成, nothing sent. 保存 that drops members who have marks
  // asks first (「{names}の入力も削除されます」). Someone else's save in between (`stale`): the calendar read again and
  // said (他の人が変更しました…), this form's own changes kept where the other's didn't touch, else the form as it now is.
  import { untrack } from 'svelte';
  import '#lib/i18n/calboard.ts';
  import { CAL_NAME_MAX, CAL_TITLE_MAX, calName, type CalDef, type CalMarks, type CalOpts, type CalType } from '#lib/contract/calendar.ts';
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

  export interface Base { cal: CalDef; marks: CalMarks }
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
  let bulk = $state('');
  let busy = $state(false);
  /** Drawn (‹ ✕ unmount it while a save's re-read is out: nothing is then said or written for a form not there). */
  let live = true;
  $effect(() => () => void (live = false));
  /** 作成 tapped with a problem: it's said. */
  let tried = $state(false);

  const editing = $derived(!!base);
  const avail = $derived(type === 'avail');
  const membersOut = (): CalDraft['members'] =>
    avail ? [] : editing ? rows.map((r) => (r.id ? { id: r.id, name: calName(r.name) } : { name: calName(r.name) })) : pastedNames(paste).map((c) => ({ name: c.name }));
  const optsOut = (): CalOpts => (avail ? { type, theme: fish ? 'fish' : 'plain', to: calName(to) } : { type, theme: 'plain', to: '' });
  /** The greeting as the link will say it (none: no name). */
  const hi = $derived(calName(to) ? t('calboard.hi', { name: calName(to) }) : '');
  const sameMembers = (a: readonly { id?: string; name: string }[], b: readonly { id?: string; name: string }[]) =>
    a.length === b.length && a.every((m, i) => m.id === b[i].id && m.name === b[i].name);
  const titleChanged = (b: Base | null) => title.trim() !== (b?.cal.title ?? '');
  const monthsChanged = (b: Base | null) => months.join() !== (b?.cal.months ?? []).join();
  const membersChanged = (b: Base | null) => !avail && (b ? !sameMembers(membersOut(), b.cal.members) : paste.trim() !== '');
  const optsChanged = (b: Base | null) => JSON.stringify(optsOut()) !== JSON.stringify(b?.cal.opts ?? { type: 'poll', theme: 'plain', to: '' });

  export const dirty = (): boolean => titleChanged(base) || monthsChanged(base) || membersChanged(base) || optsChanged(base) || (!avail && bulk.trim() !== '');
  guardForm(dirty);

  /** What stops 作成 / 保存, in words (null: nothing). */
  const problem = $derived.by(() => {
    if (!title.trim()) return 'cal.need.title';
    if (!months.length) return 'cal.need.months';
    if (avail) return null;
    const bad = editing ? rowProblems(rows).some(Boolean) : pastedNames(paste).some((c) => c.problem);
    if (bad) return 'cal.need.fix';
    if (editing && bulk.trim()) return 'cal.need.bulk';
    if (!(editing ? rows.length : pastedNames(paste).length)) return 'cal.need.members';
    return null;
  });

  /** Members who go and have marks (保存 asks first). */
  const goneMarked = $derived.by(() => {
    if (!base || avail) return [];
    const kept = new Set(rows.map((r) => r.id).filter(Boolean));
    return base.cal.members.filter((m) => !kept.has(m.id) && rowMarked(base!.marks[m.id]));
  });
  let asking = $state(false);

  let bulkN = 0;
  /** 編集's まとめて追加 box still holding names: the sound ones added as rows (never lost to 保存), the flagged ones
   *  left in it, said. */
  function bulkToRows() {
    if (!editing || avail || !bulk.trim()) return;
    ({ rows, bulk } = takeBulk(rows, bulk, () => `b${++bulkN}`));
  }

  export function submit(): void {
    if (busy) return;
    bulkToRows();
    tried = true;
    if (problem) return;
    if (goneMarked.length) asking = true;
    else void send();
  }
  async function send() {
    asking = false;
    busy = true;
    const d: CalDraft = { title: title.trim(), months, members: membersOut(), opts: optsOut(), ...(base ? { id: base.cal.id, upd: base.cal.upd } : {}) };
    const r = await saveCal(d);
    // (stale: busy till it's read again, else a second 保存 sends the old upd and comes back stale too)
    if (base && !r.ok && r.error === 'bad_request' && r.detail === 'stale') {
      await stale(base);
      busy = false;
      return;
    }
    busy = false;
    if (r.ok) return onsaved(r.cal, r.share);
    if (base && r.error === 'bad_request' && r.detail === 'gone') return ongone(base.cal.id);
    toasts.show(failText(r, t, { cap: 'cal.cap', offline: 'cal.offline', other: 'cal.saveFailed' }), 2600, { low: true });
  }
  /** Someone else saved first: read it again; this form's changes kept where theirs didn't change the same thing,
   *  else the form as the calendar now is. */
  async function stale(was: Base) {
    const r = await getCal(was.cal.id);
    if (!r.ok) return void (live && toasts.show(t('cal.saveFailed'), 2600, { low: true }));
    // (the form gone: the page under still shows the calendar as it now is)
    if (!live) return onfresh(r.cal, r.marks, r.share);
    const now: Base = { cal: r.cal, marks: r.marks };
    const theirs = { title: r.cal.title !== was.cal.title, months: r.cal.months.join() !== was.cal.months.join(), members: !sameMembers(r.cal.members, was.cal.members), opts: JSON.stringify(r.cal.opts) !== JSON.stringify(was.cal.opts) };
    const mine = { title: titleChanged(was), months: monthsChanged(was), members: membersChanged(was), opts: optsChanged(was) };
    const clash = (theirs.title && mine.title) || (theirs.months && mine.months) || (theirs.members && mine.members) || (theirs.opts && mine.opts);
    if (clash || !mine.title) title = r.cal.title;
    if (clash || !mine.months) months = [...r.cal.months];
    if (clash || !mine.members) rows = rowsOf(r.cal);
    if (clash || !mine.opts) ((to = r.cal.opts.to), (fish = r.cal.opts.theme === 'fish'));
    base = now;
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
      <p class="note" data-cal-hi><Phrases text={hi ? t('cal.toNote', { line: hi }) : t('cal.toNone')} /></p>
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
