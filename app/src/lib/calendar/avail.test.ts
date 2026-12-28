// A 空き予定 calendar's board helpers (calendar/avail.ts): the one row, a day's mark, the tap's cycle, a month's counts.
import { describe, expect, it } from 'vitest';
import type { CalData } from '#lib/contract/calendar.ts';
import { AVAIL_NEXT, availCount, availMark, availMember, seaOf, seaVars } from './avail.ts';

const M = 'aaaaaaaa';
const cal = (marks: CalData['marks'] = {}, members = [{ id: M, name: 'わたしたち' }]): CalData => ({
  id: '0123456789abcdef', title: '空き', months: ['2027-01', '2027-02'], members, marks, opts: { type: 'avail', theme: 'fish', to: '陽菜' }, upd: 'u'
});

describe('the one row', () => {
  it('its member; a day’s mark; none without a member', () => {
    const d = cal({ [M]: { '2027-01': 'o-x'.padEnd(31, '-') } });
    expect(availMember(d)).toBe(M);
    expect([availMark(d, '2027-01-01'), availMark(d, '2027-01-02'), availMark(d, '2027-01-03'), availMark(d, '2027-02-01')]).toEqual(['o', '', 'x', '']);
    expect(availMember(cal({}, []))).toBeNull();
    expect(availMark(cal({}, []), '2027-01-01')).toBe('');
  });
  it('a tap cycles none → ○ → ✕ → none (△ to none)', () => {
    expect([AVAIL_NEXT[''], AVAIL_NEXT.o, AVAIL_NEXT.x, AVAIL_NEXT.a]).toEqual(['o', 'x', '', '']);
  });
  it('a month’s ○ and ✕ counted (△ neither)', () => {
    const d = cal({ [M]: { '2027-01': 'oox-a'.padEnd(31, '-'), '2027-02': 'x'.repeat(28) } });
    expect(availCount(d, '2027-01')).toEqual({ o: 2, x: 1 });
    expect(availCount(d, '2027-02')).toEqual({ o: 0, x: 28 });
    expect(availCount(d, '2027-03')).toEqual({ o: 0, x: 0 });
  });
});

describe('the friends’ page’s colours', () => {
  it('a month’s four (January blue, July the sea’s own), as custom properties', () => {
    expect(seaVars('2027-01')).toBe('--sea-top:#3d7fd9;--sea-bottom:#a9cdf5;--grid-line:#a9c6ee;--head-bg:#eaf2fd');
    expect(seaOf('2027-07')[0]).toBe('#2fb9e8');
    expect(seaOf('2026-12')[0]).toBe('#2f9a63');
  });
});
