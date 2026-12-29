// The board's tallies (calendar/summary.ts): a day's counts and ◎, the tint, 候補日 across the months from today, a
// row marked, the cells' short names, a day's name, a month's holidays.
import { describe, expect, it } from 'vitest';
import '#lib/i18n/calboard.ts';
import { calDates, type CalData } from '#lib/contract/calendar.ts';
import { allIn, bestDates, dayName, dayTally, monthHolidays, rowMarked, shortNames, tintOf } from './summary.ts';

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
  it('候補日: from today across the months, the most ○, then the most △, every day that ties; none with no ○ or △', () => {
    const d = data({
      aaaaaaaa: { '2027-01': 'ooooooo', '2027-02': 'oo' },
      bbbbbbbb: { '2027-01': 'oaooaao', '2027-02': 'oo' },
      cccccccc: { '2027-01': 'o-oxa-a', '2027-02': 'oo' },
      dddddddd: { '2027-02': 'oo' }
    });
    const best = (today: string, dd = d) => [...bestDates(dd, calDates(dd.months), today)];
    expect(best('2027-01-02')).toEqual(['2027-02-01', '2027-02-02']);
    // (without February: the 3rd's three ○ beat the 7th's two ○ and two △)
    const jan = { ...d, months: ['2027-01'] };
    expect(best('2027-01-02', jan)).toEqual(['2027-01-03']);
    // (from the 4th on: the 7th's two ○ and a △ over the 4th's two ○; the 5th's two △ come with one ○)
    expect(best('2027-01-04', jan)).toEqual(['2027-01-07']);
    expect(best('2027-01-01', data({ aaaaaaaa: { '2027-01': 'xx' } }))).toEqual([]);
    // (every day past: the finished calendar's best days still)
    expect(best('2027-06-01')).toEqual(['2027-02-01', '2027-02-02']);
  });
  it('a row marked (a month of blanks is none)', () => {
    const d = data({ cccccccc: { '2027-01': 'o-x', '2027-02': 'a' }, aaaaaaaa: { '2027-01': '---' } });
    expect([rowMarked(d.marks.cccccccc), rowMarked(d.marks.aaaaaaaa), rowMarked(undefined)]).toEqual([true, false, false]);
  });
  it('short names: two characters, longer till none alike, the whole name at most', () => {
    const names = (...n: string[]) => shortNames(n.map((name, i) => ({ id: ids[i], name })));
    expect(names('ウェイ', 'うめ', 'たろう')).toEqual(['ウェ', 'うめ', 'たろ']);
    expect(names('Tom', 'Tony', 'Emma')).toEqual(['Tom', 'Ton', 'Em']);
    expect(names('ゆう', 'ゆうき', 'あ')).toEqual(['ゆう', 'ゆうき', 'あ']);
    expect(names('さくら🌸', 'さくら')).toEqual(['さくら🌸', 'さくら']);
  });
  it('a day’s name, （今日） today; a month’s holidays as listed', () => {
    expect(dayName('2027-01-11')).toBe('1月11日（月）成人の日');
    expect(dayName('2027-01-12', '2027-01-12')).toBe('1月12日（火）（今日）');
    expect(monthHolidays('2027-01')).toBe('1/1 元日 · 1/11 成人の日');
    expect(monthHolidays('2027-06')).toBe('');
  });
});
