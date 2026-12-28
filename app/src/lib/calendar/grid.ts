// The calendar board's month grid (docs/calendar.md "The board"): a chosen month's weeks, Monday first, the days of
// the months around it blanks; which month the board opens on; a day's column and colour. Pure.
import { isoWeekday, monthWeeks } from '#lib/time/dates.ts';
import { jpHoliday } from './jpHolidays.ts';

/** A month's weeks (`YYYY-MM`), Monday first: each day's date, or null for a day of the month before or after. */
export const calWeeks = (month: string): (string | null)[][] => monthWeeks(month).map((w) => w.map((d) => (d.inMonth ? d.date : null)));

/** The month the board opens on: today's when it's chosen, else the first chosen one after today, else the last. */
export function firstMonth(months: readonly string[], today: string): string {
  const now = today.slice(0, 7);
  return months.find((m) => m >= now) ?? months[months.length - 1];
}

/** The month shown: the one stepped to while it's still chosen, else firstMonth. */
export const shownMonth = (months: readonly string[], stepped: string | null, today: string): string =>
  stepped && months.includes(stepped) ? stepped : firstMonth(months, today);

/** A date's column: 0 Monday … 5 Saturday, 6 Sunday. */
export const dayCol = (date: string): number => isoWeekday(date) - 1;

/** A day's colour on the board: `red` Sundays and holidays, `sat` Saturdays ('' else). */
export function dayTone(date: string): '' | 'sat' | 'red' {
  const c = dayCol(date);
  return c === 6 || jpHoliday(date) ? 'red' : c === 5 ? 'sat' : '';
}
