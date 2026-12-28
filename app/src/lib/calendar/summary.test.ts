// The board's tallies (calendar/summary.ts): a day's counts and ◎, the tint, 候補日 across the months from today, who
// has answered, a day's name, a month's holidays.
import { describe, expect, it } from 'vitest';
import '#lib/i18n/calboard.ts';
import { calDates, type CalData } from '#lib/contract/calendar.ts';
import { allIn, answered, bestDays, dayName, dayTally, monthHolidays, rowMarked, tintOf } from './summary.ts';

const ids = ['aaaaaaaa', 'bbbbbbbb', 'cccccccc', 'dddddddd'];
const data = (marks: CalData['marks']): CalData => ({
  id: '0123456789abcdef', title: 't', months: ['2027-01', '2027-02'], members: ids.map((id, i) => ({ id, name: `n${i}` })), marks, opts: { type: 'poll', theme: 'plain', to: '' }, upd: 'u'
});

describe('summary', () => {
  it('counts a day; ◎ only when every member answered ○', () => {
    const d = data({ aaaaaaaa: { '2027-01': 'oo' }, bbbbbbbb: { '2027-01': 'oa' }, cccccccc: { '2027-01': 'ox' }, dddddddd: { '2027-01': 'o-' } });
    expect(dayTally(d, '2027-01-01')).toEqual({ o: 4, a: 0, x: 0, none: 0 });
    expect(dayTally(d, '2027-01-02')).toEqual({ o: 1, a: 1, x: 1, none: 1 });
    expect(allIn(dayTally(d, '2027-01-01'))).toBe(true);
    expect(allIn(dayTally(d, '2027-01-02'))).toBe(false);
    expect(allIn(dayTally(d, '2027-01-03'))).toBe(false);
  });
  it('tints by the ○ share: under half, half, three quarters, all', () => {
    const t = (o: number) => tintOf({ o, a: 0, x: 0, none: 4 - o });
    expect([t(0), t(1), t(2), t(3), t(4)]).toEqual([0, 0, 1, 2, 3]);
  });
  it('候補日: across the months from today, most ○, then most △, then the earliest; five', () => {
    const d = data({
      aaaaaaaa: { '2027-01': 'ooooooo', '2027-02': 'o' },
      bbbbbbbb: { '2027-01': 'oaooaao', '2027-02': 'o' },
      cccccccc: { '2027-01': 'o-oxa-a', '2027-02': 'o' },
      dddddddd: { '2027-02': 'o' }
    });
    const best = bestDays(d, calDates(d.months), '2027-01-02');
    expect(best.map((b) => b.date)).toEqual(['2027-02-01', '2027-01-03', '2027-01-07', '2027-01-04', '2027-01-05']);
    expect(best[0]).toEqual({ date: '2027-02-01', o: 4, a: 0, x: 0, none: 0 });
    expect(bestDays(data({}), calDates(['2027-01']), '2027-01-01')).toEqual([]);
    // (every day past: the finished calendar's best days still)
    expect(bestDays(d, calDates(d.months), '2027-06-01').map((b) => b.date)[0]).toBe('2027-02-01');
  });
  it('who has answered, in order; a row marked (a month of blanks is none)', () => {
    const d = data({ cccccccc: { '2027-01': 'o-x', '2027-02': 'a' }, aaaaaaaa: { '2027-01': '---' } });
    expect([rowMarked(d.marks.cccccccc), rowMarked(d.marks.aaaaaaaa), rowMarked(undefined)]).toEqual([true, false, false]);
    const a = answered(d);
    expect([a.done.map((m) => m.name), a.todo.map((m) => m.name)]).toEqual([['n2'], ['n0', 'n1', 'n3']]);
  });
  it('a day’s name, （今日） today; a month’s holidays as listed', () => {
    expect(dayName('2027-01-11')).toBe('1月11日（月）成人の日');
    expect(dayName('2027-01-12', '2027-01-12')).toBe('1月12日（火）（今日）');
    expect(monthHolidays('2027-01')).toBe('1/1 元日 · 1/11 成人の日');
    expect(monthHolidays('2027-06')).toBe('');
  });
});
