import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { SNAPSHOT_PAGE, type EventRow, type SnapshotRows } from '#lib/contract/api.ts';
import { LIVE, configureStorage, getKey, getStoredMe, localKV, type KV } from './storage.ts';
import { configureTransport, post } from './transport.ts';
import { ackedEvents, enqueue, flush, holdEvent, nextRetryAt, queued, replaceHeld, retryNow, unqueue } from './queue.ts';
import { applySnapshot, configureCache, loadCache, refreshSnapshot } from './cache.ts';
import { keyFromHash, setKey } from './pairing.ts';
import { asRecord } from './fake-record.fixture.ts';
import { composeModel } from '#lib/store/view.ts';
import { buildWeekView } from '#lib/model/week.ts';
import { emptyRows, mergeRows, maxAt } from '#lib/model/snapshot.ts';

class Mem implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

type Handler = (body: Record<string, unknown>) => unknown;
let calls: Record<string, unknown>[] = [];
let handler: Handler = () => ({ ok: true });

function fakeFetch(): typeof fetch {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    expect((init?.headers as Record<string, string>)['Content-Type']).toMatch(/^text\/plain/);
    const body = JSON.parse(String(init?.body));
    // the record answers a batch of events one result each: the handler and the call log see each event
    const out = asRecord((b) => (calls.push(b), handler(b)))(body);
    if (out instanceof Error) throw out;
    if (typeof out === 'string') return new Response(out, { status: 200 });
    return new Response(JSON.stringify(out), { status: 200 });
  }) as typeof fetch;
}

const KEY = 'ab'.repeat(32);

function configure(o: { storage?: KV; fetch?: typeof fetch; url?: string }): void {
  if (o.storage) configureStorage({ local: o.storage });
  configureTransport(o);
}

/** Cache + queue → WeekView, as the store composes it. */
function composeView(cache: Parameters<typeof composeModel>[0], queue: Parameters<typeof composeModel>[1], now: number) {
  const m = composeModel(cache, queue, now);
  return buildWeekView(m.state, m.me, m.now);
}

beforeEach(() => {
  calls = [];
  handler = () => ({ ok: true });
  configure({ storage: new Mem(), fetch: fakeFetch(), url: 'https://script.example/exec' });
  configureCache({ indexedDB: new IDBFactory() });
  setKey(KEY, 'A');
});

describe('post', () => {
  it('sends key + action in a text/plain body and returns the reply', async () => {
    handler = () => ({ ok: true, me: 'A' });
    const r = await post('whoami');
    expect(r).toEqual({ ok: true, me: 'A' });
    // with a request id and the session's (the log joins the relay's `req` to the phone's: sync/log.ts)
    expect(calls[0]).toEqual({ key: KEY, action: 'whoami', rid: expect.stringMatching(/^[0-9a-z]{10}$/), sid: expect.stringMatching(/^[0-9a-z]{10}$/) });
  });
  it('maps failures to the error taxonomy', async () => {
    handler = () => new TypeError('Load failed');
    expect(await post('snapshot')).toEqual({ ok: false, error: 'offline' });
    handler = () => '<html>Google error</html>';
    expect((await post('snapshot')).ok === false && (await post('snapshot') as { error: string }).error).toBe('unavailable');
    for (const error of ['unauthorized', 'busy', 'bad_request', 'unavailable'] as const) {
      handler = () => ({ ok: false, error, detail: 'x' });
      // (`served`: the relay itself failed it, not the network: the queue's count, queue.ts)
      expect(await post('snapshot')).toEqual({ ok: false, error, detail: 'x', ...(error === 'unavailable' ? { served: true } : {}) });
    }
    handler = () => ({ ok: false, error: 'unavailable', detail: 'restoring' });
    expect(await post('snapshot')).toEqual({ ok: false, error: 'unavailable', detail: 'restoring' });
    handler = () => ({ ok: false, error: 'weird' });
    expect(await post('snapshot')).toEqual({ ok: false, error: 'unavailable', served: true });
  });
  it('times out as unavailable (`timeout`: the page on screen throughout)', async () => {
    configure({ fetch: ((_u: unknown, init?: RequestInit) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as typeof fetch });
    expect(await post('snapshot', {}, { timeoutMs: 10 })).toEqual({ ok: false, error: 'unavailable', detail: 'timeout' });
  });
  it('without a key is unauthorized (no request)', async () => {
    configure({ storage: new Mem() });
    expect(getKey()).toBeNull();
    expect(await post('snapshot')).toEqual({ ok: false, error: 'unauthorized' });
    expect(calls).toHaveLength(0);
  });
  it('reads #key= from the URL hash', () => {
    expect(keyFromHash(`#key=${KEY.toUpperCase()}`)).toBe(KEY);
    expect(keyFromHash('#other=1&key=' + KEY)).toBe(KEY);
    expect(keyFromHash('#key=short')).toBeNull();
    expect(keyFromHash('#key=' + 'a'.repeat(31))).toBeNull(); // the server refuses under 32
    expect(keyFromHash('#key=' + 'a'.repeat(32))).toBe('a'.repeat(32));
    expect(keyFromHash('')).toBeNull();
  });
});

describe('write queue', () => {
  it('persists events and sends them in order until acked (duplicates count as acked)', async () => {
    enqueue('pref', { key: 'moveGoal', value: 500 });
    enqueue('harvest', { week: '2026-10-26' });
    expect(queued()).toHaveLength(2);
    let n = 0;
    handler = () => (++n === 2 ? { ok: true, duplicate: true } : { ok: true });
    const r = await flush();
    expect(r).toMatchObject({ sent: 2, remaining: 0 });
    expect(calls.map((c) => c.type)).toEqual(['pref', 'harvest']);
    expect(calls[0]).toMatchObject({ action: 'event', key: KEY, data: { key: 'moveGoal', value: 500 } });
    expect(typeof calls[0].id).toBe('string');
    expect(queued()).toEqual([]);
  });
  it('what is on the wire can no longer be undone; what is queued meanwhile can (and only the acked count)', async () => {
    const first = enqueue('pref', { key: 'moveGoal', value: 500 });
    const second = enqueue('harvest', { week: '2026-10-26' });
    let third: ReturnType<typeof enqueue> | null = null;
    handler = (body) => {
      // While the batch is on the wire, the user taps 取り消す on the second, and taps again and undoes that.
      if (body.id === first.id) {
        expect(unqueue(second.id)).toBe(false);
        third = enqueue('pref', { key: 'moveGoal', value: 550 });
        expect(unqueue(third.id)).toBe(true);
      }
      return { ok: true };
    };
    const r = await flush();
    expect(r.acked.map((e) => e.id)).toEqual([first.id, second.id]);
    expect(calls.map((c) => c.id)).toEqual([first.id, second.id]);
    expect(third).not.toBeNull();
    expect(queued()).toEqual([]);
  });
  it('keeps the event (and order) with a backoff on transient errors, then retries', async () => {
    let t = 1_000_000;
    const a = enqueue('harvest', { week: '2026-10-26' }, t);
    enqueue('harvest', { week: '2026-10-26' }, t);
    handler = () => ({ ok: false, error: 'busy' });
    let r = await flush(() => t);
    expect(r).toMatchObject({ sent: 0, remaining: 2, error: 'busy' });
    expect(queued()[0]).toMatchObject({ id: a.id, tries: 1 });
    expect(queued()[0].nextAt).toBeGreaterThan(t);
    calls = [];
    r = await flush(() => t); // not due yet
    expect(calls).toHaveLength(0);
    handler = () => ({ ok: true });
    t += 10 * 60_000;
    r = await flush(() => t);
    expect(r).toMatchObject({ sent: 2, remaining: 0 });
    expect(calls[0].id).toBe(a.id); // same client id on retry: the server dedupes
  });
  it('drops events the server can never accept, and stops on unauthorized', async () => {
    enqueue('spend', { spendId: 'x', label: '', item: 'ice', bells: 0 });
    enqueue('harvest', { week: '2026-10-26' });
    let n = 0;
    handler = () => (++n === 1 ? { ok: false, error: 'bad_request' } : { ok: false, error: 'unauthorized' });
    const r = await flush();
    expect(r.dropped.map((e) => e.type)).toEqual(['spend']);
    expect(r).toMatchObject({ sent: 0, remaining: 1, error: 'unauthorized' });
    expect(queued()[0]).toMatchObject({ type: 'harvest', tries: 0 });
  });
  it('a held (undo-window) event does not block later events; it still goes once due', async () => {
    const t = 1_000_000;
    const held = enqueue('spend_void', { spendId: 's1' }, t, 5000);
    const tick = enqueue('pref', { key: 'moveGoal', value: 500 }, t);
    expect(nextRetryAt(t)).toBe(t); // the goal is due now, not in 5 s
    let r = await flush(() => t);
    expect(r.acked.map((e) => e.id)).toEqual([tick.id]);
    expect(queued().map((e) => e.id)).toEqual([held.id]);
    expect(nextRetryAt(t)).toBe(t + 5000);
    r = await flush(() => t + 5000);
    expect(r.acked.map((e) => e.id)).toEqual([held.id]);
    expect(calls.map((c) => c.id)).toEqual([tick.id, held.id]);
  });
  it('a backed-off event still blocks everything after it, held or not (order kept)', async () => {
    const t = 1_000_000;
    handler = () => ({ ok: false, error: 'busy' });
    const a = enqueue('harvest', { week: '2026-10-26' }, t);
    await flush(() => t);
    const retryAt = queued()[0].nextAt;
    enqueue('pref', { key: 'moveGoal', value: 500 }, t);
    handler = () => ({ ok: true });
    calls = [];
    await flush(() => t + 1);
    expect(calls).toHaveLength(0);
    expect(nextRetryAt(t + 1)).toBe(retryAt);
    await flush(() => retryAt);
    expect(calls.map((c) => c.type)).toEqual(['harvest', 'pref']);
    expect(calls[0].id).toBe(a.id);
  });
  it('holdEvent keeps a held event back while its banner is held, and releases it', async () => {
    const t = 1_000_000;
    const held = enqueue('spend', { spendId: 's', label: 'x', item: 'ice', bells: 2000 }, t, 5000);
    expect(holdEvent(held.id, t + 60_000)).toBe(true);
    await flush(() => t + 5000);
    expect(calls).toHaveLength(0);
    expect(holdEvent(held.id, t + 6000)).toBe(true);
    await flush(() => t + 6000);
    expect(calls.map((c) => c.id)).toEqual([held.id]);
    expect(holdEvent(held.id, t + 9000)).toBe(false); // already sent
  });
  it('replaceHeld: a held event’s data replaced, moved last with its id kept, persisted; false once tried or sent', async () => {
    const t = 1_000_000;
    const farm = enqueue('farm', { d: '2026-11-04', ops: [1] }, t, 2000);
    const pref = enqueue('pref', { key: 'moveGoal', value: 500 }, t + 1, 3000);
    expect(replaceHeld(farm.id, { d: '2026-11-04', ops: [1, 2] }, t + 500, t + 2500)).toBe(true);
    expect(queued().map((e) => [e.id, e.data, e.queuedAt, e.nextAt])).toEqual([
      [pref.id, pref.data, t + 1, t + 3001],
      [farm.id, { d: '2026-11-04', ops: [1, 2] }, t + 500, t + 2500] // after what was queued since, as a new send would be
    ]);
    expect(JSON.parse(localKV()!.getItem(LIVE.queue)!)).toEqual(queued()); // one write, kept over a reload
    await flush(() => t + 2000);
    expect(calls).toHaveLength(0); // its new time
    await flush(() => t + 3001);
    expect(calls.map((c) => [c.id, c.data])).toEqual([[pref.id, pref.data], [farm.id, { d: '2026-11-04', ops: [1, 2] }]]);
    expect(replaceHeld(farm.id, { d: '2026-11-04', ops: [3] }, t + 4000, t + 6000)).toBe(false);
    handler = () => ({ ok: false, error: 'busy' });
    const tried = enqueue('farm', { d: '2026-11-04', ops: [4] }, t + 5000, 0);
    await flush(() => t + 5000);
    expect(queued()[0].tries).toBe(1);
    expect(replaceHeld(tried.id, { d: '2026-11-04', ops: [4, 5] }, t + 5001, t + 7000)).toBe(false); // may have reached the record as it was
  });
  it('a void of a held spend waits for it (else the model would ignore it); other events still go first', async () => {
    const t = 1_000_000;
    const buy = enqueue('spend', { spendId: 's1', item: 'snack', label: 'おやつ', bells: 1200 }, t, 5000);
    const back = enqueue('spend_void', { spendId: 's1' }, t + 1);
    const other = enqueue('spend_void', { spendId: 's0' }, t + 2);
    expect(nextRetryAt(t + 2)).toBe(t + 2); // `other` is due; the blocked void is not
    await flush(() => t + 3);
    expect(calls.map((c) => c.id)).toEqual([other.id]);
    expect(nextRetryAt(t + 3)).toBe(t + 5000); // wakes when the held buy goes, not every 250 ms
    await flush(() => t + 5000);
    expect(calls.map((c) => c.id)).toEqual([other.id, buy.id, back.id]); // the screen's order
  });
  it('undoing the held event lets the blocked one go', async () => {
    const t = 1_000_000;
    const buy = enqueue('spend', { spendId: 's1', item: 'snack', label: 'おやつ', bells: 1200 }, t, 5000);
    const later = enqueue('spend_void', { spendId: 's1' }, t + 1);
    expect(unqueue(buy.id)).toBe(true);
    await flush(() => t + 2);
    expect(calls.map((c) => c.id)).toEqual([later.id]);
  });
  it('a second flush while one is running goes once it settles: nothing left for it, so no request of its own', async () => {
    enqueue('harvest', { week: '2026-10-26' });
    const [x, y] = await Promise.all([flush(), flush()]);
    expect([x.sent, y.sent]).toEqual([1, 0]);
    expect(calls).toHaveLength(1);
  });
  it('`only`: /money sends its own fin_* events, the island’s left queued for the island’s page (its acks are its own)', async () => {
    const fin = (e: { type: string }) => e.type.startsWith('fin_');
    const island = enqueue('harvest', { week: '2026-10-26' });
    const money = enqueue('fin_e', { id: 'e1' });
    const r = await flush(Date.now, { only: fin });
    expect(calls.map((c) => c.id)).toEqual([money.id]);
    expect(r.acked.map((e) => e.id)).toEqual([money.id]);
    expect(r.remaining).toBe(0);
    expect(queued().map((e) => e.id)).toEqual([island.id]);
    expect(ackedEvents().map((e) => e.id)).toEqual([money.id]);
    expect(nextRetryAt(Date.now(), fin)).toBeNull();
    // (and the island's flush meanwhile is another one, not the money's shared)
    await flush();
    expect(calls.map((c) => c.id)).toEqual([money.id, island.id]);
  });
  it('two tabs: one flush at a time under the queue’s Web Lock, the second sending only what the first left', async () => {
    enqueue('harvest', { week: '2026-10-26' });
    // (another tab holds the lock: this tab's flush waits for it, then finds the queue as that tab left it)
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let got!: () => void;
    const taken = new Promise<void>((r) => (got = r));
    void navigator.locks.request('island.queue', () => (got(), held));
    await taken;
    const p = flush();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(0);
    // (the other tab sent it meanwhile: acked there, gone from the shared queue)
    localKV()!.setItem(LIVE.queue, '[]');
    release();
    const r = await p;
    expect(r.sent).toBe(0);
    expect(calls).toHaveLength(0);
  });
  it('without Web Locks (an older browser): the flush still goes', async () => {
    const was = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks');
    Object.defineProperty(globalThis.navigator, 'locks', { value: undefined, configurable: true });
    try {
      enqueue('harvest', { week: '2026-10-26' });
      expect((await flush()).sent).toBe(1);
    } finally {
      if (was) Object.defineProperty(globalThis.navigator, 'locks', was);
      else delete (globalThis.navigator as { locks?: unknown }).locks;
    }
  });
  it('retryNow: back online (or a sync tap), an event backed off for minutes goes at once; held ones keep their time', async () => {
    const t = 1_000_000;
    let now = t;
    const a = enqueue('harvest', { week: '2026-10-26' }, t);
    const held = enqueue('harvest', { week: '2026-11-02' }, t, 5000);
    handler = () => ({ ok: false, error: 'offline' });
    for (let i = 0; i < 9; i++) {
      await flush(() => now);
      now = queued()[0].nextAt; // offline for a while: the backoff grows
    }
    now = t + 60_000;
    expect(queued()[0].nextAt - now).toBeGreaterThan(60_000);
    handler = () => ({ ok: true });
    calls = [];
    expect(await flush(() => now)).toMatchObject({ sent: 0 }); // still waiting out the backoff
    retryNow(now);
    expect(queued().find((x) => x.id === held.id)!.nextAt).toBe(t + 5000); // untouched (an undo window)
    expect(await flush(() => now)).toMatchObject({ sent: 2, remaining: 0 });
    expect(calls.map((c) => c.id)).toEqual([a.id, held.id]); // the held one was due by then anyway
  });
  it('an ack that lands after pairing as someone else is not kept as the new person’s', async () => {
    enqueue('harvest', { week: '2026-10-26' });
    handler = () => {
      setKey('cd'.repeat(32), 'B');
      return { ok: true };
    };
    const r = await flush();
    expect(r.sent).toBe(0);
    expect(ackedEvents()).toEqual([]);
    expect(queued()).toEqual([]);
  });
  it('pairing as the other person drops the old queue and cache', () => {
    enqueue('harvest', { week: '2026-10-26' });
    setKey(KEY, 'A');
    expect(queued()).toHaveLength(1);
    setKey('cd'.repeat(32), 'B');
    expect(queued()).toHaveLength(0);
  });
});

const rowsA = (): SnapshotRows => ({
  metrics: [['2026-11-02T01:00:00.000Z', 'A', '2026-11-02', 'steps', 5000]],
  events: [['2026-11-02T01:00:00.000Z', 'A', 'e1', 'pref', '{"key":"locale","value":"en"}']]
});

describe('snapshot cache', () => {
  it('merges `since` pages, dedupes by natural key and orders by server time', () => {
    const base = rowsA();
    const merged = mergeRows(base, {
      metrics: [['2026-11-02T01:00:00.000Z', 'A', '2026-11-02', 'steps', 5000], ['2026-11-02T03:00:00.000Z', 'A', '2026-11-02', 'steps', 7000]],
      events: [['2026-11-02T01:00:00.000Z', 'A', 'e1', 'pref', '{"key":"locale","value":"en"}'], ['2026-11-02T00:30:00.000Z', 'B', 'e0', 'harvest', '{}']]
    });
    expect(merged.metrics.map((r) => r[4])).toEqual([5000, 7000]);
    expect(merged.events.map((r) => r[2])).toEqual(['e0', 'e1']);
    expect(maxAt(merged)).toBe('2026-11-02T03:00:00.000Z');
    expect(maxAt(emptyRows())).toBeNull();
  });
  it('dedupes against every row merged so far, over many polls and from an older row set again (no key leaks across)', () => {
    const ev = (i: number): SnapshotRows['events'][number] => [new Date(Date.parse('2026-11-02T01:00:00.000Z') + i * 1000).toISOString(), 'A', `e${i}`, 'pref', '{}'];
    let rows = emptyRows();
    const sets: SnapshotRows[] = [];
    for (let i = 0; i < 30; i++) {
      rows = mergeRows(rows, { events: [ev(i), ev(Math.max(0, i - 5))] }); // each poll repeats an older row
      sets.push(rows);
    }
    expect(rows.events.map((r) => r[2])).toEqual(Array.from({ length: 30 }, (_, i) => `e${i}`));
    // from an older row set: the rows merged after it are new to it
    const old = sets[9];
    expect(mergeRows(old, { events: [ev(20), ev(3)] }).events.map((r) => r[2])).toEqual([...old.events.map((r) => r[2]), 'e20']);
    // a late row (older `at`) still sorts in
    expect(mergeRows(rows, { events: [[ev(0)[0], 'B', 'late', 'pref', '{}']] }).events.map((r) => r[2]).slice(0, 2)).toEqual(['e0', 'late']);
  });
  it('fetches everything first, then only rows since the newest `at`', async () => {
    handler = (b) => (b.since
      ? { ok: true, me: 'A', now: '2026-11-02T05:00:00.000Z', rows: { metrics: [['2026-11-02T04:00:00.000Z', 'A', '2026-11-02', 'steps', 9000]], events: [] } }
      : { ok: true, me: 'A', now: '2026-11-02T02:00:00.000Z', rows: rowsA() });
    const first = await refreshSnapshot(() => Date.parse('2026-11-02T02:00:10.000Z'));
    expect(calls[0].since).toBeUndefined();
    expect(first.ok && first.cache.since).toBe('2026-11-02T01:00:00.000Z');
    expect(first.ok && first.cache.skewMs).toBe(-10_000);
    const second = await refreshSnapshot();
    expect(calls[1].since).toBe('2026-11-02T01:00:00.000Z');
    expect(second.ok && second.cache.rows.metrics).toHaveLength(2);
    expect((await loadCache())?.since).toBe('2026-11-02T04:00:00.000Z');
  });
  it('a poll says the stored field\'s `seq` it holds (0: none), so a cache that never took the field gets it (2026-11-25)', async () => {
    const field = { seq: 3, at: '2026-11-02T00:30:00.000Z', v: [['fd:f.0.0', { c: 'tomato', t: 1 }]] };
    let withField = false;
    handler = (b) => ({ ok: true, me: 'A', now: '2026-11-02T02:00:00.000Z', rows: b.since ? { metrics: [], events: [] } : rowsA(), ledgers: {}, ...(withField ? { field } : {}) });
    await refreshSnapshot();
    expect(calls[0]).not.toHaveProperty('fseq'); // a whole fetch: everything, the field too
    await refreshSnapshot();
    expect(calls[1]).toMatchObject({ since: '2026-11-02T01:00:00.000Z', fseq: 0 });
    withField = true;
    expect((await refreshSnapshot()).ok && (await loadCache())?.field).toEqual(field);
    await refreshSnapshot();
    expect(calls[3]).toMatchObject({ fseq: 3 });
  });
  it('overlapping refreshes share one request, so neither merges from a stale cache', async () => {
    handler = () => ({ ok: true, me: 'A', now: '2026-11-02T02:00:00.000Z', rows: rowsA() });
    const [x, y] = await Promise.all([refreshSnapshot(), refreshSnapshot()]);
    expect(x).toBe(y);
    expect(calls).toHaveLength(1);
    await refreshSnapshot();
    expect(calls).toHaveLength(2); // a later refresh is a new request
  });
  it('a fresh refresh (the re-read after an ack) never reuses a request already in flight: one more follows it', async () => {
    let n = 0;
    handler = () => ({ ok: true, me: 'A', now: '2026-11-02T02:00:00.000Z', rows: n++ ? { metrics: [], events: [['2026-11-02T01:30:00.000Z', 'A', 'acked', 'harvest', '{}']] } : rowsA() });
    const first = refreshSnapshot();
    const [x, y] = await Promise.all([refreshSnapshot(Date.now, true), refreshSnapshot(Date.now, true)]);
    await first;
    expect(x).toBe(y); // the fresh callers share the one follow-up
    expect(calls).toHaveLength(2);
    expect(x.ok && x.cache.rows.events.map((r) => r[2])).toEqual(['e1', 'acked']);
    await refreshSnapshot(Date.now, true); // nothing in flight: just one request
    expect(calls).toHaveLength(3);
  });
  it('an empty `since` poll keeps the cached rows object (the store keeps its reduced state)', () => {
    const prev = applySnapshot(null, { me: 'A', rev: 'r1', now: '2026-11-02T02:00:00.000Z', rows: rowsA() }, 0);
    const next = applySnapshot(prev, { me: 'A', rev: 'r1', now: '2026-11-02T02:05:00.000Z', rows: { metrics: [], events: [] } }, 1000);
    expect(next.rows).toBe(prev.rows);
    expect(next.rowsAt).toBe(prev.rowsAt);
    const m = composeModel(prev, [], 0);
    expect(composeModel(next, [], 1000, m).state).toBe(m.state);
    expect(mergeRows(prev.rows, {})).toBe(prev.rows);
  });
  it('a reply for another person starts from scratch', () => {
    const prev = applySnapshot(null, { me: 'A', rev: 'r1', now: '2026-11-02T02:00:00.000Z', rows: rowsA() }, 0);
    const next = applySnapshot(prev, { me: 'B', rev: 'r1', now: '2026-11-02T02:00:00.000Z', rows: emptyRows() }, 0);
    expect(next.rows.metrics).toEqual([]);
  });
  it('a `since` page answered for someone else is refetched whole, never kept as their history', async () => {
    handler = () => ({ ok: true, me: 'A', now: '2026-11-02T02:00:00.000Z', rows: rowsA() });
    await refreshSnapshot();
    const rowsB: SnapshotRows = { ...emptyRows(), metrics: [['2026-11-01T01:00:00.000Z', 'B', '2026-11-01', 'steps', 4000]] };
    // the key now answers for B (keys swapped in the script's properties) while this phone still says A
    handler = (b) => ({ ok: true, me: 'B', now: '2026-11-02T03:00:00.000Z', rows: b.since ? emptyRows() : rowsB });
    const r = await refreshSnapshot();
    expect(calls.map((c) => c.since ?? null)).toEqual([null, '2026-11-02T01:00:00.000Z', null]);
    expect(r.ok && r.cache.me).toBe('B');
    expect(r.ok && r.cache.rows.metrics).toEqual(rowsB.metrics);
  });
  describe('a paged snapshot (the record pages it: `page`, `next`, `after`)', () => {
    const ev = (i: number): EventRow => [new Date(Date.parse('2026-11-02T01:00:00.000Z') + i * 1000).toISOString(), 'A', `p${i}`, 'pref', '{"key":"locale","value":"en"}'];
    /** The record's pages of `rows` (2 a page), `rev` per call; `fail` answers that page `unavailable`. */
    const paged = (rows: EventRow[], o: { rev?: (n: number) => string; fail?: number } = {}) => {
      let n = 0;
      return (b: Record<string, unknown>) => {
        const i = typeof b.after === 'string' ? Number(b.after) : 0;
        if (o.fail === n++) return { ok: false, error: 'unavailable' };
        const from = b.since ? rows.filter((r) => r[0] > String(b.since)) : rows;
        const page = from.slice(i, i + 2);
        return { ok: true, me: 'A', rev: o.rev?.(n) ?? 'e1', now: '2026-11-02T02:00:00.000Z', rows: { metrics: [], events: page }, ...(i + 2 < from.length ? { next: String(i + 2) } : {}) };
      };
    };

    it('fetches every page (asking for SNAPSHOT_PAGE rows, each after the last one’s `next`) and applies them together', async () => {
      handler = paged([0, 1, 2, 3, 4].map(ev));
      const r = await refreshSnapshot();
      expect(calls.map((c) => [c.page, c.after ?? null])).toEqual([[SNAPSHOT_PAGE, null], [SNAPSHOT_PAGE, '2'], [SNAPSHOT_PAGE, '4']]);
      expect(r.ok && r.cache.rows.events.map((x) => x[2])).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
      expect(r.ok && r.cache.since).toBe(ev(4)[0]);
      expect((await loadCache())?.rows.events).toHaveLength(5);
    });

    it('a record of more than 200 pages comes whole (no fixed cap: all of Apple Health is kept); a cursor that doesn’t move on fails', async () => {
      handler = paged(Array.from({ length: 450 }, (_, i) => ev(i)));
      const r = await refreshSnapshot();
      expect(calls).toHaveLength(225);
      expect(r.ok && r.cache.rows.events).toHaveLength(450);
      // a record whose `next` repeats (a bug): the fetch stops there, failed, the cache as it was
      calls = [];
      handler = () => ({ ok: true, me: 'A', rev: 'e1', now: '2026-11-02T02:00:00.000Z', rows: { metrics: [], events: [ev(500)] }, next: 'x' });
      const s = await refreshSnapshot();
      expect(s.ok).toBe(false);
      expect(calls.length).toBeLessThanOrEqual(3);
      expect((await loadCache())?.rows.events).toHaveLength(450);
    });

    it('a page that fails leaves the cache as it was: nothing of the pages before it is applied', async () => {
      handler = paged([0, 1].map(ev));
      await refreshSnapshot();
      handler = paged([0, 1, 2, 3, 4, 5].map(ev), { fail: 1 });
      const r = await refreshSnapshot();
      expect(r.ok).toBe(false);
      expect((await loadCache())?.rows.events.map((x) => x[2])).toEqual(['p0', 'p1']);
    });

    it('a new epoch between two pages starts the fetch over, whole', async () => {
      handler = paged([0, 1].map(ev));
      await refreshSnapshot();
      calls = [];
      handler = paged([0, 1, 2, 3, 4].map(ev), { rev: (n) => (n === 1 ? 'e1' : 'e2') });
      const r = await refreshSnapshot();
      expect(calls.map((c) => [c.since ?? null, c.after ?? null])).toEqual([[ev(1)[0], null], [ev(1)[0], '2'], [null, null], [null, '2'], [null, '4']]);
      expect(r.ok && r.cache.rev).toBe('e2');
      expect(r.ok && r.cache.rows.events.map((x) => x[2])).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    });
  });
  it('pairing again while a fetch is in flight discards its reply: no old rows or `me` come back', async () => {
    let pairMidway = () => {};
    handler = () => {
      pairMidway();
      return { ok: true, me: 'A', now: '2026-11-02T02:00:00.000Z', rows: rowsA() };
    };
    pairMidway = () => setKey('cd'.repeat(32), 'B');
    const r = await refreshSnapshot();
    expect(r.ok).toBe(false);
    expect(getStoredMe()).toBe('B');
    expect(await loadCache()).toBeNull();
  });
});

describe('optimistic view', () => {
  it('shows queued events at once, judged like the server will (server clock)', () => {
    const cache = applySnapshot(null, { me: 'A', rev: 'r1', now: '2026-11-04T12:00:00.000Z', rows: rowsA() }, Date.parse('2026-11-04T12:00:00.000Z'));
    const now = Date.parse('2026-11-04T12:00:00.000Z'); // Wed 21:00 JST
    expect(composeView(cache, [], now).people.A.moveGoal).toBe(600);
    const q = [
      { id: 'q1', type: 'pref' as const, data: { key: 'moveGoal', value: 450 }, queuedAt: now, tries: 0, nextAt: now },
      { id: 'q3', type: 'pref' as const, data: { key: 'locale', value: 'ja' }, queuedAt: now, tries: 0, nextAt: now }
    ];
    const v = composeView(cache, q, now);
    expect(v.people.A.moveGoal).toBe(450);
    expect(v.locale).toBe('ja');
    // Once the server has the event (same id), the queued copy is ignored.
    const acked = { ...cache, rows: mergeRows(cache.rows, { events: [['2026-11-04T12:00:01.000Z', 'A', 'q3', 'pref', '{"key":"locale","value":"en"}']] }) };
    expect(composeView(acked, q, now).locale).toBe('en');
  });
  it('live events are always mine: a stray `person` on a queued event never changes the sender', () => {
    const now = Date.parse('2026-11-04T12:00:00.000Z');
    const cache = applySnapshot(null, { me: 'A', rev: 'r1', now: '2026-11-04T12:00:00.000Z', rows: rowsA() }, now);
    const ev = { id: 'p', type: 'harvest' as const, data: { week: '2026-10-26' }, queuedAt: now, tries: 0, nextAt: now, person: 'B' as const };
    expect(composeModel(cache, [ev], now).state.harvests.map((h) => h.person)).toEqual(["A"]);
  });
  it('the same event listed twice is applied once', () => {
    const now = Date.parse('2026-11-04T12:00:00.000Z');
    const cache = applySnapshot(null, { me: 'A', rev: 'r1', now: '2026-11-04T12:00:00.000Z', rows: rowsA() }, now);
    const ev = (id: string, value: number) => ({ id, type: 'pref' as const, data: { key: 'moveGoal', value }, queuedAt: now, tries: 0, nextAt: now });
    // 500, then 700, then the 500 again as a duplicate (acked copy + queued copy): still 700.
    expect(composeView(cache, [ev('a', 500), ev('b', 700), ev('a', 500)], now).people.A.moveGoal).toBe(700);
  });
});
