// ボット → 定期処理 (src/jobs.ts, src/jobsKeeper.ts): the rings (a run a note, 24 kept, 14 Tokyo days counted; nightly a
// cell a day), the tick's outcomes, GitHub's runs compacted and each counted once across pages, its-bot's dispatch
// slots, the alert issues, gym-bot's checks; the keeper's copy (refreshed on the tick when 4 min old, behind a read
// when 5 min old, one at a time, the App's token narrowed to actions: read), and `GET /jobs`'s gate.
import { describe, expect, it, vi } from 'vitest';
import { alertsOf, dispatchRow, gymRow, jobsRoute, jobsStatus, noteDayRun, noteRun, NO_EXT, refreshExt, tickRuns, wfRow, KEY, type Ext } from '../src/jobs.ts';
import { JobsKeeper } from '../src/jobsKeeper.ts';
import { forgetTokens } from '../../its/worker/src/ghApp.ts';
import { JOBS, RUNS_KEPT, WORKFLOWS, parseJobs } from '../../app/src/lib/contract/jobs.ts';

const MIN = 60_000, H = 60 * MIN, DAY = 24 * H;
// 12:20 Tokyo, 2026-11-24
const NOW = Date.parse('2026-11-24T03:20:00.000Z');
const iso = (t: number) => new Date(t).toISOString().replace('.000', '');

/** A GitHub run (the fields read), `ago` before NOW. */
const gh = (id: number, ago: number, o: Partial<{ conclusion: string | null; status: string; event: string; login: string; ms: number; title: string }> = {}) => ({
  id, status: o.status ?? 'completed', conclusion: o.conclusion === undefined ? 'success' : o.conclusion, event: o.event ?? 'schedule',
  created_at: iso(NOW - ago), run_started_at: iso(NOW - ago), updated_at: iso(NOW - ago + (o.ms ?? 12_000)), triggering_actor: { login: o.login ?? 'waymu' },
  head_commit: { message: 'ignored' }, ...(o.title ? { display_title: o.title } : {})
});

describe('the rings', () => {
  it('a run a note, the newest first, 24 kept; ok and fail counted in their Tokyo day, idle not; 14 days kept', () => {
    let r = noteRun(undefined, { t: NOW - 20 * DAY, st: 'ok' }, NOW - 20 * DAY);
    for (let i = 30; i >= 0; i--) r = noteRun(r, { t: NOW - i * H, st: i % 10 === 0 ? 'fail' : i % 7 === 0 ? 'idle' : 'ok' }, NOW);
    expect(r.r).toHaveLength(RUNS_KEPT);
    expect(r.r[0]).toEqual({ t: NOW, st: 'fail' });
    // (the run 20 days ago aged out of the 14 days)
    expect(r.d.map((d) => d[0])).toEqual(['2026-11-23', '2026-11-24']);
    const total = r.d.reduce((a, d) => [a[0] + d[1], a[1] + d[2]], [0, 0]);
    expect(total).toEqual([31 - 4 - 4, 4]);
  });

  it('nightly: a cell a Tokyo day, the day’s later call replacing its run and its count', () => {
    let r = noteDayRun(undefined, { t: NOW - DAY, st: 'ok' }, NOW - DAY);
    r = noteDayRun(r, { t: NOW - 9 * H, st: 'run', c: 'islandprune' }, NOW);
    r = noteDayRun(r, { t: NOW - 8 * H, st: 'fail', c: 'tombprune' }, NOW);
    expect(r.r.map((x) => x.st)).toEqual(['fail', 'ok']);
    expect(r.d).toEqual([['2026-11-23', 1, 0], ['2026-11-24', 0, 1]]);
  });

  it('the tick’s outcomes: the tick ok, the weather not due idle, failed with its code; the places’ categories idle with nothing to do', () => {
    const r = tickRuns({ t: NOW, ms: 80, wx: { ok: false, fetched: true, fail: 'timeout' }, places: { ok: true, ai: 0 } });
    expect(r).toEqual({ tick: { t: NOW, st: 'ok', ms: 80 }, wx: { t: NOW, st: 'fail', c: 'timeout' }, places: { t: NOW, st: 'idle' } });
    expect(tickRuns({ t: NOW, ms: 1, wx: { ok: true, fetched: false }, places: null }).places).toEqual({ t: NOW, st: 'fail', c: 'threw' });
    expect(tickRuns({ t: NOW, ms: 1, wx: null, places: { ok: true, ai: 3, aiFail: 1 } })).toMatchObject({ wx: { st: 'fail' }, places: { st: 'warn', c: 'ai_fail:1' } });
  });
});

describe('GitHub', () => {
  it('a workflow’s runs compacted (start, outcome, duration, conclusion, trigger, id; a skipped one dropped); each counted once across reads, none past one under way', () => {
    const page1 = [gh(110, 5 * MIN, { conclusion: 'skipped' }), gh(105, 10 * MIN, { status: 'in_progress', conclusion: null }), gh(104, 40 * MIN, { conclusion: 'failure', event: 'workflow_dispatch', login: 'island-fund-bot[bot]' }), gh(103, 70 * MIN, { conclusion: 'cancelled' }), gh(102, 100 * MIN)];
    const a = wfRow(undefined, page1, NOW);
    expect(a.r[0]).toEqual({ t: NOW - 10 * MIN, st: 'run', by: 's', id: 105 });
    expect(a.r[1]).toEqual({ t: NOW - 40 * MIN, st: 'fail', ms: 12_000, c: 'failure', by: 'd', id: 104 });
    expect(a.r[2]).toMatchObject({ st: 'idle', c: 'cancelled' });
    expect(a.seen).toBe(104);
    expect(a.d).toEqual([['2026-11-24', 1, 1]]);
    // the next read: 105 ended, 106 new; 102–104 not counted again
    const page2 = [gh(106, 5 * MIN), { ...gh(105, 10 * MIN), status: 'completed' }, ...page1.slice(2)];
    const b = wfRow(a, page2, NOW);
    expect(b.seen).toBe(106);
    expect(b.d).toEqual([['2026-11-24', 3, 1]]);
    // a page that no longer reaches a day keeps that day’s count
    const c = wfRow(b, [gh(107, -2 * DAY)], NOW + 2 * DAY);
    expect(c.d).toEqual([['2026-11-24', 3, 1], ['2026-11-26', 1, 0]]);
  });

  it('a run’s trigger: schedule s, push p, workflow_run r; a dispatch d from a bot (its-bot’s App, a workflow’s token), m from a person’s hand; another event none', () => {
    const a = wfRow(undefined, [
      gh(17, 1 * MIN, { event: 'repository_dispatch' }), gh(16, 2 * MIN, { event: 'workflow_dispatch', status: 'in_progress', conclusion: null }),
      gh(15, 3 * MIN, { event: 'workflow_dispatch', login: 'github-actions[bot]' }), gh(14, 4 * MIN, { event: 'workflow_dispatch', login: 'island-fund-bot[bot]' }),
      gh(13, 5 * MIN, { event: 'workflow_run' }), gh(12, 6 * MIN, { event: 'push' }), gh(11, 7 * MIN)
    ], NOW);
    expect(a.r.map((r) => [r.id, r.by])).toEqual([[17, undefined], [16, 'm'], [15, 'd'], [14, 'd'], [13, 'r'], [12, 'p'], [11, 's']]);
    expect(a.r[0]).not.toHaveProperty('by');
  });

  it('a run never started past 6 h (GitHub’s stuck queued run) no longer holds the count of the runs after it; one in progress always does', () => {
    const page = [gh(203, 1 * H, { conclusion: 'failure' }), gh(202, 2 * H), gh(201, 7 * H, { status: 'queued', conclusion: null }), gh(200, 8 * H)];
    const a = wfRow(undefined, page, NOW);
    expect(a.r[2]).toMatchObject({ st: 'run', id: 201 });
    expect(a.seen).toBe(203);
    expect(a.d).toEqual([['2026-11-24', 2, 1]]);
    // (one 5 h in still holds it)
    const b = wfRow(undefined, [gh(203, 1 * H), { ...gh(201, 5 * H), status: 'queued', conclusion: null }, gh(200, 8 * H)], NOW);
    expect(b.seen).toBe(200);
    expect(b.d).toEqual([['2026-11-24', 1, 0]]);
    // (one in progress 7 h in, a long run's, holds it: never skipped, counted once it ends)
    const c = wfRow(undefined, [gh(203, 1 * H), { ...gh(201, 7 * H), status: 'in_progress', conclusion: null }, gh(200, 8 * H)], NOW);
    expect(c.seen).toBe(200);
    const d = wfRow(c, [gh(203, 1 * H), gh(201, 7 * H, { conclusion: 'failure' }), gh(200, 8 * H)], NOW + H);
    expect(d.seen).toBe(203);
    expect(d.d).toEqual([['2026-11-24', 2, 1]]);
  });

  it('its-bot’s dispatches: a cell per :15/:45 slot the pages cover, ok when a dispatch was created in its first 5 min (app: the bot), else none', () => {
    // NOW 03:20 UTC: the slot of 03:15 is ≥ 5 min old, so it is the newest
    const slot = Date.parse('2026-11-24T03:15:00Z');
    const health = [gh(9, NOW - slot - 20_000, { event: 'workflow_dispatch', login: 'island-fund-bot[bot]' }), gh(8, NOW - (slot - 28 * MIN)), gh(7, NOW - (slot - 60 * MIN) - 30_000, { event: 'workflow_dispatch' })];
    const pull = [gh(5, 3 * H)];
    const r = dispatchRow(undefined, [health, pull, []], NOW);
    // covered back to health's oldest (02:15:30): the 03:15, 02:45 slots (02:15 starts before it)
    expect(r.r).toEqual([{ t: slot, st: 'ok', c: 'app' }, { t: slot - 30 * MIN, st: 'fail', c: 'none' }]);
    expect(r.d).toEqual([['2026-11-24', 1, 1]]);
    // read again: nothing counted twice, an older slot kept
    const again = dispatchRow(r, [health.slice(0, 1), pull], NOW + 30 * MIN);
    expect(again.r[0]).toEqual({ t: slot + 30 * MIN, st: 'fail', c: 'none' });
    expect(again.d).toEqual([['2026-11-24', 1, 2]]);
  });

  it('its-bot’s slots: a person’s dispatch in a slot’s first 5 min is no sign of its-bot (none); a bot’s is', () => {
    const slot = Date.parse('2026-11-24T03:15:00Z');
    const health = [gh(9, NOW - slot - MIN, { event: 'workflow_dispatch' }), gh(8, NOW - (slot - 30 * MIN) - MIN, { event: 'workflow_dispatch', login: 'island-fund-bot[bot]' }), gh(7, NOW - (slot - 59 * MIN))];
    expect(dispatchRow(undefined, [health], NOW).r).toEqual([{ t: slot, st: 'fail', c: 'none' }, { t: slot - 30 * MIN, st: 'ok', c: 'app' }]);
  });

  it('the WebKit tier and the hunt: a failed run reads its `file` job’s verdict, once (a shard GitHub never gave a machine fails the run, a retry recovering it)', async () => {
    // (12-16 22:00, 49915498859: e2e (1) and (5) cancelled with no step, e2e-again ran both, `file` green, the run failure)
    const page = { workflow_runs: [gh(52, 1 * H, { conclusion: 'failure' }), gh(51, 13 * H, { conclusion: 'failure' }), gh(50, 25 * H)] };
    const jobs: Record<string, unknown> = {
      52: { jobs: [{ name: 'e2e (1)', conclusion: 'cancelled' }, { name: 'e2e-again (1)', conclusion: 'success' }, { name: 'file', conclusion: 'success' }] },
      51: { jobs: [{ name: 'file', conclusion: 'failure' }] },
      50: { jobs: [{ name: 'file', conclusion: 'success' }] }
    };
    const calls: string[] = [];
    const f = (async (u: string) => {
      const url = String(u);
      calls.push(url);
      const run = url.match(/\/actions\/runs\/(\d+)\/jobs\?/)?.[1];
      if (run) return Response.json(jobs[run]);
      if (url.includes('/issues')) return Response.json([]);
      return Response.json(/\/(e2e-webkit|e2e-flake-hunt|pages)\.yml\//.test(url) ? page : { workflow_runs: [] });
    }) as unknown as typeof fetch;
    const read = () => calls.filter((u) => /\/actions\/runs\/\d+\/jobs/.test(u));
    const a = await refreshExt(NO_EXT, { now: NOW, fetch: f, token: 'ghs_test' });
    for (const id of ['e2e-webkit', 'e2e-flake-hunt'] as const) {
      expect(a.rows[id]!.r.map((r) => [r.id, r.st, r.c])).toEqual([[52, 'ok', undefined], [51, 'fail', 'failure'], [50, 'ok', undefined]]);
      expect(a.rows[id]!.d).toEqual([['2026-11-23', 1, 1], ['2026-11-24', 1, 0]]);
    }
    // (a workflow without a verdict job: its run's conclusion, no jobs read)
    expect(a.rows.pages!.r[0]).toMatchObject({ id: 52, st: 'fail' });
    // (50, a green schedule run, read too: a backstop that skipped itself is green as well)
    expect(read().sort()).toEqual([50, 50, 51, 51, 52, 52].map((r) => expect.stringContaining(`/actions/runs/${r}/jobs?`)));
    calls.length = 0;
    const b = await refreshExt(a, { now: NOW + 5 * MIN, fetch: f, token: 'ghs_test' });
    expect(read()).toEqual([]);
    expect(b.rows['e2e-webkit']!.r[0]).toMatchObject({ id: 52, st: 'ok' });
  });

  it('a schedule backstop that skipped itself (only `due` ran, the run green) is no run of the tier or the hunt; a schedule run that ran is, and one whose `due` failed, red', async () => {
    // (12-17 01:58, 49955189577: the WebKit backstop 11 s, every job but due skipped; the hunt's 49946362496 the same)
    const page = { workflow_runs: [gh(63, 30 * MIN, { conclusion: 'failure' }), gh(62, 1 * H), gh(61, 3 * H, { event: 'workflow_dispatch', conclusion: 'failure' }), gh(60, 13 * H)] };
    const jobs: Record<string, unknown> = {
      // (`due` itself red, no runner in its 3 min: file skipped, the run failed; the tier didn't run: kept, red)
      63: { jobs: [{ name: 'due', conclusion: 'failure' }, { name: 'file', conclusion: 'skipped' }] },
      62: { jobs: [{ name: 'due', conclusion: 'success' }, { name: 'file', conclusion: 'skipped' }] },
      61: { jobs: [{ name: 'file', conclusion: 'failure' }] },
      60: { jobs: [{ name: 'file', conclusion: 'success' }] }
    };
    const calls: string[] = [];
    const f = (async (u: string) => {
      const url = String(u);
      calls.push(url);
      const run = url.match(/\/actions\/runs\/(\d+)\/jobs\?/)?.[1];
      if (run) return Response.json(jobs[run]);
      if (url.includes('/issues')) return Response.json([]);
      return Response.json(/\/(e2e-webkit|e2e-flake-hunt|pages)\.yml\//.test(url) ? page : { workflow_runs: [] });
    }) as unknown as typeof fetch;
    const a = await refreshExt(NO_EXT, { now: NOW, fetch: f, token: 'ghs_test' });
    for (const id of ['e2e-webkit', 'e2e-flake-hunt'] as const) expect(a.rows[id]!.r.map((r) => [r.id, r.st])).toEqual([[63, 'fail'], [61, 'fail'], [60, 'ok']]);
    // (pages has no verdict job: its green schedule runs aren't read, all its own)
    expect(a.rows.pages!.r.map((r) => r.id)).toEqual([63, 62, 61, 60]);
    // read once: the next refresh asks nothing
    calls.length = 0;
    const b = await refreshExt(a, { now: NOW + 5 * MIN, fetch: f, token: 'ghs_test' });
    expect(calls.filter((u) => /\/actions\/runs\/\d+\/jobs/.test(u))).toEqual([]);
    expect(b.rows['e2e-webkit']!.r.map((r) => r.id)).toEqual([63, 61, 60]);
  });

  it('a hand hunt in e2e-webkit.yml (its title "(hunt)") is not the tier: left off its row; other workflows untouched', async () => {
    // (12-17 14:19, 50074157018: a Chromium hunt, green, `file` skipped)
    const page = { workflow_runs: [gh(53, 1 * H, { event: 'workflow_dispatch', title: 'e2e WebKit (hunt)', conclusion: 'failure' }), gh(52, 2 * H, { event: 'workflow_dispatch', title: 'e2e WebKit' }), gh(51, 13 * H, { title: 'e2e WebKit (hunt)' })] };
    const f = (async (u: string) => {
      const url = String(u);
      if (/\/actions\/runs\/\d+\/jobs\?/.test(url)) return Response.json({ jobs: [{ name: 'file', conclusion: 'skipped' }] });
      if (url.includes('/issues')) return Response.json([]);
      return Response.json(/\/(e2e-webkit|pages)\.yml\//.test(url) ? page : { workflow_runs: [] });
    }) as unknown as typeof fetch;
    const a = await refreshExt(NO_EXT, { now: NOW, fetch: f, token: 'ghs_test' });
    expect(a.rows['e2e-webkit']!.r.map((r) => r.id)).toEqual([52]);
    expect(a.rows.pages!.r.map((r) => r.id)).toEqual([53, 52, 51]);
  });

  /** GitHub answering `runs(wf, per)` for each workflow's page (none: no runs), the issues none; `calls` the URLs asked. */
  function ghNet(runs: (wf: string, per: number) => unknown[] | undefined) {
    const calls: string[] = [];
    const f = (async (u: string) => {
      const url = String(u);
      calls.push(url);
      if (url.includes('/issues')) return Response.json([]);
      const m = url.match(/\/workflows\/([\w-]+)\.yml\/runs\?.*per_page=(\d+)/);
      return Response.json({ workflow_runs: (m && runs(m[1], Number(m[2]))) ?? [] });
    }) as unknown as typeof fetch;
    return { f, calls, wf: () => calls.filter((u) => u.includes('/actions/workflows/')) };
  }

  it('a PR’s checks are no run of the job: main’s runs asked for; one let through (a fork’s PR from its own main) is off the row, its verdict, its days, and holds no count', async () => {
    // (12-24: Dependabot's three bump, #105, failed Deploy UI's checks twice, 51559378078 and 51563750816, the newest run
    // of the workflow then: Site deploy read failed, Manual, with every push deploy green)
    const net = ghNet((wf) => (wf === 'pages' ? [
      gh(9, 5 * MIN, { event: 'pull_request', conclusion: 'failure' }), gh(8, 10 * MIN, { event: 'pull_request', status: 'in_progress', conclusion: null }),
      gh(7, 20 * MIN, { event: 'push' }), gh(6, 30 * MIN, { event: 'pull_request_target' }), gh(5, 40 * MIN, { event: 'merge_group', conclusion: 'failure' }),
      gh(4, 50 * MIN, { event: 'workflow_dispatch', login: 'github-actions[bot]' })
    ] : undefined));
    const a = await refreshExt(NO_EXT, { now: NOW, fetch: net.f, token: 'ghs_test' });
    expect(net.wf()).toHaveLength(WORKFLOWS.length);
    expect(net.wf().every((u) => u.includes('?branch=main&per_page=30&'))).toBe(true);
    const row = a.rows.pages!;
    expect(row.r).toEqual([{ t: NOW - 20 * MIN, st: 'ok', ms: 12_000, by: 'p', id: 7 }, { t: NOW - 50 * MIN, st: 'ok', ms: 12_000, by: 'd', id: 4 }]);
    // (the PR's run under way holds nothing: 7 counted)
    expect(row.seen).toBe(7);
    expect(row.d).toEqual([['2026-11-24', 2, 0]]);
    expect(row.main).toBe(true);
  });

  it('a row kept before PR checks were left out, holding one (`m` then): read 100 deep once, the days after its oldest run’s counted again, that day and older as kept; then on as before', async () => {
    const kept: Ext = { ...NO_EXT, at: NOW - 10 * MIN, rows: {
      // (31 a PR's check, counted fail on 11-24; 11-24's [5, 3] and 11-23's [3, 2] hold PR runs too)
      pages: { r: [{ t: NOW - 30 * MIN, st: 'fail', c: 'failure', by: 'm', id: 31 }, { t: NOW - 1 * H, st: 'ok', by: 'p', id: 30 }], d: [['2026-11-20', 4, 0], ['2026-11-22', 6, 1], ['2026-11-23', 3, 2], ['2026-11-24', 5, 3]], seen: 31 },
      // (no PR run kept: read as ever, its days as counted)
      health: { r: [{ t: NOW - 2 * H, st: 'ok', by: 's', id: 3 }], d: [['2026-11-23', 40, 0], ['2026-11-24', 20, 0]], seen: 3 }
    } };
    const deep = [gh(30, 1 * H, { event: 'push' }), gh(29, 2 * H, { event: 'push', conclusion: 'failure' }), gh(28, 26 * H, { event: 'push' }), gh(27, 50 * H, { event: 'workflow_dispatch' }), gh(26, 60 * H, { event: 'push' })];
    const net = ghNet((wf, per) => (wf === 'pages' ? (per === 100 ? deep : [gh(33, -30 * MIN, { event: 'push' }), ...deep]) : wf === 'health' ? [gh(4, 10 * MIN), gh(3, 2 * H)] : undefined));
    const a = await refreshExt(kept, { now: NOW, fetch: net.f, token: 'ghs_test' });
    expect(net.wf().filter((u) => u.includes('per_page=100'))).toEqual([expect.stringContaining('/pages.yml/')]);
    const p = a.rows.pages!;
    expect(p.r.map((r) => [r.id, r.by])).toEqual([[30, 'p'], [29, 'p'], [28, 'p'], [27, 'm'], [26, 'p']]);
    // (26, the oldest read, began 11-22 00:20 Tokyo: 11-23 and 11-24 counted from the page, 11-22 and before kept)
    expect(p.d).toEqual([['2026-11-20', 4, 0], ['2026-11-22', 6, 1], ['2026-11-23', 1, 0], ['2026-11-24', 1, 1]]);
    expect(p).toMatchObject({ seen: 30, main: true });
    expect(a.rows.health).toMatchObject({ d: [['2026-11-23', 40, 0], ['2026-11-24', 21, 0]], seen: 4, main: true });
    // the next refresh reads 30 again and counts the new run once; a person's dispatch (27, `m` now) is no PR run
    net.calls.length = 0;
    const b = await refreshExt(a, { now: NOW + H, fetch: net.f, token: 'ghs_test' });
    expect(net.wf().every((u) => u.includes('per_page=30'))).toBe(true);
    expect(b.rows.pages!.d).toEqual([['2026-11-20', 4, 0], ['2026-11-22', 6, 1], ['2026-11-23', 1, 0], ['2026-11-24', 2, 1]]);
    expect(b.rows.pages!.seen).toBe(33);
  });

  it('the alert issues: open ones with an alert label or an Ops: title, no pull requests', () => {
    const at = iso(NOW - H);
    expect(alertsOf([
      { number: 3, title: 'Relay alert: no backup', created_at: at, labels: [{ name: 'alert' }] },
      { number: 4, title: 'Ops: places pull failing', created_at: at, labels: [] },
      { number: 5, title: 'A bug', created_at: at, labels: [{ name: 'bug' }] },
      { number: 6, title: 'Ops: a PR', created_at: at, labels: [], pull_request: {} }
    ])).toEqual([{ n: 3, title: 'Relay alert: no backup', label: 'alert', at: NOW - H }, { n: 4, title: 'Ops: places pull failing', label: 'ops', at: NOW - H }]);
    expect(alertsOf({ message: 'Bad credentials' })).toEqual([]);
  });
});

it('gym-bot’s checks: idle, ok, warn, fail by the programs’ outcomes, each counted once', () => {
  const s = { checks: [
    { t: NOW - 5 * MIN, ms: 900, r: { training: 'ok', pilates: 'timeout' } },
    { t: NOW - 20 * MIN, ms: 800, r: { training: 'http_5xx', pilates: 'http_5xx' } },
    { t: NOW - 35 * MIN, ms: 10, idle: true },
    { t: NOW - 50 * MIN, ms: 700, r: { training: 'ok', pilates: 'ok' } }
  ] };
  const r = gymRow(undefined, s, NOW);
  expect(r.r.map((x) => [x.st, x.c])).toEqual([['warn', 'timeout'], ['fail', 'http_5xx'], ['idle', undefined], ['ok', undefined]]);
  expect(r.d).toEqual([['2026-11-24', 1, 2]]);
  expect(gymRow(r, s, NOW).d).toEqual(r.d);
});

/** GitHub and gym-bot answering: each workflow's page, the issues, gym's status; `calls` the URLs asked. */
function fakeNet(o: { status?: number } = {}) {
  const calls: string[] = [];
  const f = vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u);
    calls.push(url);
    if (url.includes('/access_tokens')) return Response.json({ token: 'ghs_test', expires_at: iso(NOW + H) }, { status: 201 });
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer ghs_test');
    if (o.status) return new Response('{}', { status: o.status });
    if (url.includes('/issues')) return Response.json([{ number: 9, title: 'Gym alert', created_at: iso(NOW - H), labels: [{ name: 'gym-alert' }] }]);
    return Response.json({ total_count: 1, workflow_runs: [gh(1, 10 * MIN)] });
  });
  return { f: f as unknown as typeof fetch, calls };
}

describe('the keeper', () => {
  function keeper(net = fakeNet(), app = true) {
    const kv = new Map<string, unknown>();
    const storage = { get: async (k: string) => kv.get(k), put: async (k: string, v: unknown) => void kv.set(k, structuredClone(v)) } as unknown as DurableObjectStorage;
    let now = NOW;
    const later: Promise<unknown>[] = [];
    // (a key made at once: the mint's JWT is ghApp.test's; the fetch answers any)
    const k = new JobsKeeper({
      storage, now: () => now, fetch: net.f, app: app ? { appId: '1', installationId: '2', key: PEM } : {},
      gym: async () => Response.json({ checks: [{ t: NOW - MIN, ms: 5, r: { training: 'ok' } }] }),
      nightlyAges: () => ({ ledgercheck: 9.3, tombprune: -1 }), syncedAt: () => NOW - 20 * MIN, waitUntil: (p) => void later.push(p)
    });
    return { k, kv, net, later, at: (t: number) => (now = t), settle: () => Promise.all(later.splice(0)) };
  }

  it('the tick keeps its outcomes in one key, then reads GitHub (the App’s token narrowed to actions: read) and gym-bot; again only 4 min on', async () => {
    forgetTokens();
    const t = keeper();
    await t.k.tick({ t: NOW, ms: 50, wx: { ok: true, fetched: true }, places: { ok: true } });
    await t.settle();
    expect([...t.kv.keys()].sort()).toEqual(['gh_token_jobs', KEY.ext, KEY.since, KEY.tick].sort());
    const mint = t.net.calls.find((u) => u.includes('/access_tokens'));
    expect(mint).toBeDefined();
    expect(t.net.calls.filter((u) => u.includes('/actions/workflows/'))).toHaveLength(WORKFLOWS.length);
    const body = parseJobs(JSON.parse(JSON.stringify(await t.k.read())))!;
    expect(body.jobs.map((j) => j.id)).toEqual(JOBS.map((j) => j.id));
    expect(body.ext).toEqual({ at: NOW, by: 'app', err: null });
    // (the first tick noted when keeping began: the page's 初回; a later one leaves it)
    expect(body.since).toBe(NOW);
    expect(body.alerts).toEqual([{ n: 9, title: 'Gym alert', label: 'gym-alert', at: NOW - H }]);
    const row = (id: string) => body.jobs.find((j) => j.id === id)!;
    expect(row('tick').runs).toEqual([{ t: NOW, st: 'ok', ms: 50 }]);
    expect(row('health').runs[0]).toMatchObject({ st: 'ok', id: 1 });
    expect(row('gym').runs).toEqual([{ t: NOW - MIN, st: 'ok', ms: 5 }]);
    expect(row('nightly').x).toEqual({ ledgercheck: 9.3, tombprune: -1 });
    expect(row('places-pull').x).toEqual({ syncedAt: NOW - 20 * MIN });
    // 3 min on: the tick doesn't ask GitHub again; 5 min on, a read does, behind its answer
    const n = t.net.calls.length;
    t.at(NOW + 3 * MIN);
    await t.k.tick({ t: NOW + 3 * MIN, ms: 50, wx: null, places: null });
    await t.settle();
    await t.k.read();
    await t.settle();
    expect(t.net.calls.length).toBe(n);
    t.at(NOW + 5 * MIN);
    const before = (await t.k.read()).ext.at;
    expect(before).toBe(NOW);
    await t.settle();
    expect(t.net.calls.length).toBeGreaterThan(n);
    expect((t.kv.get(KEY.ext) as Ext).at).toBe(NOW + 5 * MIN);
    expect(t.kv.get(KEY.since)).toBe(NOW);
  });

  it('one refresh at a time; GitHub refusing keeps the old rows with its code; no App: no_token, GitHub never asked', async () => {
    forgetTokens();
    const t = keeper(fakeNet({ status: 403 }));
    await Promise.all([t.k.refresh(0), t.k.refresh(0)]);
    expect(t.net.calls.filter((u) => u.includes('/health.yml'))).toHaveLength(1);
    expect((t.kv.get(KEY.ext) as Ext)).toMatchObject({ err: 'gh_403', alerts: [] });
    expect((t.kv.get(KEY.ext) as Ext).rows.gym?.r).toHaveLength(1);
    const none = keeper(fakeNet(), false);
    await none.k.refresh(0);
    expect(none.net.calls).toEqual([]);
    expect((none.kv.get(KEY.ext) as Ext)).toMatchObject({ by: null, err: 'no_token' });
  });

  it('the nightly cell and the backup’s run', async () => {
    const t = keeper();
    await t.k.nightly({ ran: [], failed: [], left: [] }, NOW);
    expect(t.kv.has(KEY.nightly)).toBe(false);
    await t.k.nightly({ ran: ['tombprune'], failed: ['tombprune'], left: ['tombprune'] }, NOW);
    await t.k.backup({ ok: true, st: 'ok', botsBad: false, photosBad: true, by: 'app' }, NOW - 3000);
    await t.k.backup({ ok: true, st: 'ok', botsBad: false, photosBad: false, by: 'app' }, NOW - 2000);
    await t.k.backup({ ok: true, st: 'ok', botsBad: true, by: 'app' }, NOW - 1000);
    await t.k.backup({ ok: false, st: 'no_token', botsBad: false }, NOW);
    const body = await t.k.read();
    expect(body.jobs.find((j) => j.id === 'nightly')!.runs).toEqual([{ t: NOW, st: 'fail', ms: 0, c: 'tombprune' }]);
    expect(body.jobs.find((j) => j.id === 'backup')!.runs.map((r) => [r.st, r.c])).toEqual([['idle', 'no_token'], ['warn', 'bots'], ['ok', 'app'], ['warn', 'photos']]);
  });
});

it('every GitHub call carries a deadline; one timing out is `gh_fetch`, never a refresh held (the keeper frees its flight)', async () => {
  const signals: (AbortSignal | null | undefined)[] = [];
  const timedOut = (async (_u: string, init?: RequestInit) => {
    signals.push(init?.signal);
    throw new DOMException('The operation timed out.', 'TimeoutError');
  }) as unknown as typeof fetch;
  const e = await refreshExt(NO_EXT, { now: NOW, fetch: timedOut, token: 'ghs_test' });
  expect(e.err).toBe('gh_fetch');
  expect(signals.length).toBeGreaterThan(0);
  expect(signals.every((s) => s instanceof AbortSignal)).toBe(true);
});

it('refreshExt with no gym binding reads GitHub only', async () => {
  const net = fakeNet();
  const e = await refreshExt(NO_EXT, { now: NOW, fetch: net.f, token: 'ghs_test' });
  expect(e.rows.gym).toBeUndefined();
  expect(e.rows.dispatch).toBeDefined();
  expect(jobsStatus({ ext: e, nightlyAges: {}, syncedAt: null, now: NOW }).jobs).toHaveLength(JOBS.length);
});

describe('GET /jobs', () => {
  const ORIGIN = 'https://island-fund.pages.dev';
  const route = (key: string | null, method = 'GET', origin = ORIGIN) => jobsRoute(
    new Request('https://relay/jobs', { method, headers: { Origin: origin, ...(key ? { Authorization: `Bearer ${key}` } : {}) } }),
    { allowed: ORIGIN, roleOf: (k) => (k === 'member' ? 'A' : k === 'guest' ? 'G' : null), read: async () => JSON.stringify({ ok: true }) }
  );
  it('a member’s and the guest’s key read it; none 401; another origin 403; a preflight; GET only', async () => {
    expect((await route('member')).status).toBe(200);
    const g = await route('guest');
    expect(g.status).toBe(200);
    expect(g.headers.get('Cache-Control')).toBe('private, no-store');
    expect(g.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect((await route(null)).status).toBe(401);
    expect((await route('member', 'GET', 'https://evil.example')).status).toBe(403);
    expect((await route(null, 'OPTIONS')).status).toBe(204);
    expect((await route('member', 'POST')).status).toBe(405);
  });
});

// An RSA key (GitHub App keys are RSA, PKCS#8 PEM: ghApp.ts), made once for the mint's JWT.
const PEM = await (async () => {
  const k = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', k.privateKey)) as ArrayBuffer);
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der)).replace(/(.{64})/g, '$1\n')}\n-----END PRIVATE KEY-----\n`;
})();
