// The Worker (src/index.ts) over a real ItsBot on a fake storage: the routes, who may call them (a member's key, the
// guest's on the reads only, the runner's token; none refused), CORS and preflight, the body checks, 409 on a stale edit, 開始 / 停止
// with GitHub's dispatch (fetch stubbed), and that nothing refused reaches the record.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import example from '../../contract-example.json';
import type { ClaimReply, ItsStatus, RunnerConfig } from '../../../app/src/lib/its/contract.ts';
import { DISPATCH_URL } from '../src/dispatch.ts';
import type { Env } from '../src/env.ts';
import { forgetTokens } from '../src/ghApp.ts';
import { APP, NO_APP, seedToken } from './ghKey.ts';
import { GUEST, KEY_A, KEY_B, MIN, NOW, ORIGIN, RUNNER, asRunner, call, envOf, fakeState, page, quiet, report, start, type State } from './fakeBot.ts';

let state: State;
let env: Env;
let logs: ReturnType<typeof quiet>;
let fetchMock: ReturnType<typeof vi.fn>;

async function fresh(extra: Partial<Env> = {}) {
  state = fakeState();
  forgetTokens();
  seedToken(state.kv, NOW);
  const bot = await start(state, { ...APP, ...extra });
  env = envOf(bot, extra);
}

const put = (body: unknown, key?: string) => page(env, '/its/settings', { method: 'PUT', body: JSON.stringify(body), key });
const runAction = (action: string, key?: string) => page(env, '/its/run', { method: 'POST', body: JSON.stringify({ action }), key });
const status = async (): Promise<ItsStatus> => (await page(env, '/its/status')).json();
// the example's body (its allow-list too: the example's config and status show it)
const exampleSearch = example.settingsInput.search;
const input = (x: object = {}) => ({ ...example.settingsInput, baseUpdatedAt: null, ...x });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  logs = quiet();
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  await fresh();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Every warning line logged, joined (to check a refusal's reason, and that no secret is ever in one). */
const warned = () => logs.warn.mock.calls.map((c) => c.join(' ')).join('\n');
const allLogs = () => [logs.log, logs.warn, logs.error].flatMap((m) => m.mock.calls.map((c) => c.map(String).join(' '))).join('\n');

describe('routing', () => {
  it('/health says ok, the mode and the deployed commit, to anyone', async () => {
    expect(await (await call(env, '/health')).json()).toEqual({ ok: true, mode: 'on', sha: null });
    await fresh({ MODE: 'off', COMMIT: 'abc1234' });
    expect(await (await call(env, '/health')).json()).toEqual({ ok: true, mode: 'off', sha: 'abc1234' });
  });

  it('answers 404 elsewhere and 405 to the wrong method', async () => {
    expect((await call(env, '/')).status).toBe(404);
    expect((await page(env, '/its/nope')).status).toBe(404);
    const r = await page(env, '/its/status', { method: 'POST', body: '{}' });
    expect([r.status, r.headers.get('Allow')]).toEqual([405, 'GET']);
    expect((await asRunner(env, '/runner/report')).status).toBe(405);   // a GET
    expect(warned()).toContain('its refused status=405 why=method method=POST path=/its/status');
  });
});

describe('the page’s auth and CORS', () => {
  it('refuses no key and a wrong one (401), reaching no storage', async () => {
    const before = { ...state.count };
    for (const key of ['', 'nope', RUNNER]) expect((await page(env, '/its/status', { key })).status).toBe(401);
    expect((await call(env, '/its/status')).status).toBe(401);
    expect(state.count).toEqual(before);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warned()).toContain('its refused status=401 why=unauthorized method=GET path=/its/status');
  });

  it('the guest’s key reads the status, and is refused (401) on 保存 and 開始 / 停止, which reach no storage', async () => {
    const r = await page(env, '/its/status', { key: GUEST });
    expect(r.status).toBe(200);
    expect(((await r.json()) as ItsStatus).settings.paused).toBe(true);
    expect(logs.debug.mock.calls.flat().join('\n')).toMatch(/its status by=G /);
    const before = { ...state.count };
    expect((await put(input(), GUEST)).status).toBe(401);
    for (const action of ['start', 'stop'] as const) expect((await runAction(action, GUEST)).status).toBe(401);
    expect(state.count).toEqual(before);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warned()).toContain('its refused status=401 why=unauthorized method=PUT path=/its/settings by=G');
    expect(warned()).toContain('its refused status=401 why=unauthorized method=POST path=/its/run by=G');
  });

  it('refuses unset keys: nobody gets in; the guest’s, while KEY_C is unset', async () => {
    await fresh({ KEY_C: undefined });
    expect((await page(env, '/its/status', { key: GUEST })).status).toBe(401);
    await fresh({ KEY_A: '', KEY_B: undefined, KEY_C: undefined });
    expect((await page(env, '/its/status', { key: '' })).status).toBe(401);
  });

  it('accepts either member key, in either case', async () => {
    expect((await page(env, '/its/status')).status).toBe(200);
    expect((await page(env, '/its/status', { key: KEY_B.toUpperCase() })).status).toBe(200);
  });

  it('answers the app’s origin and localhost with CORS, never caching; refuses other origins (403)', async () => {
    const r = await page(env, '/its/status');
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(r.headers.get('Vary')).toBe('Origin');
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    const local = await page(env, '/its/status', { headers: { Origin: 'http://localhost:5173' } });
    expect(local.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    const evil = await page(env, '/its/status', { headers: { Origin: 'https://evil.example' } });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(warned()).toContain('origin="https://evil.example"');
    // curl (no Origin) is fine: the key is the authentication
    expect((await call(env, '/its/status', { headers: { Authorization: `Bearer ${KEY_A}` } })).status).toBe(200);
  });

  it('answers a preflight without a key', async () => {
    for (const [path, method] of [['/its/status', 'GET'], ['/its/settings', 'PUT'], ['/its/run', 'POST']]) {
      const r = await call(env, path, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': method } });
      expect(r.status).toBe(204);
      expect(r.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
      expect(r.headers.get('Access-Control-Allow-Methods')).toBe(method);
      expect(r.headers.get('Access-Control-Allow-Headers')).toBe('Authorization, Content-Type, X-Request-Id');
    }
    expect((await call(env, '/its/status', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })).status).toBe(403);
  });

  it('never logs a key or a token', async () => {
    await page(env, '/its/status', { key: GUEST });
    await asRunner(env, '/runner/config', undefined, 'wrong-token');
    await put(input());
    await runAction('start');
    const all = allLogs();
    for (const secret of [KEY_A.slice(0, 32), KEY_B.slice(0, 32), GUEST, RUNNER, 'wrong-token', 'gh-token']) expect(all).not.toContain(secret);
  });
});

describe('PUT /its/settings', () => {
  it('saves a valid edit by who made it, answering the status; dates past today dropped on read', async () => {
    const r = await put(input());
    expect(r.status).toBe(200);
    const s: ItsStatus = await r.json();
    expect(s.settings).toEqual({ ...example.config.settings, paused: true, updatedAt: NOW, updatedBy: 'A' });
    expect(logs.log.mock.calls.flat().join('\n')).toContain('its settings by=A dates=2 skip=2 pri=1 int=15 guests=2 auto=0');
    vi.setSystemTime(Date.parse('2026-11-22T00:00:00+09:00'));
    expect((await status()).settings.dates).toEqual(['2026-11-22']);
  });

  it('409s an edit begun before someone else’s save, with the current status', async () => {
    await put(input());
    vi.setSystemTime(NOW + MIN);
    const stale = await put(input({ guests: 3 }), KEY_B);
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as ItsStatus).settings).toMatchObject({ guests: 2, updatedBy: 'A', updatedAt: NOW });
    expect(logs.log.mock.calls.flat().join('\n')).toContain('its settings conflict by=B');   // a 409 is routine: info, not a warning
    expect(warned()).not.toContain('conflict');
    const ok = await put(input({ guests: 3, baseUpdatedAt: NOW }), KEY_B);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as ItsStatus).settings).toMatchObject({ guests: 3, updatedBy: 'B', updatedAt: NOW + MIN });
  });

  it('two saves in one millisecond still move updatedAt (the second draft conflicts)', async () => {
    await put(input());
    await put(input({ baseUpdatedAt: NOW }));
    expect((await status()).settings.updatedAt).toBe(NOW + 1);
    expect((await put(input({ baseUpdatedAt: NOW }))).status).toBe(409);
  });

  it('refuses what the contract refuses (400 with its code), and bodies that aren’t JSON or are too big', async () => {
    const rows = state.count.rows;
    for (const [body, error] of [
      [input({ intervalSec: 10 }), 'bad_interval'],
      [input({ dates: ['2026-11-12'] }), 'past_date'],
      [input({ skip: ['a\u202eb'] }), 'bad_hotels'],
      [[], 'bad_shape'],
    ] as const) {
      const r = await put(body);
      expect([r.status, ((await r.json()) as { error: string }).error]).toEqual([400, error]);
    }
    const nj = await page(env, '/its/settings', { method: 'PUT', body: '{' });
    expect([nj.status, await nj.json()]).toEqual([400, { ok: false, error: 'not_json' }]);
    const big = await page(env, '/its/settings', { method: 'PUT', body: JSON.stringify({ ...input(), pad: 'x'.repeat(70_000) }) });
    expect(big.status).toBe(413);
    expect(big.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);   // the page can read why
    expect(state.count.rows).toBe(rows);
    expect(warned()).toContain('its refused status=400 why=past_date method=PUT path=/its/settings by=A');
  });

  it('keeps paused as it is (that’s 開始 / 停止’s)', async () => {
    await runAction('start');
    const s: ItsStatus = await (await put(input())).json();
    expect(s.settings.paused).toBe(false);
  });
});

describe('POST /its/run', () => {
  beforeEach(async () => {
    await put(input());
  });

  it('start: clears paused and dispatches the runner’s workflow on main', async () => {
    const before = (await status()).settings.updatedAt;
    const s: ItsStatus = await (await runAction('start')).json();
    expect(s.settings.paused).toBe(false);
    expect(s.settings.updatedAt).toBe(before);   // nobody's draft conflicts with it
    expect(s.dispatch).toEqual({ at: NOW, ok: true, status: 204 });
    expect(s.verdict).toBe('starting');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(DISPATCH_URL);
    expect(url).toBe('https://api.github.com/repos/waymu/fitness/actions/workflows/its-runner.yml/dispatches');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ ref: 'main' });
    const h = init.headers as Record<string, string>;
    expect(h.Accept).toBe('application/vnd.github+json');
    expect(h.Authorization).toBe('Bearer gh-token');
    expect(h['User-Agent']).toMatch(/its-bot/);
    expect(logs.log.mock.calls.flat().join('\n')).toContain('its run start by=A dispatch=204');
  });

  it('start without the GitHub App: nothing sent, recorded as such (the schedule starts a run)', async () => {
    await fresh(NO_APP);
    await put(input());
    const s: ItsStatus = await (await runAction('start')).json();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(s.dispatch).toEqual({ at: NOW, ok: true, status: null });
    expect([s.settings.paused, s.verdict]).toEqual([false, 'starting']);
  });

  it('a refused or failed dispatch is recorded and shown (dispatch_failed), the start kept', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"message":"Resource not accessible by integration"}', { status: 403 }));
    let s: ItsStatus = await (await runAction('start')).json();
    expect([s.settings.paused, s.dispatch?.ok, s.dispatch?.status, s.verdict, s.reasons]).toEqual([false, false, 403, 'degraded', ['dispatch_failed', 'starting']]);
    expect(warned()).toContain(`its dispatch refused status=403 body=${JSON.stringify('{"message":"Resource not accessible by integration"}')}`);
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    vi.setSystemTime(NOW + 3 * MIN);
    s = await (await runAction('start')).json();
    expect(s.dispatch).toEqual({ at: NOW + 3 * MIN, ok: false, status: 0 });
    expect(warned()).toContain('its dispatch failed err=TypeError');
  });

  it('sends nothing when MODE is off, there’s no date, or a run is on its way', async () => {
    await runAction('start');
    await runAction('start');   // within 2 min of a dispatch nobody reported after
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logs.log.mock.calls.flat().join('\n')).toContain('dispatch=skip_recent');
    // a live run
    await asRunner(env, '/runner/claim', example.claimInput);
    await asRunner(env, '/runner/report', report());
    vi.setSystemTime(NOW + 5 * MIN);
    await asRunner(env, '/runner/report', report());
    await runAction('stop');
    await runAction('start');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logs.log.mock.calls.flat().join('\n')).toContain('dispatch=skip_running');
    await fresh({ MODE: 'off' });
    await put(input());
    expect(((await (await runAction('start')).json()) as ItsStatus).settings.paused).toBe(false);
    await fresh();
    await put(input({ dates: [] }));
    await runAction('start');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stop: sets paused; the runner is told at its next report', async () => {
    await runAction('start');
    await asRunner(env, '/runner/claim', example.claimInput);
    const s: ItsStatus = await (await runAction('stop')).json();
    expect([s.settings.paused, s.verdict]).toEqual([true, 'stopped']);
    const c: RunnerConfig = await (await asRunner(env, '/runner/report', report())).json();
    expect([c.stop, c.stopReason]).toEqual([true, 'paused']);
  });

  it('a double 開始 while GitHub is asked dispatches once (logged skip_recent); a 停止 meanwhile stays', async () => {
    let answer!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (answer = r)));
    const first = runAction('start');
    while (!fetchMock.mock.calls.length) await new Promise((r) => setImmediate(r));
    vi.setSystemTime(NOW + 1000);
    const second: ItsStatus = await (await runAction('start', KEY_B)).json();
    expect(second.dispatch).toEqual({ at: NOW, ok: true, status: null });   // recorded before the answer
    expect(logs.log.mock.calls.flat().join('\n')).toContain('its run start by=B dispatch=skip_recent last=1s');
    const stopped: ItsStatus = await (await runAction('stop', KEY_B)).json();
    expect(stopped.control).toEqual({ action: 'stop', by: 'B', at: NOW + 1000 });
    answer(new Response(null, { status: 204 }));
    const s: ItsStatus = await (await first).json();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect([s.settings.paused, s.dispatch, s.control?.action]).toEqual([true, { at: NOW, ok: true, status: 204 }, 'stop']);
    expect((await status()).settings.paused).toBe(true);
  });

  it('開始 → 停止 → 開始 within the 2 min dispatches again (the first run may have skipped at a paused preflight)', async () => {
    await runAction('start');
    vi.setSystemTime(NOW + 20_000);
    await runAction('stop');
    vi.setSystemTime(NOW + 40_000);
    const s: ItsStatus = await (await runAction('start', KEY_B)).json();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(s.dispatch).toEqual({ at: NOW + 40_000, ok: true, status: 204 });
    expect([s.settings.paused, s.verdict]).toEqual([false, 'starting']);
    // without a 停止 since the last dispatch, a 開始 is still one run on its way
    vi.setSystemTime(NOW + 60_000);
    await runAction('start');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logs.log.mock.calls.flat().join('\n')).toContain('dispatch=skip_recent');
  });

  it('start while the last run drains: a new run is dispatched (the draining one is ending)', async () => {
    await asRunner(env, '/runner/claim', example.claimInput);
    await asRunner(env, '/runner/report', report({ phase: 'draining' }));
    await runAction('start');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('records who pressed 開始 / 停止 and when (control), in the status', async () => {
    expect((await status()).control).toBeNull();
    let s: ItsStatus = await (await runAction('start', KEY_B)).json();
    expect(s.control).toEqual({ action: 'start', by: 'B', at: NOW });
    vi.setSystemTime(NOW + MIN);
    s = await (await runAction('stop')).json();
    expect(s.control).toEqual({ action: 'stop', by: 'A', at: NOW + MIN });
  });

  it('refuses another action', async () => {
    const r = await runAction('restart');
    expect([r.status, await r.json()]).toEqual([400, { ok: false, error: 'bad_action' }]);
  });
});

describe('the solver’s session (/runner/session: a credential, never shown)', () => {
  const URL_ = 'https://as.its-kenpo.or.jp/calendar_apply/calendar_select?s=RkFLRV9UT0tFTl9GT1JfVEVTVFM%3D';
  const input = { runId: '19283746-1', url: URL_, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0', jar: '# Netscape HTTP Cookie File\n#HttpOnly_as.its-kenpo.or.jp\tFALSE\t/\tTRUE\t0\t_src_session\tabc\n' };

  it('keeps the latest for the runner token only; the status, /health/its and the logs never carry it', async () => {
    await fresh({ ITS_HEALTH_TOKEN: 'health-token' });
    expect((await call(env, '/runner/session')).status).toBe(401);
    expect((await asRunner(env, '/runner/session', input, 'nope')).status).toBe(401);
    // a fresh record is a stopped bot: the solver is told to stop
    expect(await (await asRunner(env, '/runner/session')).json()).toEqual({ session: null, want: false, stop: true });
    const put = await asRunner(env, '/runner/session', input);
    expect(put.status).toBe(200);
    const got = await (await asRunner(env, '/runner/session?runId=19283746-1')).json() as { session: { url: string; jar: string; at: number } };
    expect(got.session).toMatchObject({ url: URL_, jar: input.jar, at: NOW });
    const shown = JSON.stringify(await (await page(env, '/its/status')).json()) + JSON.stringify(await (await call(env, '/health/its', { headers: { Authorization: 'Bearer health-token' } })).json());
    expect(shown).not.toContain('calendar_select');
    expect(shown).not.toContain('_src_session');
    expect(allLogs()).not.toContain('RkFLRV9');
    expect(allLogs()).toContain('its session put run=19283746-1');
  });

  it('refuses another site, a token-less URL, a control character, an oversize jar', async () => {
    for (const [x, why] of [
      [{ ...input, url: 'https://evil.example/calendar_apply/calendar_select?s=x' }, 'bad_session_url'],
      [{ ...input, url: 'https://as.its-kenpo.or.jp/calendar_apply/calendar_select' }, 'bad_session_url'],
      [{ ...input, ua: 'x\u0007' }, 'bad_session_ua'],
      [{ ...input, jar: 'x'.repeat(9000) }, 'bad_session_jar'],
      [{ ...input, runId: 'a b' }, 'bad_session'],
    ] as const) {
      const r = await asRunner(env, '/runner/session', x);
      expect([r.status, await r.json()]).toEqual([400, { ok: false, error: why }]);
    }
    expect((await call(env, '/runner/session', { method: 'DELETE', headers: { Authorization: `Bearer ${RUNNER}` } })).status).toBe(405);
  });
});

describe('the runner’s routes', () => {
  it('refuse a missing or wrong token, and every token while ITS_RUNNER_TOKEN is unset', async () => {
    const before = { ...state.count };
    expect((await call(env, '/runner/config')).status).toBe(401);
    expect((await asRunner(env, '/runner/config', undefined, 'nope')).status).toBe(401);
    expect((await asRunner(env, '/runner/report', report(), KEY_A)).status).toBe(401);   // a member's key
    expect(state.count).toEqual(before);
    await fresh({ ITS_RUNNER_TOKEN: undefined });
    expect((await asRunner(env, '/runner/config')).status).toBe(401);
    expect(warned()).toContain('its refused status=401 why=no_runner_token method=GET path=/runner/config');
    await fresh({ ITS_RUNNER_TOKEN: ' \n' });
    expect((await asRunner(env, '/runner/config', undefined, '')).status).toBe(401);
  });

  it('take the token as set with a pasted newline (the secret is trimmed, as the bearer is)', async () => {
    await fresh({ ITS_RUNNER_TOKEN: `${RUNNER}\n` });
    expect((await asRunner(env, '/runner/config')).status).toBe(200);
    expect((await asRunner(env, '/runner/config', undefined, `${RUNNER}x`)).status).toBe(401);
  });

  it('POST /runner/bookings: an id reused for other content is 409 id_conflict, a full record 507 record_full', async () => {
    await asRunner(env, '/runner/bookings?runId=19283746', [example.bookingInput]);
    const r = await asRunner(env, '/runner/bookings?runId=19283746', [{ ...example.bookingInput, kind: 'failed' }]);
    expect([r.status, await r.json()]).toEqual([409, { ok: false, error: 'id_conflict' }]);
    expect(warned()).toContain('its refused status=409 why=id_conflict method=POST path=/runner/bookings run=19283746 n=1');
    const bot = (env.BOT as unknown as { get: () => { rec: { bookings: unknown[] } } }).get();
    bot.rec.bookings = Array.from({ length: 500 }, (_, i) => ({ ...example.bookingInput, id: `old:${i}`, at: NOW }));
    const full = await asRunner(env, '/runner/bookings', [{ ...example.bookingInput, id: 'new:1' }]);
    expect([full.status, await full.json()]).toEqual([507, { ok: false, error: 'record_full' }]);
    expect(warned()).toContain('its refused status=507 why=record_full method=POST path=/runner/bookings run=- n=1');
  });

  it('a refusal’s line names the run: ?runId=, else the body’s runId when it is an id', async () => {
    expect((await asRunner(env, '/runner/report', { ...report(), phase: 'napping' })).status).toBe(400);
    expect(warned()).toContain('its refused status=400 why=bad_report_shape method=POST path=/runner/report run=19283746');
    expect((await asRunner(env, '/runner/claim', { runId: 'mbp2-1', host: 'cloud' })).status).toBe(400);
    expect(warned()).toContain('its refused status=400 why=bad_claim method=POST path=/runner/claim run=mbp2-1');
    expect((await asRunner(env, '/runner/claim', { runId: 'a b', host: 'actions' })).status).toBe(400);
    expect(warned()).toContain('why=bad_claim method=POST path=/runner/claim run=-');
    expect((await asRunner(env, '/runner/bookings?runId=r-9', {})).status).toBe(400);
    expect(warned()).toContain('why=bad_bookings method=POST path=/runner/bookings run=r-9 n=-');
  });

  it('GET /runner/config: the preflight; stop while paused, MODE off, or without a date', async () => {
    let c: RunnerConfig = await (await asRunner(env, '/runner/config')).json();
    expect([c.stop, c.stopReason, c.ackSeq]).toEqual([true, 'paused', 0]);
    await put(input());
    await runAction('start');
    c = await (await asRunner(env, '/runner/config?runId=19283746')).json();
    expect([c.stop, c.stopReason]).toEqual([false, null]);
    expect((await asRunner(env, '/runner/config?runId=a%20b')).status).toBe(400);
    await fresh({ MODE: 'off' });
    c = await (await asRunner(env, '/runner/config')).json();
    expect(c.stopReason).toBe('mode_off');
  });

  it('claim, report and bookings answer a RunnerConfig; bad bodies are 400 with a code', async () => {
    const claim = (await (await asRunner(env, '/runner/claim', example.claimInput)).json()) as ClaimReply & { config: RunnerConfig };
    expect(claim).toMatchObject({ ok: true, lease: { holder: '19283746', host: 'actions' } });
    expect(Object.keys(claim.config).sort()).toEqual(Object.keys(example.config).sort());
    const r: RunnerConfig = await (await asRunner(env, '/runner/report', report())).json();
    expect(Object.keys(r).sort()).toEqual(Object.keys(example.config).sort());
    const b: RunnerConfig = await (await asRunner(env, '/runner/bookings?runId=19283746', [example.bookingInput])).json();
    expect(b.bookings.map((x) => x.id)).toEqual(['19283746:3']);
    for (const [path, body, error] of [
      ['/runner/claim', { runId: 'x y', host: 'actions' }, 'bad_claim'],
      ['/runner/report', { ...report(), phase: 'dancing' }, 'bad_report_shape'],
      ['/runner/bookings', [{ ...example.bookingInput, kind: 'cancelled' }], 'bad_booking'],
    ] as const) {
      const res = await asRunner(env, path, body);
      expect([res.status, ((await res.json()) as { error: string }).error]).toEqual([400, error]);
    }
    const big = await asRunner(env, '/runner/report', { ...report(), seen: Array(400).fill('x'.repeat(200)) });
    expect(big.status).toBe(413);
  });

  it('refuse a body past 64 KB sent without a Content-Length, reading no further', async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        if (pulled > 100) return c.close();   // ~160 KB if read whole
        c.enqueue(new Uint8Array(16 * 1024).fill(0x20));
      },
    });
    const req = new Request('https://its.example/runner/report', { method: 'POST', headers: { Authorization: `Bearer ${RUNNER}` }, body: stream, duplex: 'half' } as RequestInit);
    expect(req.headers.get('Content-Length')).toBeNull();
    const r = await (await import('../src/index.ts')).default.fetch(req, env);
    expect(r.status).toBe(413);
    expect(pulled).toBeLessThan(10);
    // a small streamed body is read whole
    const ok = new Request('https://its.example/runner/claim', { method: 'POST', headers: { Authorization: `Bearer ${RUNNER}` }, body: new Blob([JSON.stringify(example.claimInput)]).stream(), duplex: 'half' } as RequestInit);
    expect((await (await import('../src/index.ts')).default.fetch(ok, env)).status).toBe(200);
  });

  it('refuse a body past 64 KB whose Content-Length lies (says small), reading no further', async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        if (pulled > 100) return c.close();
        c.enqueue(new Uint8Array(16 * 1024).fill(0x20));
      },
    });
    const req = new Request('https://its.example/runner/report', { method: 'POST', headers: { Authorization: `Bearer ${RUNNER}`, 'Content-Length': '200' }, body: stream, duplex: 'half' } as RequestInit);
    expect(req.headers.get('Content-Length')).toBe('200');
    const r = await (await import('../src/index.ts')).default.fetch(req, env);
    expect([r.status, ((await r.json()) as { error: string }).error]).toEqual([413, 'too_large']);
    expect(pulled).toBeLessThan(10);
    expect(warned()).toContain('its refused status=413 why=too_large method=POST path=/runner/report run=-');
  });
});

describe('the allow-list (search)', () => {
  it('is saved when sent; an older page’s save (no search) keeps it; a new list replaces it', async () => {
    let s: ItsStatus = await (await put(input({ search: ['NAGU 勝浦'] }))).json();
    expect(s.settings.search).toEqual(['NAGU 勝浦']);
    s = await (await put(input({ guests: 3, search: undefined, baseUpdatedAt: s.settings.updatedAt }))).json();
    expect(s.settings).toMatchObject({ guests: 3, search: ['NAGU 勝浦'] });
    expect(logs.log.mock.calls.flat().join('\n')).toContain('search=1');
    s = await (await put(input({ search: [], baseUpdatedAt: s.settings.updatedAt }))).json();
    expect(s.settings.search).toEqual([]);
    const c: RunnerConfig = await (await asRunner(env, '/runner/config')).json();
    expect(c.settings.search).toEqual([]);
  });

  it('the example’s body saves its list as sent (a name it also skips stays: skip wins when the runner matches)', async () => {
    const s: ItsStatus = await (await put(input())).json();
    expect(s.settings.search).toEqual(exampleSearch);
    expect(s.settings.skip).toContain(exampleSearch[1]);
    const c: RunnerConfig = await (await asRunner(env, '/runner/config')).json();
    expect(c.settings.search).toEqual(exampleSearch);
  });

  it('never set: absent from the settings (the runner’s skip-list rule)', async () => {
    const s: ItsStatus = await (await put(input({ search: undefined }))).json();
    expect('search' in s.settings).toBe(false);
    expect(logs.log.mock.calls.flat().join('\n')).toContain('search=-');
  });
});

describe('request ids', () => {
  const rid = (r: Response) => r.headers.get('X-Request-Id');

  it('echoes the page’s X-Request-Id, exposes it to the page, and logs rid= on the request’s lines', async () => {
    const r = await page(env, '/its/settings', { method: 'PUT', body: JSON.stringify(input()), headers: { 'X-Request-Id': 'p-7f3a' } });
    expect([r.status, rid(r)]).toEqual([200, 'p-7f3a']);
    expect(r.headers.get('Access-Control-Expose-Headers')).toBe('X-Request-Id');
    expect(logs.log.mock.calls.flat().join('\n')).toMatch(/its settings by=A .*rid=p-7f3a/);
    const bad = await page(env, '/its/settings', { method: 'PUT', body: '[]', headers: { 'X-Request-Id': 'p-8' } });
    expect(rid(bad)).toBe('p-8');
    expect(warned()).toContain('its refused status=400 why=bad_shape method=PUT path=/its/settings by=A rid=p-8');
    const run = await page(env, '/its/run', { method: 'POST', body: '{"action":"stop"}', headers: { 'X-Request-Id': 'p-9' } });
    expect(rid(run)).toBe('p-9');
    expect(logs.log.mock.calls.flat().join('\n')).toMatch(/its run stop by=A .*rid=p-9/);
    await page(env, '/its/status', { headers: { 'X-Request-Id': 'p-10' } });
    expect(logs.debug.mock.calls.flat().join('\n')).toContain('rid=p-10');
    const unauth = await page(env, '/its/status', { key: 'nope', headers: { 'X-Request-Id': 'p-11' } });
    expect(rid(unauth)).toBe('p-11');
    expect(warned()).toContain('its refused status=401 why=unauthorized method=GET path=/its/status rid=p-11');
  });

  it('makes one up when the page sends none or one not shaped as an id (never logs what was sent)', async () => {
    for (const sent of [undefined, 'a b', 'x'.repeat(65), 'p/1']) {
      const r = await page(env, '/its/status', sent === undefined ? {} : { headers: { 'X-Request-Id': sent } });
      expect(rid(r)).toMatch(/^w-[0-9a-f]{8}$/);
    }
    expect(allLogs()).not.toContain('x'.repeat(65));
  });
});

describe('log levels', () => {
  it('the page’s poll (GET /its/status) logs at debug, not info', async () => {
    await page(env, '/its/status');
    expect(logs.log.mock.calls.flat().join('\n')).not.toContain('its status');
    expect(logs.debug.mock.calls.flat().join('\n')).toMatch(/its status by=A verdict=\w+ reasons=\S+ rid=w-/);
  });
});

describe('GET /health/its (alerting)', () => {
  const health = (token?: string, init: RequestInit = {}) =>
    call(env, '/health/its', { ...init, headers: token === undefined ? {} : { Authorization: `Bearer ${token}` } });

  it('needs ITS_HEALTH_TOKEN: refused without it, with another key, and while it is unset', async () => {
    await fresh({ ITS_HEALTH_TOKEN: 'health-token' });
    for (const t of [undefined, 'nope', KEY_A, RUNNER]) expect((await health(t)).status).toBe(401);
    expect(warned()).toContain('its refused status=401 why=unauthorized method=GET path=/health/its');
    expect((await health('health-token', { method: 'POST' })).status).toBe(405);
    await fresh();
    expect((await health('health-token')).status).toBe(401);
    expect(warned()).toContain('its refused status=401 why=no_health_token method=GET path=/health/its');
    expect(allLogs()).not.toContain('health-token');
  });

  it('answers codes and counts only, never cached, no CORS', async () => {
    await fresh({ ITS_HEALTH_TOKEN: 'health-token\n' });
    await put(input());
    await runAction('start');
    await asRunner(env, '/runner/claim', example.claimInput);
    await asRunner(env, '/runner/report', report({ unsynced: 1 }));
    await asRunner(env, '/runner/config');
    vi.setSystemTime(NOW + 61_000);
    const r = await health('health-token');
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(await r.json()).toEqual({ verdict: 'degraded', reasons: ['unsynced'], lastSeenAgeSec: 61, phase: 'scanning', unsynced: 1, unsyncedAgeSec: 61, lastPreflightAgeSec: 61,
      dispatches: { 'its-runner': { st: 204, ageSec: 61, by: 'app', failAgeSec: null } } });
  });
});

describe('errors', () => {
  it('a failing object is a 500, logged', async () => {
    env = { ...env, BOT: { idFromName: () => 'x', get: () => ({ status: () => Promise.reject(new Error('boom')) }) } } as unknown as Env;
    expect((await page(env, '/its/status')).status).toBe(500);
    expect(logs.error).toHaveBeenCalled();
  });
});
