// A request across a hide (iOS freezes a hidden page's requests): aborted once the phone is back, the phone's
// (`offline`), sent again at once when it's safe to; one that timed out hidden is the phone's too. A keepalive post
// holds its bytes of the page's budget (keepalive.ts) while it's out; one that doesn't fit isn't sent, counted
// (`swallow:keepalive.full`), no api.* event.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStorage, type KV } from './storage.ts';
import { configureTransport, post } from './transport.ts';
import { keepaliveHold, keepaliveLeft } from './keepalive.ts';
import { cleanAnyData } from '#lib/contract/logRelay.ts';

/** The log's counters and api.* events as the transport hands them over. */
const seen = vi.hoisted(() => ({ counts: [] as string[], api: [] as string[] }));
vi.mock('./logLite.ts', async (orig) => ({ ...(await orig<typeof import('./logLite.ts')>()), count: (k: string) => void seen.counts.push(k) }));
vi.mock('./apiLog.ts', () => ({ logApi: (_u: string, _t0: number, action: string, _ms: number, r: { ok: boolean; error?: string }) => void seen.api.push(`${action}:${r.ok ? 'ok' : r.error}`) }));

class Mem implements KV {
  m = new Map<string, string>([['island.key', JSON.stringify('ab'.repeat(32))]]);
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
const setVisible = (v: boolean) => {
  doc.visibilityState = v ? 'visible' : 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
};

/** A fetch that answers only when told (or rejects on its abort, as a browser does). */
let pending: { action: string; answer: () => void }[] = [];
const fetchHeld = ((_u: unknown, init?: RequestInit) => new Promise<Response>((done, reject) => {
  const action = String(JSON.parse(String(init?.body)).action);
  init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  pending.push({ action, answer: () => done(new Response(JSON.stringify({ ok: true, action }))) });
})) as typeof fetch;

beforeEach(() => {
  vi.stubGlobal('document', doc);
  doc.visibilityState = 'visible';
  pending = [];
  configureStorage({ local: new Mem() });
  configureTransport({ fetch: fetchHeld, url: 'https://relay.test/api' });
});
afterEach(() => vi.unstubAllGlobals());

describe('transport: a request across a hide', () => {
  it('a read in flight when the phone locked goes again at once when it is back, not at its timeout', async () => {
    const r = post('snapshot');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    setVisible(false);
    setVisible(true);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[1].answer();
    expect(await r).toEqual({ ok: true, action: 'snapshot' });
  });

  it('only once: a second hide across the repeat answers `offline` (the queue backs off, nothing lost)', async () => {
    const r = post('events', { events: [] });
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    setVisible(false);
    setVisible(true);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    setVisible(false);
    setVisible(true);
    expect(await r).toEqual({ ok: false, error: 'offline', detail: 'resumed' });
  });

  it('an op that makes something (a share link) is not sent twice: `offline`, its caller says so', async () => {
    const r = post('share_make', { kind: 'trip', ref: 'x', days: 7 });
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    setVisible(false);
    setVisible(true);
    expect(await r).toEqual({ ok: false, error: 'offline', detail: 'resumed' });
    expect(pending).toHaveLength(1);
  });

  it('one started on screen and never hidden is left alone by a show', async () => {
    const r = post('snapshot');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    setVisible(true);
    pending[0].answer();
    expect(await r).toEqual({ ok: true, action: 'snapshot' });
  });

  it('timed out while hidden: the phone’s (`offline`), not the relay’s `unavailable`', async () => {
    setVisible(false);
    expect(await post('snapshot', {}, { timeoutMs: 10 })).toEqual({ ok: false, error: 'offline', detail: 'hidden' });
  });
});

describe('transport: a keepalive post and the page\'s budget', () => {
  const FULL = 64 * 1024;
  it('holds its body\'s bytes (UTF-8, as the browser counts) while out, given back as it settles, a failure too', async () => {
    const sent: string[] = [];
    let fail = false;
    configureTransport({ fetch: ((u: unknown, init?: RequestInit) => (sent.push(String(init?.body)), fail ? Promise.reject(new TypeError('Load failed')) : fetchHeld(u as string, init))) as typeof fetch });
    const r = post('cal_mark', { id: 'c1', m: 'あいう', c: [] }, { keepalive: true });
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(keepaliveLeft()).toBe(FULL - new TextEncoder().encode(sent[0]).length);
    pending[0].answer();
    expect((await r).ok).toBe(true);
    expect(keepaliveLeft()).toBe(FULL);
    fail = true;
    expect(await post('share_del', { id: 's1' }, { keepalive: true })).toEqual({ ok: false, error: 'offline' });
    expect(keepaliveLeft()).toBe(FULL);
    // (a post without keepalive holds nothing)
    fail = false;
    const plain = post('snapshot');
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    expect(keepaliveLeft()).toBe(FULL);
    pending[1].answer();
    await plain;
  });

  it('one that doesn\'t fit what\'s left (the log\'s leave holding some) isn\'t sent: `offline`, its caller keeps it; counted, no api.* (it would read as no signal)', async () => {
    seen.counts = [];
    seen.api = [];
    const give = keepaliveHold(FULL - 100);
    expect(await post('cal_mark', { id: 'c1', m: 'a', c: [['2027-01-02', 'o']] }, { keepalive: true })).toEqual({ ok: false, error: 'offline', detail: 'keepalive' });
    expect(pending).toHaveLength(0);
    give();
    expect(keepaliveLeft()).toBe(FULL);
    // (a request that went out has its api.* event; the refused one none)
    const r = post('snapshot');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    pending[0].answer();
    await r;
    await vi.waitFor(() => expect(seen.api).toEqual(['snapshot:ok']));
    expect(seen.counts).toEqual(['swallow:keepalive.full']);
    // (a counter the relay's log already takes: no deploy for it)
    expect(cleanAnyData('use', { 'swallow:keepalive.full': 1 })).toEqual({ 'swallow:keepalive.full': 1 });
  });

  it('never throws: a body that can\'t be written (a BigInt) is `offline`, nothing sent, nothing held', async () => {
    for (const keepalive of [true, false]) expect(await post('cal_mark', { n: 1n }, { keepalive })).toEqual({ ok: false, error: 'offline' });
    expect([pending.length, keepaliveLeft()]).toEqual([0, FULL]);
  });
});
