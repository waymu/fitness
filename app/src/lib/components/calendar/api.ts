// カレンダー's member side (docs/sharing.md for its link; the relay's `cal_*` actions: online only, never queued, as 共有's), the
// words a calendar's card says (its months, its link), and the members' paste box read into names (the chip preview:
// each name's problem, the count against CAL_MEMBERS_MAX). Plain TS, unit-tested.
import { post, type ApiResult } from '#lib/sync/transport.ts';
import { CAL_MEMBERS_MAX, CAL_NAME_MAX, calName, calNameKey, calOptsOf, type CalCell, type CalData, type CalDef, type CalMarks, type CalOpts } from '#lib/contract/calendar.ts';
import type { ShareRow } from '#lib/contract/share.ts';
import { monthName } from '#lib/i18n/month.ts';
import { i18n } from '#lib/i18n/index.ts';

/** A calendar as the list has it: its settings, how many marked, its newest live link. */
export type CalListed = CalDef & { n: number; share: ShareRow | null };
/** What 作成 / 保存 sends: `id` and `upd` an edit's (the relay refuses a stale `upd`: 'stale'; a type changed: 'type');
 *  a 空き予定 one's `members` none (its one row the relay's). */
export interface CalDraft { id?: string; upd?: string; title: string; months: string[]; members: { id?: string; name: string }[]; opts: CalOpts }

/** A calendar as read, its options as the contract reads them (none, from a relay before them: 予定調整). */
const optsIn = <T extends { opts?: unknown }>(c: T): T & { opts: CalOpts } => ({ ...c, opts: calOptsOf(c.opts) });

export const listCals = async (): Promise<ApiResult<{ cals: CalListed[] }>> => {
  const r = await post<{ cals: CalListed[] }>('cal_list', {});
  return r.ok ? { ...r, cals: (r.cals ?? []).map(optsIn) } : r;
};
export const getCal = async (id: string): Promise<ApiResult<{ cal: CalDef; marks: CalMarks; share: ShareRow | null }>> => {
  const r = await post<{ cal: CalDef; marks: CalMarks; share: ShareRow | null }>('cal_get', { id });
  return r.ok ? { ...r, cal: optsIn(r.cal) } : r;
};
export const saveCal = async (d: CalDraft): Promise<ApiResult<{ cal: CalDef; share: ShareRow | null }>> => {
  const r = await post<{ cal: CalDef; share: ShareRow | null }>('cal_save', { ...d });
  return r.ok ? { ...r, cal: optsIn(r.cal) } : r;
};
export const delCal = (id: string): Promise<ApiResult<object>> => post('cal_del', { id });
export const markCal = (id: string, m: string, c: CalCell[], keepalive = false): Promise<ApiResult<{ data: CalData }>> => post('cal_mark', { id, m, c }, keepalive ? { keepalive } : {});

/** A calendar's months in words, by year: `1月・2月（2027）`, `12月（2026）・1月（2027）`; `Jan · Feb 2027`. */
export function monthsText(months: readonly string[], locale = i18n.locale): string {
  const years = new Map<string, string[]>();
  for (const m of [...months].sort()) years.set(m.slice(0, 4), [...(years.get(m.slice(0, 4)) ?? []), monthName(Number(m.slice(5, 7)), { locale })]);
  return [...years].map(([y, ms]) => (locale === 'ja' ? `${ms.join('・')}（${y}）` : `${ms.join(' · ')} ${y}`)).join(locale === 'ja' ? '・' : ', ');
}

/** A name the paste box gave and what's wrong with it, if anything: another's twin (calNameKey), past CAL_NAME_MAX
 *  characters, past CAL_MEMBERS_MAX names. */
export interface PastedName { name: string; problem: 'dup' | 'long' | 'over' | null }
/** The paste box read: a name a line (or split at 、 , ，), each cleaned (contract/calendar.ts calName, the relay's rule), the empty ones dropped. `before`:
 *  names already there (編集's rows: a twin of one is a twin). */
export function pastedNames(text: string, before: readonly string[] = []): PastedName[] {
  const keys = new Set(before.map((n) => calNameKey(calName(n))));
  const names = text.split(/[\n\r、,，]+/).map(calName).filter(Boolean);
  return names.map((name, i) => {
    const k = calNameKey(name), dup = keys.has(k);
    keys.add(k);
    return { name, problem: dup ? 'dup' : [...name].length > CAL_NAME_MAX ? 'long' : before.length + i >= CAL_MEMBERS_MAX ? 'over' : null };
  });
}

/** A member row of 編集 (`k` its key on screen; `id` a kept member's). */
export interface MemberRow { k: string; id?: string; name: string }
/** The まとめて追加 box taken: its sound names added as rows (`key` each one's), the flagged ones left in it. */
export function takeBulk(rows: readonly MemberRow[], bulk: string, key: () => string): { rows: MemberRow[]; bulk: string } {
  const names = pastedNames(bulk, rows.map((r) => r.name));
  return { rows: [...rows, ...names.filter((c) => !c.problem).map((c) => ({ k: key(), name: c.name }))], bulk: names.filter((c) => c.problem).map((c) => c.name).join('\n') };
}
/** Each row's problem (its name cleaned: calName): empty, another's twin (the later one), past CAL_NAME_MAX
 *  characters; else null. */
export function rowProblems(rows: readonly { name: string }[]): ('empty' | 'dup' | 'long' | null)[] {
  const seen = new Set<string>();
  return rows.map(({ name }) => {
    const s = calName(name);
    if (!s) return 'empty';
    const k = calNameKey(s), dup = seen.has(k);
    seen.add(k);
    return dup ? 'dup' : [...s].length > CAL_NAME_MAX ? 'long' : null;
  });
}
