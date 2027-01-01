// A calendar link's relay (src/pub/calendar/linkIO.ts). The mark write: `{t, m, c}` as text/plain, no credentials, no
// referrer, keepalive when asked; the replies read through contract/calendar.ts (gone's why dropped: the page reads the
// link again for its card); a 429 or an answer not ours (403, 500, an error page) is busy; no answer is offline. The
// CalIO: a read's calendar; gone (a read's with its reply, a write's bare, a read that isn't a calendar as off) handed
// to the page.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalCell } from '#lib/contract/calendar.ts';
import { configureTransport, relayUrl } from '#lib/sync/transport.ts';
import { linkIO, markWrite } from './linkIO.ts';

const T = 'abcdefghijklmnopqrstuv';
const URL = 'https://relay.test/share/mark';
const C: CalCell[] = [['2027-01-02', 'o'], ['2027-01-03', '']];
const answer = (body: unknown, status = 200) => vi.fn(async (_u: RequestInfo | URL, _i?: RequestInit) => new Response(JSON.stringify(body), { status }));
/** markWrite with `f` the page's fetch, `api` the build's record URL (its /share/mark beside it; '' none). */
const mark = (f: typeof fetch, keepalive = false, api = 'https://relay.test/api') => (vi.stubGlobal('fetch', f), configureTransport({ url: api }), markWrite(T, 'aaaaaaaa', C, keepalive));
const DATA = { id: '0123456789abcdef', title: '新年会', months: ['2027-01'], members: [{ id: 'aaaaaaaa', name: 'さくら' }], marks: { aaaaaaaa: { '2027-01': '-o' } }, upd: 'u' };

const was = relayUrl('/api');
afterEach(() => (vi.unstubAllGlobals(), configureTransport({ url: was })));

describe('markWrite', () => {
  it('posts {t, m, c} as text/plain, no credentials, no referrer; the calendar back', async () => {
    const f = answer({ ok: true, data: DATA });
    const r = await mark(f);
    expect(r.ok && r.data.marks.aaaaaaaa['2027-01']).toBe('-o' + '-'.repeat(29));
    const [u, init] = f.mock.calls[0];
    expect(u).toBe(URL);
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['Content-Type']).toMatch(/^text\/plain/);
    expect([init?.credentials, init?.referrerPolicy, init?.keepalive]).toEqual(['omit', 'no-referrer', false]);
    expect(JSON.parse(String(init?.body))).toEqual({ t: T, m: 'aaaaaaaa', c: C });
    await mark(f, true);
    expect(f.mock.calls[1][1]?.keepalive).toBe(true);
  });
  it('gone, busy (the reply or a 429), stale, bad', async () => {
    expect(await mark(answer({ ok: false, error: 'gone', why: 'expired' }))).toEqual({ ok: false, error: 'gone' });
    expect(await mark(answer({ ok: false, error: 'busy' }, 503))).toEqual({ ok: false, error: 'busy' });
    expect(await mark(answer('<html>', 429))).toEqual({ ok: false, error: 'busy' });
    expect(await mark(answer({ ok: false, error: 'stale' }))).toEqual({ ok: false, error: 'stale' });
    expect(await mark(answer({ ok: false, error: 'bad' }, 400))).toEqual({ ok: false, error: 'bad' });
  });
  it('an answer not ours is busy (kept, retried once), never offline', async () => {
    const busy = { ok: false, error: 'busy' };
    expect(await mark(vi.fn(async () => new Response('<html>bad gateway</html>', { status: 502 })))).toEqual(busy);
    expect(await mark(vi.fn(async () => new Response('Forbidden', { status: 403 })))).toEqual(busy);
    expect(await mark(answer({ ok: false, error: 'internal' }, 500))).toEqual(busy);
  });
  it('offline: a network failure, no relay', async () => {
    const off = { ok: false, error: 'offline' };
    expect(await mark(vi.fn(async () => { throw new TypeError('Failed to fetch'); }))).toEqual(off);
    expect(await mark(answer({}), false, '')).toEqual(off);
  });
});

describe('linkIO', () => {
  /** The link's CalIO over a relay answering `read` to /share and `mark` to /share/mark; `gone` what the page was handed. */
  function io(read: unknown, mark: unknown = {}) {
    configureTransport({ url: 'https://relay.test/api' });
    vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => new Response(JSON.stringify(String(u).endsWith('/share') ? read : mark))));
    const gone: unknown[] = [];
    return { gone, io: linkIO(T, (r) => void gone.push(r ?? 'read again')) };
  }
  it('a read: the calendar; gone handed with its reply; a read not a calendar as off', async () => {
    let x = io({ ok: true, kind: 'calendar', ref: DATA.id, exp: 'e', data: { cal: DATA } });
    expect(await x.io.read()).toMatchObject({ ok: true, data: { id: DATA.id, title: '新年会' } });
    expect(x.gone).toEqual([]);
    x = io({ ok: false, error: 'gone', why: 'expired', exp: 'e' });
    expect(await x.io.read()).toEqual({ ok: false, error: 'gone' });
    expect(x.gone).toEqual([{ ok: false, error: 'gone', why: 'expired', exp: 'e' }]);
    x = io({ ok: true, kind: 'trips', ref: 'all', exp: 'e', data: {} });
    expect(await x.io.read()).toEqual({ ok: false, error: 'gone' });
    expect(x.gone).toEqual([{ ok: false, error: 'gone', why: 'off' }]);
  });
  it('a write: its reply; gone hands the page a read again', async () => {
    let x = io({}, { ok: true, data: DATA });
    expect((await x.io.write('aaaaaaaa', C)).ok).toBe(true);
    x = io({}, { ok: false, error: 'gone', why: 'off' });
    expect(await x.io.write('aaaaaaaa', C)).toEqual({ ok: false, error: 'gone' });
    expect(x.gone).toEqual(['read again']);
  });
});
