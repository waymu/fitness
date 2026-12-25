// ボット → 定期処理 (docs/bots.md "Jobs"; contract: app/src/lib/contract/jobs.ts): every recurring job's last runs and
// days, for `GET /jobs` (a person's key: the guest's too). Free of the Workers runtime (test/jobs.test.ts).
// - The relay's own jobs keep rings in the record object's storage, one key per writer: `jobs|tick` (the :15/:45 cron's
//   tick, the weather, the places' categories: one put a tick), `jobs|nightly` (a cell a Tokyo day), `jobs|backup`.
// - GitHub's workflows, the open alert issues and gym-bot's checks are a copy (`jobs|ext`, one put a refresh): read on
//   the cron's tick, and by a phone's read finding it older than EXT_STALE_MS (in the background: the answer is the
//   copy), one refresh at a time. GitHub is never asked per request. Its token: the shared GitHub App's, narrowed to
//   `actions: read` on fitness. A workflow's runs are main's (a PR's checks deploy nothing: no run of the job). Each
//   workflow's days are counted once per run (`seen`: the newest run counted, none after one still under way), so the
//   14 days outlive the page of runs read. The WebKit tier and the hunt are judged by their `file` job (VERDICT_JOB),
//   read once a failed or a green schedule run (`v`; skipped: the backstop skipped itself, no run).
// - Logged: nothing (a refresh's failure is the copy's `err`, shown on the page).
// - `usage`: the account's Cloudflare free-tier use (cfUsage.ts), joined to the answer, not kept.
import { DAY_MS, localDateAt } from '../../app/src/lib/contract/tokyo.ts';
import { DAYS_KEPT, JOBS, RUNS_KEPT, WORKFLOWS, type JobAlert, type JobDay, type JobId, type JobRow, type JobRun, type JobsStatus, type RunBy, type RunSt, type Usage } from '../../app/src/lib/contract/jobs.ts';
import { keyedRoute, type KeyedEnv } from './auth.ts';
import { ghFetch } from './gh.ts';
import { isNum, isRec } from '../../app/src/lib/contract/guards.ts';

/** A job's history: its last runs (newest first) and its days' [ok, fail]. */
export interface Ring { r: JobRun[]; d: JobDay[] }
/** A GitHub row's: the newest run counted (`seen`); a failed run's verdict job's conclusion by run id (`v`, VERDICT_JOB);
 *  `main`: counted from main's runs alone (unset: kept before 12-25, when a PR's checks counted too: recount()). */
export type WfRing = Ring & { seen?: number; v?: Record<string, string>; main?: true };
const EMPTY: Ring = { r: [], d: [] };
/** The tick's key: the cron's own tick, the weather, the places' categories. */
export type TickRings = Partial<Record<'tick' | 'wx' | 'places', Ring>>;
/** The copy: GitHub's workflows (and `seen`, the newest run counted), its-bot's dispatches, gym-bot's checks, the alerts. */
export interface Ext {
  at: number | null;
  by: 'app' | null;
  err: string | null;
  rows: Partial<Record<JobId, WfRing>>;
  alerts: JobAlert[];
}
export const NO_EXT: Ext = { at: null, by: null, err: null, rows: {}, alerts: [] };

/** The keys; `since`: when the first tick was kept (the page's 初回: a job not run yet isn't late before its first slot after it). */
export const KEY = { tick: 'jobs|tick', nightly: 'jobs|nightly', backup: 'jobs|backup', ext: 'jobs|ext', since: 'jobs|since' } as const;
/** A read finds the copy stale after this (then refreshes it); the cron's tick after EXT_CRON_MS. */
export const EXT_STALE_MS = 5 * 60_000;
export const EXT_CRON_MS = 4 * 60_000;
/** The labels (and a title prefix) of the alert issues the workflows open. */
const ALERT_LABELS = ['alert', 'its-alert', 'gym-alert', 'flake'];
const OPS_TITLE = /^ops:/i;
/** Runs read per workflow: the strip's and a margin; DEEP once for a row counted again (recount()). Main's alone
 *  (`branch`): a PR's checks (pages', relay's: Dependabot's bumps) would crowd the job's own runs off the page.
 *  (`exclude_pull_requests` keeps every run, only empties its `pull_requests`: a smaller answer.) */
const PER_PAGE = 30, DEEP = 100;
/** its-bot dispatches at :15 and :45 (its/worker/src/dispatch.ts dueHealth): a slot's dispatch is created in its first minutes. */
const SLOT_MS = 30 * 60_000, SLOT_OFF_MS = 15 * 60_000, DISPATCH_WINDOW_MS = 5 * 60_000;
const DISPATCHED: readonly JobId[] = ['health', 'its-health', 'places-pull'];
/** A run under way this long is stuck, not running: a hosted job ends by 6 h. (GitHub once left e2e-flake-hunt's dispatch
 *  queued, no job started: it held that workflow's days for 36 h and more.) */
const STUCK_MS = 6 * 60 * 60_000;
/** A run's states before it started (GitHub's): only such a run, past STUCK_MS, is stuck; one in progress always holds the
 *  count (a long one, kalori-scrape's shards, may run past 6 h). */
const NOT_STARTED = new Set(['queued', 'waiting', 'pending', 'requested']);
/** The workflows judged by a job of theirs, not the run's conclusion: a shard GitHub's macOS pool never gave a machine is a
 *  job cancelled with no step, and fails the run though a retry ran the shard and `file` (the tier's verdict) is green
 *  (12-16 22:00, 49915498859). A failed run's jobs are read once; that job's conclusion stands for the run's. */
const VERDICT_JOB: Partial<Record<JobId, string>> = { 'e2e-webkit': 'file', 'e2e-flake-hunt': 'file' };

const counted = (st: RunSt): [number, number] => (st === 'ok' ? [1, 0] : st === 'fail' || st === 'warn' ? [0, 1] : [0, 0]);

/** Days added to (or set, `set`), the last DAYS_KEPT Tokyo days up to `now`'s, oldest first. */
function addDay(days: readonly JobDay[], day: string, ok: number, fail: number, now: number, set = false): JobDay[] {
  const out = days.map((d) => [...d] as JobDay);
  const i = out.findIndex((d) => d[0] === day);
  if (i >= 0) out[i] = set ? [day, ok, fail] : [day, out[i][1] + ok, out[i][2] + fail];
  else out.push([day, ok, fail]);
  return trimDays(out, now);
}
const trimDays = (days: JobDay[], now: number): JobDay[] => {
  const first = localDateAt(now - (DAYS_KEPT - 1) * DAY_MS);
  return days.filter((d) => d[0] >= first).sort((a, b) => a[0].localeCompare(b[0]));
};

/** A run noted (newest first, RUNS_KEPT), counted in its day. */
export function noteRun(ring: Ring | undefined, run: JobRun, now: number): Ring {
  const r = ring ?? EMPTY;
  const [ok, fail] = counted(run.st);
  return { r: [run, ...r.r].slice(0, RUNS_KEPT), d: ok || fail ? addDay(r.d, localDateAt(run.t), ok, fail, now) : trimDays([...r.d], now) };
}

/** A day's run (nightly: a cell a Tokyo day): replaces that day's run and its count. */
export function noteDayRun(ring: Ring | undefined, run: JobRun, now: number): Ring {
  const r = ring ?? EMPTY, day = localDateAt(run.t);
  const [ok, fail] = counted(run.st);
  return { r: [run, ...r.r.filter((x) => localDateAt(x.t) !== day)].slice(0, RUNS_KEPT), d: addDay(r.d, day, ok, fail, now, true) };
}

/** The tick's outcomes as runs: the tick itself, the weather (not due: idle), the places' categories (nothing to do: idle). */
export function tickRuns(o: { t: number; ms: number; wx: { ok: boolean; fetched: boolean; fail?: string } | null; places: { ok: boolean; why?: string; ai?: number; aiFail?: number } | null }): Record<'tick' | 'wx' | 'places', JobRun> {
  const wx: JobRun = !o.wx ? { t: o.t, st: 'fail', c: 'threw' } : !o.wx.fetched ? { t: o.t, st: 'idle' } : o.wx.ok ? { t: o.t, st: 'ok' } : { t: o.t, st: 'fail', c: o.wx.fail ?? 'fail' };
  const p = o.places;
  const places: JobRun = !p ? { t: o.t, st: 'fail', c: 'threw' } : !p.ok ? { t: o.t, st: 'fail', c: p.why ?? 'fail' }
    : p.aiFail ? { t: o.t, st: 'warn', c: `ai_fail:${p.aiFail}` } : p.ai ? { t: o.t, st: 'ok' } : { t: o.t, st: 'idle' };
  return { tick: { t: o.t, st: 'ok', ms: o.ms }, wx, places };
}

// ---- GitHub ----

/** A run as the Actions API lists it (the fields read). */
interface GhRun { id: number; status: string; conclusion: string | null; event: string; created_at: string; run_started_at?: string; updated_at: string; triggering_actor?: { login?: string } | null; display_title?: string }

/** A hand hunt in e2e-webkit.yml (specs, or Chromium's: its run-name ends " (hunt)"): not the tier, left off its row. */
const handHunt = (wf: JobId, g: GhRun) => wf === 'e2e-webkit' && g.display_title?.endsWith(' (hunt)') === true;

/** A PR's checks (its branch's, a merge queue's): no run of the job. `branch=main` keeps them off the page, all but a
 *  fork's PR from its own `main`. */
const PR_EVENTS = new Set(['pull_request', 'pull_request_target', 'merge_group']);

/** Started by a bot (its-bot's App, a workflow's token: a `[bot]` login), not by a person. */
const botRun = (g: GhRun) => g.triggering_actor?.login?.endsWith('[bot]') === true;

/** What started a run (RunBy): a dispatch is a bot's (`d`) or a person's by hand (`m`); an event not named here, none. */
const BY: Record<string, RunBy> = { schedule: 's', push: 'p', workflow_run: 'r' };
const byOf = (g: GhRun): RunBy | undefined => (g.event === 'workflow_dispatch' ? (botRun(g) ? 'd' : 'm') : BY[g.event]);
const FAIL = new Set(['failure', 'timed_out', 'startup_failure', 'action_required']);

/** A GitHub run as a job's run; `verdict`: its verdict job's conclusion (VERDICT_JOB), when that job passed or failed. */
function ghRun(g: GhRun, verdict?: string): JobRun {
  const t = Date.parse(g.run_started_at ?? g.created_at);
  const by = byOf(g), of = { ...(by ? { by } : {}), id: g.id };
  if (g.status !== 'completed') return { t, st: 'run', ...of };
  const end = g.conclusion === 'failure' && (verdict === 'success' || verdict === 'failure') ? verdict : g.conclusion;
  const st: RunSt = end === 'success' ? 'ok' : FAIL.has(end ?? '') ? 'fail' : 'idle';
  const ms = Date.parse(g.updated_at) - t;
  return { t, st, ...(ms >= 0 ? { ms } : {}), ...(st === 'ok' ? {} : { c: end ?? 'none' }), ...of };
}

const ghRuns = (x: unknown): GhRun[] => (isRec(x) && Array.isArray(x.workflow_runs) ? x.workflow_runs.filter((r): r is GhRun => isRec(r) && isNum(r.id) && typeof r.created_at === 'string' && typeof r.updated_at === 'string') : []);

/** A workflow's row from its page of runs (newest first; the skipped dropped): the runs, and each run counted in its day
 *  once (`seen`); `v`: verdicts by run id (verdicts()), kept for the runs on the page. */
export function wfRow(old: WfRing | undefined, all: readonly GhRun[], now: number, v?: Record<string, string>): WfRing {
  // (a run whose jobs were all skipped, e2e logic full's for a gate that doesn't qualify, isn't one; nor a green one
  // whose verdict job skipped: the WebKit tier's or the hunt's schedule backstop after a dispatched run, `due` alone
  // green. A failed one whose verdict job skipped, `due` itself red: the tier didn't run, kept, red)
  const page = all.filter((g) => g.conclusion !== 'skipped' && !(g.conclusion === 'success' && v?.[g.id] === 'skipped'));
  const runs = page.map((g) => ghRun(g, v?.[g.id]));
  let d = old?.d ?? [], seen = old?.seen;
  // (oldest first; none past one still under way: it is counted once it ends. One never started past STUCK_MS, GitHub's
  // stuck queued run, no longer holds the count: its outcome, if it ever ends, goes uncounted)
  const asc = page.map((g, i) => ({ g, r: runs[i] })).sort((a, b) => a.g.id - b.g.id);
  const open = asc.find((x) => x.r.st === 'run' && !(NOT_STARTED.has(x.g.status) && now - x.r.t >= STUCK_MS))?.g.id ?? Infinity;
  for (const { g, r } of asc) {
    if (g.id >= open) break;
    if (seen !== undefined && g.id <= seen) continue;
    const [ok, fail] = counted(r.st);
    // (the first read counts the page as it is)
    if (ok || fail) d = addDay(d, localDateAt(r.t), ok, fail, now);
    seen = g.id;
  }
  return { r: runs.slice(0, RUNS_KEPT), d: trimDays([...d], now), ...(seen !== undefined ? { seen } : {}), ...(v ? { v } : {}), main: true };
}

/** A row kept before 12-25 that counted a PR's checks: `main` unset and one of them kept (`m` then was any event BY
 *  didn't name; only pull_request ran on these workflows). Read DEEP once and counted again (recount()). */
const toRecount = (r: WfRing | undefined): r is WfRing => r !== undefined && !r.main && r.r.some((x) => x.by === 'm');

/** A row's days counted again from a deeper page: those after the day of its oldest run (every run created since is on
 *  it) anew, that day and the older ones as kept; then on as wfRow. (12-25's: pages' PR runs on 12-16, 12-17 and
 *  12-24, inside its 100 newest runs of main; relay's 100 reach past the 14 days) */
function recount(old: WfRing, all: readonly GhRun[], now: number, v?: Record<string, string>): WfRing {
  const last = all.at(-1);
  // (nothing read: no count to start from, the old one goes on)
  if (!last) return wfRow(old, all, now, v);
  const row = wfRow(undefined, all, now, v), whole = localDateAt(Date.parse(last.created_at));
  return { ...row, d: trimDays([...old.d.filter((x) => x[0] <= whole), ...row.d.filter((x) => x[0] > whole)], now) };
}

/** its-bot's dispatches: a cell per :15/:45 slot the pages cover, ok when a bot's workflow_dispatch of a health workflow
 *  was created in its first DISPATCH_WINDOW_MS (`c` app: its-bot holds only the App's token; a person's dispatch is no
 *  sign of it), else fail (`none`); the slot under way (younger than the window) left out. Each slot counted once
 *  (`seen`: the last slot counted). */
export function dispatchRow(old: (Ring & { seen?: number }) | undefined, pages: readonly (readonly GhRun[])[], now: number): Ring & { seen?: number } {
  const all = pages.flat();
  if (!all.length) return old ?? { ...EMPTY };
  // (each page covers back to its oldest run: the slots after the latest of those)
  const from = Math.max(...pages.filter((p) => p.length).map((p) => Math.min(...p.map((g) => Date.parse(g.created_at)))));
  const slotOf = (t: number) => Math.floor((t - SLOT_OFF_MS) / SLOT_MS) * SLOT_MS + SLOT_OFF_MS;
  const sent = new Set<number>();
  for (const g of all) {
    if (g.event !== 'workflow_dispatch' || !botRun(g)) continue;
    const c = Date.parse(g.created_at), s = slotOf(c);
    if (c - s < DISPATCH_WINDOW_MS) sent.add(s);
  }
  const fresh: JobRun[] = [];
  for (let s = slotOf(now - DISPATCH_WINDOW_MS); s >= from && fresh.length < RUNS_KEPT; s -= SLOT_MS) {
    fresh.push(sent.has(s) ? { t: s, st: 'ok', c: 'app' } : { t: s, st: 'fail', c: 'none' });
  }
  const newest = fresh[0]?.t ?? -Infinity, oldest = fresh.at(-1)?.t ?? Infinity;
  const runs = [...fresh, ...(old?.r ?? []).filter((r) => r.t < oldest && r.t < newest)].slice(0, RUNS_KEPT);
  let d = old?.d ?? [], seen = old?.seen;
  for (const r of [...fresh].reverse()) {
    if (seen !== undefined && r.t <= seen) continue;
    const [ok, fail] = counted(r.st);
    d = addDay(d, localDateAt(r.t), ok, fail, now);
    seen = r.t;
  }
  return { r: runs, d: trimDays([...d], now), ...(seen !== undefined ? { seen } : {}) };
}

/** The open alert issues (no pull requests): an alert label, or an `Ops:` title. */
export function alertsOf(x: unknown): JobAlert[] {
  if (!Array.isArray(x)) return [];
  return x.flatMap((i): JobAlert[] => {
    if (!isRec(i) || i.pull_request || !isNum(i.number) || typeof i.title !== 'string' || typeof i.created_at !== 'string') return [];
    const labels = (Array.isArray(i.labels) ? i.labels : []).map((l) => (isRec(l) && typeof l.name === 'string' ? l.name : '')).filter(Boolean);
    const label = labels.find((l) => ALERT_LABELS.includes(l)) ?? (OPS_TITLE.test(i.title) ? 'ops' : null);
    return label ? [{ n: i.number, title: i.title.slice(0, 120), label, at: Date.parse(i.created_at) }] : [];
  });
}

// ---- gym-bot ----

/** gym-bot's checks (its public /status, newest first) as runs: idle (no day to check), ok (every program), warn (some),
 *  fail (none: the first's outcome its code). Each check counted once (`seen`: the newest's time). */
export function gymRow(old: (Ring & { seen?: number }) | undefined, status: unknown, now: number): Ring & { seen?: number } {
  const checks = isRec(status) && Array.isArray(status.checks) ? status.checks.filter((c): c is Record<string, unknown> => isRec(c) && isNum(c.t)) : [];
  const runs = checks.map((c): JobRun => {
    const ms = isNum(c.ms) ? { ms: c.ms } : {};
    const outs = isRec(c.r) ? Object.values(c.r).filter((v): v is string => typeof v === 'string') : [];
    if (c.idle === true || !outs.length) return { t: c.t as number, st: 'idle', ...ms };
    const bad = outs.filter((o) => o !== 'ok');
    return { t: c.t as number, st: !bad.length ? 'ok' : bad.length < outs.length ? 'warn' : 'fail', ...ms, ...(bad.length ? { c: bad[0] } : {}) };
  });
  let d = old?.d ?? [], seen = old?.seen;
  for (const r of [...runs].reverse()) {
    if (seen !== undefined && r.t <= seen) continue;
    const [ok, fail] = counted(r.st);
    if (ok || fail) d = addDay(d, localDateAt(r.t), ok, fail, now);
    seen = r.t;
  }
  return { r: runs.slice(0, RUNS_KEPT), d: trimDays([...d], now), ...(seen !== undefined ? { seen } : {}) };
}

// ---- the refresh ----

export interface ExtDeps {
  now: number;
  fetch: typeof fetch;
  /** The App's token (null: none, GitHub not asked). */
  token: string | null;
  /** gym-bot's /status (the GYM_BOT binding), absent without it. */
  gym?: () => Promise<Response>;
}

const ghGet = (d: ExtDeps, path: string) => ghFetch(d.fetch, d.token!, path);

/** A VERDICT_JOB workflow's failed runs on its page, and its green schedule runs (a backstop that skipped itself is
 *  green with only `due` run: its verdict job `skipped`, the run then not one, wfRow): their verdict job's conclusion
 *  (`none`: no such job), the ones known (`old`) not read again; one GitHub refusing is left out (the run's own
 *  conclusion; asked again next time). */
async function verdicts(d: ExtDeps, job: string, page: readonly GhRun[], old: Record<string, string> = {}, errs: string[]): Promise<Record<string, string>> {
  const v: Record<string, string> = {};
  await Promise.all(page.filter((g) => g.status === 'completed' && (g.conclusion === 'failure' || (g.conclusion === 'success' && g.event === 'schedule'))).map(async (g) => {
    if (old[g.id] !== undefined) return void (v[g.id] = old[g.id]);
    try {
      const res = await ghGet(d, `/actions/runs/${g.id}/jobs?filter=latest&per_page=100`);
      if (!res.ok) return void errs.push(`gh_${res.status}`);
      const x: unknown = await res.json();
      const j = isRec(x) && Array.isArray(x.jobs) ? x.jobs.find((j) => isRec(j) && j.name === job) : undefined;
      v[g.id] = isRec(j) && typeof j.conclusion === 'string' ? j.conclusion : 'none';
    } catch {
      errs.push('gh_fetch');
    }
  }));
  return v;
}

/** The copy read again: each workflow's runs, the dispatches, the alerts, the gym's checks. A part that fails keeps its
 *  old rows; the first failure's code is `err` (`no_token`, `gh_<status>`, `gh_fetch`, `gym_<status>`). Never throws. */
export async function refreshExt(old: Ext, d: ExtDeps): Promise<Ext> {
  const rows = { ...old.rows };
  const errs: string[] = [];
  const pages: Partial<Record<JobId, GhRun[]>> = {};
  if (!d.token) errs.push('no_token');
  else {
    await Promise.all(WORKFLOWS.map(async (wf) => {
      try {
        const per = toRecount(old.rows[wf]) ? DEEP : PER_PAGE;
        const res = await ghGet(d, `/actions/workflows/${wf}.yml/runs?branch=main&per_page=${per}&exclude_pull_requests=true`);
        if (!res.ok) return void errs.push(`gh_${res.status}`);
        pages[wf] = ghRuns(await res.json()).filter((g) => !PR_EVENTS.has(g.event) && !handHunt(wf, g));
      } catch {
        errs.push('gh_fetch');
      }
    }));
    await Promise.all(WORKFLOWS.map(async (wf) => {
      const page = pages[wf], job = VERDICT_JOB[wf], was = old.rows[wf];
      if (!page) return;
      const v = job ? await verdicts(d, job, page, was?.v, errs) : undefined;
      rows[wf] = toRecount(was) ? recount(was, page, d.now, v) : wfRow(was, page, d.now, v);
    }));
    if (DISPATCHED.every((wf) => pages[wf])) rows.dispatch = dispatchRow(old.rows.dispatch, DISPATCHED.map((wf) => pages[wf]!), d.now);
  }
  let alerts = old.alerts;
  if (d.token) {
    try {
      const res = await ghGet(d, '/issues?state=open&per_page=50');
      if (res.ok) alerts = alertsOf(await res.json());
      else errs.push(`issues_${res.status}`);
    } catch {
      errs.push('gh_fetch');
    }
  }
  if (d.gym) {
    try {
      const res = await d.gym();
      if (res.ok) rows.gym = gymRow(old.rows.gym, await res.json(), d.now);
      else errs.push(`gym_${res.status}`);
    } catch {
      errs.push('gym_fetch');
    }
  }
  return { at: d.now, by: d.token ? 'app' : null, err: errs[0] ?? null, rows, alerts };
}

/** `/jobs`'s answer: every job in JOBS's order (none kept: no runs), nightly's parts' ages and places-pull's last sync. */
export function jobsStatus(s: { tick?: TickRings; nightly?: Ring; backup?: Ring; ext: Ext; nightlyAges: Record<string, number>; syncedAt: number | null; now: number; since?: number }): JobsStatus {
  const ring = (id: JobId): Ring | undefined =>
    id === 'tick' || id === 'wx' || id === 'places' ? s.tick?.[id] : id === 'nightly' ? s.nightly : id === 'backup' ? s.backup : s.ext.rows[id];
  const jobs = JOBS.map(({ id }): JobRow => {
    const r = ring(id);
    const row: JobRow = { id, runs: r?.r ?? [], days: r?.d ?? [] };
    if (id === 'nightly') row.x = s.nightlyAges;
    if (id === 'places-pull' && s.syncedAt !== null) row.x = { syncedAt: s.syncedAt };
    return row;
  });
  return { ok: true, v: 1, now: s.now, ...(s.since !== undefined ? { since: s.since } : {}), ext: { at: s.ext.at, by: s.ext.by, err: s.ext.err }, jobs, alerts: s.ext.alerts };
}

/** `GET /jobs`: a person's key (the guest's too), CORS for the app's origin; the record's answer with the account's
 *  Cloudflare free-tier use (`usage`: cfUsage.ts, read beside it, never from an object) added, the record failing
 *  too (503 `unavailable` with `usage`). */
export async function jobsRoute(req: Request, env: KeyedEnv & { read(): Promise<string>; usage?: () => Promise<Usage> }): Promise<Response> {
  const k = keyedRoute(req, env, { method: 'GET', allow: 'Authorization, X-Request-Id', cache: 'private, no-store' });
  if (k instanceof Response) return k;
  const { json } = k;
  const usage = env.usage?.().catch(() => null) ?? Promise.resolve(null);
  try {
    const body = await env.read(), u = await usage;
    // (the record's answer is one JSON object: the usage joins it as its last key)
    const out = u && body.endsWith('}') ? `${body.slice(0, -1)},"usage":${JSON.stringify(u)}}` : body;
    return json(out);
  } catch {
    // (the record unreadable, its objects over a limit most likely: the usage still says which)
    const u = await usage;
    return json({ ok: false, error: 'unavailable', ...(u ? { usage: u } : {}) }, 503);
  }
}
