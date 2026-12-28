// A 空き予定 calendar's board (docs/calendar.md "空き予定"): its one row (the relay's member), a day's mark, a tap's next
// one (○ → ✕ → none; a △ from elsewhere goes to none), a month's ○ and ✕ counted. Pure.
import { markAt, type CalData, type CalMark } from '#lib/contract/calendar.ts';

/** The one row's member (null: none, a calendar read before it had one). */
export const availMember = (d: CalData): string | null => d.members[0]?.id ?? null;

/** A day's mark in the one row ('' none). */
export const availMark = (d: CalData, date: string): CalMark | '' => {
  const m = availMember(d);
  return m ? markAt(d.marks[m] ?? {}, date) : '';
};

/** A tap's next mark: none → ○ → ✕ → none. */
export const AVAIL_NEXT: Readonly<Record<CalMark | '', CalMark | ''>> = { '': 'o', o: 'x', x: '', a: '' };

/** A month's (`YYYY-MM`) days ○ and ✕. */
export function availCount(d: CalData, month: string): { o: number; x: number } {
  const m = availMember(d), row = (m && d.marks[m]?.[month]) || '';
  let o = 0, x = 0;
  for (const c of row) c === 'o' ? o++ : c === 'x' && x++;
  return { o, x };
}
