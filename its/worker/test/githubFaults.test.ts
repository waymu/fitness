// The watchdog against a GitHub that misbehaves: a simulation. src/bot.ts runs on the fake clock in 30 s steps, its
// alarm fired when due and the cron's tick every 5 min. GitHub is a model: a dispatch makes a run (or doesn't), runs
// are listed per status and can be cancelled, and the runner job's concurrency group lets one job hold it at a time.
// Each case's first dispatches make the faulty run it names, the rest normal ones; a normal run's job gets a machine
// after a minute, preflights, claims the lease and reports every 30 s. The incumbent runner ends at its deadline a
// minute in (run_end time_up): the Worker's handoff makes the first dispatch, the watchdog the rest. Every case keeps its promises: while the bot
// should run, no silence between two reports reaches BOUND for one fault; for a run of faults (each recovery then
// also waits out the backoff) the watchdog never stalls: no two of its actions further apart than the backoff's cap;
// a runner reporting at the end; never two runners reporting at once; no run with a live runner ever cancelled. A new
// GitHub failure belongs here as one more case.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import example from '../../contract-example.json';
import type { ItsSettingsInput } from '../../../app/src/lib/its/contract.ts';
import type { ItsBot } from '../src/bot.ts';
import { DISPATCH_URL } from '../src/dispatch.ts';
import { forgetTokens } from '../src/ghApp.ts';
import { ARRIVE_MS, WATCH_EVERY_MAX_MS, WATCH_EVERY_MS } from '../src/rules.ts';
import { MIN, NOW, fakeState, quiet, report, start } from './fakeBot.ts';
import { APP, seedToken } from './ghKey.ts';

/** The longest silence any case may see: GitHub's word (ARRIVE_MS), then one backoff step. */
const BOUND = ARRIVE_MS + WATCH_EVERY_MS;
/** A run of faults: the longest wait between two of the watchdog's actions (dispatch, cancel), the backoff's cap and
 *  the alarm's poll (GitHub's word, ARRIVE_MS, is shorter). */
const STALL_MAX = WATCH_EVERY_MAX_MS + 2 * MIN;
const STEP = 30_000;
const HORIZON = 3 * 60 * MIN;

type Kind = 'ok' | 'ghost' | 'lost' | 'stuck' | 'pending' | 'hangs';
interface Run {
  id: number; kind: Kind; status: 'queued' | 'pending' | 'in_progress' | 'completed'; created: number; machineAt: number;
  job: 'none' | 'waiting' | 'working' | 'done'; seq: number; hangsAt: number; endsAt: number;
}
interface Case {
  /** What the first dispatches make (the rest: 'ok'). */
  faults?: Kind[];
  /** The first n dispatches refused (403). */
  refuse?: number;
  /** Every runs list answers 500 till then (min). */
  listDownTill?: number;
  /** A normal job's wait for a machine (min; default 1). */
  machineMin?: number;
  /** The incumbent's process dies at 1 min and its in-job restart is back this many min later (its run never ends). */
  restartAfter?: number;
}

/** One case, simulated: the reports' times, the dispatches, the cancels, and the promises broken. */
async function simulate(c: Case) {
  const state = fakeState();
  forgetTokens();
  seedToken(state.kv, NOW);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
  const bot: ItsBot = await start(state, { ...APP });
  await bot.putSettings({ ...example.settingsInput, baseUpdatedAt: null } as ItsSettingsInput, 'A', 'r-sim');
  await bot.run({ action: 'start' }, 'A', 'r-sim');

  const runs: Run[] = [];
  const reports: number[] = [];
  const broken: string[] = [];
  let dispatches = 0;
  const cancels: number[] = [];
  const actions: number[] = [];
  const now = () => Date.now();
  const runId = (r: Run) => `${r.id}-1`;
  const live = (r: Run) => r.job === 'working' && now() < r.hangsAt;

  // the incumbent: already working, ending at 1 min (or dying then, restarting `restartAfter` later)
  const incumbent: Run = { id: 999, kind: 'ok', status: 'in_progress', created: NOW - 4 * 60 * MIN, machineAt: NOW, job: 'working', seq: 0, hangsAt: Infinity, endsAt: c.restartAfter ? Infinity : NOW + MIN };
  runs.push(incumbent);
  await bot.claim({ runId: runId(incumbent), host: 'actions' });

  const github = async (url: string, init: RequestInit = {}): Promise<Response> => {
    if (url === DISPATCH_URL && init.method === 'POST') {
      actions.push(now());
      const k = dispatches++;
      if (k < (c.refuse ?? 0)) return Response.json({ message: 'Resource not accessible by integration' }, { status: 403 });
      const kind = c.faults?.[k - (c.refuse ?? 0)] ?? 'ok';
      if (kind !== 'lost') {
        runs.push({
          id: 1000 + k, kind, status: kind === 'pending' ? 'pending' : 'queued', created: now(), machineAt: now() + (c.machineMin ?? 1) * MIN,
          job: 'none', seq: 0, hangsAt: kind === 'hangs' ? now() + 12 * MIN : Infinity, endsAt: Infinity,
        });
      }
      return new Response(null, { status: 204 });
    }
    const list = /\/workflows\/its-runner\.yml\/runs\?status=(\w+)&per_page=(\d+)$/.exec(url);
    if (list) {
      if (now() < NOW + (c.listDownTill ?? 0) * MIN) return new Response('down', { status: 500 });
      const page = runs.filter((r) => r.status === list[1]).sort((a, b) => b.created - a.created).slice(0, Number(list[2]));
      return Response.json({ total_count: page.length, workflow_runs: page.map((r) => ({ id: r.id, status: r.status, created_at: new Date(r.created).toISOString() })) });
    }
    const cancel = /\/runs\/(\d+)\/(cancel|force-cancel)$/.exec(url);
    if (cancel) {
      const r = runs.find((x) => x.id === Number(cancel[1]));
      actions.push(now());
      cancels.push(Number(cancel[1]));
      if (!r || r.status === 'completed') return Response.json({ message: 'Cannot cancel a workflow run that is completed.' }, { status: 409 });
      if (r.kind === 'ghost') return Response.json({ message: 'Cannot cancel a workflow run that has not been queued yet.' }, { status: 409 });
      if (live(r)) broken.push(`cancelled run ${r.id} while its runner was live`);
      Object.assign(r, { status: 'completed', job: 'done' });
      return new Response(null, { status: 202 });
    }
    return new Response(`unexpected ${url}`, { status: 404 });
  };
  vi.stubGlobal('fetch', vi.fn(github));

  /** A working runner's report (its run_end at its end: released, the job done). */
  const beat = async (r: Run) => {
    const ending = now() >= r.endsAt;
    const cfg = await bot.report(report({ runId: runId(r), phase: ending ? 'stopping' : 'scanning', events: ending ? [{ seq: ++r.seq, kind: 'run_end', detail: 'time_up' }] : [] }));
    reports.push(now());
    if (ending || cfg.stop) Object.assign(r, { status: 'completed', job: 'done' });
  };

  let fired = -1;
  for (let t = NOW; t <= NOW + HORIZON; t += STEP) {
    vi.setSystemTime(t);
    // GitHub: jobs get machines, take the group when it's free, and their runners start
    for (const r of runs) {
      if (r.status === 'completed' || r.kind === 'ghost' || r.kind === 'pending' || t < r.machineAt) continue;
      if (r.status === 'queued') r.status = 'in_progress';
      if (r.job !== 'none') continue;
      if (runs.some((x) => x !== r && (x.job === 'waiting' || x.job === 'working'))) continue;   // the group is held
      if (r.kind === 'stuck') { r.job = 'waiting'; continue; }
      await bot.config(null);   // the preflight
      const claim = await bot.claim({ runId: runId(r), host: 'actions' });
      Object.assign(r, claim.ok ? { job: 'working' } : { status: 'completed', job: 'done' });
    }
    // the incumbent's in-job restart: silent from 1 min, back `restartAfter` later with the same run id
    if (c.restartAfter && t >= NOW + MIN && t < NOW + (1 + c.restartAfter) * MIN) incumbent.hangsAt = NOW + MIN;
    if (c.restartAfter && t === NOW + (1 + c.restartAfter) * MIN) {
      incumbent.hangsAt = Infinity;
      await bot.config(null);
      await bot.claim({ runId: runId(incumbent), host: 'actions' });
    }
    for (const r of runs.filter(live)) await beat(r);
    if (runs.filter(live).length > 1) broken.push(`two runners at ${(t - NOW) / MIN} min`);
    const alarm = state.alarms.at(-1);
    if (alarm !== undefined && alarm <= t && alarm !== fired) {
      fired = alarm;
      await bot.alarm();
    }
    if ((t - NOW) % (5 * MIN) === 0) await bot.watch();
  }
  const gaps = reports.slice(1).map((x, i) => x - reports[i]);
  const stall = Math.max(0, ...actions.slice(1).map((x, i) => x - actions[i]));
  return { longest: Math.max(...gaps), stall, firstAction: actions[0] - NOW, recovered: reports.at(-1)! >= NOW + HORIZON - STEP, dispatches, cancels, broken };
}

const CASES: [string, Case][] = [
  ['GitHub’s ghost: queued forever, no job, no cancel or delete (12-29)', { faults: ['ghost'] }],
  ['a dispatch GitHub accepts (204) that makes no run', { faults: ['lost'] }],
  ['a job never given a machine: in progress, holding the concurrency group', { faults: ['stuck'] }],
  ['a run stuck pending', { faults: ['pending'] }],
  ['a runner that hangs: silent, its run in progress, its lease expired', { faults: ['hangs'] }],
  ['the runs list down (500) for 40 min, and a ghost', { faults: ['ghost'], listDownTill: 40 }],
  ['two dispatches refused (403)', { refuse: 2 }],
];
const RUNS_OF_FAULTS: [string, Case][] = [
  ['two ghosts in a row', { faults: ['ghost', 'ghost'] }],
  ['a ghost, then a hang, then a job without a machine', { faults: ['ghost', 'hangs', 'stuck'] }],
  ['three refused, then a ghost', { refuse: 3, faults: ['ghost'] }],
];

describe('the watchdog against GitHub’s failures (a simulation)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    quiet();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(CASES)('%s: a runner back within BOUND, never two, none live cancelled', async (_, c) => {
    const r = await simulate(c);
    expect([r.broken, r.recovered]).toEqual([[], true]);
    expect(r.longest).toBeLessThan(BOUND);
    expect(r.dispatches).toBeLessThanOrEqual(3);   // a recovery, never a storm
  });

  it.each(RUNS_OF_FAULTS)('%s: recovered; the watchdog acts at once and never stalls (the backoff keeps it from a storm)', async (_, c) => {
    const r = await simulate(c);
    expect([r.broken, r.recovered]).toEqual([[], true]);
    expect(r.firstAction).toBeLessThanOrEqual(3 * MIN);
    expect(r.stall).toBeLessThanOrEqual(STALL_MAX);
    expect(r.dispatches).toBeLessThanOrEqual(6);
  });

  it('a clean end at the deadline, no fault: handed off at once, one dispatch, the gap only the new job’s start', async () => {
    const r = await simulate({});
    expect([r.broken, r.dispatches, r.cancels]).toEqual([[], 1, []]);
    expect(r.firstAction).toBeLessThanOrEqual(MIN + STEP);   // the run_end's own minute
    expect(r.longest).toBeLessThanOrEqual(2 * MIN);
  });

  it('a real wait for a machine (21 min, the account’s jobs busy: 12-16): one dispatch, waited for', async () => {
    const r = await simulate({ machineMin: 21 });
    expect([r.broken, r.dispatches, r.cancels]).toEqual([[], 1, []]);
    expect(r.longest).toBeLessThan(BOUND);
  });

  it('the in-job restart (the incumbent’s process back in 5 min, its run in progress for hours): nothing dispatched or cancelled', async () => {
    const r = await simulate({ restartAfter: 5 });
    expect([r.broken, r.dispatches, r.cancels]).toEqual([[], 0, []]);
    expect(r.longest).toBeLessThanOrEqual(5 * MIN + STEP);
  });

});
