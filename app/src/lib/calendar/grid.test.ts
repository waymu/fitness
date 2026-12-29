// The board's month grid (calendar/grid.ts): Monday first, the other months' days blank; the opening month.
import { describe, expect, it } from 'vitest';
import { calWeeks, dayCol, dayTone, shownMonth } from './grid.ts';

describe('calWeeks', () => {
  it('starts each week on Monday, the days of the months around blank', () => {
    // 2027-02-01 is a Monday: no lead; 28 days, four whole weeks
    expect(calWeeks('2027-02')).toHaveLength(4);
    expect(calWeeks('2027-02')[0][0]).toBe('2027-02-01');
    // 2027-01-01 is a Friday: four blanks before it, Sunday the 3rd ends the first week
    const jan = calWeeks('2027-01');
    expect(jan[0]).toEqual([null, null, null, null, '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(jan.at(-1)).toEqual(['2027-01-25', '2027-01-26', '2027-01-27', '2027-01-28', '2027-01-29', '2027-01-30', '2027-01-31']);
    // six rows at most (2026-08: Saturday the 1st, 31 days)
    expect(calWeeks('2026-08')).toHaveLength(6);
    expect(calWeeks('2026-08').at(-1)).toEqual(['2026-08-31', null, null, null, null, null, null]);
  });
  it('a date’s column, Monday 0', () => {
    expect([dayCol('2027-01-04'), dayCol('2027-01-09'), dayCol('2027-01-10')]).toEqual([0, 5, 6]);
  });
  it('a date’s colour: Saturday sat, Sunday and a holiday red (a Saturday holiday too)', () => {
    expect(['2027-01-04', '2027-01-09', '2027-01-10', '2027-01-11', '2028-01-01', '2027-02-11'].map(dayTone)).toEqual(['', 'sat', 'red', 'red', 'red', 'red']);
  });
});

describe('shownMonth', () => {
  it('none stepped to: today’s month when chosen, else the next chosen, else the last', () => {
    const ms = ['2027-01', '2027-03'];
    expect(shownMonth(ms, null, '2027-01-20')).toBe('2027-01');
    expect(shownMonth(ms, null, '2027-02-10')).toBe('2027-03');
    expect(shownMonth(ms, null, '2026-12-01')).toBe('2027-01');
    expect(shownMonth(ms, null, '2027-05-01')).toBe('2027-03');
  });
  it('the one stepped to while chosen, else as none', () => {
    const ms = ['2027-01', '2027-03'];
    expect(shownMonth(ms, '2027-03', '2027-01-20')).toBe('2027-03');
    expect(shownMonth(ms, '2027-02', '2027-01-20')).toBe('2027-01');
    expect(shownMonth(ms, null, '2027-02-10')).toBe('2027-03');
  });
});
