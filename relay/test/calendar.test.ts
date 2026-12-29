// カレンダー on the relay (src/calendar.ts, share.ts ShareCore.mark and shareMarkRoute; docs/sharing.md): the members'
// actions (save: a new calendar and its link, an edit's `upd`, renames, removals, months pruned, the link extended;
// list, get, delete with its links; the 30 cap; the guest), the keyed cal_mark (none of the friends' budgets; its
// refusals /api Fails, a refusal's req line), the friends' `POST /share/mark` (the route's refusals before the record,
// the record's limits in order, `stale`, idempotent cells, the reply, its log lines), the backup's rows (8 columns, a
// dump's 7 or `{}` options), 空き予定 (`avail`).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { apiWithMeta } from '../src/reqMeta.ts';
import { shareMarkRoute, SHARE_MARKS_PER_MINUTE, type ShareMarkIn, type ShareMarkOut } from '../src/share.ts';
import { ShareStop } from '../src/gate.ts';
import { CAL_LIVE_MAX, CAL_MARK_DAY_MAX, type CalCell, type CalData, type CalDef } from '../../app/src/lib/contract/calendar.ts';
import type { ShareRow } from '../../app/src/lib/contract/share.ts';
import { memSql } from './sqlite.ts';
import { KEY_A, KEY_B, KEY_C, storeOf } from './fixtures.ts';

const T0 = Date.parse('2026-11-20T03:00:00.000Z'); // 12:00 Tokyo
const DAY = 86_400_000;

let now: number, db: ReturnType<typeof memSql>, store: StoreCore, logged: [string, Record<string, unknown>][];
let kv: Map<string, unknown>;
const mk = (o: { dayMax?: number } = {}) => {
  store = storeOf(db, () => now, { log: (e, d) => logged.push([e, d]), shareDayMax: o.dayMax, kv: { get: <T,>(k: string) => kv.get(k) as T | undefined, put: (k, v) => void kv.set(k, structuredClone(v)) } });
};
beforeEach(() => {
  now = T0;
  db = memSql();
  logged = [];
  kv = new Map();
  mk();
});

const api = (key: string, action: string, b: Record<string, unknown> = {}) => store.handle({ key, action, ...b }, 0) as Record<string, any>;
const NAMES = ['さくら', 'Ken'];
const save = (key = KEY_A, b: Record<string, unknown> = {}) => api(key, 'cal_save', { title: '忘年会', months: ['2027-01', '2026-12'], members: NAMES.map((name) => ({ name })), ...b });
const made = (key = KEY_A, b: Record<string, unknown> = {}): { cal: CalDef; share: ShareRow } => {
  const r = save(key, b);
  expect(r.ok).toBe(true);
  return r as { cal: CalDef; share: ShareRow };
};
const marks = (id: string) => api(KEY_A, 'cal_get', { id }).marks as Record<string, Record<string, string>>;
const mark = (id: string, m: string, c: CalCell[], key = KEY_A) => api(key, 'cal_mark', { id, m, c });
const friend = (i: Partial<ShareMarkIn> & { t: string; m: string; c: CalCell[] }, shed = false) => store.share.mark({ ip: '203.0.113.7', ...i }, shed);
const row = (s: string, n: number) => s.padEnd(n, '-');
const POLL = { type: 'poll', theme: 'plain', to: '' } as const;
const AVAIL = { type: 'avail', theme: 'fish', to: '陽菜' } as const;

describe('cal_save, cal_list, cal_get, cal_del', () => {
  it('a new calendar: months sorted, members given ids, by and times; its link made with calShareDays (90 here), named by the title', () => {
    const { cal, share } = made(KEY_B);
    expect(cal).toMatchObject({ title: '忘年会', months: ['2026-12', '2027-01'], by: 'B', at: '2026-11-20T03:00:00.000Z', upd: '2026-11-20T03:00:00.000Z' });
    expect(cal.id).toMatch(/^[0-9a-f]{16}$/);
    expect(cal.members.map((m) => m.name)).toEqual(NAMES);
    for (const m of cal.members) expect(m.id).toMatch(/^[0-9a-f]{8}$/);
    expect(share).toMatchObject({ kind: 'calendar', ref: cal.id, by: 'B', label: '', exp: new Date(T0 + 90 * DAY).toISOString(), off: null, name: '忘年会' });
    expect(api(KEY_A, 'cal_get', { id: cal.id })).toEqual({ ok: true, cal, marks: {}, share });
    expect(api(KEY_A, 'share_list').rows).toEqual([share]);
    expect(logged).toContainEqual(['cal', { op: 'make', ok: true }]);
    expect(JSON.stringify(logged)).not.toContain('忘年会');
  });

  it('refusals: the draft rules (their problem the detail), the 30 cap, an unknown id', () => {
    expect(save(KEY_A, { title: ' ' })).toEqual({ ok: false, error: 'bad_request', detail: 'title' });
    expect(save(KEY_A, { members: [{ name: 'Ａ' }, { name: 'a' }] })).toEqual({ ok: false, error: 'bad_request', detail: 'dup' });
    expect(save(KEY_A, { months: [] })).toEqual({ ok: false, error: 'bad_request', detail: 'months' });
    for (let i = 0; i < CAL_LIVE_MAX; i++) made();
    expect(save()).toEqual({ ok: false, error: 'bad_request', detail: 'cap' });
    expect(logged.at(-1)).toEqual(['cal', { op: 'make', ok: false, why: 'cap' }]);
    expect(api(KEY_A, 'cal_get', { id: '0'.repeat(16) })).toEqual({ ok: false, error: 'bad_request', detail: 'gone' });
    expect(api(KEY_A, 'cal_get', { id: 'x' })).toEqual({ ok: false, error: 'bad_request' });
    expect(save(KEY_A, { id: '0'.repeat(16), upd: 'x' })).toEqual({ ok: false, error: 'bad_request', detail: 'gone' });
  });

  it('an edit needs the stored `upd` (else `stale`, nothing changed); a rename keeps marks, a removal drops its row, a months change prunes, the link extended', () => {
    const { cal, share } = made();
    const [saku, ken] = cal.members;
    expect(mark(cal.id, saku.id, [['2026-12-01', 'o'], ['2027-01-05', 'x']]).ok).toBe(true);
    expect(mark(cal.id, ken.id, [['2026-12-02', 'a']]).ok).toBe(true);
    const before = marks(cal.id);
    // an old upd, or none: stale, nothing changed
    expect(save(KEY_B, { id: cal.id, upd: '2026-01-01T00:00:00.000Z', title: '新年会' })).toEqual({ ok: false, error: 'bad_request', detail: 'stale' });
    expect(save(KEY_B, { id: cal.id, title: '新年会' })).toEqual({ ok: false, error: 'bad_request' });
    expect(logged.at(-2)).toEqual(['cal', { op: 'edit', ok: false, why: 'stale' }]);
    expect(api(KEY_A, 'cal_get', { id: cal.id }).cal).toEqual(cal);
    expect(marks(cal.id)).toEqual(before);
    // さくら renamed, Ken removed, Mia added; 2026-12 dropped, 2027-03 added (the link's horizon now past 90 days)
    now += DAY;
    const e = save(KEY_C, { id: cal.id, upd: cal.upd, title: '新年会', months: ['2027-01', '2027-03'], members: [{ id: saku.id, name: 'サクラ' }, { name: 'Mia' }] });
    expect(e).toMatchObject({ ok: true, cal: { id: cal.id, title: '新年会', months: ['2027-01', '2027-03'], by: 'A', at: cal.at, upd: new Date(now).toISOString() } });
    expect(e.cal.members[0]).toEqual({ id: saku.id, name: 'サクラ' });
    expect(e.cal.members[1].id).not.toBe(ken.id);
    expect(marks(cal.id)).toEqual({ [saku.id]: { '2027-01': row('----x', 31) } });
    // (the pruned row's `at` the edit's)
    expect(store.cal.dumpRows().cal_mark).toEqual([[cal.id, saku.id, expect.any(String), new Date(now).toISOString()]]);
    expect(e.share).toMatchObject({ id: share.id, exp: new Date(now + 365 * DAY).toISOString(), name: '新年会' });
    // (the old upd is stale now)
    expect(save(KEY_A, { id: cal.id, upd: cal.upd }).detail).toBe('stale');
    // a member's every month gone: the row deleted
    const e2 = save(KEY_A, { id: cal.id, upd: e.cal.upd, title: '新年会', months: ['2027-03'], members: e.cal.members });
    expect(e2.ok).toBe(true);
    expect(marks(cal.id)).toEqual({});
  });

  it('a title-only edit keeps a short link’s expiry (a members edit too); only a months change extends it', () => {
    const { cal, share } = made();
    const week = api(KEY_A, 'share_set', { id: share.id, days: 7 }).row as ShareRow;
    expect(week.exp).toBe(new Date(T0 + 7 * DAY).toISOString());
    now += 1000;
    const e = save(KEY_B, { id: cal.id, upd: cal.upd, title: '新年会', members: [...cal.members, { name: 'Mia' }] });
    expect(e.share).toMatchObject({ id: share.id, exp: week.exp, name: '新年会' });
    now += 1000;
    const e2 = save(KEY_B, { id: cal.id, upd: e.cal.upd, title: '新年会', months: ['2027-01'], members: e.cal.members });
    expect(e2.share.exp).toBe(new Date(now + 90 * DAY).toISOString());
  });

  it('list: the newest upd first, the newest live link (none when off), no marks; the guest makes, edits, deletes', () => {
    const a = made();
    now += 1000;
    const b = made(KEY_C, { title: 'BBQ' });
    expect(b.cal.by).toBe('G');
    mark(a.cal.id, a.cal.members[0].id, [['2026-12-24', 'o']]);
    let l = api(KEY_B, 'cal_list').cals as (CalDef & { share: ShareRow | null })[];
    expect(l.map((c) => [c.title, c.share?.id])).toEqual([['BBQ', b.share.id], ['忘年会', a.share.id]]);
    expect(l[0]).not.toHaveProperty('n');
    // a second link is the newest; one turned off isn't live
    now += 1000;
    const second = api(KEY_A, 'share_make', { kind: 'calendar', ref: a.cal.id, days: 30 }).row as ShareRow;
    expect(api(KEY_A, 'cal_get', { id: a.cal.id }).share.id).toBe(second.id);
    api(KEY_A, 'share_set', { id: second.id, off: true });
    api(KEY_A, 'share_set', { id: a.share.id, off: true });
    l = api(KEY_B, 'cal_list').cals;
    expect(l[1].share).toBeNull();
    expect(api(KEY_C, 'cal_save', { id: b.cal.id, upd: b.cal.upd, title: 'BBQ!', months: ['2026-12'], members: [{ name: 'x' }] }).ok).toBe(true);
    expect(api(KEY_C, 'cal_del', { id: b.cal.id })).toEqual({ ok: true });
  });

  it('delete: the calendar, its marks and its links with their visits; the link then answers gone `off`; again ok', async () => {
    const { cal, share } = made();
    mark(cal.id, cal.members[0].id, [['2026-12-01', 'o']]);
    expect((await store.share.read({ t: share.token, self: false, ip: '203.0.113.9', ua: 'Mozilla/5.0 (iPhone)', cc: 'JP' })).why).toBe('counted');
    expect(api(KEY_B, 'cal_del', { id: cal.id })).toEqual({ ok: true });
    // (a delete's log is its req line alone)
    expect(logged).toEqual([['cal', { op: 'make', ok: true }]]);
    for (const t of ['cal', 'cal_mark', 'share', 'share_visit', 'share_seen']) expect(db.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${t}`).toArray()[0].n, t).toBe(0);
    expect((await store.share.read({ t: share.token, self: false, ip: '203.0.113.9', ua: 'x', cc: '' })).reply).toEqual({ ok: false, error: 'gone', why: 'off' });
    expect((await friend({ t: share.token, m: cal.members[0].id, c: [['2026-12-01', 'x']] })).reply).toEqual({ ok: false, error: 'gone', why: 'off' });
    expect(api(KEY_B, 'cal_del', { id: cal.id })).toEqual({ ok: true });
  });
});

describe('the keyed cal_mark (the app’s own: none of the friends’ budgets)', () => {
  it('ok: the calendar’s data; packed rows, a clear, idempotent; its refusals /api Fails with the CalMarkReply error as the detail', () => {
    const { cal } = made();
    const m = cal.members[0].id;
    const r = mark(cal.id, m, [['2026-12-03', 'o'], ['2026-12-01', 'a']]);
    expect(r).toEqual({ ok: true, data: { id: cal.id, title: '忘年会', months: ['2026-12', '2027-01'], members: cal.members, marks: { [m]: { '2026-12': row('a-o', 31) } }, opts: POLL, upd: cal.upd } satisfies CalData });
    expect(mark(cal.id, m, [['2026-12-03', 'o'], ['2026-12-01', 'a']])).toEqual(r);
    expect(mark(cal.id, m, [['2026-12-03', ''], ['2026-12-01', '']]).data.marks).toEqual({});
    expect(db.sql.exec<{ n: number }>('SELECT count(*) AS n FROM cal_mark').toArray()[0].n).toBe(0);
    expect(mark(cal.id, 'ffffffff', [['2026-12-03', 'o']])).toEqual({ ok: false, error: 'bad_request', detail: 'stale' });
    expect(mark(cal.id, m, [['2027-02-01', 'o']])).toEqual({ ok: false, error: 'bad_request', detail: 'stale' });
    expect(mark('0'.repeat(16), m, [['2026-12-03', 'o']])).toEqual({ ok: false, error: 'bad_request', detail: 'gone' });
    expect(mark(cal.id, m, [])).toEqual({ ok: false, error: 'bad_request', detail: 'bad' });
    expect(mark(cal.id, 'nope', [['2026-12-03', 'o']])).toEqual({ ok: false, error: 'bad_request', detail: 'bad' });
    expect(api(KEY_A, 'cal_mark', { id: cal.id, m, c: Array.from({ length: 63 }, (_, i) => [`2026-12-${String((i % 31) + 1).padStart(2, '0')}`, 'o']) }).detail).toBe('bad');
  });

  it('a calendar action’s refusal names its rule on the req line (`cal.<detail>`, a word only, else `cal.body`), never a title', () => {
    const { cal } = made();
    const meta = (b: Record<string, unknown>) => apiWithMeta(store, JSON.stringify({ key: KEY_A, ...b }), () => 'A').meta;
    expect(meta({ action: 'cal_save', title: ' ', months: ['2027-01'], members: [{ name: 'x' }] })).toMatchObject({ action: 'cal_save', st: 'bad_request', why: 'cal.title' });
    expect(meta({ action: 'cal_save', id: cal.id, upd: 'old', title: '忘年会', months: cal.months, members: cal.members }).why).toBe('cal.stale');
    expect(meta({ action: 'cal_get', id: '0'.repeat(16) }).why).toBe('cal.gone');
    expect(meta({ action: 'cal_get', id: 'x' }).why).toBe('cal.body');
    expect(meta({ action: 'cal_mark', id: cal.id, m: 'nope', c: [] }).why).toBe('cal.bad');
    expect(meta({ action: 'cal_mark', id: cal.id, m: 'ffffffff', c: [['2026-12-01', 'o']] }).why).toBe('cal.stale');
    expect(meta({ action: 'cal_list' })).not.toHaveProperty('why');
  });

  it('skips the friends’ day, the mark-day cap, the stop and the write guard; the key’s minute still holds (busy)', async () => {
    mk({ dayMax: 1 });
    const { cal, share } = made();
    const m = cal.members[0].id;
    await store.share.read({ t: share.token, self: false, ip: '203.0.113.9', ua: 'x', cc: '' });
    expect((await friend({ t: share.token, m, c: [['2026-12-01', 'o']] })).spent).toBe(true);
    kv.set('share_day', { ...(kv.get('share_day') as object), w: CAL_MARK_DAY_MAX });
    expect(mark(cal.id, m, [['2026-12-01', 'o']]).ok).toBe(true);
    let last: Record<string, unknown> = {};
    for (let i = 0; i < 130; i++) last = mark(cal.id, m, [['2026-12-02', i % 2 ? 'o' : 'x']]);
    expect(last).toEqual({ ok: false, error: 'busy' });
  });
});

describe('ShareCore.mark (the friends’ write past the Worker)', () => {
  let cal: CalDef, share: ShareRow, m: string;
  beforeEach(() => {
    ({ cal, share } = made());
    m = cal.members[0].id;
  });

  it('ok: the whole calendar (a write doubles as a refresh); idempotent; last writer wins a cell, nobody else’s touched; a clear deletes the row; never a visit', async () => {
    const a = await friend({ t: share.token, m, c: [['2026-12-01', 'o'], ['2026-12-02', 'x']] });
    expect(a).toEqual({ status: 200, reply: { ok: true, data: expect.objectContaining({ id: cal.id, marks: { [m]: { '2026-12': row('ox', 31) } } }) } });
    expect((await friend({ t: share.token, m, c: [['2026-12-01', 'o'], ['2026-12-02', 'x']] })).reply).toEqual(a.reply);
    // two devices of one person: per cell, the last one
    await friend({ t: share.token, m, c: [['2026-12-02', 'a']] }); // phone
    await friend({ t: share.token, m, c: [['2026-12-03', 'o']], ip: '198.51.100.3' }); // Mac
    const other = cal.members[1].id;
    await friend({ t: share.token, m: other, c: [['2026-12-01', 'x']] });
    expect(marks(cal.id)).toEqual({ [m]: { '2026-12': row('oao', 31) }, [other]: { '2026-12': row('x', 31) } });
    await friend({ t: share.token, m: other, c: [['2026-12-01', '']] });
    expect(Object.keys(marks(cal.id))).toEqual([m]);
    expect(api(KEY_A, 'share_visits', { id: share.id }).row.views).toBe(0);
    // (six ok marks in a minute: one line, the first)
    expect(logged.filter(([e]) => e !== 'cal')).toEqual([['share', { op: 'mark', kind: 'calendar', ok: true, n: 1 }]]);
  });

  it('logged past the token by outcome (`share` op mark): the first at once, then a line a minute each, `n` the marks since; an unknown or off token, a shed and a visitor’s 429 say nothing', async () => {
    const c: CalCell[] = [['2026-12-01', 'o']];
    const lines = () => logged.filter(([e, d]) => e === 'share' && d.op === 'mark').map(([, d]) => d);
    const line = (ok: boolean, n: number, why?: string) => ({ op: 'mark', kind: 'calendar', ok, ...(why ? { why } : {}), n });
    await friend({ t: share.token, m, c });
    await friend({ t: share.token, m, c });
    await friend({ t: share.token, m: 'ffffffff', c });
    expect(lines()).toEqual([line(true, 1), line(false, 1, 'stale')]);
    // silent: an unknown token, a shed, a visitor's 21st (the 20 before it folded in)
    await friend({ t: 'A'.repeat(22), m, c });
    await friend({ t: share.token, m, c }, true);
    for (let i = 0; i <= SHARE_MARKS_PER_MINUTE; i++) await friend({ t: share.token, m, c, ip: '198.51.100.77' });
    expect(lines()).toHaveLength(2);
    now += 60_000;
    await friend({ t: share.token, m, c });
    expect(lines().at(-1)).toEqual(line(true, 22));
    // a link whose calendar is gone, a 空き予定 one's, an off link (silent), an expired one
    const two = made(KEY_A, { title: 'B' });
    db.sql.exec('DELETE FROM cal WHERE id = ?', two.cal.id);
    await friend({ t: two.share.token, m, c });
    const av = made(KEY_A, { opts: AVAIL });
    await friend({ t: av.share.token, m: av.cal.members[0].id, c });
    api(KEY_A, 'share_set', { id: share.id, off: true });
    await friend({ t: share.token, m, c });
    api(KEY_A, 'share_set', { id: share.id, off: false });
    now += 91 * DAY;
    await friend({ t: share.token, m, c });
    expect(lines().slice(3)).toEqual([line(false, 1, 'gone'), line(false, 1, 'bad'), line(false, 1, 'expired')]);
    for (const x of [share.token, cal.id, m, '忘年会']) expect(JSON.stringify(logged)).not.toContain(x);
  });

  it('a link left dangling (its calendar gone, after a restore) answers gone `off` on a mark as on a read', async () => {
    db.sql.exec('DELETE FROM cal');
    expect(await friend({ t: share.token, m, c: [['2026-12-01', 'o']] })).toEqual({ status: 200, reply: { ok: false, error: 'gone', why: 'off' } });
    expect((await store.share.read({ t: share.token, self: false, ip: '203.0.113.9', ua: 'x', cc: '' })).reply).toEqual({ ok: false, error: 'gone', why: 'off' });
  });

  it('marks refused at the day’s 2,000 spend neither the friends’ day nor the link’s budget; nor does a visitor’s 21st or a shed', async () => {
    const c: CalCell[] = [['2026-12-01', 'o']];
    expect((await friend({ t: share.token, m, c })).status).toBe(200);
    const day = () => kv.get('share_day') as { n: number; per: Record<string, number>; w: number };
    const before = { n: store.share.todayCount().n, per: { ...(store.share as unknown as { day: { per: Record<string, number> } }).day.per } };
    expect(await friend({ t: share.token, m, c, ip: '198.51.100.1' }, true)).toEqual({ status: 503, reply: { ok: false, error: 'busy' } });
    (store.share as unknown as { day: { w: number } }).day.w = CAL_MARK_DAY_MAX;
    for (let i = 0; i < 5; i++) expect(await friend({ t: share.token, m, c, ip: `198.51.100.${10 + i}` })).toEqual({ status: 503, reply: { ok: false, error: 'busy' } });
    for (let i = 0; i < 25; i++) await friend({ t: share.token, m, c, ip: '198.51.100.99' });
    expect(store.share.todayCount().n).toBe(before.n);
    expect((store.share as unknown as { day: { per: Record<string, number> } }).day.per).toEqual(before.per);
    expect(day().n).toBeLessThanOrEqual(before.n);
  });

  it('stale: an unknown member or a date out of range, nothing applied from the batch', async () => {
    expect((await friend({ t: share.token, m: 'ffffffff', c: [['2026-12-01', 'o']] }))).toEqual({ status: 200, reply: { ok: false, error: 'stale' } });
    expect((await friend({ t: share.token, m, c: [['2026-12-01', 'o'], ['2027-02-01', 'o']] }))).toEqual({ status: 200, reply: { ok: false, error: 'stale' } });
    expect(marks(cal.id)).toEqual({});
  });

  it('gone: unknown or off (`off`), expired (`expired`), another kind (`off`)', async () => {
    const c: CalCell[] = [['2026-12-01', 'o']];
    expect((await friend({ t: 'A'.repeat(22), m, c })).reply).toEqual({ ok: false, error: 'gone', why: 'off' });
    const trips = api(KEY_A, 'share_make', { kind: 'trips', days: 7 }).row as ShareRow;
    expect((await friend({ t: trips.token, m, c })).reply).toEqual({ ok: false, error: 'gone', why: 'off' });
    api(KEY_A, 'share_set', { id: share.id, off: true });
    expect(await friend({ t: share.token, m, c })).toEqual({ status: 200, reply: { ok: false, error: 'gone', why: 'off' } });
    api(KEY_A, 'share_set', { id: share.id, off: false });
    now += 91 * DAY;
    expect(await friend({ t: share.token, m, c })).toEqual({ status: 200, reply: { ok: false, error: 'gone', why: 'expired' } });
  });

  it('busy: a visitor’s 20 a minute (429, a network /64 one visitor), the friends’ day (503 spent), a cached shed (503)', async () => {
    const c: CalCell[] = [['2026-12-01', 'o']];
    for (let i = 0; i < SHARE_MARKS_PER_MINUTE; i++) expect((await friend({ t: share.token, m, c, ip: `2001:db8:1:2::${i}` })).status).toBe(200);
    expect(await friend({ t: share.token, m, c, ip: '2001:db8:1:2::ff' })).toEqual({ status: 429, reply: { ok: false, error: 'busy' } });
    expect((await friend({ t: share.token, m, c, ip: '198.51.100.1' })).status).toBe(200);
    expect(await friend({ t: share.token, m, c, ip: '198.51.100.2' }, true)).toEqual({ status: 503, reply: { ok: false, error: 'busy' } });
    // (a restart: the day as last put, at its 20th request)
    mk({ dayMax: 21 });
    expect((await friend({ t: share.token, m, c, ip: '198.51.100.3' })).status).toBe(200);
    expect(await friend({ t: share.token, m, c, ip: '198.51.100.4' })).toEqual({ status: 503, reply: { ok: false, error: 'busy' }, spent: true });
  });

  it('the link’s 1,000 a day, reads and writes together; the day’s 2,000 marks (share.budget `mark` said once)', async () => {
    const c: CalCell[] = [['2026-12-01', 'o']];
    const read = (i: number) => store.share.read({ t: share.token, self: false, ip: `10.0.${i % 250}.${Math.floor(i / 250)}`, ua: 'x', cc: '' });
    for (let i = 0; i < 999; i++) {
      if (i % 500 === 0) now += 60_000;
      await read(i);
    }
    expect((await friend({ t: share.token, m, c })).status).toBe(200);
    expect(await friend({ t: share.token, m, c, ip: '198.51.100.9' })).toEqual({ status: 503, reply: { ok: false, error: 'busy' } });
    // (its reach said once, at the 1,000th; the busy one past it no mark line)
    expect(logged.filter(([e]) => e === 'share.budget' || e === 'share')).toEqual([['share.budget', { n: 1000, max: 1000, what: 'link' }], ['share', { op: 'mark', kind: 'calendar', ok: true, n: 1 }]]);
    logged.length = 0;
    // the marks' own day: every calendar's together
    const two = made(KEY_A, { title: 'B' });
    const day = kv.get('share_day') as { w: number };
    mk({ dayMax: 100_000 });
    kv.set('share_day', { ...day, w: CAL_MARK_DAY_MAX - 2 });
    const t2 = two.share.token, m2 = two.cal.members[0].id;
    expect((await friend({ t: t2, m: m2, c, ip: '198.51.100.20' })).status).toBe(200);
    expect(logged.filter(([e]) => e === 'share.budget')).toEqual([]);
    expect((await friend({ t: t2, m: m2, c, ip: '198.51.100.21' })).status).toBe(200);
    expect(logged.filter(([e]) => e === 'share.budget')).toEqual([['share.budget', { n: CAL_MARK_DAY_MAX, max: CAL_MARK_DAY_MAX, what: 'mark' }]]);
    expect(await friend({ t: t2, m: m2, c, ip: '198.51.100.22' })).toEqual({ status: 503, reply: { ok: false, error: 'busy' } });
    expect(await friend({ t: t2, m: m2, c, ip: '198.51.100.23' })).toEqual({ status: 503, reply: { ok: false, error: 'busy' } });
    expect(logged.filter(([e]) => e === 'share.budget')).toHaveLength(1);
  });
});

describe('shareMarkRoute (the Worker’s side of POST /share/mark)', () => {
  const ORIGINS = 'https://umeway.github.io';
  const T = 'b'.repeat(22), M = '0a1b2c3d';
  const post = (body: unknown, o: { origin?: string | null; method?: string } = {}) => new Request('https://relay/share/mark', {
    method: o.method ?? 'POST',
    headers: { 'CF-Connecting-IP': '203.0.113.7', 'Content-Type': 'text/plain', ...(o.origin === null ? {} : { Origin: o.origin ?? 'https://umeway.github.io' }) },
    ...(o.method === 'OPTIONS' || o.method === 'GET' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) })
  });
  const ok: ShareMarkOut = { status: 200, reply: { ok: false, error: 'stale' } };
  const rec = vi.fn(async (_i: ShareMarkIn): Promise<ShareMarkOut> => ok);
  beforeEach(() => rec.mockClear());
  const answer = async (res: Response) => [res.status, await res.json(), res.headers.get('Cache-Control')];

  it('403 without an Origin or with a foreign one; POST only; the friends’ origins’ CORS', async () => {
    expect((await shareMarkRoute(post({ t: T, m: M, c: [] }, { origin: null }), ORIGINS, rec)).status).toBe(403);
    expect((await shareMarkRoute(post({ t: T, m: M, c: [] }, { origin: 'https://island-fund.pages.dev' }), ORIGINS, rec)).status).toBe(403);
    expect((await shareMarkRoute(post(null, { method: 'GET' }), ORIGINS, rec)).status).toBe(405);
    expect((await shareMarkRoute(post(null, { method: 'OPTIONS' }), ORIGINS, rec)).status).toBe(204);
    expect(rec).not.toHaveBeenCalled();
  });

  it('the stop and the gate: busy before the body; the record’s answer passed on with its status, no-store; `spent` shuts the stop', async () => {
    const stop = new ShareStop(() => T0);
    const body = { t: T, m: M, c: [['2026-12-01', 'o']] };
    expect(await answer(await shareMarkRoute(post(body), ORIGINS, rec, () => 429))).toEqual([429, { ok: false, error: 'busy' }, 'no-store']);
    expect(await answer(await shareMarkRoute(post(body), ORIGINS, rec, () => 503))).toEqual([503, { ok: false, error: 'busy' }, 'no-store']);
    expect(rec).not.toHaveBeenCalled();
    expect(await answer(await shareMarkRoute(post(body), ORIGINS, rec))).toEqual([200, { ok: false, error: 'stale' }, 'no-store']);
    expect(rec).toHaveBeenCalledWith({ t: T, m: M, c: [['2026-12-01', 'o']], ip: '203.0.113.7' });
    await shareMarkRoute(post(body), ORIGINS, async () => ({ status: 503, reply: { ok: false, error: 'busy' }, spent: true }), undefined, stop);
    expect(stop.shut).toBe(true);
    expect(await answer(await shareMarkRoute(post(body), ORIGINS, rec, undefined, stop))).toEqual([503, { ok: false, error: 'busy' }, 'no-store']);
    expect(await answer(await shareMarkRoute(post(body), ORIGINS, () => Promise.reject(new Error('x'))))).toEqual([503, { ok: false, error: 'busy' }, 'no-store']);
    expect(rec).toHaveBeenCalledTimes(1);
  });

  it('the body: oversize `bad` 400; not JSON or no token GONE 200; a bad m or c (63 cells too) `bad` 400; none asks the record', async () => {
    const cells = (n: number) => Array.from({ length: n }, (_, i) => [`2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, 'o']);
    const cases: [unknown, number, unknown][] = [
      [{ t: T, m: M, c: cells(1), pad: 'x'.repeat(2_100) }, 400, { ok: false, error: 'bad' }],
      ['{nope', 200, { ok: false, error: 'gone', why: 'off' }],
      [{ m: M, c: cells(1) }, 200, { ok: false, error: 'gone', why: 'off' }],
      [{ t: 'short', m: M, c: cells(1) }, 200, { ok: false, error: 'gone', why: 'off' }],
      [{ t: T, m: 'ZZ', c: cells(1) }, 400, { ok: false, error: 'bad' }],
      [{ t: T, m: M, c: [['2026-12-01', 'y']] }, 400, { ok: false, error: 'bad' }],
      [{ t: T, m: M, c: cells(63) }, 400, { ok: false, error: 'bad' }]
    ];
    for (const [b, st, reply] of cases) expect((await answer(await shareMarkRoute(post(b), ORIGINS, rec))).slice(0, 2), JSON.stringify(b).slice(0, 40)).toEqual([st, reply]);
    expect(rec).not.toHaveBeenCalled();
    expect((await shareMarkRoute(post({ t: T, m: M, c: cells(62) }), ORIGINS, rec)).status).toBe(200);
  });
});

describe('the backup’s rows', () => {
  it('dumped as the spec says and loaded back once (a bad row skipped, a mark without its calendar skipped)', () => {
    const { cal } = made();
    const m = cal.members[0].id;
    mark(cal.id, m, [['2026-12-01', 'o'], ['2027-01-31', 'x']]);
    const d = store.cal.dumpRows();
    expect(d.cal).toEqual([[cal.id, '忘年会', JSON.stringify(cal.months), JSON.stringify(cal.members), 'A', cal.at, cal.upd, JSON.stringify(POLL)]]);
    expect(d.cal_mark).toEqual([[cal.id, m, JSON.stringify({ '2026-12': row('o', 31), '2027-01': row('', 30) + 'x' }), cal.at]]);
    const fresh = storeOf(memSql(), () => now);
    const bad = [['0'.repeat(16), '', '[]', '[]', 'A', cal.at, cal.upd]];
    const orphan = [['1'.repeat(16), m, '{}', cal.at]];
    expect(fresh.load({ rows: { cal: [...d.cal, ...bad], cal_mark: [...d.cal_mark, ...orphan] } })).toMatchObject({ ok: true, cal: 1, cal_mark: 1, skipped: 2 });
    expect(fresh.load({ rows: { cal: d.cal, cal_mark: d.cal_mark } })).toMatchObject({ ok: true, cal: 0, cal_mark: 0, skipped: 0 });
    expect(fresh.cal.dumpRows()).toEqual(d);
  });

  it('a dump from before the options (7 columns) loads as 日程調整; a 空き予定 one with its one member, one with none, two or a null skipped', () => {
    const { cal } = made();
    const { cal: av } = made(KEY_A, { title: '空き', opts: AVAIL });
    mark(av.id, av.members[0].id, [['2026-12-24', 'o']]);
    const d = store.cal.dumpRows();
    const fresh = storeOf(memSql(), () => now);
    const old = d.cal.filter((r) => r[0] === cal.id).map((r) => r.slice(0, 7));
    const avRow = d.cal.find((r) => r[0] === av.id)!;
    const none = [['2'.repeat(16), ...avRow.slice(1, 3), '[]', ...avRow.slice(4)]];
    const two = [['3'.repeat(16), ...avRow.slice(1, 3), JSON.stringify([...av.members, { id: 'abcdef01', name: 'x' }]), ...avRow.slice(4)]];
    const nul = [['4'.repeat(16), ...avRow.slice(1, 3), '[null]', ...avRow.slice(4)]];
    expect(fresh.load({ rows: { cal: [...old, avRow, ...none, ...two, ...nul], cal_mark: d.cal_mark } })).toMatchObject({ ok: true, cal: 2, cal_mark: 1, skipped: 3 });
    expect(fresh.handle({ key: KEY_A, action: 'cal_get', id: cal.id }, 0)).toMatchObject({ ok: true, cal: { opts: POLL } });
    expect(fresh.handle({ key: KEY_A, action: 'cal_get', id: av.id }, 0)).toMatchObject({ ok: true, cal: { opts: AVAIL, members: av.members }, marks: { [av.members[0].id]: { '2026-12': row('', 23) + 'o' + row('', 7) } } });
  });

  it('a row still `{}` (made before the options, never edited) dumps its options whole and loads back with its marks; options that aren’t an object skip the row', () => {
    const { cal } = made();
    mark(cal.id, cal.members[0].id, [['2026-12-01', 'o']]);
    db.sql.exec("UPDATE cal SET opts = '{}'");
    const d = store.cal.dumpRows();
    expect(d.cal[0][7]).toBe(JSON.stringify(POLL));
    const raw = d.cal.map((r) => [...r.slice(0, 7), '{}']);
    const fresh = storeOf(memSql(), () => now);
    expect(fresh.load({ rows: { cal: raw, cal_mark: d.cal_mark } })).toMatchObject({ ok: true, cal: 1, cal_mark: 1, skipped: 0 });
    expect(fresh.handle({ key: KEY_A, action: 'cal_get', id: cal.id }, 0)).toMatchObject({ ok: true, cal: { opts: POLL }, marks: { [cal.members[0].id]: { '2026-12': row('o', 31) } } });
    for (const bad of [null, 'nope', '"avail"', '[]']) {
      const other = storeOf(memSql(), () => now);
      expect(other.load({ rows: { cal: d.cal.map((r) => [...r.slice(0, 7), bad]) } }), String(bad)).toMatchObject({ ok: true, cal: 0, skipped: 1 });
    }
  });
});

describe('空き予定 (`avail`): one row, ours; its link only shows it', () => {
  it('made with its one member (whatever members the draft names), its options kept; listed and read with them', () => {
    const { cal, share } = made(KEY_B, { opts: AVAIL, members: [{ name: 'ignored' }, { name: 'too' }] });
    expect(cal.opts).toEqual(AVAIL);
    expect(cal.members).toHaveLength(1);
    expect(cal.members[0].id).toMatch(/^[0-9a-f]{8}$/);
    expect(share).toMatchObject({ kind: 'calendar', ref: cal.id, name: '忘年会' });
    expect(api(KEY_A, 'cal_list').cals[0]).toMatchObject({ id: cal.id, opts: AVAIL });
    // (no members needed at all; a poll one keeps its theme, never a greeting)
    expect(made(KEY_A, { opts: { type: 'avail' }, members: undefined }).cal.opts).toEqual({ type: 'avail', theme: 'plain', to: '' });
    const fishy = made(KEY_A, { opts: { type: 'poll', theme: 'fish', to: 'x' } }).cal;
    expect(fishy.opts).toEqual({ ...POLL, theme: 'fish' });
    expect(save(KEY_A, { id: fishy.id, upd: fishy.upd, opts: POLL }).cal.opts).toEqual(POLL);
    expect(save(KEY_A, { opts: { type: 'avail', to: 'あ'.repeat(17) } })).toEqual({ ok: false, error: 'bad_request', detail: 'to' });
    expect(save(KEY_A, { opts: { type: 'other' } })).toEqual({ ok: false, error: 'bad_request', detail: 'opts' });
  });

  it('an edit changes its title, months, theme and greeting, its member and marks kept; a type change refused (`type`, nothing changed)', () => {
    const { cal } = made(KEY_A, { opts: AVAIL });
    const m = cal.members[0].id;
    expect(mark(cal.id, m, [['2026-12-01', 'o'], ['2027-01-02', 'x']]).ok).toBe(true);
    now += 1000;
    const r = save(KEY_B, { id: cal.id, upd: cal.upd, title: '冬の空き', opts: { type: 'avail', theme: 'plain', to: '' }, members: [{ name: 'X' }] });
    expect(r).toMatchObject({ ok: true, cal: { title: '冬の空き', members: cal.members, opts: { type: 'avail', theme: 'plain', to: '' } } });
    expect(marks(cal.id)).toEqual({ [m]: { '2026-12': row('o', 31), '2027-01': row('-x', 31) } });
    expect(save(KEY_A, { id: cal.id, upd: r.cal.upd, members: [{ name: 'さくら' }] })).toEqual({ ok: false, error: 'bad_request', detail: 'type' });
    expect(logged.at(-1)).toEqual(['cal', { op: 'edit', ok: false, why: 'type' }]);
    const poll = made();
    expect(save(KEY_A, { id: poll.cal.id, upd: poll.cal.upd, opts: AVAIL })).toEqual({ ok: false, error: 'bad_request', detail: 'type' });
    expect(api(KEY_A, 'cal_get', { id: cal.id }).cal).toEqual(r.cal);
  });

  it('marked by our keys (cal_mark); a friend’s POST /share/mark refused `bad`, nothing applied; its link reads it with its options', async () => {
    const { cal, share } = made(KEY_A, { opts: AVAIL });
    const m = cal.members[0].id;
    expect(mark(cal.id, m, [['2026-12-24', 'o']], KEY_C)).toMatchObject({ ok: true, data: { opts: AVAIL } });
    expect((await friend({ t: share.token, m, c: [['2026-12-25', 'o']] })).reply).toEqual({ ok: false, error: 'bad' });
    expect(marks(cal.id)).toEqual({ [m]: { '2026-12': row('', 23) + 'o' + row('', 7) } });
    const read = await store.share.read({ t: share.token, self: false, ip: '198.51.100.9', ua: 'Mozilla/5.0', cc: 'JP' });
    expect(read.reply).toMatchObject({ ok: true, kind: 'calendar', data: { cal: { id: cal.id, members: cal.members, opts: AVAIL } } });
  });
});
