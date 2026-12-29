// 共有 on the relay (src/share.ts, docs/sharing.md): the members' actions as A, B and the guest (each
// other's links too); the caps; the visitor's read (an unknown token and a turned-off link alike,
// an expired one with its date); what is a visit (once, not a bot, not our own phone, not a reload within 30 minutes),
// the day's salt and its turn, the 500 visits kept, the 90-day sweep, 削除 of ended links (one, all; a calendar's too, never the calendar),
// the limits; the Worker's gate (junk never reaches the record); the dump and its load (an older dump's too); the
// migrations on a populated record (the purge of every
// share, step 21); a `trails` share (every trail, anyone's hikes, the guest's too, with their photos) read live; the
// friends' day's budget and one share's; the isolate's stop; the origins (umeway's alone).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SCHEMA_V, StoreCore } from '../src/store.ts';
import { SHARE_COUNTED_PER_NET_HOUR, SHARE_GONE, SHARE_MISSES_PER_HOUR, SHARE_VISITOR_PER_MINUTE, sharePicRoute, shareRoute, type SharePicAsk, type SharePicOut, type ShareReadIn } from '../src/share.ts';
import { ipNet, ShareStop } from '../src/gate.ts';
import { SHARE_GUIDE_SLUGS, SHARE_KINDS, SHARE_LINKS_MAX, SHARE_VISITS_KEPT, type ShareRow, type SharedTrail } from '../../app/src/lib/contract/share.ts';
import { memSql } from './sqlite.ts';
import type { Sql } from '../src/sql.ts';
import { KEY_A, KEY_B, KEY_C, storeOf } from './fixtures.ts';

const T0 = Date.parse('2026-11-20T03:00:00.000Z'); // 12:00 Tokyo
const MIN = 60_000, DAY = 86_400_000;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';

let now: number, db: ReturnType<typeof memSql>, store: StoreCore, logged: [string, Record<string, unknown>][];
beforeEach(() => {
  now = T0;
  db = memSql();
  logged = [];
  store = storeOf(db, () => now, { log: (e, d) => logged.push([e, d]) });
});

const api = (key: string, action: string, b: Record<string, unknown> = {}) => store.handle({ key, action, ...b }, 0) as Record<string, any>;
const make = (key = KEY_A, b: Record<string, unknown> = {}): ShareRow => {
  const r = api(key, 'share_make', { kind: 'trips', days: 365, ...b });
  expect(r.ok).toBe(true);
  return r.row as ShareRow;
};
const makeT = (key = KEY_A, b: Record<string, unknown> = {}): ShareRow => make(key, { kind: 'trails', days: 30, ...b });
const read = (t: string, o: Partial<ShareReadIn> = {}) => store.share.read({ t, self: false, ip: '203.0.113.7', ua: IPHONE, cc: 'JP', ...o });
const rowOf = (id: string) => (api(KEY_A, 'share_visits', { id }) as { row: ShareRow }).row;

describe('the share actions', () => {
  it('A makes a link: its token and id, a year by default preset, its label; B lists it, renames it, turns it off and on', () => {
    const r = make(KEY_A, { label: '  両親へ ' });
    expect(r).toMatchObject({ kind: 'trips', ref: 'all', label: '両親へ', by: 'A', at: '2026-11-20T03:00:00.000Z', exp: '2027-11-20T03:00:00.000Z', off: null, views: 0, uniq: 0, first: null, last: null });
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(r.id).toMatch(/^[0-9a-f]{16}$/);
    expect(api(KEY_B, 'share_list').rows).toEqual([r]);
    expect(api(KEY_B, 'share_set', { id: r.id, label: '友だち' }).row.label).toBe('友だち');
    now += DAY;
    const off = api(KEY_B, 'share_set', { id: r.id, off: true }).row as ShareRow;
    expect(off.off).toBe('2026-11-21T03:00:00.000Z');
    // turning it off again keeps the first time; back on (取り消す)
    expect(api(KEY_A, 'share_set', { id: r.id, off: true }).row.off).toBe(off.off);
    expect(api(KEY_A, 'share_set', { id: r.id, off: false }).row.off).toBeNull();
    expect(logged.filter(([e]) => e === 'share').map(([, d]) => d.op)).toEqual(['make', 'set', 'set', 'set', 'set']);
    expect(JSON.stringify(logged)).not.toContain(r.token);
    expect(JSON.stringify(logged)).not.toContain(r.id);
  });
  it('a trips snapshot that can’t be built is served as none (fail closed) and told once a build: do.error', async () => {
    const r = make();
    (store.share as unknown as { io: { source: { pack: () => never } } }).io.source.pack = () => { throw new TypeError('a new shape'); };
    const a = await read(r.token), b = await read(r.token);
    expect([a.reply.ok, b.reply.ok]).toEqual([false, false]);
    expect(logged.filter(([e]) => e === 'do.error')).toEqual([['do.error', { where: 'share.trips', name: 'TypeError', msg: 'a new shape' }]]);
  });

  it('期限を変更: a preset from now (even after the expiry: it comes back); anything but a preset refused', () => {
    const r = make(KEY_A, { days: 7 });
    expect(r.exp).toBe('2026-11-27T03:00:00.000Z');
    now += 30 * DAY;
    expect(rowOf(r.id).exp < new Date(now).toISOString()).toBe(true);
    expect(api(KEY_B, 'share_set', { id: r.id, days: 30 }).row.exp).toBe(new Date(now + 30 * DAY).toISOString());
    for (const days of [0, 1, 366, 400, '365', null]) expect(api(KEY_A, 'share_make', { kind: 'trips', days })).toEqual({ ok: false, error: 'bad_request' });
    expect(api(KEY_A, 'share_set', { id: r.id, days: 3650 })).toEqual({ ok: false, error: 'bad_request' });
  });
  it('refuses another kind (the v1 one-trip link\'s too), a bad id, a long label, an unknown link', () => {
    expect(api(KEY_A, 'share_make', { kind: 'board', days: 7 }).error).toBe('bad_request');
    expect(api(KEY_A, 'share_make', { kind: 'trip', ref: 'nz', days: 7 }).error).toBe('bad_request');
    expect(api(KEY_A, 'share_make', { kind: 'trips', days: 7, label: 'x'.repeat(500) }).error).toBe('bad_request');
    expect(make(KEY_A, { label: 'あ'.repeat(60) }).label).toBe('あ'.repeat(40));
    expect(api(KEY_A, 'share_set', { id: 'nope', off: true }).error).toBe('bad_request');
    expect(api(KEY_A, 'share_set', { id: '0'.repeat(16), off: true })).toEqual({ ok: false, error: 'bad_request', detail: 'no such link' });
    expect(api(KEY_A, 'share_visits', { id: '0'.repeat(16) }).error).toBe('bad_request');
  });
  it('the guest does all of it as a member (2026-11-24); a stranger is unauthorized', () => {
    const r = make();
    for (const [action, b] of [['share_list', {}], ['share_visits', { id: r.id }]] as const) {
      expect(api('d'.repeat(64), action, b)).toEqual({ ok: false, error: 'unauthorized' });
      expect(api(KEY_C, action, b)).toEqual(api(KEY_A, action, b));
    }
    const g = api(KEY_C, 'share_make', { kind: 'trips', days: 7 });
    expect(g).toMatchObject({ ok: true, row: { by: 'G' } });
    expect(api(KEY_C, 'share_set', { id: r.id, off: true }).ok).toBe(true);
    expect(rowOf(r.id).off).not.toBeNull();
  });
  it('caps: 20 live a kind; an ended link frees its place, and coming back must fit', () => {
    const rows = Array.from({ length: SHARE_LINKS_MAX.trips }, () => make());
    expect(api(KEY_A, 'share_make', { kind: 'trips', days: 7 })).toEqual({ ok: false, error: 'bad_request', detail: 'cap' });
    expect(logged.at(-1)).toEqual(['share', expect.objectContaining({ op: 'make', ok: false, why: 'cap' })]);
    // (the other kind's own 20)
    expect(makeT().kind).toBe('trails');
    api(KEY_A, 'share_set', { id: rows[0].id, off: true });
    const extra = make();
    expect(api(KEY_A, 'share_set', { id: rows[0].id, off: false })).toEqual({ ok: false, error: 'bad_request', detail: 'cap' });
    api(KEY_A, 'share_set', { id: extra.id, off: true });
    expect(api(KEY_A, 'share_set', { id: rows[0].id, off: false }).ok).toBe(true);
  });
});

describe('share_del and share_clear (削除, 終了した共有を全部削除)', () => {
  const count = (t: string, id?: string) => db.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${t}${id ? ' WHERE id = ?' : ''}`, ...(id ? [id] : [])).toArray()[0].n;
  it('an ended link (off or expired) deleted with its visits and the day’s hashes; a live one refused (`live`); again ok; logged without the id', async () => {
    const live = make(), off = make(), expired = make(KEY_B, { days: 7 });
    for (const r of [live, off, expired]) await read(r.token);
    api(KEY_A, 'share_set', { id: off.id, off: true });
    expect(api(KEY_B, 'share_del', { id: live.id })).toEqual({ ok: false, error: 'bad_request', detail: 'live' });
    expect(logged.at(-1)).toEqual(['share', { op: 'del', ok: false, why: 'live', ms: expect.any(Number) }]);
    expect(api(KEY_B, 'share_del', { id: off.id })).toEqual({ ok: true });
    expect([count('share', off.id), count('share_visit', off.id), count('share_seen', off.id)]).toEqual([0, 0, 0]);
    // (an expired one: the moment it ends)
    expect(api(KEY_A, 'share_del', { id: expired.id }).detail).toBe('live');
    now = Date.parse(expired.exp);
    expect(api(KEY_C, 'share_del', { id: expired.id })).toEqual({ ok: true });
    expect(api(KEY_A, 'share_del', { id: expired.id })).toEqual({ ok: true });
    expect((api(KEY_A, 'share_list').rows as ShareRow[]).map((r) => r.id)).toEqual([live.id]);
    expect([count('share_visit', live.id), count('share_seen', live.id)]).toEqual([1, 1]);
    expect((await read(off.token, { ip: '198.51.100.2' })).reply).toEqual(SHARE_GONE);
    for (const id of [undefined, 'nope', 1]) expect(api(KEY_A, 'share_del', { id })).toEqual({ ok: false, error: 'bad_request' });
    expect(api('d'.repeat(64), 'share_del', { id: live.id })).toEqual({ ok: false, error: 'unauthorized' });
    expect(JSON.stringify(logged)).not.toContain(off.id);
  });
  it('share_clear: every ended link counted (one just turned off too) and its visits; the live ones and their visits stay', async () => {
    const live = make(), off = make(), expired = makeT(KEY_B, { days: 7 });
    for (const r of [live, off, expired]) await read(r.token);
    now += 7 * DAY;
    api(KEY_A, 'share_set', { id: off.id, off: true });
    const ids = [live.id, off.id, expired.id];
    expect(api(KEY_C, 'share_clear', { ids })).toEqual({ ok: true, n: 2 });
    expect(logged.at(-1)).toEqual(['share', { op: 'clear', ok: true, n: 2, ms: expect.any(Number) }]);
    expect((api(KEY_A, 'share_list').rows as ShareRow[]).map((r) => r.id)).toEqual([live.id]);
    expect([count('share'), count('share_visit'), count('share_seen')]).toEqual([1, 1, 1]);
    expect(api(KEY_A, 'share_clear', { ids })).toEqual({ ok: true, n: 0 });
  });
  it('share_clear {ids}: only the ended links the confirm counted; one ended since (an undo of 無効にする still open) and one turned on again stay', async () => {
    const seen = make(), since = make(), back = make(), live = make();
    for (const r of [seen, back]) api(KEY_A, 'share_set', { id: r.id, off: true });
    // (the phone's confirm counted seen and back; then since was turned off, back turned on again)
    api(KEY_B, 'share_set', { id: since.id, off: true });
    api(KEY_A, 'share_set', { id: back.id, off: false });
    expect(api(KEY_C, 'share_clear', { ids: [seen.id, back.id] })).toEqual({ ok: true, n: 1 });
    expect((api(KEY_A, 'share_list').rows as ShareRow[]).map((r) => r.id).sort()).toEqual([since.id, back.id, live.id].sort());
    for (const ids of [undefined, 'x', [1], ['nope'], Array(501).fill(seen.id)]) expect(api(KEY_A, 'share_clear', { ids })).toEqual({ ok: false, error: 'bad_request' });
    expect(api(KEY_A, 'share_clear', { ids: [] })).toEqual({ ok: true, n: 0 });
  });
  it('a calendar’s ended link deleted (one and all), never its calendar or its marks; the calendar then has no link', () => {
    const c = api(KEY_A, 'cal_save', { title: '旅行', months: ['2026-12'], members: [{ name: 'さくら' }] }) as { cal: { id: string; members: { id: string }[] }; share: ShareRow };
    api(KEY_A, 'cal_mark', { id: c.cal.id, m: c.cal.members[0].id, c: [['2026-12-24', 'o']] });
    const second = api(KEY_A, 'share_make', { kind: 'calendar', ref: c.cal.id, days: 7 }).row as ShareRow;
    api(KEY_A, 'share_set', { id: c.share.id, off: true });
    expect(api(KEY_A, 'share_del', { id: c.share.id })).toEqual({ ok: true });
    api(KEY_A, 'share_set', { id: second.id, off: true });
    expect(api(KEY_A, 'share_clear', { ids: [second.id] })).toEqual({ ok: true, n: 1 });
    expect(count('share')).toBe(0);
    expect([count('cal'), count('cal_mark')]).toEqual([1, 1]);
    const got = api(KEY_A, 'cal_get', { id: c.cal.id });
    expect(got).toMatchObject({ ok: true, cal: { title: '旅行' }, share: null });
    expect(Object.keys(got.marks)).toEqual([c.cal.members[0].id]);
  });
});

describe('the visitor’s read', () => {
  it('a live link: its kind, ref, expiry and snapshot (no trip data yet: none); counted once, with the device and the country', async () => {
    const r = make();
    expect((await read(r.token)).reply).toEqual({ ok: true, kind: 'trips', ref: 'all', exp: r.exp, data: { trips: {} } });
    const v = api(KEY_B, 'share_visits', { id: r.id });
    expect(v.row).toMatchObject({ views: 1, uniq: 1, first: '2026-11-20T03:00:00.000Z', last: '2026-11-20T03:00:00.000Z' });
    expect(v.visits).toEqual([{ at: '2026-11-20T03:00:00.000Z', dev: 'iphone', cc: 'JP', fresh: true }]);
  });
  it('an unknown token and a turned-off link answer alike; an expired one says so, with its date', async () => {
    const r = make(KEY_A, { days: 7 });
    const unknown = await read('A'.repeat(22));
    api(KEY_A, 'share_set', { id: r.id, off: true });
    const off = await read(r.token);
    expect(off.reply).toEqual(SHARE_GONE);
    expect(JSON.stringify(unknown.reply)).toBe(JSON.stringify(off.reply));
    expect(unknown.status).toBe(off.status);
    api(KEY_A, 'share_set', { id: r.id, off: false });
    now += 7 * DAY;
    expect((await read(r.token)).reply).toEqual({ ok: false, error: 'gone', why: 'expired', exp: r.exp });
    expect(rowOf(r.id).views).toBe(0);
  });
  it('not a visit: a bot, our own phone (self), a reload within 30 minutes; after it, a visit but not a new visitor', async () => {
    const r = make();
    expect((await read(r.token, { ua: 'facebookexternalhit/1.1' })).why).toBe('bot');
    expect((await read(r.token, { ua: '' })).why).toBe('bot');
    expect((await read(r.token, { self: true })).why).toBe('self');
    expect((await read(r.token)).why).toBe('counted');
    now += 29 * MIN;
    expect((await read(r.token)).why).toBe('repeat');
    now += 2 * MIN;
    expect((await read(r.token)).why).toBe('counted');
    // another visitor (another IP, or the same IP on a Mac)
    expect((await read(r.token, { ip: '198.51.100.2' })).why).toBe('counted');
    expect((await read(r.token, { ua: MAC, cc: 'US' })).why).toBe('counted');
    expect(rowOf(r.id)).toMatchObject({ views: 4, uniq: 3 });
    const v = api(KEY_A, 'share_visits', { id: r.id }).visits as { dev: string; cc: string; fresh: boolean }[];
    // the newest first: the Mac, the other IP, the first visitor again (not new today), the first visitor
    expect(v.map((x) => [x.dev, x.cc, x.fresh])).toEqual([['mac', 'US', true], ['iphone', 'JP', true], ['iphone', 'JP', false], ['iphone', 'JP', true]]);
  });
  it('no IP, UA or hash of either is kept anywhere: the visit is its time, device class, country and freshness', async () => {
    const r = make();
    await read(r.token, { ip: '203.0.113.99', ua: IPHONE });
    const dumpAll = JSON.stringify(db.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => db.db.prepare(`SELECT * FROM "${(t as { name: string }).name}"`).all()));
    expect(dumpAll).not.toContain('203.0.113.99');
    expect(dumpAll).not.toContain('iPhone OS');
    expect(Object.keys(db.db.prepare('SELECT * FROM share_visit').get() as object)).toEqual(['seq', 'id', 'at', 'dev', 'cc', 'fresh']);
  });
  it('the day’s turn (Tokyo midnight): a new salt, the day’s hashes emptied, so the same visitor is new again', async () => {
    const r = make();
    await read(r.token);
    const salt1 = (db.db.prepare("SELECT v FROM meta WHERE k = 'share_salt'").get() as { v: string }).v;
    expect(JSON.parse(salt1).day).toBe('2026-11-20');
    expect((db.db.prepare('SELECT count(*) AS n FROM share_seen').get() as { n: number }).n).toBe(1);
    now = Date.parse('2026-11-20T15:00:00.000Z'); // 00:00 Tokyo the 21st
    expect((await read(r.token)).why).toBe('counted');
    const salt2 = (db.db.prepare("SELECT v FROM meta WHERE k = 'share_salt'").get() as { v: string }).v;
    expect(JSON.parse(salt2)).toMatchObject({ day: '2026-11-21' });
    expect(JSON.parse(salt2).s).not.toBe(JSON.parse(salt1).s);
    expect(JSON.parse(salt2).s).toMatch(/^[0-9a-f]{64}$/);
    expect(rowOf(r.id)).toMatchObject({ views: 2, uniq: 2 });
    expect((db.db.prepare('SELECT count(*) AS n FROM share_seen').get() as { n: number }).n).toBe(1);
    // a restart keeps the day's salt (meta)
    const again = storeOf(db, () => now);
    now += MIN * 40;
    expect((await again.share.read({ t: r.token, self: false, ip: '203.0.113.7', ua: IPHONE, cc: 'JP' })).why).toBe('counted');
    expect(rowOf(r.id).uniq).toBe(2);
  });
  it('keeps the last 500 visits a link (trimmed every 50th), its counters whole', async () => {
    const r = make();
    const kept = () => (db.db.prepare('SELECT count(*) AS n FROM share_visit WHERE id = ?').get(r.id) as { n: number }).n;
    for (let i = 0; i < SHARE_VISITS_KEPT + 49; i++) {
      now += 31 * MIN;
      await read(r.token, { ip: `10.0.${i >> 8}.${i & 255}` });
    }
    expect(kept()).toBe(SHARE_VISITS_KEPT + 49);
    now += 31 * MIN;
    await read(r.token, { ip: '10.9.9.9' });
    expect(kept()).toBe(SHARE_VISITS_KEPT);
    expect(rowOf(r.id).views).toBe(SHARE_VISITS_KEPT + 50);
    expect((api(KEY_A, 'share_visits', { id: r.id }).visits as unknown[]).length).toBe(50);
  });
  it('a network’s visits on a link: its devices counted, never a new User-Agent per read (6 an hour, then repeats)', async () => {
    const r = make();
    const whys: string[] = [];
    for (let i = 0; i < 10; i++) whys.push((await read(r.token, { ua: `${IPHONE} x${i}` })).why);
    expect(whys).toEqual([...Array<string>(SHARE_COUNTED_PER_NET_HOUR).fill('counted'), ...Array<string>(10 - SHARE_COUNTED_PER_NET_HOUR).fill('repeat')]);
    expect(rowOf(r.id).views).toBe(SHARE_COUNTED_PER_NET_HOUR);
    // another network meanwhile, and the same one the next hour
    expect((await read(r.token, { ip: '198.51.100.40' })).why).toBe('counted');
    now += 60 * MIN;
    expect((await read(r.token, { ua: `${IPHONE} x0` })).why).toBe('counted');
  });
  it('limits: a visitor’s 30 reads a minute, 20 misses an hour, then busy (429)', async () => {
    const r = make();
    for (let i = 0; i < SHARE_VISITOR_PER_MINUTE; i++) expect((await read(r.token)).status).toBe(200);
    expect(await read(r.token)).toMatchObject({ status: 429, reply: { ok: false, error: 'busy' }, why: 'busy' });
    expect((await read(r.token, { ip: '198.51.100.9' })).status).toBe(200);
    now += MIN;
    expect((await read(r.token)).status).toBe(200);
    for (let i = 0; i < SHARE_MISSES_PER_HOUR; i++) {
      now += 4 * 1000;
      expect((await read('B'.repeat(22), { ip: '192.0.2.1' })).reply).toEqual(SHARE_GONE);
    }
    expect((await read(r.token, { ip: '192.0.2.1' })).status).toBe(429);
    now += 60 * MIN;
    expect((await read(r.token, { ip: '192.0.2.1' })).status).toBe(200);
  });
  it('limits: one visitor (an address, an IPv6 /64) can’t use up the reads in all, whatever its User-Agent', async () => {
    const r = make();
    for (let i = 0; i < 700; i++) await read('C'.repeat(22), { ip: '192.0.2.50', ua: `bot-${i}` });
    for (let i = 0; i < 40; i++) await read(r.token, { ip: `2001:db8:1:2:${i.toString(16)}::1`, ua: `UA ${i}` });
    expect((await read(r.token, { ip: '2001:db8:1:2:ffff::9' })).status).toBe(429);
    expect((await read(r.token, { ip: '198.51.100.9' })).status).toBe(200);
    expect(ipNet('2001:0db8:0001:0002:abcd::1')).toBe('2001:db8:1:2::/64');
    expect(ipNet('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(ipNet('203.0.113.7')).toBe('203.0.113.7');
  });
});

describe('the whole trips page (a `trips` link)', () => {
  const ev = (key: string, id: string, type: string, data: Record<string, unknown>) => {
    const r = api(key, 'event', { id, type, data: { at: now, ...data } });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  };
  const plant = () => {
    ev(KEY_A, 'p1', 'pack', { trip: 'nz', id: '_cat1abc', kind: 'cat', ord: 9, name: { ja: '買うもの' }, icon: 'cart', by: 'A' });
    ev(KEY_B, 'p2', 'pack', { trip: 'nz', id: '_itm1abc', kind: 'item', cat: '_cat1abc', ord: 0, name: { ja: '日焼け止め' }, note: { ja: '予約 XK7Q2P の店で' }, by: 'B' });
    ev(KEY_C, 'p3', 'pack', { trip: 'nz', id: '_gst1abc', kind: 'item', cat: '_cat1abc', ord: 1, name: { ja: 'GUESTITEM' }, by: 'G' });
    ev(KEY_A, 'p4', 'pack_chk', { trip: 'nz', id: '_itm1abc', v: 1 });
    ev(KEY_A, 'n1', 'trip_note', { trip: 'nz', v: { flightRef: 'SECRET1', traveller1: 'HUANG/WAYLON', meet: '集合 8:00', memo: 'Hotel 予約番号：4F7K9Z' } });
    ev(KEY_A, 'n2', 'trip_note', { trip: 'zao', v: { stay: '蔵王の宿 checkin 15:00' } });
  };

  it('every trip’s packing (the guest’s too) and free notes, redacted; never the {p:} values, ticks or anything else', async () => {
    plant();
    const r = make();
    const out = await read(r.token);
    expect(out.reply.ok).toBe(true);
    const data = (out.reply as unknown as { data: { trips: Record<string, { pack: unknown[]; notes: string[] }> } }).data;
    expect(Object.keys(data.trips).sort()).toEqual(['nz', 'zao']);
    expect(data.trips.nz.pack).toEqual([
      { id: '_cat1abc', kind: 'cat', ord: 9, name: { ja: '買うもの' }, icon: 'cart' },
      { id: '_itm1abc', kind: 'item', cat: '_cat1abc', ord: 0, name: { ja: '日焼け止め' }, note: { ja: '予約 🔒 の店で' } },
      { id: '_gst1abc', kind: 'item', cat: '_cat1abc', ord: 1, name: { ja: 'GUESTITEM' } }
    ]);
    expect(data.trips.nz.notes).toEqual(['集合 8:00', 'Hotel 予約番号:🔒']);
    expect(data.trips.zao).toEqual({ pack: [], notes: ['蔵王の宿 checkin 15:00'] });
    const text = JSON.stringify(out.reply);
    for (const s of ['SECRET1', 'HUANG', 'XK7Q2P', '4F7K9Z', '"by"', 'sound', r.label || '"label"', '"views"']) expect(text).not.toContain(s);
  });
  it('reads the record only through the packing query (its four event types), and builds again only when they change', async () => {
    plant();
    const r = make();
    const seen: { q: string; b: unknown[] }[] = [];
    const sql = db.sql, orig = sql.exec.bind(sql);
    sql.exec = ((q: string, ...b: never[]) => (seen.push({ q, b }), orig(q, ...b))) as Sql['exec'];
    try {
      await read(r.token);
      const first = seen.filter((x) => /\bevents\b/.test(x.q));
      expect(first).toHaveLength(4); // one a trip (okinawa, seattle, nz, zao), no version query
      expect(seen.filter((x) => /\b(metrics|uploads|ids|food_img|metrics_held)\b/.test(x.q))).toEqual([]);
      // (by the trip's slots alone: no `type IN`, which read every trip's pack rows by the type index, R9c M5)
      for (const x of first) {
        expect(x.q).not.toMatch(/type IN/);
        expect(x.b.every((v) => typeof v === 'string' && /^(pack|pack_chk|pack_reset|trip_note)\|/.test(v))).toBe(true);
      }
      seen.length = 0;
      await read(r.token, { ip: '198.51.100.20' });
      expect(seen.filter((x) => /\bevents\b/.test(x.q))).toHaveLength(0); // the snapshot held: no SQL to know (packGen)
    } finally {
      sql.exec = orig;
    }
    now += MIN;
    ev(KEY_A, 'n3', 'trip_note', { trip: 'zao', v: { stay: '宿は変更' } });
    const data = ((await read(r.token, { ip: '198.51.100.21' })).reply as unknown as { data: { trips: Record<string, { notes: string[] }> } }).data;
    expect(data.trips.zao.notes).toEqual(['宿は変更']);
  });
  it('a snapshot that can’t be built is never served (fail closed)', async () => {
    const r = make();
    const s = store.share as unknown as { io: { source?: unknown } };
    const was = s.io.source;
    s.io.source = { pack: () => { throw new Error('x'); } };
    try {
      expect((await read(r.token)).reply).toEqual(SHARE_GONE);
    } finally {
      s.io.source = was;
    }
  });
  it('a visit’s time is to the minute (a later one in the same minute a millisecond on)', async () => {
    const r = make();
    now = T0 + 41_234;
    await read(r.token);
    await read(r.token, { ip: '198.51.100.30' });
    const v = api(KEY_A, 'share_visits', { id: r.id }).visits as { at: string }[];
    expect(v.map((x) => x.at)).toEqual(['2026-11-20T03:00:00.001Z', '2026-11-20T03:00:00.000Z']);
  });
});

describe('the 03:00 sweep', () => {
  it('deletes the links ended over 90 days ago with their visits; live and recently ended ones stay', async () => {
    const live = make(), off = make(), expired = make(KEY_B, { days: 7 }), recent = make();
    await read(off.token);
    api(KEY_A, 'share_set', { id: off.id, off: true });
    now += 9 * DAY;
    api(KEY_A, 'share_set', { id: recent.id, off: true });
    now += 88 * DAY;
    expect(store.share.sweep()).toEqual({ n: 1 }); // the off one (97 days); the expired one ended 90 days ago today
    now += 1 * DAY + MIN;
    expect(store.share.sweep()).toEqual({ n: 1 });
    const ids = (api(KEY_A, 'share_list').rows as ShareRow[]).map((x) => x.id).sort();
    expect(ids).toEqual([live.id, recent.id].sort());
    expect((db.db.prepare('SELECT count(*) AS n FROM share_visit').get() as { n: number }).n).toBe(0);
    expect(expired.id).toBeTruthy();
  });
});

describe('the Worker’s gate (shareRoute)', () => {
  const ORIGIN = 'https://island-fund.pages.dev';
  const req = (body: string, o: { origin?: string | null; method?: string; ua?: string } = {}) => new Request('https://relay/share', {
    method: o.method ?? 'POST',
    headers: { 'Content-Type': 'text/plain', ...(o.origin === null ? {} : { Origin: o.origin ?? ORIGIN }), 'User-Agent': o.ua ?? IPHONE, 'CF-Connecting-IP': '203.0.113.7' },
    ...((o.method ?? 'POST') === 'POST' ? { body } : {})
  });
  it('refuses junk with GONE and no request to the record; another origin or none 403', async () => {
    const reader = vi.fn(async () => ({ status: 200, reply: { ok: true, kind: 'trips', ref: 'all', exp: 'x', data: {} } as const }));
    for (const body of ['', 'nope', '{}', '{"t":"short"}', `{"t":"${'a'.repeat(23)}"}`, `{"t":"${'a'.repeat(21)}="}`, JSON.stringify({ t: 'a'.repeat(22), pad: 'x'.repeat(300) })]) {
      const res = await shareRoute(req(body), ORIGIN, reader);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(SHARE_GONE);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
    expect((await shareRoute(req('{}', { origin: 'https://evil.example' }), ORIGIN, reader)).status).toBe(403);
    expect((await shareRoute(req('{}', { origin: null }), ORIGIN, reader)).status).toBe(403);
    expect((await shareRoute(req('', { method: 'GET' }), ORIGIN, reader)).status).toBe(405);
    // a body with no Content-Length (a stream) is read no further than the cap
    const big = new ReadableStream({ start(c) { for (let i = 0; i < 100; i++) c.enqueue(new TextEncoder().encode('x'.repeat(1000))); c.close(); } });
    const chunked = new Request('https://relay/share', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' }, body: big, duplex: 'half' } as RequestInit);
    expect(await (await shareRoute(chunked, ORIGIN, reader)).json()).toEqual(SHARE_GONE);
    expect(reader).not.toHaveBeenCalled();
  });
  it('hands a well-formed read on with the visitor’s IP, UA, country and self; CORS for our origin', async () => {
    const reader = vi.fn(async (_i: ShareReadIn) => ({ status: 200, reply: SHARE_GONE }));
    const r = req(JSON.stringify({ t: 'a'.repeat(22), self: true, k: ['trips'] }));
    Object.defineProperty(r, 'cf', { value: { country: 'NZ' } });
    const res = await shareRoute(r, ORIGIN, reader);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(reader).toHaveBeenCalledWith({ t: 'a'.repeat(22), self: true, ip: '203.0.113.7', ua: IPHONE, cc: 'NZ' });
    const busy = await shareRoute(req(JSON.stringify({ t: 'a'.repeat(22) })), ORIGIN, async () => ({ status: 429, reply: { ok: false, error: 'busy' } }));
    expect(busy.status).toBe(429);
    const down = await shareRoute(req(JSON.stringify({ t: 'a'.repeat(22) })), ORIGIN, () => Promise.reject(new Error('x')));
    expect([down.status, await down.json()]).toEqual([503, { ok: false, error: 'busy' }]);
  });
});

describe('the backup', () => {
  it('the dump carries the links and their visits (not the day’s hashes, not the salt); a load into an empty record is them, idempotent', async () => {
    const a = make(KEY_A, { label: '両親へ' }), b = makeT(KEY_B);
    await read(a.token);
    await read(a.token, { ip: '198.51.100.3', ua: MAC, cc: 'US' });
    api(KEY_B, 'share_set', { id: b.id, off: true });
    const dump = store.dumper.dump().rows;
    expect(dump.share).toHaveLength(2);
    expect(dump.share_visit).toHaveLength(2);
    const text = [...store.dumper.dumpText()].join('');
    expect(JSON.parse(text).rows.share).toEqual(dump.share);
    expect(text).not.toContain('share_seen');
    expect(text).not.toContain('share_salt');
    const db2 = memSql();
    const fresh = storeOf(db2, () => now);
    expect(fresh.load({ rows: { share: dump.share } })).toMatchObject({ ok: true, share: 2 });
    expect(fresh.load({ rows: { share_visit: dump.share_visit } })).toMatchObject({ ok: true, share_visit: 2 });
    expect(fresh.load({ rows: { share: dump.share, share_visit: dump.share_visit } })).toMatchObject({ ok: true, share: 0, share_visit: 0, skipped: 0 });
    expect(fresh.dumper.dump().rows.share).toEqual(dump.share);
    expect(fresh.dumper.dump().rows.share_visit).toEqual(dump.share_visit);
    expect(fresh.dumper.counts()).toMatchObject({ share: 2, share_visit: 2 });
    // the restored link reads as it did (a restore to before a revocation would bring the link back: runbook §6)
    expect((await fresh.share.read({ t: a.token, self: false, ip: '1.1.1.1', ua: IPHONE, cc: 'JP' })).reply.ok).toBe(true);
    expect((await fresh.share.read({ t: b.token, self: false, ip: '1.1.1.1', ua: IPHONE, cc: 'JP' })).reply).toEqual(SHARE_GONE);
  });
  it('a load skips a malformed link, a kind gone (the v1 `trip`) and a visit of a link it doesn’t have; an older dump’s `items` ignored', () => {
    const r = store.load({ rows: { share: [['x'], ['0'.repeat(16), 'a'.repeat(22), 'trip', 'nz', '', 'A', '2026-11-20T03:00:00.000Z', '2026-11-27T03:00:00.000Z', null, 0, 0, null, null]], share_visit: [['1'.repeat(16), '2026-11-20T03:00:00.000Z', 'iphone', 'JP', 1]] } });
    expect(r).toMatchObject({ ok: true, share: 0, share_visit: 0, skipped: 3 });
    // (a dump of 2026-12-08: fourteen columns, a trails share's picked trails last)
    const old = ['2'.repeat(16), 'b'.repeat(22), 'trails', 'all', '山', 'B', '2026-11-20T03:00:00.000Z', '2026-12-20T03:00:00.000Z', null, 3, 2, null, null, '[{"slug":"ono-yama"}]'];
    expect(store.load({ rows: { share: [old] } })).toMatchObject({ ok: true, share: 1, skipped: 0 });
    expect(store.dumper.dump().rows.share).toEqual([old.slice(0, 13)]);
  });
});

describe('the migration', () => {
  it('a record at the step before (with rows) gains the share tables, its rows untouched', () => {
    const m = memSql();
    // a record made by the relay before step 7: built, then the tables taken away and the mark set back
    const old = storeOf(m, () => now);
    old.handle({ key: KEY_A, action: 'event', id: 'e1', type: 'pref', data: { key: 'sound', value: true } }, 0);
    for (const t of ['share', 'share_visit', 'share_seen']) m.db.exec(`DROP TABLE ${t}`);
    m.db.exec("UPDATE meta SET v = '6' WHERE k = 'schema_v'");
    const events = (m.db.prepare('SELECT count(*) AS n FROM events').get() as { n: number }).n;
    const s = storeOf(m, () => now);
    expect(s.schemaV()).toBe(SCHEMA_V);
    expect(s.dumper.counts()).toMatchObject({ events, share: 0, share_visit: 0 });
    expect((s.handle({ key: KEY_B, action: 'share_make', kind: 'trips', days: 7 }, 0) as { ok: boolean }).ok).toBe(true);
  });

  it('step 21 (the user’s call, 2026-12-08): every share, visit and day’s hash deleted, `share` rebuilt without `secret` and `items`; nothing else touched', async () => {
    const m = memSql();
    const old = storeOf(m, () => now);
    old.handle({ key: KEY_A, action: 'event', id: 'e1', type: 'pref', data: { key: 'sound', value: true } }, 0);
    // (the record as step 20 left it: the two columns, links of the old kinds, their visits and hashes)
    m.db.exec('ALTER TABLE share ADD COLUMN secret TEXT; ALTER TABLE share ADD COLUMN items TEXT');
    const at = '2026-11-20T03:00:00.000Z', exp = '2027-11-20T03:00:00.000Z';
    for (const [id, kind, ref, items] of [['1'.repeat(16), 'trip', 'nz', null], ['2'.repeat(16), 'trips', 'all', null], ['3'.repeat(16), 'trails', 'all', '[{"slug":"ono-yama"}]']] as const) {
      m.db.prepare('INSERT INTO share (id, token, kind, ref, label, by, at, exp, items) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, id[0].repeat(22), kind, ref, '', 'A', at, exp, items);
    }
    m.db.prepare('INSERT INTO share_visit (id, at, dev, cc, fresh) VALUES (?, ?, ?, ?, ?)').run('2'.repeat(16), at, 'iphone', 'JP', 1);
    m.db.prepare('INSERT INTO share_seen (id, h, at) VALUES (?, ?, ?)').run('2'.repeat(16), 'ab', 1);
    m.db.exec("UPDATE meta SET v = '20' WHERE k = 'schema_v'");
    const events = (m.db.prepare('SELECT count(*) AS n FROM events').get() as { n: number }).n;
    const s = storeOf(m, () => now);
    expect(s.schemaV()).toBe(SCHEMA_V);
    for (const t of ['share', 'share_visit', 'share_seen']) expect((m.db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n, t).toBe(0);
    expect((m.db.prepare('PRAGMA table_info(share)').all() as { name: string }[]).map((c) => c.name)).toEqual(['id', 'token', 'kind', 'ref', 'label', 'by', 'at', 'exp', 'off_at', 'views', 'uniq', 'first_at', 'last_at']);
    expect(m.db.prepare("SELECT name FROM sqlite_master WHERE name = 'share_ref'").all()).toHaveLength(1);
    expect(s.dumper.counts()).toMatchObject({ events, share: 0, share_visit: 0 });
    // (an old token is gone; a new share works)
    expect((await s.share.read({ t: '3'.repeat(22), self: false, ip: '1.1.1.1', ua: IPHONE, cc: 'JP' })).reply).toEqual(SHARE_GONE);
    expect((s.handle({ key: KEY_A, action: 'share_make', kind: 'trails', days: 7 }, 0) as { ok: boolean }).ok).toBe(true);
  });
});

describe('a `trails` share', () => {
  it('made by kind alone (nothing picked: stray `ref`, `items` ignored), the usual token, listed with every other share and today’s reads', async () => {
    const r = makeT(KEY_B, { label: '山の友だち', ref: 'nz', items: [{ slug: 'ono-yama' }] });
    expect(r).toMatchObject({ kind: 'trails', ref: 'all', label: '山の友だち', by: 'B', views: 0 });
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Object.keys(r)).toEqual(['id', 'token', 'kind', 'ref', 'label', 'by', 'at', 'exp', 'off', 'views', 'uniq', 'first', 'last']);
    const t = make();
    now += 1;
    const l = make();
    const list = api(KEY_C, 'share_list');
    expect([list.rows[0].id, list.rows.slice(1).map((x: ShareRow) => x.id).sort()]).toEqual([l.id, [r.id, t.id].sort()]);
    expect(list.today).toEqual({ n: 0, max: 5000 });
    const got = await read(r.token);
    expect(got.reply).toMatchObject({ ok: true, kind: 'trails', ref: 'all', exp: r.exp });
    expect(got.why).toBe('counted');
    expect(rowOf(r.id).views).toBe(1);
    expect(api(KEY_A, 'share_list').today).toEqual({ n: 1, max: 5000 });
    // (share_set: label, expiry, off; a stray `items` ignored)
    expect(api(KEY_A, 'share_set', { id: r.id, label: 'x', items: [] }).row).toEqual({ ...rowOf(r.id), label: 'x' });
  });
});

describe('a `trails` share read live, and its photos (ShareCore.read, ShareCore.pic)', () => {
  const T = T0 - 60_000;
  const ev = (key: string, id: string, type: string, data: Record<string, unknown>) => expect(api(key, 'event', { id, type, data }).ok, `${type} ${id}`).toBe(true);
  const IMG = (c: string) => c.repeat(32);
  const seed = () => {
    ev(KEY_A, 'e1', 'hike', { id: 'hmwoe44dcabcd', at: T, name: '御岳山', area: '奥多摩', status: 'done', date: '2026-11-01', src: 'yamap', ref: 'a12345', km: 9.5, gainM: 800, notes: 'ume と 7:10 駐車' });
    ev(KEY_A, 'e2', 'hike_trk', { id: 'hmwoe44dcabcd', v: 1, len: 5000, pts: [[139.1, 35.6, 400], [139.2, 35.7, 900]], wpts: [] });
    ev(KEY_B, 'e3', 'hike_pic', { id: 'pa000001', at: T, slug: 'u-hmwoe44dcabcd', img: IMG('a'), th: IMG('b'), w: 1600, h: 1200 });
    ev(KEY_C, 'e4', 'hike_pic', { id: 'pa000002', at: T, slug: 'ono-yama', img: IMG('c'), th: IMG('d'), w: 1600, h: 900 });
    ev(KEY_A, 'e5', 'hike_cover', { slug: 'ono-yama', pic: 'pa000002' });
    // the guest's own hike (planned, no track), its photo and start time; a guide trail's start time
    ev(KEY_C, 'g1', 'hike', { id: 'hmwoe55guest01', at: T, name: '高尾山', area: '八王子', status: 'planned', date: '2026-12-20', src: 'manual', km: 6, diff: 'easy', notes: 'GUESTNOTE' });
    ev(KEY_C, 'g2', 'hike_pic', { id: 'pa000005', at: T, slug: 'u-hmwoe55guest01', img: IMG('e'), th: IMG('f'), w: 900, h: 1600 });
    ev(KEY_C, 'g3', 'hike_start', { slug: 'u-hmwoe55guest01', hm: '7:05' });
    ev(KEY_B, 'g4', 'hike_start', { slug: 'ono-yama', hm: '08:30' });
  };
  /** A reply's trails by key. */
  const byKey = (r: { reply: unknown }) => new Map(((r.reply as { data: { trails: SharedTrail[] } }).data.trails).map((t) => [t.key, t]));
  const pictures = new Map<string, string>();
  beforeEach(() => {
    pictures.clear();
    for (const c of 'abcdef12') pictures.set(IMG(c), `bytes ${c}`);
    store = storeOf(db, () => now, { log: (e, d) => logged.push([e, d]) });
    // (the record's hike_img, here a map: the test of the table itself is himg.test's)
    (store as unknown as { imgGet: (k: string, id: string) => unknown }).imgGet = (_k: string, id: string) => (pictures.has(id) ? { type: 'image/jpeg', bytes: new TextEncoder().encode(pictures.get(id)) } : null);
  });
  const pic = (t: string, key: string, n: number, s: 'th' | 'full' = 'th') => store.share.pic({ t, key, n, s });
  const text = (r: ReturnType<typeof pic>) => (r.status === 200 ? new TextDecoder().decode(r.bytes) : r.status);

  it('every trail: the guide’s (its order), then every hike, anyone’s, the guest’s too; whitelisted fields, photos as {n, w, h}, the cover by n, start times', async () => {
    seed();
    const a = makeT();
    const r = await read(a.token);
    expect(r.reply).toMatchObject({ ok: true, kind: 'trails', ref: 'all', exp: a.exp });
    const got = byKey(r);
    expect([...got.keys()]).toEqual([...SHARE_GUIDE_SLUGS, 'u1', 'u2']);
    expect(got.get('lake-22')).toEqual({ key: 'lake-22', guide: 'lake-22', pics: [], cover: null });
    expect(got.get('ono-yama')).toEqual({ key: 'ono-yama', guide: 'ono-yama', pics: [{ n: 0, w: 1600, h: 900 }], cover: 0, start: '08:30' });
    expect(got.get('u1')).toEqual({ key: 'u1', hike: { name: '御岳山', area: '奥多摩', km: 9.5, gainM: 800, status: 'done', date: '2026-11-01', track: { v: 1, len: 5000, pts: [[139.1, 35.6, 400], [139.2, 35.7, 900]], wpts: [] } }, pics: [{ n: 0, w: 1600, h: 1200 }], cover: null });
    expect(got.get('u2')).toEqual({ key: 'u2', hike: { name: '高尾山', area: '八王子', km: 6, diff: 'easy', status: 'planned', date: '2026-12-20', track: null }, pics: [{ n: 0, w: 900, h: 1600 }], cover: null, start: '07:05' });
    // never the notes, the YAMAP ref or source, who, an id, a picture's id
    for (const never of ['ume', 'GUESTNOTE', 'a12345', 'yamap', 'manual', 'hmwoe', 'pa00000', '"who"', '"by"', '"at"', '"notes"', '"src"', IMG('a'), IMG('b'), IMG('c'), IMG('e')]) expect(JSON.stringify(r.reply), never).not.toContain(never);
    // a change (a photo removed): the next read has it
    ev(KEY_B, 'e6', 'hike_pic', { id: 'pa000001', at: T + 1, rm: true });
    expect(byKey(await read(a.token)).get('u1')!.pics).toEqual([]);
    // a hike removed: gone, the next one's key moves up
    ev(KEY_A, 'e7', 'hike', { id: 'hmwoe44dcabcd', at: T + 2, rm: true });
    expect([...byKey(await read(a.token, { ip: '198.51.100.8' })).keys()].slice(-1)).toEqual(['u1']);
  });

  it('a trail: every photo standing on it, anyone’s, oldest first; a removed one gone', async () => {
    seed();
    ev(KEY_A, 'e7', 'hike_pic', { id: 'pa000003', at: T - 5, slug: 'ono-yama', img: IMG('e'), th: IMG('f'), w: 800, h: 600 });
    ev(KEY_B, 'e8', 'hike_pic', { id: 'pa000004', at: T + 5, slug: 'ono-yama', img: IMG('1'), th: IMG('2'), w: 800, h: 600 });
    const a = makeT();
    const thumbs = (key: string, n: number) => [0, 1, 2].slice(0, n).map((i) => text(pic(a.token, key, i)));
    expect(thumbs('ono-yama', 3)).toEqual(['bytes f', 'bytes d', 'bytes 2']);
    expect(text(pic(a.token, 'ono-yama', 1, 'full'))).toBe('bytes c');
    expect(thumbs('u1', 1)).toEqual(['bytes b']);
    expect(thumbs('u2', 1)).toEqual(['bytes f']);
    ev(KEY_B, 'e9', 'hike_pic', { id: 'pa000004', at: T + 6, rm: true });
    expect(pic(a.token, 'ono-yama', 2).status).toBe(404);
    const r = byKey(await read(a.token));
    expect([r.get('ono-yama')!.pics.length, r.get('u1')!.pics.length]).toEqual([2, 1]);
  });

  it('a photo only while the share is live and only one in its snapshot: off, expired, another kind, an unknown token, a key or n not in it 404', () => {
    seed();
    const a = makeT();
    expect(text(pic(a.token, 'ono-yama', 0))).toBe('bytes d');
    for (const [key, n] of [['ono-yama', 1], ['u3', 0], ['lake-22', 0]] as const) expect(pic(a.token, key, n).status, `${key} ${n}`).toBe(404);
    expect(pic('z'.repeat(22), 'ono-yama', 0).status).toBe(404);
    expect(pic(make().token, 'ono-yama', 0).status).toBe(404);
    api(KEY_A, 'share_set', { id: a.id, off: true });
    expect(pic(a.token, 'ono-yama', 0).status).toBe(404);
    api(KEY_A, 'share_set', { id: a.id, off: false });
    expect(pic(a.token, 'ono-yama', 0).status).toBe(200);
    now = Date.parse(a.exp);
    expect(pic(a.token, 'ono-yama', 0).status).toBe(404);
    // (its picture gone from the record: 404)
    now = T0;
    pictures.clear();
    expect(pic(a.token, 'ono-yama', 0).status).toBe(404);
  });

  it('a snapshot over its kind’s max is gone (fail closed)', async () => {
    const a = makeT();
    const def = SHARE_KINDS.trails as unknown as { max: number };
    const max = def.max;
    def.max = 10;
    try {
      expect((await read(a.token)).reply).toEqual(SHARE_GONE);
    } finally {
      def.max = max;
    }
    // (held 10 min: a new day's read builds it again)
    now += 11 * MIN;
    expect((await read(a.token)).reply.ok).toBe(true);
  });
});

describe('the friends’ day (ShareCore: every share’s reads and photos together, and one share’s)', () => {
  let kv: Map<string, unknown>, puts: number;
  const mk = (dayMax?: number) => {
    store = storeOf(db, () => now, { log: (e, d) => logged.push([e, d]), shareDayMax: dayMax, kv: { get: <T,>(k: string) => kv.get(k) as T | undefined, put: (k, v) => (puts++, kv.set(k, structuredClone(v))) } });
  };
  beforeEach(() => {
    kv = new Map();
    puts = 0;
    mk(10);
  });
  const reads = (t: string, n: number, ip = (i: number) => `198.51.100.${i % 250}`) => Promise.all(Array.from({ length: n }, (_, i) => read(t, { ip: ip(i), ua: `${IPHONE} ${i}` })));

  it('past the day’s budget every share is busy 503 `spent` (photos too), uncounted, said once (share.budget warn); the next Tokyo day open again', async () => {
    const a = make(), b = makeT();
    await reads(a.token, 6);
    expect(store.share.pic({ t: b.token, key: 'ono-yama', n: 0, s: 'th' }).status).toBe(404);
    await reads(b.token, 3);
    expect(api(KEY_A, 'share_list').today).toEqual({ n: 10, max: 10 });
    expect(logged.filter(([e]) => e === 'share.budget')).toEqual([['share.budget', { n: 10, max: 10 }]]);
    const r = await read(b.token, { ip: '192.0.2.1' });
    expect([r.status, r.reply, r.spent]).toEqual([503, { ok: false, error: 'busy' }, true]);
    expect(store.share.pic({ t: b.token, key: 'ono-yama', n: 0, s: 'th' })).toEqual({ status: 503, spent: true });
    expect(api(KEY_A, 'share_list').today.n).toBe(10);
    expect(logged.filter(([e]) => e === 'share.budget')).toHaveLength(1);
    // (Tokyo's midnight: 15:00 UTC)
    now = Date.parse('2026-11-20T15:00:00.000Z');
    expect((await read(a.token, { ip: '192.0.2.1' })).status).toBe(200);
    expect(api(KEY_A, 'share_list').today).toEqual({ n: 1, max: 10 });
  });

  it('a scanner spends nothing: unknown tokens\' reads and photos never charge the day; a network\'s photo misses past 20 an hour busy, uncharged', async () => {
    mk(50);
    for (let i = 0; i < 100; i++) await read('B'.repeat(21) + String.fromCharCode(65 + (i % 26)), { ip: `10.9.${i}.1` });
    expect(api(KEY_A, 'share_list').today).toEqual({ n: 0, max: 50 });
    const miss = () => store.share.pic({ t: 'C'.repeat(22), key: 'ono-yama', n: 0, s: 'th', ip: '203.0.113.9' });
    for (let i = 0; i < 20; i++) expect(miss().status).toBe(404);
    expect(miss()).toEqual({ status: 503 });
    expect(api(KEY_A, 'share_list').today).toEqual({ n: 0, max: 50 });
    // (the real links still read)
    expect((await read(make().token, { ip: '192.0.2.30' })).status).toBe(200);
  });

  it('put in batches (every 10th request, 30 s after the last put, the day’s turn): a restart undercounts by at most 9; reads and photos alike, a miss never (default 5,000)', async () => {
    mk();
    const a = make(), t = makeT();
    await reads(a.token, 3);
    await read('A'.repeat(22), { ip: '192.0.2.5' });
    store.share.pic({ t: t.token, key: 'ono-yama', n: 0, s: 'th' });
    // (the day's first put only: 4 counted (the unknown token's read never: R9c M1), none a 10th, all within 30 s)
    expect(puts).toBe(1);
    expect(kv.get('share_day')).toMatchObject({ day: '2026-11-20', n: 0, w: 0 });
    expect(api(KEY_A, 'share_list').today).toEqual({ n: 4, max: 5000 });
    await reads(a.token, 6, (i) => `198.51.101.${i}`);
    expect(puts).toBe(2);
    expect(kv.get('share_day')).toMatchObject({ n: 10 });
    await reads(a.token, 9, (i) => `198.51.102.${i}`);
    expect(puts).toBe(2);
    // (a restart now: 19 counted, 10 kept, so 9 short)
    mk();
    expect(api(KEY_A, 'share_list').today).toEqual({ n: 10, max: 5000 });
    // (a new instance's first request puts; then 30 s after the last put, the next request does)
    await read(t.token, { ip: '192.0.2.6' });
    expect(puts).toBe(3);
    await read(t.token, { ip: '192.0.2.8' });
    expect(puts).toBe(3);
    now += 30_000;
    await read(t.token, { ip: '192.0.2.7' });
    expect(puts).toBe(4);
    mk();
    expect(api(KEY_A, 'share_list').today.n).toBe(13);
  });

  it('one share past 1,000 reads a day is busy 503 (not `spent`); the others go on; a trails share\'s photos their own 3,000', async () => {
    mk(5000);
    const a = make(), b = make();
    for (let i = 0; i < 1000; i++) {
      // (the reads in all a minute: SHARE_READS_PER_MINUTE)
      if (i % 500 === 0) now += MIN;
      await read(a.token, { ip: `10.${Math.floor(i / 250)}.${i % 250}.1`, ua: IPHONE });
    }
    const r = await read(a.token, { ip: '192.0.2.9' });
    expect([r.status, r.reply, r.spent]).toEqual([503, { ok: false, error: 'busy' }, undefined]);
    expect((await read(b.token, { ip: '192.0.2.9' })).status).toBe(200);
    // (a trails share's photos count apart, 3,000 a day: its page stays readable past 1,000 of them)
    const c = makeT();
    const p = () => store.share.pic({ t: c.token, key: 'ono-yama', n: 0, s: 'th' });
    for (let i = 0; i < 1000; i++) expect(p().status).toBe(404);
    expect(p().status).toBe(404);
    expect((await read(c.token, { ip: '192.0.2.10' })).status).toBe(200);
    for (let i = 0; i < 1999; i++) p();
    expect(p()).toEqual({ status: 503 });
    // (each reach said once: share.budget link, pic)
    expect(logged.filter(([e]) => e === 'share.budget')).toEqual([['share.budget', { n: 1000, max: 1000, what: 'link' }], ['share.budget', { n: 3000, max: 3000, what: 'pic' }]]);
  });
});

describe('a `calendar` share (the ref per kind: the calendar’s id)', () => {
  const cal = () => api(KEY_A, 'cal_save', { title: '旅行', months: ['2026-12'], members: [{ name: 'さくら' }] }) as { cal: { id: string; members: { id: string }[]; upd: string }; share: ShareRow };

  it('read: its calendar’s data (CalData, no by or at); a ref no calendar holds is SHARE_GONE', async () => {
    const { cal: c, share } = cal();
    api(KEY_A, 'cal_mark', { id: c.id, m: c.members[0].id, c: [['2026-12-24', 'o']] });
    const r = await read(share.token);
    expect(r.reply).toEqual({ ok: true, kind: 'calendar', ref: c.id, exp: share.exp, data: { cal: { id: c.id, title: '旅行', months: ['2026-12'], members: c.members, marks: { [c.members[0].id]: { '2026-12': '-'.repeat(23) + 'o' + '-'.repeat(7) } }, opts: { type: 'poll', theme: 'plain', to: '' }, upd: c.upd } } });
    expect(r.why).toBe('counted');
    db.sql.exec('DELETE FROM cal');
    expect((await read(share.token, { ip: '198.51.100.5' })).reply).toEqual(SHARE_GONE);
  });

  it('a snapshot that can’t be built is served as none (fail closed), told once a calendar: do.error', async () => {
    const a = cal(), b = cal();
    (store.share as unknown as { io: { source: { calendar: () => never } } }).io.source.calendar = () => { throw new TypeError('a new shape'); };
    for (const t of [a.share.token, a.share.token, b.share.token]) expect((await read(t)).reply).toEqual(SHARE_GONE);
    expect(logged.filter(([e]) => e === 'do.error')).toEqual([['do.error', { where: 'share.calendar', name: 'TypeError', msg: 'a new shape' }], ['do.error', { where: 'share.calendar', name: 'TypeError', msg: 'a new shape' }]]);
  });

  it('share_make: the ref must be a calendar’s id that exists, 2 live a calendar (`cap`); share_list names it by the title (null once it dangles)', () => {
    const { cal: c, share } = cal();
    for (const ref of [undefined, 'all', 'x']) expect(api(KEY_A, 'share_make', { kind: 'calendar', ref, days: 30 })).toEqual({ ok: false, error: 'bad_request' });
    expect(api(KEY_A, 'share_make', { kind: 'calendar', ref: '0'.repeat(16), days: 30 })).toEqual({ ok: false, error: 'bad_request', detail: 'no such calendar' });
    expect(SHARE_LINKS_MAX.calendar).toBe(2);
    const second = api(KEY_B, 'share_make', { kind: 'calendar', ref: c.id, days: 30, label: '友だち' });
    expect(second.row).toMatchObject({ kind: 'calendar', ref: c.id, label: '友だち', name: '旅行' });
    expect(api(KEY_A, 'share_make', { kind: 'calendar', ref: c.id, days: 30 })).toEqual({ ok: false, error: 'bad_request', detail: 'cap' });
    // (another calendar's own 2; turning one off frees its place, and coming back must fit)
    expect(cal().share.kind).toBe('calendar');
    api(KEY_A, 'share_set', { id: share.id, off: true });
    expect(api(KEY_A, 'share_make', { kind: 'calendar', ref: c.id, days: 7 }).ok).toBe(true);
    expect(api(KEY_A, 'share_set', { id: share.id, off: false })).toEqual({ ok: false, error: 'bad_request', detail: 'cap' });
    db.sql.exec('DELETE FROM cal WHERE id = ?', c.id);
    expect((api(KEY_A, 'share_list').rows as ShareRow[]).filter((r) => r.ref === c.id).map((r) => r.name)).toEqual([null, null, null]);
    expect((api(KEY_A, 'share_list').rows as ShareRow[]).filter((r) => r.kind !== 'calendar').every((r) => !('name' in r))).toBe(true);
  });

  it('a load keeps a calendar link (its ref an id, not `all`; before its calendar, which loads after it); a calendar ref of the wrong shape skipped', () => {
    const { share } = cal();
    const rows = store.share.dumpRows();
    const fresh = storeOf(memSql(), () => now);
    const wrong = [...rows.share[0]];
    wrong[0] = '3'.repeat(16);
    wrong[1] = 'c'.repeat(22);
    wrong[3] = 'all';
    expect(fresh.load({ rows: { share: [...rows.share, wrong] } })).toMatchObject({ ok: true, share: 1, skipped: 1 });
    expect((fresh.handle({ key: KEY_A, action: 'share_list' }, 0) as unknown as { rows: ShareRow[] }).rows).toEqual([{ ...share, name: null }]);
  });
});

describe('the Worker’s side of the friends’ routes (sharePicRoute, ShareStop, the origins)', () => {
  const SHARE_ORIGINS = 'https://umeway.github.io';
  const T = 'a'.repeat(22);
  const get = (path: string, o: { origin?: string; method?: string } = {}) => new Request(`https://relay${path}`, { method: o.method ?? 'GET', headers: { 'CF-Connecting-IP': '203.0.113.7', ...(o.origin ? { Origin: o.origin } : {}) } });
  const picture = vi.fn(async (_a: SharePicAsk): Promise<SharePicOut> => ({ status: 200, type: 'image/webp', bytes: new Uint8Array([1, 2, 3]) }));
  beforeEach(() => picture.mockClear());

  it('serves the record’s picture, cached a day privately; an <img> (no Origin) or the friends’ origins (CORS); another origin 403', async () => {
    const res = await sharePicRoute(get(`/share/p/${T}/ono-yama/3?s=full`), SHARE_ORIGINS, picture);
    expect([res.status, res.headers.get('Cache-Control'), res.headers.get('Content-Type'), [...new Uint8Array(await res.arrayBuffer())]]).toEqual([200, 'private, max-age=86400', 'image/webp', [1, 2, 3]]);
    expect(picture).toHaveBeenCalledWith({ t: T, key: 'ono-yama', n: 3, s: 'full', ip: '203.0.113.7' });
    const cors = await sharePicRoute(get(`/share/p/${T}/u1/0?s=th`, { origin: 'https://umeway.github.io' }), SHARE_ORIGINS, picture);
    expect([cors.status, cors.headers.get('Access-Control-Allow-Origin')]).toEqual([200, 'https://umeway.github.io']);
    expect((await sharePicRoute(get(`/share/p/${T}/u1/0?s=th`, { origin: 'https://evil.example' }), SHARE_ORIGINS, picture)).status).toBe(403);
    expect((await sharePicRoute(get(`/share/p/${T}/u1/0?s=th`, { method: 'POST' }), SHARE_ORIGINS, picture)).status).toBe(405);
    expect(picture).toHaveBeenCalledTimes(2);
  });

  it('a path or size that isn’t one is 404 with no request to the record; the record’s 404 and 503 passed on, no-store', async () => {
    for (const p of [`/share/p/${T}/ono-yama/3`, `/share/p/${T}/ono-yama/3?s=big`, `/share/p/short/ono-yama/0?s=th`, `/share/p/${T}/Ono/0?s=th`, `/share/p/${T}/ono-yama/900?s=th`, `/share/p/${T}/ono-yama/01?s=th`, `/share/p/${T}/ono-yama?s=th`]) {
      expect((await sharePicRoute(get(p), SHARE_ORIGINS, picture)).status, p).toBe(404);
    }
    expect(picture).not.toHaveBeenCalled();
    const gone = await sharePicRoute(get(`/share/p/${T}/u1/0?s=th`), SHARE_ORIGINS, async () => ({ status: 404 }));
    expect([gone.status, gone.headers.get('Cache-Control')]).toEqual([404, 'no-store']);
    const down = await sharePicRoute(get(`/share/p/${T}/u1/0?s=th`), SHARE_ORIGINS, () => Promise.reject(new Error('x')));
    expect([down.status, down.headers.get('Retry-After')]).toEqual([503, '60']);
    const gated = await sharePicRoute(get(`/share/p/${T}/u1/0?s=th`), SHARE_ORIGINS, picture, () => 429);
    expect(gated.status).toBe(429);
    expect(picture).not.toHaveBeenCalled();
  });

  it('the isolate’s stop: once the record says `spent`, /share and /share/p refuse until Tokyo’s next midnight with no request to the record', async () => {
    let t = Date.parse('2026-11-20T03:00:00.000Z');
    const stop = new ShareStop(() => t);
    const read = vi.fn(async () => ({ status: 503, reply: { ok: false, error: 'busy' } as const, spent: true as const }));
    const post = () => new Request('https://relay/share', { method: 'POST', headers: { Origin: 'https://umeway.github.io', 'Content-Type': 'text/plain' }, body: JSON.stringify({ t: T }) });
    expect((await shareRoute(post(), SHARE_ORIGINS, read, undefined, stop)).status).toBe(503);
    expect(stop.shut).toBe(true);
    const again = await shareRoute(post(), SHARE_ORIGINS, read, undefined, stop);
    expect([again.status, await again.json(), again.headers.get('Access-Control-Allow-Origin')]).toEqual([503, { ok: false, error: 'busy' }, 'https://umeway.github.io']);
    expect((await sharePicRoute(get(`/share/p/${T}/u1/0?s=th`), SHARE_ORIGINS, picture, undefined, stop)).status).toBe(503);
    expect([read.mock.calls.length, picture.mock.calls.length]).toEqual([1, 0]);
    t = Date.parse('2026-11-20T14:59:59.999Z');
    expect(stop.shut).toBe(true);
    t += 1;
    expect(stop.shut).toBe(false);
    // (a photo's `spent` shuts it too)
    stop.spent();
    expect(stop.shut).toBe(true);
    const stop2 = new ShareStop(() => t);
    await sharePicRoute(get(`/share/p/${T}/u1/0?s=th`), SHARE_ORIGINS, async () => ({ status: 503, spent: true }), undefined, stop2);
    expect(stop2.shut).toBe(true);
  });

  it('POST /share on the friends’ origins only (umeway’s, and localhost for dev and the tests): never the app’s own', async () => {
    const reader = vi.fn(async () => ({ status: 200, reply: SHARE_GONE }));
    const post = (origin: string) => new Request('https://relay/share', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'text/plain' }, body: JSON.stringify({ t: T }) });
    expect((await shareRoute(post('https://umeway.github.io'), SHARE_ORIGINS, reader)).status).toBe(200);
    expect((await shareRoute(post('http://localhost:5173'), SHARE_ORIGINS, reader)).status).toBe(200);
    expect((await shareRoute(post('https://island-fund.pages.dev'), SHARE_ORIGINS, reader)).status).toBe(403);
    expect((await shareRoute(post('https://umeway.github.io'), 'https://island-fund.pages.dev', reader)).status).toBe(403);
  });
});
