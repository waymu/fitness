// カレンダー's member side (api.ts): the actions' bodies, the months and a link in words, the paste box's names and 編集's rows
// (a twin by calNameKey, past 16 characters, past 30), and appIO: cal_get / cal_mark as the board takes them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureTransport } from '#lib/sync/transport.ts';
import { i18n } from '#lib/i18n/index.ts';
import '#lib/i18n/calendar.ts';
import { calDraftOf, calName } from '#lib/contract/calendar.ts';
import type { ShareRow } from '#lib/contract/share.ts';
import { delCal, getCal, listCals, linkText, liveOf, markCal, monthsText, pastedNames, rowProblems, saveCal, takeBulk } from './api.ts';
import { appIO } from './appIO.ts';

vi.mock('#lib/sync/storage.ts', async (orig) => ({ ...(await orig<object>()), getKey: () => 'a'.repeat(64) }));

const ID = '0123456789abcdef', M = '01234567';
const POLL = { type: 'poll', theme: 'plain', to: '' } as const, AVAIL = { type: 'avail', theme: 'fish', to: '陽菜' } as const;
const CAL = { id: ID, title: '忘年会', months: ['2026-12'], members: [{ id: M, name: 'うめ' }], by: 'A', at: '2026-12-01T00:00:00.000Z', upd: '2026-12-01T00:00:00.000Z' };
function relay(reply: unknown) {
  const bodies: Record<string, unknown>[] = [];
  configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response(JSON.stringify(reply)))) as typeof fetch });
  return () => bodies.map(({ rid: _r, sid: _s, key: _k, ...b }) => b);
}

describe('the actions', () => {
  afterEach(() => configureTransport({ fetch: (...a) => fetch(...a) }));
  it('post cal_list / cal_get / cal_save / cal_del / cal_mark with the member’s key', async () => {
    const sent = relay({ ok: true, cals: [], cal: CAL });
    await listCals();
    await getCal(ID);
    await saveCal({ title: 't', months: ['2027-01'], members: [{ name: 'a' }], opts: POLL });
    await saveCal({ id: ID, upd: 'u', title: 't', months: ['2027-01'], members: [], opts: AVAIL });
    await delCal(ID);
    await markCal(ID, M, [['2027-01-02', 'o']]);
    expect(sent()).toEqual([
      { action: 'cal_list' },
      { id: ID, action: 'cal_get' },
      { title: 't', months: ['2027-01'], members: [{ name: 'a' }], opts: POLL, action: 'cal_save' },
      { id: ID, upd: 'u', title: 't', months: ['2027-01'], members: [], opts: AVAIL, action: 'cal_save' },
      { id: ID, action: 'cal_del' },
      { id: ID, m: M, c: [['2027-01-02', 'o']], action: 'cal_mark' }
    ]);
  });
  it('a calendar read with its options as the contract reads them (none, from a relay before them: 日程調整)', async () => {
    relay({ ok: true, cals: [CAL, { ...CAL, opts: AVAIL }] });
    const r = await listCals();
    expect(r.ok && r.cals.map((c) => c.opts)).toEqual([POLL, AVAIL]);
    relay({ ok: true, cal: { ...CAL, opts: { type: 'avail', theme: 'nope', to: 'x'.repeat(40) } }, marks: {}, share: null });
    const g = await getCal(ID);
    expect(g.ok && g.cal.opts).toEqual({ type: 'avail', theme: 'plain', to: '' });
  });
});

describe('appIO', () => {
  afterEach(() => configureTransport({ fetch: (...a) => fetch(...a) }));
  it('read: cal_get as CalData (by and at dropped, the marks in)', async () => {
    relay({ ok: true, cal: CAL, marks: { [M]: { '2026-12': 'o'.repeat(31) } }, share: null });
    const r = await appIO(ID).read();
    expect(r).toEqual({ ok: true, data: { id: ID, title: '忘年会', months: ['2026-12'], members: [{ id: M, name: 'うめ' }], marks: { [M]: { '2026-12': 'o'.repeat(31) } }, opts: POLL, upd: CAL.upd } });
  });
  it('write: cal_mark’s data; its refusals as the board’s (stale, gone, bad; busy; offline)', async () => {
    const sent = relay({ ok: true, data: { ...CAL, marks: {} } });
    expect((await appIO(ID).write(M, [['2026-12-01', 'x']])).ok).toBe(true);
    expect(sent()).toEqual([{ id: ID, m: M, c: [['2026-12-01', 'x']], action: 'cal_mark' }]);
    for (const detail of ['stale', 'gone', 'bad'] as const) {
      relay({ ok: false, error: 'bad_request', detail });
      expect(await appIO(ID).write(M, [['2026-12-01', 'x']])).toEqual({ ok: false, error: detail });
    }
    relay({ ok: false, error: 'busy' });
    expect(await appIO(ID).write(M, [['2026-12-01', 'x']])).toEqual({ ok: false, error: 'busy' });
    configureTransport({ url: 'https://relay/api', fetch: (async () => { throw new TypeError('net'); }) as typeof fetch });
    expect(await appIO(ID).read()).toEqual({ ok: false, error: 'offline' });
  });
});

describe('the words', () => {
  it('months by year: 1月・2月（2027）; across a year each its own; English', () => {
    expect(monthsText(['2027-02', '2027-01'], 'ja')).toBe('1月・2月（2027）');
    expect(monthsText(['2026-12', '2027-01'], 'ja')).toBe('12月（2026）・1月（2027）');
    i18n.locale = 'en';
    try {
      expect(monthsText(['2027-01', '2027-02'])).toBe('Jan · Feb 2027');
    } finally {
      i18n.locale = 'ja';
    }
    // (a locale asked is the month names' too, whatever the app's)
    expect(monthsText(['2027-01', '2027-02'], 'en')).toBe('Jan · Feb 2027');
  });
  it('a link while it’s live: 共有中 · its last day; ended or turned off, リンクなし', () => {
    const row = { exp: '2027-03-14T15:00:00.000Z', off: null } as ShareRow, now = Date.parse('2027-03-01T00:00:00Z');
    expect(linkText(liveOf(row, now))).toBe('共有中 · 2027/3/15まで');
    expect(liveOf(row, Date.parse(row.exp))).toBeNull();
    expect(liveOf({ ...row, off: '2027-03-02T00:00:00.000Z' }, now)).toBeNull();
    expect(linkText(null)).toBe('リンクなし');
  });
});

describe('the names', () => {
  it('the paste box: a line a name, 、 and , split too, trimmed, the empty dropped', () => {
    expect(pastedNames('うめ\n  ウェイ 、たろう,  \n\nはな，じろう').map((c) => c.name)).toEqual(['うめ', 'ウェイ', 'たろう', 'はな', 'じろう']);
  });
  it('flags a twin (NFKC, case-folded: the later one), past 16 characters, past the 30th', () => {
    const r = pastedNames('Ume\nｕｍｅ\nあいうえおかきくけこさしすせそたち\n' + Array.from({ length: 30 }, (_, i) => `p${i}`).join('\n'));
    expect(r.slice(0, 3).map((c) => c.problem)).toEqual([null, 'dup', 'long']);
    expect(r.filter((c) => c.problem === 'over').map((c) => c.name)).toEqual(['p27', 'p28', 'p29']);
    expect(pastedNames('うめ', ['うめ'])[0].problem).toBe('dup');
    expect(pastedNames('x', Array.from({ length: 30 }, (_, i) => `n${i}`))[0].problem).toBe('over');
  });
  it('the box taken (まとめて追加, 保存): its sound names as rows, the flagged ones left in it, a twin of a row too', () => {
    let n = 0;
    const r = takeBulk([{ k: 'a', id: 'm1', name: 'うめ' }], 'ウェイ\nうめ\nあいうえおかきくけこさしすせそたち\nはな', () => `n${++n}`);
    expect(r.rows).toEqual([{ k: 'a', id: 'm1', name: 'うめ' }, { k: 'n1', name: 'ウェイ' }, { k: 'n2', name: 'はな' }]);
    expect(r.bulk).toBe('うめ\nあいうえおかきくけこさしすせそたち');
    expect(takeBulk([], '', () => 'x')).toEqual({ rows: [], bulk: '' });
  });
  it('編集’s rows: empty, a twin, too long', () => {
    expect(rowProblems([{ name: 'a' }, { name: ' ' }, { name: 'A' }, { name: 'あ'.repeat(17) }, { name: 'あ'.repeat(16) }])).toEqual([null, 'empty', 'dup', 'long', null]);
  });
  it('names cleaned as the relay cleans them (calDraftOf): a twin with a zero-width space or a bidi mark is a twin', () => {
    const zw = 'う​め', bidi = '‮うめ';
    expect(calName(zw)).toBe('うめ');
    expect(pastedNames(`うめ\n${zw}\n${bidi}`).map((c) => [c.name, c.problem])).toEqual([['うめ', null], ['うめ', 'dup'], ['うめ', 'dup']]);
    expect(rowProblems([{ name: 'うめ' }, { name: zw }, { name: '​' }])).toEqual([null, 'dup', 'empty']);
    // (the relay's verdict on what the form would send: the same twin)
    expect(calDraftOf({ title: 't', months: ['2027-01'], members: [{ name: 'うめ' }, { name: calName(zw) }] })).toEqual({ problem: 'dup' });
  });
});
