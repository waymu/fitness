// カレンダー (docs/calendar.md): a calendar of chosen months, of one of two types (CalOpts): 日程調整 (`poll`), the names we
// set, each name's ○/△/✕ a day, friends marking through its share link (contract/share.ts kind `calendar`, `POST
// /share/mark`); 空き予定 (`avail`), one row, ours, ○/✕ a day, friends only seeing it. Shared by the relay
// (relay/src/calendar.ts: the `cal` and `cal_mark` tables, the `cal_*` actions, the friends' writes) and the app (the
// カレンダー sheet, the friends' viewer). Marks are packed: a member's row is, per month, one character a day. Pure.
import type { Who } from '../types.ts';
import { isLocalDate } from './api.ts';
import { isRec } from './guards.ts';
import { isHex } from './hex.ts';
import { SHARE_PRESETS, type SharePreset } from './share.ts';
import { cleanLine } from './text.ts';
import { DAY_MS, ZONE_OFFSET_MS, daysInMonth } from './tokyo.ts';

/** A day's mark: ○ 参加できる · △ 未定 · ✕ 参加できない (空き予定: ○ 空いてる · ✕ 予定あり). */
export type CalMark = 'o' | 'a' | 'x';
/** A name we set; `id` (8 hex) stays across renames. @public (relay/src/calendar.ts, the app) */
export interface CalMember { id: string; name: string }
/** A calendar's type (the header's): `poll` 日程調整 or `avail` 空き予定 (marked in the app only: the relay refuses a
 *  friend's mark). */
export type CalType = 'poll' | 'avail';
/** How friends see a calendar's link: the app's look or the fish one (pub/calendar). */
type CalTheme = 'plain' | 'fish';
/** A calendar's options (`cal.opts`): its type (fixed once made), its theme, and an `avail` one's name its greeting
 *  calls (`to`: 「陽菜、会いたいよ！」; '' none: a `poll` one's always). */
export interface CalOpts { type: CalType; theme: CalTheme; to: string }
/** A calendar as the record keeps it (`cal`): `months` sorted, `members` in their order (an `avail` one's: its one row,
 *  the relay's); `upd` changes on a config edit only (never on a mark). @public (relay/src/calendar.ts, the app) */
export interface CalDef { id: string; title: string; months: string[]; members: CalMember[]; opts: CalOpts; by: Who; at: string; upd: string }
/** A member's marks: per month (YYYY-MM), one character a day ('o' | 'a' | 'x' | '-'), the string's length the month's
 *  days. A month with no mark isn't in it. */
export type CalRow = Record<string, string>;
/** Every member's row, by member id (a member with no mark isn't in it). @public (relay/src/calendar.ts, the app) */
export type CalMarks = Record<string, CalRow>;
/** What friends get (the share snapshot, the mark reply) and the app's board reads: no `by`, no `at`. */
export interface CalData { id: string; title: string; months: string[]; members: CalMember[]; marks: CalMarks; opts: CalOpts; upd: string }
/** One cell of a write: a date and its mark ('' clears). */
export type CalCell = [date: string, v: CalMark | ''];

/** A title's, a calendar's months', members' and a name's characters at most; calendars at most. @public (relay/src/calendar.ts, the app) */
export const CAL_TITLE_MAX = 40, CAL_MONTHS_MAX = 6, CAL_MEMBERS_MAX = 30, CAL_NAME_MAX = 16, CAL_LIVE_MAX = 30;
/** Cells a write at most. */
export const CAL_CELLS_MAX = 62;
/** `POST /share/mark`'s body at most (characters). @public (relay/src/share.ts) */
export const CAL_MARK_BODY_MAX = 2_048;
/** Friends' mark writes a Tokyo day, every calendar's together. @public (relay/src/share.ts) */
export const CAL_MARK_DAY_MAX = 2_000;
/** The friends' write: text/plain JSON `{t, m, c}` (the token, a member id, CalCell[]). @public (relay/src/index.ts, the viewer) */
export const CAL_MARK_PATH = '/share/mark';

/** A reply of a mark write (`POST /share/mark`, `cal_mark`): the whole calendar (the write doubles as a refresh); gone
 *  (`off`: an unknown, turned-off or other-kind token, a body whose token isn't token-shaped, or a link whose calendar
 *  is gone; `expired`); busy (a limit, a budget, shed: retry later); stale (well-formed, but the member or a date is no
 *  longer in the calendar); bad (malformed: shape, size, JSON; or a friend's on a 空き予定 calendar; dropped, never
 *  retried). */
export type CalMarkReply =
  | { ok: true; data: CalData }
  | { ok: false; error: 'gone'; why: 'off' | 'expired' }
  | { ok: false; error: 'busy' }
  | { ok: false; error: 'stale' }
  | { ok: false; error: 'bad' };
/** The mark reply gone `off`: an unknown, turned-off or other-kind token, a body without one, a link whose calendar is
 *  no more. @public (relay/src/calendar.ts, relay/src/share.ts) */
export const CAL_GONE: CalMarkReply = { ok: false, error: 'gone', why: 'off' };
/** The mark reply `bad`: a malformed write, or a friend's on a 空き予定 calendar. @public (relay/src/calendar.ts,
 *  relay/src/share.ts) */
export const CAL_BAD: CalMarkReply = { ok: false, error: 'bad' };

const MARKS: readonly string[] = ['o', 'a', 'x'];
const EMPTY = '-';

/** A calendar's id: 8 random bytes as hex. */
export const isCalId = isHex(8);
/** A member's id: 4 random bytes as hex. */
export const isCalMemberId = isHex(4);
/** A month 'YYYY-MM', 2020..2099. */
const isCalMonth = (v: unknown): v is string => typeof v === 'string' && /^20[2-9][0-9]-(?:0[1-9]|1[0-2])$/.test(v);

const dayOf = (date: string): number => +date.slice(8, 10);

/** Every date of the months, in their order. */
export function calDates(months: readonly string[]): string[] {
  const out: string[] = [];
  for (const m of months) for (let d = 1, n = daysInMonth(m); d <= n; d++) out.push(`${m}-${String(d).padStart(2, '0')}`);
  return out;
}

/** Whether a date is a real day of one of the months. */
export const inCalRange = (months: readonly string[], date: unknown): date is string => isLocalDate(date) && months.includes(date.slice(0, 7));

/** A member's mark on a date ('' none). */
export function markAt(row: CalRow, date: string): CalMark | '' {
  const c = row[date.slice(0, 7)]?.[dayOf(date) - 1];
  return c !== undefined && MARKS.includes(c) ? (c as CalMark) : '';
}

/** A member's mark on a date in a calendar's data ('' none, or no member picked: `id` null). */
export const markOf = (data: CalData, id: string | null, date: string): CalMark | '' => (id ? markAt(data.marks[id] ?? {}, date) : '');

/** A month's string as kept: cut or padded to its days, anything but a mark '-'. */
const monthRow = (month: string, s: string): string => {
  const n = daysInMonth(month);
  let out = '';
  for (let i = 0; i < n; i++) out += MARKS.includes(s[i] ?? '') ? s[i] : EMPTY;
  return out;
};
const isBlank = (s: string): boolean => !/[oax]/.test(s);

/** A row with the cells set (pure; the row untouched): a cell outside the months ignored; a month left all '-'
 *  dropped. Idempotent. */
export function withCells(row: CalRow, months: readonly string[], cells: readonly CalCell[]): CalRow {
  const out: CalRow = { ...row };
  for (const [date, v] of cells) {
    if (!inCalRange(months, date)) continue;
    const m = date.slice(0, 7), i = dayOf(date) - 1, s = monthRow(m, out[m] ?? '');
    out[m] = s.slice(0, i) + (v || EMPTY) + s.slice(i + 1);
  }
  for (const m of Object.keys(out)) if (isBlank(out[m])) delete out[m];
  return out;
}

/** A name's key for the one-name rule (and the viewer's search): NFKC, case-folded. @public (the app's member chips, NamePick) */
export const calNameKey = (name: string): string => name.normalize('NFKC').toLowerCase();

/** A title or a name as kept (cleanLine: control, zero-width and bidi marks out, NFC, spaces one, trimmed): the relay's
 *  rule and the form's (its checks and what it sends: components/calendar). @public (components/calendar) */
export const calName = (v: string): string => cleanLine(v, Infinity);

/** A text as kept (calName), null when it isn't one or is past `max` characters. */
const textIn = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string' || v.length > max * 8) return null;
  const s = calName(v);
  return [...s].length <= max ? s : null;
};
const textOf = (v: unknown, max: number): string => textIn(v, max) ?? '';

const POLL: Readonly<CalOpts> = Object.freeze({ type: 'poll', theme: 'plain', to: '' });
/** A calendar's options as read (a stored row's, a snapshot's, a reply's): its theme (else plain), an `avail` one's
 *  greeting's name (calName; past CAL_NAME_MAX, none); not an `avail` one, a `poll` one (none: its defaults).
 *  @public (relay/src/calendar.ts) */
export function calOptsOf(x: unknown): CalOpts {
  if (!isRec(x)) return { ...POLL };
  const theme = x.theme === 'fish' ? 'fish' : 'plain';
  return x.type === 'avail' ? { type: 'avail', theme, to: textOf(x.to, CAL_NAME_MAX) } : { ...POLL, theme };
}
/** A draft's options (calOptsOf, once sound), or its problem (`opts`: not an object, an unknown type or theme; `to`:
 *  an `avail` one's name past CAL_NAME_MAX or not text). None given: a plain `poll` calendar's; a `poll` one's `to`
 *  never read. */
function draftOpts(x: unknown): CalOpts | { problem: string } {
  if (x === undefined) return { ...POLL };
  if (!isRec(x) || (x.type !== 'poll' && x.type !== 'avail') || (x.theme !== undefined && x.theme !== 'plain' && x.theme !== 'fish')) return { problem: 'opts' };
  if (x.type === 'avail' && x.to !== undefined && textIn(x.to, CAL_NAME_MAX) === null) return { problem: 'to' };
  return calOptsOf(x);
}

/** A calendar's settings as `cal_save` takes them (its `id`, `upd` the relay's), or the first problem: `title` (none,
 *  or past CAL_TITLE_MAX), `months` (1..CAL_MONTHS_MAX distinct, each isCalMonth; kept sorted), draftOpts's (`opts`,
 *  `to`), then a `poll` calendar's `members` (1..CAL_MEMBERS_MAX, an id given twice or not one), `name` (empty or past
 *  CAL_NAME_MAX), `dup` (two names alike: calNameKey). Names are kept in their order. An `avail` calendar's members
 *  aren't read (none: its one row is the relay's). */
export function calDraftOf(body: unknown): { title: string; months: string[]; members: { id?: string; name: string }[]; opts: CalOpts } | { problem: string } {
  const b = isRec(body) ? body : {};
  const title = textOf(b.title, CAL_TITLE_MAX);
  if (!title) return { problem: 'title' };
  const ms = b.months;
  if (!Array.isArray(ms) || ms.length < 1 || ms.length > CAL_MONTHS_MAX || !ms.every(isCalMonth) || new Set(ms).size !== ms.length) return { problem: 'months' };
  const months = [...ms].sort(), opts = draftOpts(b.opts);
  if ('problem' in opts) return opts;
  if (opts.type === 'avail') return { title, months, members: [], opts };
  const mb = b.members;
  if (!Array.isArray(mb) || mb.length < 1 || mb.length > CAL_MEMBERS_MAX) return { problem: 'members' };
  const members: { id?: string; name: string }[] = [], ids = new Set<string>(), keys = new Set<string>();
  for (const m of mb) {
    if (!isRec(m) || (m.id !== undefined && (!isCalMemberId(m.id) || ids.has(m.id)))) return { problem: 'members' };
    const name = textOf(m.name, CAL_NAME_MAX);
    if (!name) return { problem: 'name' };
    const k = calNameKey(name);
    if (keys.has(k)) return { problem: 'dup' };
    keys.add(k);
    if (m.id !== undefined) ids.add(m.id);
    members.push(m.id !== undefined ? { id: m.id, name } : { name });
  }
  return { title, months, members, opts };
}

/** A calendar's data as read (a snapshot, a reply, a stored row), field by field, or null: the id, a title, months
 *  (the valid ones, distinct, sorted, CAL_MONTHS_MAX at most), members (each an id and a name, an id once,
 *  CAL_MEMBERS_MAX at most), each member's row (its months only, cut or padded to the month's days, anything but a mark
 *  '-', a month without a mark dropped; a non-member's dropped), its options (calOptsOf: none, a `poll` one's), `upd`. */
export function calDataOf(x: unknown): CalData | null {
  if (!isRec(x) || !isCalId(x.id) || typeof x.upd !== 'string') return null;
  const title = textOf(x.title, CAL_TITLE_MAX);
  const months = [...new Set(Array.isArray(x.months) ? x.months.filter(isCalMonth) : [])].sort().slice(0, CAL_MONTHS_MAX);
  if (!title || !months.length) return null;
  const members: CalMember[] = [];
  for (const m of Array.isArray(x.members) ? x.members : []) {
    if (members.length >= CAL_MEMBERS_MAX) break;
    if (!isRec(m) || !isCalMemberId(m.id) || members.some((o) => o.id === m.id)) continue;
    const name = textOf(m.name, CAL_NAME_MAX);
    if (name) members.push({ id: m.id, name });
  }
  const marks: CalMarks = {}, all = isRec(x.marks) ? x.marks : {};
  for (const { id } of members) {
    const r = Object.hasOwn(all, id) ? all[id] : null;
    if (!isRec(r)) continue;
    const row: CalRow = {};
    for (const m of months) {
      const s = typeof r[m] === 'string' ? monthRow(m, r[m]) : '';
      if (!isBlank(s)) row[m] = s;
    }
    if (Object.keys(row).length) marks[id] = row;
  }
  return { id: x.id, title, months, members, marks, opts: calOptsOf(x.opts), upd: x.upd };
}

/** A write's cells, or null: 1..CAL_CELLS_MAX of `[date, mark | '']`, each date a real day and once. */
export function calCellsOf(x: unknown): CalCell[] | null {
  if (!Array.isArray(x) || x.length < 1 || x.length > CAL_CELLS_MAX) return null;
  const out: CalCell[] = [], seen = new Set<string>();
  for (const c of x) {
    if (!Array.isArray(c) || c.length !== 2 || !isLocalDate(c[0]) || seen.has(c[0]) || (c[1] !== '' && !MARKS.includes(c[1]))) return null;
    seen.add(c[0]);
    out.push([c[0], c[1] as CalMark | '']);
  }
  return out;
}

/** A calendar link's expiry: the smallest preset that reaches the last month's end (Tokyo) plus 14 days, else the
 *  longest. */
export function calShareDays(months: readonly string[], now: number): SharePreset {
  const last = [...months].sort().at(-1);
  if (!last) return SHARE_PRESETS[0];
  const end = Date.UTC(+last.slice(0, 4), +last.slice(5, 7), 1) - ZONE_OFFSET_MS + 14 * DAY_MS;
  return SHARE_PRESETS.find((p) => now + p * DAY_MS >= end) ?? SHARE_PRESETS[SHARE_PRESETS.length - 1];
}

/** A mark write's reply as read (anything else: null). */
export function calMarkReplyOf(x: unknown): CalMarkReply | null {
  if (!isRec(x)) return null;
  if (x.ok === true) {
    const data = calDataOf(x.data);
    return data ? { ok: true, data } : null;
  }
  if (x.error === 'gone' && (x.why === 'off' || x.why === 'expired')) return { ok: false, error: 'gone', why: x.why };
  if (x.error === 'busy' || x.error === 'stale' || x.error === 'bad') return { ok: false, error: x.error };
  return null;
}
