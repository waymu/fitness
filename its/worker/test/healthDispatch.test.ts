// The health workflows' dispatch on the cron (src/dispatch.ts dispatchHealth): which tick dispatches what, the request
// GitHub gets, no token (nothing sent), a refusal or no answer warned, and none sent while a run is unfinished, with a
// stubbed fetch.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEALTH_OPEN_MS, dispatchHealth, dueHealth, healthDispatchUrl, healthRunsUrl } from '../src/dispatch.ts';

const at = (hhmm: string) => Date.parse(`2026-11-14T${hhmm}:00Z`);
/** GitHub's runs list: these runs (status only) for each workflow, none by default. */
const runsOf = (runs: Record<string, string[]> = {}) => (url: string) => {
  const wf = /\/workflows\/([a-z-]+)\.yml\/runs\?/.exec(url)?.[1];
  return wf ? Response.json({ total_count: (runs[wf] ?? []).length, workflow_runs: (runs[wf] ?? []).map((status, i) => ({ id: i + 1, status })) }) : null;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the health workflows dispatched by the cron', () => {
  it('health.yml, its-health.yml and places-pull.yml at :15 and :45, places-details.yml at 18:30, nothing on the other */5 ticks', () => {
    expect(dueHealth(at('03:15'))).toEqual(['health', 'its-health', 'places-pull']);
    expect(dueHealth(at('03:45'))).toEqual(['health', 'its-health', 'places-pull']);
    expect([at('03:00'), at('03:10'), at('03:20'), at('03:30'), at('03:50')].map((t) => dueHealth(t))).toEqual([[], [], [], [], []]);
    // places-details.yml once a day, at 18:30 UTC only
    expect([at('18:30'), at('18:25'), at('19:30')].map((t) => dueHealth(t))).toEqual([['places-details'], [], []]);
  });

  it('the booker active: its-health.yml every 15 min (:00 and :30 too), the other ticks as before', () => {
    expect([at('03:00'), at('03:15'), at('03:30'), at('03:45'), at('03:05'), at('18:30')].map((t) => dueHealth(t, true))).toEqual([
      ['its-health'], ['health', 'its-health', 'places-pull'], ['its-health'], ['health', 'its-health', 'places-pull'], [], ['its-health', 'places-details'],
    ]);
  });

  it('POSTs a workflow_dispatch on main with the token; 204 warns nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const runs = runsOf();
    const f = vi.fn(async (url: string, _init: RequestInit) => runs(url) ?? new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', f);
    expect(await dispatchHealth('tok', at('09:15'))).toEqual([{ wf: 'health', st: 204 }, { wf: 'its-health', st: 204 }, { wf: 'places-pull', st: 204 }]);
    const posts = f.mock.calls.filter((c) => c[1]?.method === 'POST');
    expect(posts.map((c) => c[0])).toEqual([healthDispatchUrl('health'), healthDispatchUrl('its-health'), healthDispatchUrl('places-pull')]);
    expect(posts[2][0]).toBe('https://api.github.com/repos/waymu/fitness/actions/workflows/places-pull.yml/dispatches');
    expect(posts[0][0]).toBe('https://api.github.com/repos/waymu/fitness/actions/workflows/health.yml/dispatches');
    const init = posts[0][1];
    expect([init.method, JSON.parse(String(init.body)), (init.headers as Record<string, string>).Authorization]).toEqual(['POST', { ref: 'main' }, 'Bearer tok']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('no token: nothing sent, one line; a tick with nothing due sends nothing', async () => {
    const line = vi.spyOn(console, 'log').mockImplementation(() => {});
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await dispatchHealth(undefined, at('09:15'))).toEqual([]);
    expect(await dispatchHealth('tok', at('09:20'))).toEqual([]);
    expect(f).not.toHaveBeenCalled();
    expect(line.mock.calls).toEqual([['its health-dispatch no_token']]);
  });

  it('a refusal or no answer: one warn line each, with its status; never throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const runs = runsOf();
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('/health.yml/')) return runs(url) ?? new Response('', { status: 401 });
      throw new TypeError('network down');
    });
    expect(await dispatchHealth('tok', at('09:45'))).toEqual([{ wf: 'health', st: 401 }, { wf: 'its-health', st: 0 }, { wf: 'places-pull', st: 0 }]);
    expect(await dispatchHealth('tok', at('09:15'))).toEqual([{ wf: 'health', st: 401 }, { wf: 'its-health', st: 0 }, { wf: 'places-pull', st: 0 }]);
    // (its-health's and places-pull's runs unanswered too: sent anyway, as before the ask, one line each)
    expect(warn.mock.calls.slice(5).flat().sort()).toEqual([
      'its health-dispatch refused wf=health status=401', 'its health-dispatch refused wf=its-health status=0', 'its health-dispatch refused wf=places-pull status=0',
      'its health-dispatch runs_unknown wf=its-health', 'its health-dispatch runs_unknown wf=places-pull',
    ]);
  });

  it('a run unfinished (queued for a runner, running, waiting on its concurrency group): that workflow not sent, one line; the others are', async () => {
    const line = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let runs = runsOf({ 'its-health': ['completed', 'queued'], health: ['in_progress'], 'places-pull': ['completed', 'completed'] });
    const f = vi.fn(async (url: string, _init?: RequestInit) => runs(url) ?? new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', f);
    expect(await dispatchHealth('tok', at('09:15'))).toEqual([{ wf: 'places-pull', st: 204 }]);
    expect(f.mock.calls.filter((c) => c[1]?.method === 'POST').map((c) => c[0])).toEqual([healthDispatchUrl('places-pull')]);
    expect(line.mock.calls.flat().sort()).toEqual(['its health-dispatch skip wf=health why=in_progress', 'its health-dispatch skip wf=its-health why=queued']);
    // the runs asked: each workflow's created in the last ARRIVE_MS (25 min), one page
    const asked = f.mock.calls.filter((c) => !c[1]?.method).map((c) => c[0]);
    expect(asked).toEqual(['health', 'its-health', 'places-pull'].map((wf) => healthRunsUrl(wf, at('09:15'))));
    expect(asked[0]).toBe(`https://api.github.com/repos/waymu/fitness/actions/workflows/health.yml/runs?created=${encodeURIComponent('>=2026-11-14T08:50:00Z')}&per_page=30`);
    expect(at('09:15') - HEALTH_OPEN_MS).toBe(at('08:50'));
    // the booker active, its-health at :30: waiting on the group (pending) is unfinished too
    runs = runsOf({ 'its-health': ['pending'] });
    expect(await dispatchHealth('tok', at('09:30'), true)).toEqual([]);
    runs = runsOf({ 'its-health': ['completed'] });
    expect(await dispatchHealth('tok', at('09:30'), true)).toEqual([{ wf: 'its-health', st: 204 }]);
    // another body: unknown, sent
    vi.stubGlobal('fetch', async (url: string) => (url.includes('/runs?') ? Response.json({ message: 'rate limited' }) : new Response(null, { status: 204 })));
    expect(await dispatchHealth('tok', at('09:30'), true)).toEqual([{ wf: 'its-health', st: 204 }]);
    expect(warn.mock.calls).toEqual([['its health-dispatch runs_unknown wf=its-health']]);
  });
});
