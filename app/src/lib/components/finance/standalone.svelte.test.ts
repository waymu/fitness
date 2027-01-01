// お金's own app's store (standalone.svelte.ts) against a fake relay and a fake copy: how it opens (no key, a key
// without its person, the guest's), the reads (an empty poll stores only its cursor: the rows, the ledger and the
// IndexedDB copy left alone; pages followed; another epoch read whole; a forbidden read is the guest's), the pairing
// (a code's and a key's replies as the page says them; pairing as the other member drops this phone's money; in a
// browser tab another person's island key replaced only when they say so), and この端末を外す drops the money alone
// (a read in flight writes nothing after it): in a browser tab (the island's storage too) the island's key, queue and outbox
// stay; in the home-screen app (its own) the key goes. The real relay's side of each: money-app.spec (e2e/record.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventRow } from '#lib/contract/api.ts';
import { LIVE, type KV } from '#lib/sync/storage.ts';

const h = vi.hoisted(() => ({
  replies: [] as (object | Promise<object>)[],
  posts: [] as Record<string, unknown>[],
  writes: [] as string[],
  cleared: 0,
  whoami: { ok: true, me: 'A' } as object,
}));
vi.mock('#lib/sync/transport.ts', () => ({
  post: async (action: string, body: Record<string, unknown> = {}, o: { key?: string | null } = {}) =>
    (h.posts.push({ action, ...body, ...(o.key === null ? { keyless: true } : {}) }), h.replies.shift() ?? { ok: false, error: 'offline' }),
  whoami: async () => h.whoami
}));
vi.mock('./moneyCache.ts', () => ({
  readMoney: async () => null,
  writeMoney: async () => void h.writes.push('rows'),
  writeCursor: async () => void h.writes.push('cursor'),
  dropMoney: async () => void h.writes.push('drop')
}));
vi.mock('#lib/sync/cache.ts', () => ({ clearCache: async () => void h.cleared++ }));

const kv = (init: Record<string, string> = {}): KV & { m: Map<string, string> } => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const ent = (id: string) => JSON.stringify({ id, k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: '', cat: '食費' });
const row = (at: string, type: string, data: string): EventRow => [at, 'A', `ev-${at}`, type as EventRow[3], data];
const reply = (now: string, events: EventRow[], rev = 'r1') => ({ ok: true, me: 'A', now, rev, rows: { events } });

async function fresh(local: KV, standalone = false, session: KV | null = null) {
  vi.resetModules();
  (await import('#lib/sync/storage.ts')).configureStorage({ local, session });
  vi.stubGlobal('navigator', { onLine: true, ...(standalone ? { standalone: true } : {}) });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
  vi.stubGlobal('location', { search: '' });
  await import('#lib/i18n/money.ts');
  const { standaloneMoney } = await import('./standalone.svelte.ts');
  return standaloneMoney;
}
const settle = () => new Promise((ok) => setTimeout(ok, 0));
const reset = () => ((h.replies = []), (h.posts = []), (h.writes = []), (h.cleared = 0), (h.whoami = { ok: true, me: 'A' }));
const paired = () => ({ [LIVE.key]: 'k'.repeat(32), [LIVE.me]: '"A"' });

describe('お金 (/money): opening', () => {
  beforeEach(reset);
  afterEach(() => vi.unstubAllGlobals());

  it('no key: the pairing, nothing asked of the relay', async () => {
    const m = await fresh(kv());
    await m.start();
    expect([m.state, h.posts]).toEqual(['pair', []]);
  });
  it('a key kept without its person: whoami says whose (kept); the guest’s: メンバー専用; unreachable: the pairing', async () => {
    const local = kv({ [LIVE.key]: 'k'.repeat(32) });
    h.whoami = { ok: true, me: 'B' };
    const m = await fresh(local);
    await m.start();
    expect([m.state, m.me, local.m.get(LIVE.me)]).toEqual(['ready', 'B', '"B"']);
    h.whoami = { ok: true, me: 'G' };
    const g = await fresh(kv({ [LIVE.key]: 'k'.repeat(32) }));
    await g.start();
    expect(g.state).toBe('guest');
    h.whoami = { ok: false, error: 'offline' };
    const off = await fresh(kv({ [LIVE.key]: 'k'.repeat(32) }));
    await off.start();
    expect(off.state).toBe('pair');
  });
  it('no copy kept: loading while the first read is on its way (not 「まだありません」), done as it lands', async () => {
    let land!: (r: object) => void;
    h.replies = [new Promise<object>((ok) => (land = ok))];
    const m = await fresh(kv(paired()));
    await m.start();
    expect([m.state, m.loading]).toEqual(['ready', true]);
    land(reply('2026-11-04T03:00:00.000Z', [row('2026-11-03T01:00:00.000Z', 'fin_e', ent('e1'))]));
    await settle();
    await settle();
    expect([m.loading, m.ledger.entries.length]).toEqual([false, 1]);
  });
});

describe('お金 (/money): reads', () => {
  beforeEach(reset);
  afterEach(() => vi.unstubAllGlobals());

  it('an empty poll stores the cursor alone: the rows, the ledger and the copy as they were', async () => {
    h.replies.push(reply('2026-11-29T00:00:00.000Z', [row('2026-11-28T00:00:00.000Z', 'fin_e', ent('a'))]));
    const m = await fresh(kv({ [LIVE.key]: 'k'.repeat(32), [LIVE.me]: '"A"' }));
    await m.start();
    await settle();
    expect(h.writes).toEqual(['rows']);
    const ledger = m.ledger;
    expect([...ledger.all.keys()]).toEqual(['a']);
    h.replies.push(reply('2026-11-29T00:01:00.000Z', []));
    await m.refresh();
    expect(h.writes).toEqual(['rows', 'cursor']);
    expect(m.ledger).toBe(ledger);
    // a poll with a row: the copy written again
    h.replies.push(reply('2026-11-29T00:02:00.000Z', [row('2026-11-29T00:01:30.000Z', 'fin_e', ent('b'))]));
    await m.refresh();
    expect(h.writes).toEqual(['rows', 'cursor', 'rows']);
    expect([...m.ledger.all.keys()].sort()).toEqual(['a', 'b']);
  });
  it('the money slice paged (`after` the last page’s next), then read on `since` the last read’s time', async () => {
    h.replies.push({ ...reply('2026-11-29T00:00:00.000Z', [row('2026-11-28T00:00:00.000Z', 'fin_e', ent('a'))]), next: 'p1' });
    h.replies.push(reply('2026-11-29T00:00:00.000Z', [row('2026-11-28T00:01:00.000Z', 'fin_e', ent('b'))]));
    const m = await fresh(kv(paired()));
    await m.start();
    await settle();
    expect([...m.ledger.all.keys()].sort()).toEqual(['a', 'b']);
    h.replies.push(reply('2026-11-29T00:05:00.000Z', []));
    await m.refresh();
    expect(h.posts.map(({ action, kinds, since, after }) => ({ action, kinds, since, after }))).toEqual([
      { action: 'snapshot', kinds: 'fin', since: undefined, after: undefined },
      { action: 'snapshot', kinds: 'fin', since: undefined, after: 'p1' },
      { action: 'snapshot', kinds: 'fin', since: '2026-11-29T00:00:00.000Z', after: undefined }
    ]);
  });
  it('another epoch than the copy’s (the record rebuilt): read again whole, the old rows dropped', async () => {
    h.replies.push(reply('2026-11-29T00:00:00.000Z', [row('2026-11-28T00:00:00.000Z', 'fin_e', ent('a'))], 'r1'));
    const m = await fresh(kv(paired()));
    await m.start();
    await settle();
    h.replies.push(reply('2026-11-29T00:01:00.000Z', [], 'r2'), reply('2026-11-29T00:01:00.000Z', [row('2026-11-29T00:00:30.000Z', 'fin_e', ent('b'))], 'r2'));
    await m.refresh();
    expect(h.posts.at(-1)).toMatchObject({ action: 'snapshot', kinds: 'fin' });
    expect(h.posts.at(-1)).not.toHaveProperty('since');
    expect([...m.ledger.all.keys()]).toEqual(['b']);
  });
  it('a read refused forbidden (the guest’s key, pasted before or rotated): メンバー専用, never the money; offline: the copy, said offline', async () => {
    h.replies.push({ ok: false, error: 'forbidden' });
    const m = await fresh(kv(paired()));
    await m.start();
    await settle();
    expect(m.state).toBe('guest');
    const off = await fresh(kv(paired()));
    await off.start();
    await settle();
    expect([off.state, off.offline, off.rekey]).toEqual(['ready', true, false]);
  });
  it('back online: an op waiting out a long backoff (minutes offline) goes at once, not when its wait ends; ↻ sends a parked one too', async () => {
    const { localDateAt } = await import('#lib/time/dates.ts');
    // (~8 minutes without signal: 9 tries so far; one set aside, already woken once today)
    const waiting = { id: 'f1', type: 'fin_e', data: JSON.parse(ent('x')), queuedAt: 1, tries: 9, nextAt: 0 };
    const parked = { id: 'f2', type: 'fin_e', data: JSON.parse(ent('y')), queuedAt: 2, tries: 3, nextAt: 0, parked: true, parkedAt: 1, autoDay: localDateAt(Date.now()) };
    const local = kv({ ...paired(), [LIVE.queue]: JSON.stringify([waiting, parked]) });
    const m = await fresh(local);
    const on: Record<string, () => void> = {};
    vi.stubGlobal('addEventListener', (k: string, f: () => void) => void (on[k] = f));
    vi.stubGlobal('document', { addEventListener: () => {}, hidden: false, visibilityState: 'visible' });
    // opened still without signal (no reply: offline): its 10th try fails, the next minutes away
    await m.start();
    await settle();
    const sent = () => h.posts.filter((p) => p.action === 'events').flatMap((p) => (p.events as { id: string }[]).map((e) => e.id));
    const wait = (JSON.parse(local.m.get(LIVE.queue)!) as { id: string; nextAt: number }[]).find((e) => e.id === 'f1')!.nextAt - Date.now();
    expect([sent(), wait > 200_000]).toEqual([['f1'], true]);
    h.replies.push({ ok: true, now: '2026-11-29T00:00:01.000Z', results: [{ id: 'f1', ok: true }] }, reply('2026-11-29T00:00:01.000Z', []));
    on.online();
    await vi.waitUntil(() => sent().length > 1);
    expect(sent()).toEqual(['f1', 'f1']);
    // (↻ a tap after that sync is done: its flush over, the read it brought in)
    await settle();
    h.replies.push({ ok: true, now: '2026-11-29T00:00:02.000Z', results: [{ id: 'f2', ok: true }] }, reply('2026-11-29T00:00:02.000Z', []));
    await m.refresh();
    expect(sent()).toEqual(['f1', 'f1', 'f2']);
  });
  it('offline: the phone’s (navigator.onLine) or the relay unreached; the network back while hidden: shown again, read at once (past the floor) and no longer offline', async () => {
    h.replies.push(reply('2026-11-29T00:00:00.000Z', [row('2026-11-28T00:00:00.000Z', 'fin_e', ent('a'))]));
    const m = await fresh(kv(paired()));
    const on: Record<string, () => void> = {};
    vi.stubGlobal('document', { addEventListener: (k: string, f: () => void) => void (on[k] = f), hidden: false, visibilityState: 'visible' });
    await m.start();
    await settle();
    expect(m.offline).toBe(false);
    vi.stubGlobal('navigator', { onLine: false });
    expect(m.offline, 'the phone offline').toBe(true);
    // the next read finds no relay (no reply: offline), the phone back online by the time it's shown again (no
    // 'online' while hidden), within READ_FLOOR_MS of the last read
    await m.refresh();
    vi.stubGlobal('navigator', { onLine: true });
    expect(m.offline, 'the relay unreached').toBe(true);
    const asked = h.posts.length;
    h.replies.push(reply('2026-11-29T00:00:10.000Z', []));
    on.visibilitychange();
    await settle();
    await settle();
    expect([h.posts.length - asked, m.offline]).toEqual([1, false]);
    // shown again, reached: floored
    on.visibilitychange();
    await settle();
    expect(h.posts.length - asked).toBe(1);
  });
});

describe('お金 (/money): pairing', () => {
  beforeEach(reset);
  afterEach(() => vi.unstubAllGlobals());
  it('a code: its member’s key and person kept, ready (a page let go is let back); asked keyless', async () => {
    const local = kv({ [LIVE.moneyOff]: '1' });
    const m = await fresh(local);
    await m.start();
    h.replies.push({ ok: true, me: 'B', key: 'b'.repeat(64) });
    expect(await m.redeem('ABCD-EFGH')).toBe('ok');
    expect(h.posts[0]).toEqual({ action: 'pairredeem', code: 'ABCD-EFGH', keyless: true });
    expect([m.state, m.me, local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.moneyOff)]).toEqual(['ready', 'B', 'b'.repeat(64), '"B"', undefined]);
  });
  it('a code refused: said as pair.ts reads it, nothing kept', async () => {
    const local = kv();
    const m = await fresh(local);
    await m.start();
    h.replies.push({ ok: false, error: 'forbidden' });
    expect(await m.redeem('ABCD-EFGH')).toBe('wrong');
    expect([m.state, local.m.get(LIVE.key)]).toEqual(['pair', undefined]);
  });
  describe("in a browser tab holding the other member's island key", () => {
    const island = { id: 'i1', type: 'tally', data: { date: '2026-11-29' }, queuedAt: 1, tries: 0, nextAt: 0 };
    const held = () => kv({ [LIVE.key]: 'a'.repeat(64), [LIVE.me]: '"A"', [LIVE.moneyOff]: '1', [LIVE.queue]: JSON.stringify([island]), [LIVE.outbox]: '{"k":"h","es":[]}' });
    it('asks first, naming whose; refused, the island keeps its key, person, queue and outbox', async () => {
      const local = held();
      const m = await fresh(local);
      await m.start();
      h.replies.push({ ok: true, me: 'B', key: 'b'.repeat(64) });
      const ask = vi.fn((_m: string) => false);
      expect(await m.redeem('ABCD-EFGH', ask)).toBe('kept');
      expect(ask.mock.calls[0][0]).toContain(m.names.A);
      expect([m.state, local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.outbox)]).toEqual(['pair', 'a'.repeat(64), '"A"', '{"k":"h","es":[]}']);
      expect(JSON.parse(local.m.get(LIVE.queue)!)).toHaveLength(1);
      expect(h.writes).not.toContain('drop');
    });
    it("confirmed: replaced, that person's unsent island events and outbox dropped (a pasted key alike)", async () => {
      const local = held();
      const m = await fresh(local);
      await m.start();
      h.whoami = { ok: true, me: 'B' };
      expect(await m.pairKey('b'.repeat(64), () => true)).toBe('ok');
      expect([m.state, local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.queue), local.m.get(LIVE.outbox)]).toEqual(['ready', 'b'.repeat(64), '"B"', undefined, undefined]);
    });
    it('the home-screen app (its own storage) asks nothing', async () => {
      const local = held();
      const m = await fresh(local, true);
      await m.start();
      h.replies.push({ ok: true, me: 'B', key: 'b'.repeat(64) });
      const ask = vi.fn((_m: string) => false);
      expect(await m.redeem('ABCD-EFGH', ask)).toBe('ok');
      expect([ask.mock.calls.length, local.m.get(LIVE.key)]).toEqual([0, 'b'.repeat(64)]);
    });
  });
  it('pairing as the other member drops this phone’s queued money and copy; as the same member keeps them', async () => {
    const money = JSON.stringify([{ id: 'f1', type: 'fin_e', data: { id: 'x' }, queuedAt: 1, tries: 0, nextAt: 0 }]);
    const local = kv({ [LIVE.me]: '"A"', [LIVE.queue]: money });
    const m = await fresh(local);
    await m.start();
    h.whoami = { ok: true, me: 'A' };
    expect(await m.pairKey('a'.repeat(64))).toBe('ok');
    const ids = () => (JSON.parse(local.m.get(LIVE.queue) ?? '[]') as { id: string }[]).map((e) => e.id);
    expect([ids(), h.writes.includes('drop')]).toEqual([['f1'], false]);
    h.whoami = { ok: true, me: 'B' };
    expect(await m.pairKey('b'.repeat(64), () => true)).toBe('ok');
    expect([ids(), local.m.get(LIVE.me), h.writes.includes('drop')]).toEqual([[], '"B"', true]);
  });
  it('a `pref locale` left by /money’s brief 言語 of 2cfd59088 (the island’s pref then): never sent here (its flush takes お金’s ops alone), dropped by another person’s pairing', async () => {
    const pref = { id: 'p1', type: 'pref', data: { key: 'locale', value: 'en' }, queuedAt: 1, tries: 0, nextAt: 0 };
    const money = { id: 'f1', type: 'fin_e', data: JSON.parse(ent('x')), queuedAt: 2, tries: 0, nextAt: 0 };
    const local = kv({ ...paired(), [LIVE.queue]: JSON.stringify([pref, money]) });
    h.replies.push({ ok: true, now: '2026-11-29T00:00:00.000Z', results: [{ ok: true }] }, reply('2026-11-29T00:00:00.000Z', []));
    const m = await fresh(local);
    await m.start();
    await vi.waitUntil(() => h.posts.some((p) => p.action === 'events'));
    const sent = h.posts.filter((p) => p.action === 'events').flatMap((p) => (p.events as { type: string }[]).map((e) => e.type));
    const ids = () => (JSON.parse(local.m.get(LIVE.queue) ?? '[]') as { id: string }[]).map((e) => e.id);
    expect(sent).toEqual(['fin_e']);
    await vi.waitUntil(() => !ids().includes('f1'));
    expect(ids()).toEqual(['p1']);
    h.whoami = { ok: true, me: 'B' };
    expect(await m.pairKey('b'.repeat(64), () => true)).toBe('ok');
    expect(ids()).toEqual([]);
  });
  it('an edit the record refused stale (the other phone changed the entry meanwhile, LM-04): said, never silent, and the money read again', async () => {
    const money = { id: 'f1', type: 'fin_e', data: JSON.parse(ent('x')), queuedAt: 2, tries: 0, nextAt: 0 };
    const local = kv({ ...paired(), [LIVE.queue]: JSON.stringify([money]) });
    h.replies.push({ ok: true, now: '2026-11-29T00:00:00.000Z', results: [{ id: 'f1', ok: false, error: 'bad_request', detail: 'stale' }] }, reply('2026-11-29T00:00:00.000Z', []), reply('2026-11-29T00:00:01.000Z', []));
    const m = await fresh(local);
    // (the page's own toast module: fresh() loads it anew)
    const { toasts } = await import('#lib/ui-state/toast.svelte.ts');
    await m.start();
    await vi.waitUntil(() => h.posts.some((p) => p.action === 'events'));
    await vi.waitUntil(() => toasts.current !== null);
    expect(toasts.current?.text).toBe('ほかの端末で変更されていたため、保存できませんでした。内容を確認して、もう一度編集してください。');
    const at = h.posts.findIndex((p) => p.action === 'events');
    await vi.waitUntil(() => h.posts.slice(at + 1).some((p) => p.action === 'snapshot'));
  });
  it('an add the record refused for its category (Settings renamed it meanwhile): said, and kept for its form to open on again; one linked to a bank line said why', async () => {
    const add = { id: 'f1', type: 'fin_e', data: JSON.parse(ent('x')), queuedAt: 2, tries: 0, nextAt: 0 };
    const local = kv({ ...paired(), [LIVE.queue]: JSON.stringify([add]) });
    h.replies.push({ ok: true, now: '2026-11-29T00:00:00.000Z', results: [{ id: 'f1', ok: false, error: 'bad_request', detail: 'not a category' }] }, reply('2026-11-29T00:00:00.000Z', []));
    const m = await fresh(local);
    const { toasts } = await import('#lib/ui-state/toast.svelte.ts');
    await m.start();
    await vi.waitUntil(() => toasts.current !== null);
    expect(toasts.current?.text).toBe('カテゴリーが変わっていたため、保存できませんでした。カテゴリーを選び直してください。');
    expect(m.refusedAdd).toEqual(JSON.parse(ent('x')));
    expect(m.takeRefused()).toEqual(JSON.parse(ent('x')));
    expect(m.refusedAdd).toBeNull();
    // an edit of who paid, refused as its entry is linked to the other's bank line (the phone can't see the link)
    h.replies.push({ ok: true, now: '2026-11-29T00:00:01.000Z', results: [{ ok: false, error: 'bad_request', detail: 'link disagrees' }] });
    m.send('fin_e', { ...JSON.parse(ent('y')), payer: 'B' }, JSON.parse(ent('y')));
    await vi.waitUntil(() => toasts.current?.text !== 'カテゴリーが変わっていたため、保存できませんでした。カテゴリーを選び直してください。');
    expect(toasts.current?.text).toBe('銀行の明細と結びついているため、支払った人と返金かどうかは変えられません。');
    expect(m.refusedAdd).toBeNull();
  });
  it('several adds refused for their category (made offline, sent in one flush; one more while a form is up): every one kept, its form taken in turn', async () => {
    const add = (id: string, n: number) => ({ id: `f${n}`, type: 'fin_e', data: JSON.parse(ent(id)), queuedAt: n, tries: 0, nextAt: 0 });
    const local = kv({ ...paired(), [LIVE.queue]: JSON.stringify([add('x', 1), add('y', 2)]) });
    const notCat = (id: string) => ({ id, ok: false, error: 'bad_request', detail: 'not a category' });
    h.replies.push({ ok: true, now: '2026-11-29T00:00:00.000Z', results: [notCat('f1'), notCat('f2')] }, reply('2026-11-29T00:00:00.000Z', []));
    const m = await fresh(local);
    await m.start();
    await vi.waitUntil(() => m.refusedAdd !== null);
    // a third, refused before the first form was taken
    h.replies.push({ ok: true, now: '2026-11-29T00:00:01.000Z', results: [notCat('z')] }, reply('2026-11-29T00:00:01.000Z', []));
    m.send('fin_e', JSON.parse(ent('z')));
    await vi.waitUntil(() => h.posts.filter((p) => p.action === 'events').length === 2);
    await settle();
    const ids = [m.takeRefused(), m.takeRefused(), m.takeRefused(), m.takeRefused()].map((e) => e?.id ?? null);
    expect(ids).toEqual(['x', 'y', 'z', null]);
    expect(m.refusedAdd).toBeNull();
  });
  it('a key rotated (every send and read unauthorized): no retry loop; the code screen, said why, the queue kept; paired again as the same member, the op sent', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const money = { id: 'f1', type: 'fin_e', data: JSON.parse(ent('x')), queuedAt: 2, tries: 0, nextAt: 0 };
      const local = kv({ ...paired(), [LIVE.queue]: JSON.stringify([money]) });
      h.replies = Array.from({ length: 200 }, () => ({ ok: false, error: 'unauthorized' }));
      const m = await fresh(local);
      await m.start();
      await vi.advanceTimersByTimeAsync(60_000);
      const ids = () => (JSON.parse(local.m.get(LIVE.queue) ?? '[]') as { id: string }[]).map((e) => e.id);
      const sends = () => h.posts.filter((p) => p.action === 'events').length;
      expect([sends(), m.state, m.rekey, ids()]).toEqual([1, 'pair', true, ['f1']]);
      // a new code from the other phone, redeemed: the same member, so the queue and copy stay and the op goes
      h.replies = [{ ok: true, me: 'A', key: 'n'.repeat(64) }, { ok: true, now: '2026-11-29T00:00:00.000Z', results: [{ id: 'f1', ok: true }] }, reply('2026-11-29T00:00:00.000Z', [])];
      expect(await m.redeem('ABCD-EFGH')).toBe('ok');
      await vi.advanceTimersByTimeAsync(0);
      expect([sends(), m.state, m.rekey, ids(), local.m.get(LIVE.key)]).toEqual([2, 'ready', false, [], 'n'.repeat(64)]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a key rotated, then a code for the other member redeemed: the queue and the log dropped before anything is sent (theirs, never under the new key)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const money = { id: 'f1', type: 'fin_e', data: JSON.parse(ent('x')), queuedAt: 2, tries: 0, nextAt: 0 };
      const local = kv({ ...paired(), [LIVE.queue]: JSON.stringify([money]), [LIVE.outbox]: '{"k":"h","es":[]}' });
      h.replies = [{ ok: false, error: 'unauthorized' }];
      const m = await fresh(local);
      await m.start();
      await vi.advanceTimersByTimeAsync(0);
      expect([m.state, m.rekey]).toEqual(['pair', true]);
      // (a browser tab: replacing another person's island key asked first, pair.ts keepKey; yes)
      h.replies = [{ ok: true, me: 'B', key: 'n'.repeat(64) }, reply('2026-11-29T00:00:00.000Z', [])];
      expect(await m.redeem('ABCD-EFGH', () => true)).toBe('ok');
      await vi.advanceTimersByTimeAsync(0);
      expect([m.state, m.me, local.m.get(LIVE.queue) ?? '[]', local.m.get(LIVE.outbox)]).toEqual(['ready', 'B', '[]', undefined]);
      expect(h.posts.filter((p) => p.action === 'events')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('another tab of this browser paired as the other member meanwhile: an add here isn\'t sent under their key; the view opened again as theirs', async () => {
    const local = kv(paired());
    h.replies.push(reply('2026-11-29T00:00:00.000Z', []));
    const m = await fresh(local);
    await m.start();
    await settle();
    expect([m.state, m.me]).toEqual(['ready', 'A']);
    // (the other tab's pairing: pair.ts keepKey → storeKey, the queue cleared, the key and person replaced)
    local.m.set(LIVE.key, 'b'.repeat(64));
    local.m.set(LIVE.me, '"B"');
    h.replies.push(reply('2026-11-29T00:00:01.000Z', []));
    expect(m.send('fin_e', JSON.parse(ent('z')))).toBe(false);
    await settle();
    expect(h.posts.filter((p) => p.action === 'events')).toEqual([]);
    expect(local.m.get(LIVE.queue) ?? '[]').toBe('[]');
    expect([m.state, m.me]).toEqual(['ready', 'B']);
  });
  it('a key: the guest’s is メンバー専用 and never kept; an unknown one wrong; unreachable offline, busy wait', async () => {
    const local = kv();
    const m = await fresh(local);
    await m.start();
    h.whoami = { ok: false, error: 'unauthorized' };
    expect(await m.pairKey('c'.repeat(64))).toBe('wrong');
    h.whoami = { ok: false, error: 'offline' };
    expect(await m.pairKey('c'.repeat(64))).toBe('offline');
    h.whoami = { ok: false, error: 'busy' };
    expect(await m.pairKey('c'.repeat(64))).toBe('wait');
    h.whoami = { ok: true, me: 'G' };
    expect(await m.pairKey('c'.repeat(64))).toBe('guest');
    expect([m.state, local.m.get(LIVE.key)]).toEqual(['guest', undefined]);
  });
});

describe('お金 (/money): one key with the desk view (the same page ≥ 900 px)', () => {
  beforeEach(reset);
  afterEach(() => vi.unstubAllGlobals());
  const TAB = 'island.money.sessionKey';

  it('a desk tab’s own key (このセッションだけ) is not this view’s: the pairing, the island’s key untouched', async () => {
    const local = kv({ ...paired(), [LIVE.moneyOff]: '1' }), session = kv({ [TAB]: 'b'.repeat(64) });
    const m = await fresh(local, false, session);
    await m.start();
    expect([m.state, h.posts.length, local.m.get(LIVE.key)]).toEqual(['pair', 0, 'k'.repeat(32)]);
    // the same key as the device's: usable here
    session.m.set(TAB, 'k'.repeat(32));
    h.replies.push(reply('2026-11-29T00:00:00.000Z', []));
    await m.start();
    expect(m.state).toBe('ready');
  });

  it('mounted again after the desk paired or forgot: opened again on the key as it is now', async () => {
    const local = kv();
    const m = await fresh(local);
    await m.start();
    expect(m.state).toBe('pair');
    // the window widened, the desk paired this device, narrowed again
    local.m.set(LIVE.key, 'k'.repeat(32));
    local.m.set(LIVE.me, '"A"');
    h.replies.push(reply('2026-11-29T00:00:00.000Z', [row('2026-11-28T00:00:00.000Z', 'fin_e', ent('a'))]));
    await m.start();
    await settle();
    expect([m.state, m.ledger.all.size]).toEqual(['ready', 1]);
    // the desk's 忘れる (moneyOff), narrowed again: the pairing
    local.m.set(LIVE.moneyOff, '1');
    await m.start();
    expect([m.state, m.ledger.all.size]).toEqual(['pair', 0]);
  });
});

describe('お金 (/money): この端末を外す', () => {
  beforeEach(reset);
  afterEach(() => vi.unstubAllGlobals());
  const island = { id: 'i1', type: 'tally', data: { date: '2026-11-29' }, queuedAt: 1, tries: 0, nextAt: 0 };
  const money = { id: 'f1', type: 'fin_e', data: { id: 'x' }, queuedAt: 1, tries: 0, nextAt: 0 };
  const stored = () => ({ [LIVE.key]: 'k'.repeat(32), [LIVE.me]: '"A"', [LIVE.queue]: JSON.stringify([island, money]), [LIVE.acked]: JSON.stringify([{ ...money, id: 'f0', ackedAt: 1 }]), [LIVE.outbox]: '{"k":"h","es":[]}' });

  it("in a browser tab (the island's storage): only the money goes; the island stays signed in, its events kept", async () => {
    const local = kv(stored());
    h.replies.push(reply('2026-11-29T00:00:00.000Z', []));
    const m = await fresh(local);
    await m.start();
    await m.unpair();
    expect(m.state).toBe('pair');
    expect(local.m.get(LIVE.key)).toBe('k'.repeat(32));
    expect(local.m.get(LIVE.me)).toBe('"A"');
    expect(local.m.get(LIVE.outbox)).toBeDefined();
    expect(JSON.parse(local.m.get(LIVE.queue)!).map((e: { id: string }) => e.id)).toEqual(['i1']);
    expect(local.m.get(LIVE.acked)).toBeUndefined();
    expect(h.writes).toContain('drop');
    expect(h.cleared).toBe(0);
    // and it stays let go: opened again, it asks for a code
    const again = await fresh(local);
    await again.start();
    expect(again.state).toBe('pair');
  });

  it('a read in flight as it happens writes nothing after: the copy stays gone', async () => {
    let answer: (r: object) => void = () => {};
    h.replies.push(new Promise<object>((ok) => (answer = ok)));
    const m = await fresh(kv(paired()));
    await m.start();
    await m.unpair();
    answer(reply('2026-11-29T00:00:00.000Z', [row('2026-11-28T00:00:00.000Z', 'fin_e', ent('a'))]));
    await settle();
    expect(h.writes).toEqual(['drop']);
    expect(m.ledger.all.size).toBe(0);
  });

  it("in the home-screen app (its own storage): the key, the outbox and any island snapshot go too; never another event", async () => {
    const local = kv(stored());
    h.replies.push(reply('2026-11-29T00:00:00.000Z', []));
    const m = await fresh(local, true);
    await m.start();
    await m.unpair();
    expect(m.state).toBe('pair');
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.outbox), local.m.get(LIVE.moneyOff)]).toEqual([undefined, undefined, undefined, undefined]);
    expect(JSON.parse(local.m.get(LIVE.queue)!).map((e: { id: string }) => e.id)).toEqual(['i1']);
    expect(h.cleared).toBe(1);
  });
});
