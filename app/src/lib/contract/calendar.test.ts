// カレンダー's contract (contract/calendar.ts): the ids and months, the dates of the months, a row's packed marks read
// and patched, the draft rules (NFKC duplicates, the options), the readers of a calendar, a write's cells and a mark
// reply, the link's expiry.
import { describe, expect, it } from 'vitest';
import {
  CAL_CELLS_MAX, CAL_MEMBERS_MAX, calCellsOf, calDataOf, calDates, calDraftOf, calMarkReplyOf, calNameKey, calShareDays, inCalRange, isCalId, isCalMemberId,
  markAt, markOf, withCells, type CalCell
} from './calendar.ts';
import { DAY_MS } from './tokyo.ts';

const ID = '0123456789abcdef';
const POLL = { type: 'poll', theme: 'plain', to: '' };
const dash = (n: number) => '-'.repeat(n);

describe('ids and months', () => {
  it('a calendar id is 16 hex, a member id 8; a month YYYY-MM in 2020..2099', () => {
    expect(isCalId(ID)).toBe(true);
    for (const bad of [ID.toUpperCase(), ID.slice(1), `${ID}0`, 1, null]) expect(isCalId(bad)).toBe(false);
    expect(isCalMemberId('0000000a')).toBe(true);
    for (const bad of ['0000000A', '000000a', '000000000', ID]) expect(isCalMemberId(bad)).toBe(false);
    const months = (m: unknown) => calDraftOf({ title: 't', months: [m], members: [{ name: 'a' }] });
    for (const ok of ['2020-01', '2027-12', '2099-06']) expect(months(ok)).not.toHaveProperty('problem');
    for (const bad of ['2019-12', '2100-01', '2027-00', '2027-13', '2027-1', '2027-01-01', 202701]) expect(months(bad)).toEqual({ problem: 'months' });
  });
  it('the dates of the months, in their order; a date in range is a real day of one', () => {
    const d = calDates(['2028-02', '2027-02']);
    expect(d.length).toBe(29 + 28);
    expect(d[0]).toBe('2028-02-01');
    expect(d[28]).toBe('2028-02-29');
    expect(d[29]).toBe('2027-02-01');
    expect(inCalRange(['2027-02'], '2027-02-28')).toBe(true);
    for (const bad of ['2027-02-29', '2027-03-01', '2027-02', 'x', null]) expect(inCalRange(['2027-02'], bad)).toBe(false);
  });
});

describe('a row’s marks', () => {
  const M = ['2027-01', '2027-02'];
  it('markAt reads a day’s char: a mark or none', () => {
    const row = { '2027-01': `oax${dash(28)}` };
    expect([markAt(row, '2027-01-01'), markAt(row, '2027-01-02'), markAt(row, '2027-01-03'), markAt(row, '2027-01-04'), markAt(row, '2027-02-01')]).toEqual(['o', 'a', 'x', '', '']);
    expect(markAt({ '2027-01': 'z' }, '2027-01-01')).toBe('');
  });
  it('markOf reads a member’s mark in a calendar’s data: none without a pick or a row', () => {
    const data = { id: ID, title: 't', months: M, members: [], marks: { m1: { '2027-01': `-o${dash(29)}` } }, opts: POLL, upd: 'u' } as Parameters<typeof markOf>[0];
    expect([markOf(data, 'm1', '2027-01-02'), markOf(data, 'm1', '2027-01-01'), markOf(data, 'm2', '2027-01-02'), markOf(data, null, '2027-01-02')]).toEqual(['o', '', '', '']);
  });
  it('withCells sets and clears, leaves the row untouched, drops a month emptied, ignores a cell out of range; idempotent', () => {
    const row = { '2027-01': `o${dash(30)}` };
    const cells: CalCell[] = [['2027-01-01', ''], ['2027-02-28', 'x'], ['2027-02-01', 'a'], ['2027-03-01', 'o'], ['2027-02-29', 'o']];
    const out = withCells(row, M, cells);
    expect(out).toEqual({ '2027-02': `a${dash(26)}x` });
    expect(row).toEqual({ '2027-01': `o${dash(30)}` });
    expect(withCells(out, M, cells)).toEqual(out);
    expect(withCells({}, M, [['2027-01-31', 'o']])).toEqual({ '2027-01': `${dash(30)}o` });
  });
  it('withCells repairs the month it touches (cut or padded, junk to -)', () => {
    expect(withCells({ '2027-02': 'oz' + 'o'.repeat(40) }, M, [['2027-02-03', 'x']])['2027-02']).toBe(`o-x${'o'.repeat(25)}`);
  });
});

describe('the draft rules', () => {
  const ok = { title: '  春の\u0007旅行  ', months: ['2027-02', '2027-01'], members: [{ name: ' さくら ' }, { id: '0000000a', name: 'Ume' }] };
  it('title trimmed, control characters out; months sorted; names trimmed, in their order; an id kept', () => {
    expect(calDraftOf(ok)).toEqual({ title: '春の旅行', months: ['2027-01', '2027-02'], members: [{ name: 'さくら' }, { id: '0000000a', name: 'Ume' }], opts: POLL });
  });
  it('options: none, a plain poll one’s; poll, its theme (its greeting never read); avail, its theme and greeting (cleaned, 1..16 or none), no members read', () => {
    expect(calDraftOf({ ...ok })).toMatchObject({ opts: POLL });
    expect(calDraftOf({ ...ok, opts: { type: 'poll', theme: 'fish', to: 'x' } })).toMatchObject({ opts: { ...POLL, theme: 'fish' } });
    expect(calDraftOf({ ...ok, opts: { type: 'poll' } })).toMatchObject({ opts: POLL });
    expect(calDraftOf({ ...ok, members: undefined, opts: { type: 'avail', theme: 'fish', to: ' 陽菜\u200b ' } })).toEqual({ title: '春の旅行', months: ['2027-01', '2027-02'], members: [], opts: { type: 'avail', theme: 'fish', to: '陽菜' } });
    expect(calDraftOf({ ...ok, opts: { type: 'avail' } })).toMatchObject({ members: [], opts: { type: 'avail', theme: 'plain', to: '' } });
    expect(calDraftOf({ ...ok, opts: { type: 'avail', to: 'あ'.repeat(16) } })).not.toHaveProperty('problem');
    expect(calDraftOf({ ...ok, opts: { type: 'avail', to: ' \u200b ' } })).toMatchObject({ opts: { to: '' } });
    expect(calDraftOf({ ...ok, opts: { type: 'poll', theme: 'dark' } })).toEqual({ problem: 'opts' });
    for (const to of ['あ'.repeat(17), 3, 'a'.repeat(200)]) expect(calDraftOf({ ...ok, opts: { type: 'avail', to } }), String(to)).toEqual({ problem: 'to' });
    for (const opts of [null, 'avail', { type: 'other' }, { type: 'avail', theme: 'dark' }]) expect(calDraftOf({ ...ok, opts }), JSON.stringify(opts)).toEqual({ problem: 'opts' });
  });
  it('title 1..40', () => {
    expect(calDraftOf({ ...ok, title: '   ' })).toEqual({ problem: 'title' });
    expect(calDraftOf({ ...ok, title: 'あ'.repeat(41) })).toEqual({ problem: 'title' });
    expect(calDraftOf({ ...ok, title: '😀'.repeat(40) })).not.toHaveProperty('problem');
    expect(calDraftOf({ ...ok, title: 3 })).toEqual({ problem: 'title' });
  });
  it('months 1..6, distinct, each a month', () => {
    for (const months of [[], ['2027-01', '2027-01'], ['2027-1'], ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07'], '2027-01']) {
      expect(calDraftOf({ ...ok, months }), JSON.stringify(months)).toEqual({ problem: 'months' });
    }
  });
  it('members 1..30, a name 1..16, an id given once', () => {
    expect(calDraftOf({ ...ok, members: [] })).toEqual({ problem: 'members' });
    expect(calDraftOf({ ...ok, members: Array.from({ length: CAL_MEMBERS_MAX + 1 }, (_, i) => ({ name: `n${i}` })) })).toEqual({ problem: 'members' });
    expect(calDraftOf({ ...ok, members: Array.from({ length: CAL_MEMBERS_MAX }, (_, i) => ({ name: `n${i}` })) })).not.toHaveProperty('problem');
    expect(calDraftOf({ ...ok, members: [{ id: 'nope', name: 'a' }] })).toEqual({ problem: 'members' });
    expect(calDraftOf({ ...ok, members: [{ id: '0000000a', name: 'a' }, { id: '0000000a', name: 'b' }] })).toEqual({ problem: 'members' });
    expect(calDraftOf({ ...ok, members: ['a'] })).toEqual({ problem: 'members' });
    expect(calDraftOf({ ...ok, members: [{ name: ' ' }] })).toEqual({ problem: 'name' });
    expect(calDraftOf({ ...ok, members: [{ name: 'あ'.repeat(17) }] })).toEqual({ problem: 'name' });
  });
  it('names unique case-insensitively after NFKC', () => {
    for (const [a, b] of [['Sakura', 'sakura'], ['ＡＢ', 'ab'], ['ｻｸﾗ', 'サクラ']]) {
      expect(calDraftOf({ ...ok, members: [{ name: a }, { name: b }] }), `${a} ${b}`).toEqual({ problem: 'dup' });
    }
    expect(calNameKey('ＳａＫｕＲａ')).toBe('sakura');
  });
  it('anything not an object is no draft', () => {
    expect(calDraftOf(null)).toEqual({ problem: 'title' });
  });
});

describe('reading a calendar', () => {
  const base = { id: ID, title: '旅行', months: ['2027-02'], members: [{ id: '0000000a', name: 'さくら' }], marks: {}, upd: 'u' };
  it('field by field: rows cut or padded to the month, junk to -, empty months and strangers’ rows dropped', () => {
    const x = calDataOf({
      ...base, extra: 1, by: 'A',
      months: ['2027-02', 'nope', '2027-01', '2027-02'],
      members: [{ id: '0000000a', name: ' さくら ' }, { id: '0000000a', name: 'dup' }, { id: 'bad', name: 'x' }, { id: '0000000b', name: '' }, { id: '0000000c', name: 'Ume' }],
      marks: { '0000000a': { '2027-02': 'oz' + 'a'.repeat(40), '2027-01': dash(31), '2027-03': 'o' }, '0000000c': 'oops', ffffffff: { '2027-02': 'o' } }
    });
    expect(x).toEqual({
      id: ID, title: '旅行', months: ['2027-01', '2027-02'], upd: 'u', opts: POLL,
      members: [{ id: '0000000a', name: 'さくら' }, { id: '0000000c', name: 'Ume' }],
      marks: { '0000000a': { '2027-02': `o-${'a'.repeat(26)}` } }
    });
    expect(calDataOf({ ...base, marks: { '0000000a': { '2027-02': 'o' } } })?.marks).toEqual({ '0000000a': { '2027-02': `o${dash(27)}` } });
  });
  it('none without an id, a title, a month or upd', () => {
    for (const bad of [{ ...base, id: 'x' }, { ...base, title: ' ' }, { ...base, months: ['x'] }, { ...base, upd: 1 }, null, []]) expect(calDataOf(bad)).toBeNull();
    expect(calDataOf({ ...base, members: 'x', marks: 'x' })).toEqual({ ...base, members: [], marks: {}, opts: POLL });
  });
  it('options: the theme (else plain), an avail one’s greeting (past 16 or not text: none); anything else a poll one’s', () => {
    expect(calDataOf({ ...base, opts: { type: 'avail', theme: 'fish', to: '陽菜' } })?.opts).toEqual({ type: 'avail', theme: 'fish', to: '陽菜' });
    expect(calDataOf({ ...base, opts: { type: 'avail', theme: 'x', to: 'あ'.repeat(17) } })?.opts).toEqual({ type: 'avail', theme: 'plain', to: '' });
    for (const opts of [undefined, null, 'avail', {}, { type: 'poll', theme: 'x', to: '陽菜' }]) expect(calDataOf({ ...base, opts })?.opts).toEqual(POLL);
    expect(calDataOf({ ...base, opts: { type: 'poll', theme: 'fish', to: '陽菜' } })?.opts).toEqual({ ...POLL, theme: 'fish' });
  });
});

describe('a write’s cells', () => {
  it('1..62 of [date, mark | ""], dates real and once', () => {
    expect(calCellsOf([['2027-01-01', 'o'], ['2027-01-02', '']])).toEqual([['2027-01-01', 'o'], ['2027-01-02', '']]);
    const full = Array.from({ length: CAL_CELLS_MAX }, (_, i) => [new Date(Date.UTC(2027, 0, 1) + i * DAY_MS).toISOString().slice(0, 10), 'x']);
    expect(calCellsOf(full)).toHaveLength(62);
    expect(calCellsOf([...full, ['2028-01-01', 'x']])).toBeNull();
    for (const bad of [[], [['2027-01-01', 'o'], ['2027-01-01', 'x']], [['2027-02-30', 'o']], [['2027-01-01', 'z']], [['2027-01-01']], [['2027-01-01', 'o', 1]], ['2027-01-01'], 'x', null]) {
      expect(calCellsOf(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('a mark reply', () => {
  const data = { id: ID, title: 't', months: ['2027-01'], members: [], marks: {}, opts: POLL, upd: 'u' };
  it('ok with its calendar; gone off/expired; busy; stale; bad; anything else none', () => {
    expect(calMarkReplyOf({ ok: true, data })).toEqual({ ok: true, data });
    expect(calMarkReplyOf({ ok: true, data: { ...data, id: 'x' } })).toBeNull();
    expect(calMarkReplyOf({ ok: false, error: 'gone', why: 'expired', exp: 'e' })).toEqual({ ok: false, error: 'gone', why: 'expired' });
    expect(calMarkReplyOf({ ok: false, error: 'gone', why: 'off' })).toEqual({ ok: false, error: 'gone', why: 'off' });
    for (const error of ['busy', 'stale', 'bad'] as const) expect(calMarkReplyOf({ ok: false, error })).toEqual({ ok: false, error });
    for (const bad of [{ ok: false, error: 'gone' }, { ok: false, error: 'nope' }, 'x', null]) expect(calMarkReplyOf(bad)).toBeNull();
  });
});

describe('the link’s expiry', () => {
  /** The last month's end in Tokyo plus 14 days. */
  const END_DEC = Date.parse('2027-01-14T15:00:00.000Z');
  it('the smallest preset reaching the last month’s end + 14 days', () => {
    expect(calShareDays(['2026-12'], END_DEC - 7 * DAY_MS)).toBe(7);
    expect(calShareDays(['2026-12'], END_DEC - 7 * DAY_MS - 1)).toBe(30);
    expect(calShareDays(['2027-01'], Date.parse('2027-01-20T00:00:00Z'))).toBe(30);
    expect(calShareDays(['2027-01'], Date.parse('2026-12-09T03:00:00Z'))).toBe(90);
    expect(calShareDays(['2027-06', '2027-01'], Date.parse('2026-12-09T03:00:00Z'))).toBe(365);
  });
  it('past a year: 365', () => {
    expect(calShareDays(['2028-06'], Date.parse('2026-12-09T03:00:00Z'))).toBe(365);
  });
});
