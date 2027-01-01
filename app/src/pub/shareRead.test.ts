// The viewer's read (src/pub/shareRead.ts): the body is the token (`k` the viewer's kinds), never a key; text/plain
// with no credentials; the relay's replies read through contract/share.ts; a 429 is busy; a network failure, a timeout
// or an answer not ours is offline (the page's もう一度).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureTransport, relayUrl } from '#lib/sync/transport.ts';
import { shareRead } from './shareRead.ts';

const T = 'abcdefghijklmnopqrstuv';
const URL = 'https://relay.test/share';
/** shareRead with `f` the page's fetch, `api` the build's record URL (its /share beside it; '' none). */
const read = (f: typeof fetch, api = 'https://relay.test/api') => (vi.stubGlobal('fetch', f), configureTransport({ url: api }), shareRead(T));
const was = relayUrl('/api');
const answer = (body: unknown, status = 200) => vi.fn(async (_u: RequestInfo | URL, _i?: RequestInit) => new Response(JSON.stringify(body), { status }));

afterEach(() => (vi.unstubAllGlobals(), configureTransport({ url: was })));

describe('shareRead', () => {
  it('posts the token as text/plain, no key, no credentials', async () => {
    const f = answer({ ok: true, kind: 'trips', ref: 'all', exp: '2027-11-20T00:00:00.000Z', data: {} });
    expect(await read(f)).toEqual({ ok: true, kind: 'trips', ref: 'all', exp: '2027-11-20T00:00:00.000Z', data: {} });
    const [u, init] = f.mock.calls[0];
    expect(u).toBe(URL);
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['Content-Type']).toMatch(/^text\/plain/);
    expect(init?.credentials).toBe('omit');
    expect(JSON.parse(String(init?.body))).toEqual({ t: T });
    expect(String(init?.body)).not.toContain('a'.repeat(32));
  });
  it('gone (off / expired), busy (the reply or a 429)', async () => {
    expect(await read(answer({ ok: false, error: 'gone', why: 'off' }))).toEqual({ ok: false, error: 'gone', why: 'off' });
    expect(await read(answer({ ok: false, error: 'gone', why: 'expired', exp: 'e' }))).toEqual({ ok: false, error: 'gone', why: 'expired', exp: 'e' });
    expect(await read(answer({ ok: false, error: 'busy' }, 429))).toEqual({ ok: false, error: 'busy' });
    expect(await read(answer('<html>', 429))).toEqual({ ok: false, error: 'busy' });
  });
  it('offline: a network failure, an answer not ours, a ref not a trip, no relay', async () => {
    const off = { ok: false, error: 'offline' };
    expect(await read(vi.fn(async () => { throw new TypeError('Failed to fetch'); }))).toEqual(off);
    expect(await read(vi.fn(async () => new Response('<html>bad gateway</html>', { status: 502 })))).toEqual(off);
    expect(await read(answer({ ok: true, kind: 'trips', ref: 'mars', exp: 'e', data: {} }))).toEqual(off);
    expect(await read(answer({}), '')).toEqual(off);
  });
});
