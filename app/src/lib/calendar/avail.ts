// A 空き予定 calendar's board (docs/calendar.md "空き予定"): its one row (the relay's member), a day's mark, a tap's next
// one (○ → ✕ → none; a △ from elsewhere goes to none), a month's ○ and ✕ counted; the friends' page's colours a month
// (umeway/ume's). Pure.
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

/** The sea's colours a month (January first): its top, its foot, the grid's lines, the weekdays' row. */
const SEAS: readonly (readonly [string, string, string, string])[] = [
  ['#3d7fd9', '#a9cdf5', '#a9c6ee', '#eaf2fd'], ['#f27aa8', '#fbc6db', '#f2b3cb', '#fdeef4'], ['#57c79a', '#bdeed8', '#a6dcc3', '#eaf8f1'],
  ['#f7a1c4', '#fde3ee', '#f3bfd4', '#fff0f6'], ['#6cc04a', '#c9ecb5', '#b5dca0', '#f0f9ea'], ['#8a7fe0', '#cfc9f7', '#c0b9ee', '#f2f0fd'],
  ['#2fb9e8', '#a6e6f8', '#a8d8ee', '#e8f6fc'], ['#19b3b0', '#9fe6e0', '#9fdbd6', '#e6f8f6'], ['#f2a33a', '#fbd9a4', '#f0cc96', '#fdf3e4'],
  ['#9a62d0', '#d8b8f2', '#cfb3ea', '#f5eefc'], ['#e0683f', '#f8c3a8', '#f0bba3', '#fdf0ea'], ['#2f9a63', '#a9dfc0', '#a3d6b8', '#ebf7f0']
];
/** A month's (`YYYY-MM`) colours: the sea's top (the page's theme-color too) and foot, the grid's lines, the weekdays' row. */
export const seaOf = (month: string): readonly [string, string, string, string] => SEAS[+month.slice(5, 7) - 1];
/** A month's colours as the page's custom properties (`--sea-top`, `--sea-bottom`, `--grid-line`, `--head-bg`). */
export function seaVars(month: string): string {
  const [top, foot, grid, head] = seaOf(month);
  return `--sea-top:${top};--sea-bottom:${foot};--grid-line:${grid};--head-bg:${head}`;
}
