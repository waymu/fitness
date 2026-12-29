// The calendar's tallies (docs/calendar.md "The board"): a day's ○ · △ · ✕ · 未入力, its tint, ◎; the best days
// (候補日, ringed on the grid); a few members' short names (a cell's lines); a day's name and a month's holidays as the
// boards say them. Pure (the shown language's words).
import { calDates, markAt, type CalData, type CalMark, type CalMember, type CalRow } from '#lib/contract/calendar.ts';
import { i18n, t } from '#lib/i18n/index.ts';
import { formatDate, md } from '#lib/i18n/format.ts';
import { pick } from '#lib/i18n/pair.ts';
import { jpHoliday } from './jpHolidays.ts';

export interface DayTally { o: number; a: number; x: number; none: number }

/** A day's counts over every member (未入力: no mark that day). */
export function dayTally(data: CalData, date: string): DayTally {
  const n: DayTally = { o: 0, a: 0, x: 0, none: 0 };
  for (const { id } of data.members) {
    const v = markAt(data.marks[id] ?? {}, date);
    if (v) n[v]++;
    else n.none++;
  }
  return n;
}

/** Everyone answered ○ (◎). */
export const allIn = (t: DayTally): boolean => t.o > 0 && t.a + t.x + t.none === 0;

/** A results cell's tint by the ○ share: 0 under half, 1 from half, 2 from three quarters, 3 everyone. */
export function tintOf(t: DayTally): 0 | 1 | 2 | 3 {
  const all = t.o + t.a + t.x + t.none, s = all ? t.o / all : 0;
  return s >= 1 ? 3 : s >= 0.75 ? 2 : s >= 0.5 ? 1 : 0;
}

/** 候補日: the days from `today` on (every day once all are past) with the most ○, then the most △, all of them that
 *  tie; none when nobody answered ○ or △ on any of them. */
export function bestDates(data: CalData, dates: readonly string[], today: string): Set<string> {
  // (a calendar whose days are all past: every day, so its results still say which was best)
  const from = dates.some((d) => d >= today) ? today : '';
  let top = { o: 0, a: 0 }, out: string[] = [];
  for (const d of dates) {
    if (d < from) continue;
    const { o, a } = dayTally(data, d);
    if (o + a === 0 || o < top.o || (o === top.o && a < top.a)) continue;
    if (o > top.o || a > top.a) ((top = { o, a }), (out = []));
    out.push(d);
  }
  return new Set(out);
}

/** The most members whose names a cell lists, each with their mark (more: the ○ count). */
export const NAMED_MAX = 3;

/** Each member's short name for a cell's line: the name's first two characters, longer till no two alike (the whole
 *  name at most). */
export function shortNames(members: readonly CalMember[]): string[] {
  const chars = members.map((m) => [...m.name]);
  const n = chars.map(() => 2);
  for (let changed = true; changed; ) {
    changed = false;
    const cut = chars.map((c, i) => c.slice(0, n[i]).join(''));
    chars.forEach((c, i) => {
      if (n[i] < c.length && cut.some((o, j) => j !== i && o === cut[i])) ((n[i] += 1), (changed = true));
    });
  }
  return chars.map((c, i) => c.slice(0, n[i]).join(''));
}

/** How many days a member has marked (完了's 「n日 入力しました」). */
export const daysMarked = (row: CalRow | undefined): number => Object.values(row ?? {}).join('').replace(/[^oax]/g, '').length;
/** A member has marked a day at least. */
export const rowMarked = (row: CalRow | undefined): boolean => daysMarked(row) > 0;

/** A mark's word as the boards say it (未入力 none): a cell's label, the key. */
export const markWord = (v: CalMark | ''): string => t(v ? `calboard.mark.${v}` : 'calboard.mark.none');

/** A member's mark on a day ('' none). */
export const myMark = (data: CalData, id: string | null, date: string): CalMark | '' => (id ? markAt(data.marks[id] ?? {}, date) : '');

/** `1月11日（月）成人の日` / `Mon, Jan 11 · Coming of Age Day` (formatDate's, in the shown language); （今日） when it's
 *  `today` (a cell's spoken name). */
export function dayName(date: string, today?: string): string {
  const h = jpHoliday(date), l = i18n.locale;
  const name = h ? `${formatDate(date)}${l === 'ja' ? '' : ' · '}${pick(h, l)}` : formatDate(date);
  return date === today ? `${name}${t('calboard.today')}` : name;
}

/** A month's (`YYYY-MM`) holidays as a board lists them under its grid, `1/1 元日 · 1/11 成人の日` ('' none). */
export const monthHolidays = (month: string): string =>
  calDates([month]).flatMap((d) => { const h = jpHoliday(d); return h ? [`${md(d)} ${pick(h, i18n.locale)}`] : []; }).join(' · ');
