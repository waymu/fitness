// GitHub workflow_dispatch of the runner's workflow (README "How it works"), for 開始 and the watchdog: a run starts in
// about a minute instead of at the next scheduled one; the watchdog's look at the workflow's unfinished runs, and its
// cancel of a hung one. And the health workflows on time (dispatchHealth: docs/ops/observability.md "The alert"),
// Kalori's weekly refresh (dispatchKalori) and its daily catch-up (catchUpKalori), the nightly flake hunt (dispatchFlake)
// and the WebKit tier twice a day (dispatchWebkit). Each takes a token (the GitHub
// App's: ghApp.ts ghAuth, the caller's); none, nothing is sent and the schedule starts the run.
import type { Dispatch } from './rules.ts';
import { errName } from './env.ts';

const REPO_URL = 'https://api.github.com/repos/waymu/fitness';
const WORKFLOW_URL = `${REPO_URL}/actions/workflows/its-runner.yml`;
export const DISPATCH_URL = `${WORKFLOW_URL}/dispatches`;
/** The unfinished statuses asked, one query each (a run's gate, its queued or running job, a handoff job all keep it
 *  unfinished): never a page of the newest runs, which finished ticks fill. */
export const UNFINISHED = ['in_progress', 'queued', 'waiting', 'pending', 'requested'] as const;
export const runsUrl = (status: string) => `${WORKFLOW_URL}/runs?status=${status}&per_page=5`;
/** A run's cancel (202 accepted); `force`: the force-cancel, for a run a cancel didn't end (a lost machine). */
export const cancelUrl = (id: number, force = false) => `${REPO_URL}/actions/runs/${id}/${force ? 'force-cancel' : 'cancel'}`;
const TIMEOUT_MS = 10_000;
/** A runs query's `created` filter: from `t` on. */
const since = (t: number) => encodeURIComponent(`>=${new Date(t).toISOString().slice(0, 19)}Z`);

const gh = (token: string, url: string, init: RequestInit = {}) => fetch(url, {
  ...init,
  headers: {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'its-bot (waymu/fitness its/worker)',
    'X-GitHub-Api-Version': '2022-11-28',
  },
  signal: AbortSignal.timeout(TIMEOUT_MS),
});

/** The dispatch as recorded: GitHub's status (204 = accepted; 0 = no answer), or `status: null` when no token is set
 *  (nothing sent: ok, the schedule starts one). Never throws. */
export async function dispatchRun(token: string | undefined, now: number): Promise<Dispatch> {
  if (!token) return { at: now, ok: true, status: null };
  try {
    const res = await gh(token, DISPATCH_URL, { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
    if (!res.ok) console.warn(`its dispatch refused status=${res.status} body=${JSON.stringify((await res.text()).slice(0, 200).replace(/\s+/g, ' '))}`);
    return { at: now, ok: res.ok, status: res.status };
  } catch (e) {
    console.warn(`its dispatch failed err=${errName(e)}`);
    return { at: now, ok: false, status: 0 };
  }
}

/** GitHub's ghost: a run still listed `queued` GHOST_MS after its creation, with no job. A real run has its jobs from
 *  the start (queued for a machine while the account's 20 are busy: 12-16's successor waited 21 min with its jobs
 *  listed). A ghost never gets one and can't be cancelled, force-cancelled (409 "has not been queued yet") or deleted
 *  (403): 52452283801, the 12-29 04:54 handoff's dispatch, kept the watchdog at `github_run` with no runner. Not a run:
 *  unfinishedRun leaves it out (the handoff job in its-runner.yml does the same). */
export const GHOST_MS = 10 * 60_000;
export const jobsUrl = (id: number) => `${REPO_URL}/actions/runs/${id}/jobs?per_page=1`;

/** Whether a queued run is GitHub's ghost (GHOST_MS old, no job). No answer: not one (the watchdog waits, as before). */
async function isGhost(token: string, r: { id?: unknown; created_at?: unknown }): Promise<boolean> {
  const t = typeof r.created_at === 'string' ? Date.parse(r.created_at) : NaN;
  if (!(Date.now() - t >= GHOST_MS)) return false;
  try {
    const res = await gh(token, jobsUrl(Number(r.id)));
    return res.ok && ((await res.json()) as { total_count?: unknown }).total_count === 0;
  } catch {
    return false;
  }
}

/** A run of the workflow unfinished (in progress, queued, waiting, pending, requested; GitHub's ghost left out) as
 *  `{id, status, ids}` (the newest; `ids`: that status's newest 5, where the watchdog looks for a hung run); null: none;
 *  'unknown': no answer, a refusal or another body (the watchdog then dispatches anyway: the concurrency group queues
 *  it). Never throws. */
export async function unfinishedRun(token: string): Promise<{ id: number; status: string; ids: number[] } | null | 'unknown'> {
  for (const status of UNFINISHED) {
    try {
      const res = await gh(token, runsUrl(status));
      const body = res.ok ? ((await res.json()) as { workflow_runs?: unknown }) : null;
      if (!Array.isArray(body?.workflow_runs)) {
        console.warn(`its watchdog runs unknown status=${res.status} asked=${status}`);
        return 'unknown';
      }
      let runs = body.workflow_runs as { id?: unknown; created_at?: unknown }[];
      if (status === 'queued') {
        const ghosts: unknown[] = [];
        for (const r of runs) if (await isGhost(token, r)) ghosts.push(r.id);
        if (ghosts.length) {
          console.log(`its watchdog ghost runs=${ghosts.join(',')}`);
          runs = runs.filter((r) => !ghosts.includes(r.id));
        }
      }
      const ids = runs.map((r) => Number(r.id));
      if (ids.length) return { id: ids[0], status, ids };
    } catch (e) {
      console.warn(`its watchdog runs unknown err=${errName(e)} asked=${status}`);
      return 'unknown';
    }
  }
  return null;
}

/** POST a run's cancel (or force-cancel): GitHub's status (202 = accepted; 409 = it can't be: finished already; 0 = no
 *  answer). Never throws. */
export async function cancelRun(token: string, id: number, force = false): Promise<number> {
  try {
    const res = await gh(token, cancelUrl(id, force), { method: 'POST' });
    if (res.status !== 202) console.warn(`its watchdog cancel refused status=${res.status} body=${JSON.stringify((await res.text()).slice(0, 200).replace(/\s+/g, ' '))}`);
    return res.status;
  } catch (e) {
    console.warn(`its watchdog cancel failed err=${errName(e)}`);
    return 0;
  }
}

/** The workflows a cron tick dispatches (GitHub runs a schedule best effort: health.yml's hourly cron ran ~4 times a
 *  day; their own schedules stay the backstop): at :15 and :45 health.yml, its-health.yml and places-pull.yml
 *  (保存した場所's list: the relay can't read it, docs/ops/runbook.md#saved-places); its-health.yml at :00 and :30 too
 *  while the booker is `active` (a runner wanted or running: its alert within 15 min); at 18:30 UTC places-details.yml
 *  (the places' Google details, once a day, away from the pull's minutes); the cron's other ticks none. */
export const dueHealth = (scheduledTime: number, active = false): ('health' | 'its-health' | 'places-pull' | 'places-details')[] => {
  const d = new Date(scheduledTime), m = d.getUTCMinutes();
  const due: ('health' | 'its-health' | 'places-pull' | 'places-details')[] =
    m === 15 || m === 45 ? ['health', 'its-health', 'places-pull'] : (m === 0 || m === 30) && active ? ['its-health'] : [];
  if (m === 30 && d.getUTCHours() === 18) due.push('places-details');
  return due;
};
export const healthDispatchUrl = (wf: string) => `${REPO_URL}/actions/workflows/${wf}.yml/dispatches`;
/** A health workflow's runs this recent are asked about before its dispatch: one unfinished (queued for a runner,
 *  running, or waiting on the workflow's concurrency group) means none is sent. A dispatch then would only wait behind
 *  it, and the next tick's (or the schedule's) take its place as `cancelled`: GitHub keeps one pending run a group
 *  (its-health 12-15 21:00, 12-16 00:00 and 00:15, health 12-15 16:45: the account's 20 runners full, a run's job
 *  queued 20-35 min). Older is GitHub's ghost (47900834892: "queued", never started), ignored; and 90 min stays under
 *  health.yml's dispatch_stopped (120 min since its-bot's newest dispatched run). */
export const HEALTH_OPEN_MS = 90 * 60_000;
/** One page holds the window's runs: a dispatch each 15 min at most, the schedule's few, a hand's. */
export const healthRunsUrl = (wf: string, scheduledTime: number) =>
  `${REPO_URL}/actions/workflows/${wf}.yml/runs?created=${since(scheduledTime - HEALTH_OPEN_MS)}&per_page=30`;

/** The status of a health workflow's unfinished run created in the last HEALTH_OPEN_MS, null (none) or 'unknown' (no
 *  answer, a refusal or another body). Never throws. */
async function openHealthRun(token: string, wf: string, scheduledTime: number): Promise<string | null | 'unknown'> {
  try {
    const res = await gh(token, healthRunsUrl(wf, scheduledTime));
    const runs = res.ok ? ((await res.json()) as { workflow_runs?: unknown }).workflow_runs : null;
    if (!Array.isArray(runs)) return 'unknown';
    const open = (runs as { status?: unknown }[]).find((r) => r.status !== 'completed');
    return open ? String(open.status) : null;
  } catch {
    return 'unknown';
  }
}

/** Dispatch the tick's health workflows on main: each one's GitHub status (204 = accepted, 0 = no answer); a refusal
 *  or no answer is one warn line (`its health-dispatch refused`). A workflow with a run unfinished (openHealthRun) is
 *  skipped, one line (`its health-dispatch skip`), and not in the list; its runs unknown, it is sent as before (the
 *  concurrency group queues it). No token: nothing sent. Never throws. */
export async function dispatchHealth(token: string | undefined, scheduledTime: number, active = false): Promise<Posted[]> {
  const due = dueHealth(scheduledTime, active);
  if (!due.length) return [];
  if (!token) {
    console.log('its health-dispatch no_token');
    return [];
  }
  const sent = await Promise.all(due.map(async (wf): Promise<Posted | null> => {
    const open = await openHealthRun(token, wf, scheduledTime);
    if (open === 'unknown') console.warn(`its health-dispatch runs_unknown wf=${wf}`);
    else if (open) {
      console.log(`its health-dispatch skip wf=${wf} why=${open}`);
      return null;
    }
    const st = await post(token, healthDispatchUrl(wf), { ref: 'main' });
    if (st !== 204) console.warn(`its health-dispatch refused wf=${wf} status=${st}`);
    return { wf, st };
  }));
  return sent.filter((x): x is Posted => x !== null);
}

// ---- Kalori's weekly refresh (kalori-scrape.yml; docs/ops/runbook.md "Refresh Kalori") ----
// GitHub drops scheduled runs, and the weekly one is Kalori's only trigger: the cron dispatches it too, as it does the
// health workflows. GitHub's schedule stays the backstop; a weekly run it (or a tick) already started means none is sent.
const KALORI_WF = `${REPO_URL}/actions/workflows/kalori-scrape.yml`;
export const KALORI_DISPATCH_URL = `${KALORI_WF}/dispatches`;
const HOUR_MS = 3_600_000;
/** Tuesday 17:41 UTC (Wednesday 02:41 JST): kalori-scrape.yml's cron. */
const KALORI_DAY = 2, KALORI_H = 17, KALORI_M = 41;
/** The dispatch waits an hour past the schedule (a late scheduled run has started by then), then each tick tries for
 *  2 h (one refused or unanswered tries again at the next). */
const KALORI_WAIT_MS = HOUR_MS, KALORI_TRIES_MS = 2 * HOUR_MS;
/** A weekly run created this long before the schedule or since (GitHub's schedule's, or a tick's dispatch) is this
 *  week's: nothing sent. A retry's round, a smoke or a run by hand isn't one. */
const KALORI_RECENT_MS = 24 * HOUR_MS;
/** kalori-scrape.yml's `run-name` for a weekly run (the schedule's, or `weekly`): the runs list's `display_title`, the
 *  only place it shows (the list has no inputs). */
export const KALORI_WEEKLY_TITLE = 'Kalori scrape (weekly)';

/** The week's scheduled time when `scheduledTime` is a tick that may dispatch it; else null. */
export function kaloriSlot(scheduledTime: number): number | null {
  const d = new Date(scheduledTime);
  if (d.getUTCDay() !== KALORI_DAY) return null;
  const slot = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), KALORI_H, KALORI_M);
  const after = scheduledTime - slot;
  return after >= KALORI_WAIT_MS && after < KALORI_WAIT_MS + KALORI_TRIES_MS ? slot : null;
}
export const kaloriRecentUrl = (slot: number) =>
  `${KALORI_WF}/runs?created=${encodeURIComponent(`>=${new Date(slot - KALORI_RECENT_MS).toISOString().slice(0, 19)}Z`)}&per_page=100`;
export const kaloriUnfinishedUrl = (status: string) => `${KALORI_WF}/runs?status=${status}&per_page=1`;

// ---- Kalori's catch-up: a week whose refresh isn't on main redone each day, no person needed ----
// The weekly run red (the site drifted, a shard crashed, a round left incomplete, an update held: 5 of 6 weeks
// needed someone to dispatch again once fixed): from the next day, at the weekly hour, while the accepted dataset
// (status.json on kalori-status: main's KALORI_TAG's) is older than this week's slot, one default run a day (no
// `weekly`: it continues kalori-wip's round where the last stopped, against main as it is then: a fix merged
// meanwhile, a main moved past a held update; a diff gate held 48 h published past it). Nothing when a run is
// unfinished or one was created in the last 20 h.
export const KALORI_STATUS_URL = `${REPO_URL}/contents/status.json?ref=kalori-status`;
const KALORI_CATCHUP_GAP_MS = 20 * HOUR_MS;
/** A catch-up's ticks: half an hour from an hour past 17:41 UTC (a day missed is the next day's: a few asks a day,
 *  clear of the flake hunt's 19:30). */
const KALORI_CATCHUP_TRIES_MS = 30 * 60_000;
export const kaloriTodayUrl = (now: number) =>
  `${KALORI_WF}/runs?created=${encodeURIComponent(`>=${new Date(now - KALORI_CATCHUP_GAP_MS).toISOString().slice(0, 19)}Z`)}&per_page=1`;

/** This week's slot (the last Tuesday 17:41 UTC) when `scheduledTime` is a catch-up tick (any other day, from an hour
 *  past 17:41 UTC, for half an hour); else null. */
export function kaloriCatchUpSlot(scheduledTime: number): number | null {
  const d = new Date(scheduledTime);
  const day = d.getUTCDay();
  if (day === KALORI_DAY) return null;
  const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), KALORI_H, KALORI_M);
  const after = scheduledTime - today;
  if (after < KALORI_WAIT_MS || after >= KALORI_WAIT_MS + KALORI_CATCHUP_TRIES_MS) return null;
  return today - ((day - KALORI_DAY + 7) % 7) * 24 * HOUR_MS;
}

/** A week held by the diff gate (status.json's reasons say `diff_gate`: over 15 % changed or 5 % gone) this long is
 *  published past it by the catch-up (`allow_big_diff`): a site's bad day has passed by then, a redesign hasn't; the
 *  merge then goes as past a band, and the deploy check reverts it on red Food data checks. */
export const KALORI_BIG_DIFF_MS = 48 * HOUR_MS;

/** The status as the catch-up reads it: the accepted dataset's date (YYYY-MM-DD, '' when it names none), its reasons
 *  and since when its alert is up (ms, 0 none); null: no answer. */
async function kaloriStatus(token: string): Promise<{ date: string; reasons: string[]; since: number } | null> {
  try {
    const res = await gh(token, KALORI_STATUS_URL);
    const body = res.ok ? ((await res.json()) as { content?: unknown }) : null;
    if (typeof body?.content !== 'string') return null;
    const st = JSON.parse(atob(body.content.replace(/\s+/g, ''))) as { dataset?: { date?: unknown }; reasons?: unknown; alert?: { since?: unknown } | null };
    const date = st.dataset?.date;
    return {
      date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
      reasons: Array.isArray(st.reasons) ? st.reasons.filter((r): r is string => typeof r === 'string') : [],
      since: typeof st.alert?.since === 'number' ? st.alert.since : 0,
    };
  } catch {
    return null;
  }
}

/** On a catch-up tick (kaloriCatchUpSlot): a default run on main when this week's refresh isn't accepted (the dataset
 *  dated before the slot's UTC day), no run was created in the last 20 h and none is unfinished. An unknown answer
 *  sends nothing (the next tick asks again). One line each tick: `its kalori-catchup …`. Never throws. */
export async function catchUpKalori(token: string | undefined, scheduledTime: number): Promise<string | null> {
  const slot = kaloriCatchUpSlot(scheduledTime);
  if (slot === null) return null;
  const say = (what: string) => {
    (what.startsWith('sent') || what.startsWith('skip') ? console.log : console.warn)(`its kalori-catchup ${what}`);
    return what;
  };
  if (!token) return say('no_token');
  const st = await kaloriStatus(token);
  if (st === null) return say('unknown asked=status');
  if (st.date >= new Date(slot).toISOString().slice(0, 10)) return say('skip why=accepted');
  const today = await runCount(token, kaloriTodayUrl(scheduledTime));
  if (today === null) return say('unknown asked=today');
  if (today > 0) return say('skip why=today');
  const open = await anyUnfinished(token, kaloriUnfinishedUrl);
  if (open === 'unknown') return say('unknown asked=unfinished');
  if (open) return say(`skip why=${open}`);
  const big = st.reasons.includes('diff_gate') && st.since > 0 && scheduledTime - st.since >= KALORI_BIG_DIFF_MS;
  const code = await post(token, KALORI_DISPATCH_URL, { ref: 'main', ...(big ? { inputs: { allow_big_diff: 'true' } } : {}) });
  return say(code === 204 ? `sent status=204${big ? ' big=1' : ''}` : `refused status=${code}`);
}

/** Any run of a workflow unfinished (queued, running…: UNFINISHED, one query each): the status seen, null (none) or
 *  'unknown' (no answer, a refusal or another body). */
async function anyUnfinished(token: string, url: (status: string) => string): Promise<string | null | 'unknown'> {
  for (const status of UNFINISHED) {
    const n = await runCount(token, url(status));
    if (n === null) return 'unknown';
    if (n > 0) return status;
  }
  return null;
}

/** A count of the runs a query lists (`total_count`), or null: no answer, a refusal or another body. */
async function runCount(token: string, url: string): Promise<number | null> {
  try {
    const res = await gh(token, url);
    const n = res.ok ? ((await res.json()) as { total_count?: unknown }).total_count : null;
    return typeof n === 'number' ? n : null;
  } catch {
    return null;
  }
}

/** The weekly runs a page of runs lists (`event` schedule, or KALORI_WEEKLY_TITLE), or null: no answer, a refusal or
 *  another body. */
async function weeklyCount(token: string, url: string): Promise<number | null> {
  try {
    const res = await gh(token, url);
    const runs = res.ok ? ((await res.json()) as { workflow_runs?: unknown }).workflow_runs : null;
    if (!Array.isArray(runs)) return null;
    return (runs as { event?: unknown; display_title?: unknown }[]).filter((r) => r.event === 'schedule' || r.display_title === KALORI_WEEKLY_TITLE).length;
  } catch {
    return null;
  }
}

/** On a due tick (kaloriSlot), dispatch the weekly run on main unless one is this week's (a weekly run created within
 *  KALORI_RECENT_MS of the schedule) or unfinished (queued, running…: kalori-scrape.yml's concurrency group would
 *  replace a pending retry with it). Exactly the scheduled run: no inputs but `weekly` (setup starts the refresh's
 *  `since` anew, as a scheduled run does), so every input's default and the gates' "a default run". An unknown answer
 *  sends nothing (the next tick asks again). One line each tick: `its kalori-dispatch …`. Never throws. */
export async function dispatchKalori(token: string | undefined, scheduledTime: number): Promise<string | null> {
  const slot = kaloriSlot(scheduledTime);
  if (slot === null) return null;
  const say = (what: string) => {
    (what.startsWith('sent') || what.startsWith('skip') ? console.log : console.warn)(`its kalori-dispatch ${what}`);
    return what;
  };
  if (!token) return say('no_token');
  const recent = await weeklyCount(token, kaloriRecentUrl(slot));
  if (recent === null) return say('unknown asked=recent');
  if (recent > 0) return say('skip why=recent');
  for (const status of UNFINISHED) {
    const n = await runCount(token, kaloriUnfinishedUrl(status));
    if (n === null) return say(`unknown asked=${status}`);
    if (n > 0) return say(`skip why=${status}`);
  }
  const st = await post(token, KALORI_DISPATCH_URL, { ref: 'main', inputs: { weekly: 'true' } });
  return say(st === 204 ? 'sent status=204' : `refused status=${st}`);
}

/** A workflow_dispatch: GitHub's status (204 = accepted, 0 = no answer). Never throws. */
async function post(token: string, url: string, body: unknown): Promise<number> {
  try {
    return (await gh(token, url, { method: 'POST', body: JSON.stringify(body) })).status;
  } catch {
    return 0;
  }
}

/** The status a `sent …` / `refused …` outcome line carries (dispatchKalori, dispatchSlot), else null (nothing sent). */
const sentStatus = (what: string | null): number | null => {
  const m = /^(?:sent|refused) status=(\d+)(?: |$)/.exec(what ?? '');
  return m ? Number(m[1]) : null;
};

// ---- The nightly flake hunt (e2e-flake-hunt.yml; docs/ops/testing.md "CI") ----
// At 04:30 Tokyo (19:30 UTC: after the relay's 03:00 batch and places-details' 03:30), once a Tokyo day: the macOS
// pool the gate never uses. Kalori's pattern: each tick tries for 2 h; a run of the day (anyone's: the schedule's, a
// dispatch, by hand) or one unfinished (its concurrency group cancels a running one) means none is sent.
const FLAKE_WF = `${REPO_URL}/actions/workflows/e2e-flake-hunt.yml`;
export const FLAKE_DISPATCH_URL = `${FLAKE_WF}/dispatches`;
const FLAKE_H = 19, FLAKE_M = 30, FLAKE_TRIES_MS = 2 * HOUR_MS;
const TOKYO_MS = 9 * HOUR_MS;

/** The night's slot (19:30 UTC) when `scheduledTime` is a tick that may dispatch it; else null. */
export function flakeSlot(scheduledTime: number): number | null {
  const d = new Date(scheduledTime);
  const slot = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), FLAKE_H, FLAKE_M);
  return scheduledTime >= slot && scheduledTime < slot + FLAKE_TRIES_MS ? slot : null;
}
/** The Tokyo midnight that starts `t`'s day (ms). */
export const tokyoDayStart = (t: number): number => Math.floor((t + TOKYO_MS) / (24 * HOUR_MS)) * 24 * HOUR_MS - TOKYO_MS;
export const flakeTodayUrl = (slot: number) =>
  `${FLAKE_WF}/runs?created=${encodeURIComponent(`>=${new Date(tokyoDayStart(slot)).toISOString().slice(0, 19)}Z`)}&per_page=1`;
/** A run of the hunt unfinished, created in the 6 h before the slot (its jobs end by 120 min, a hunt-again's after them):
 *  an older one is GitHub's ghost, never started and never cancellable (47900834892, "queued" with no job:
 *  asked about with no window, it skipped every night after). */
export const flakeUnfinishedUrl = (slot: number) => (status: string) =>
  `${FLAKE_WF}/runs?status=${status}&created=${encodeURIComponent(`>=${new Date(slot - 6 * HOUR_MS).toISOString().slice(0, 19)}Z`)}&per_page=1`;

/** A slot's dispatch on main (its inputs' defaults), Kalori's pattern: on a due tick (`slot`), nothing when a run of the
 *  slot is listed (`ranUrl`: anyone's, the schedule's, a dispatch, by hand) or one is unfinished (`openUrl`); `done`:
 *  the record already has this slot's dispatch accepted (GitHub not asked). An unknown answer sends nothing (the next
 *  tick asks again). One line each tick: `its <name> …`. Never throws. */
async function dispatchSlot(
  w: { name: string; dispatch: string; slot: (t: number) => number | null; ranUrl: (slot: number) => string; openUrl: (slot: number) => (status: string) => string },
  token: string | undefined, scheduledTime: number, done: boolean,
): Promise<string | null> {
  const slot = w.slot(scheduledTime);
  if (slot === null || done) return null;
  const say = (what: string) => {
    (what.startsWith('sent') || what.startsWith('skip') ? console.log : console.warn)(`its ${w.name} ${what}`);
    return what;
  };
  if (!token) return say('no_token');
  const ran = await runCount(token, w.ranUrl(slot));
  if (ran === null) return say('unknown asked=today');
  if (ran > 0) return say('skip why=today');
  const open = await anyUnfinished(token, w.openUrl(slot));
  if (open === 'unknown') return say('unknown asked=unfinished');
  if (open) return say(`skip why=${open}`);
  const st = await post(token, w.dispatch, { ref: 'main' });
  return say(st === 204 ? 'sent status=204' : `refused status=${st}`);
}

/** On a due tick (flakeSlot), the flake hunt unless one ran today (Tokyo) or one is unfinished (begun in the last 6 h). */
export const dispatchFlake = (token: string | undefined, scheduledTime: number, done = false): Promise<string | null> =>
  dispatchSlot({ name: 'flake-dispatch', dispatch: FLAKE_DISPATCH_URL, slot: flakeSlot, ranUrl: flakeTodayUrl, openUrl: flakeUnfinishedUrl }, token, scheduledTime, done);

// ---- The WebKit tier (e2e-webkit.yml; docs/ops/testing.md "CI") ----
// At 07:00 and 19:00 Tokyo (22:00 and 10:00 UTC): GitHub's schedule dropped the tier's first slots, so the
// cron dispatches it as it does the hunt; each tick tries for 2 h, a run created since the slot or one unfinished (begun
// in the 3 h before it: its shards end by 60 min) means none is sent. The schedule stays the backstop, skipping itself
// after a dispatched run (e2e-webkit.yml `due`).
const WEBKIT_WF = `${REPO_URL}/actions/workflows/e2e-webkit.yml`;
export const WEBKIT_DISPATCH_URL = `${WEBKIT_WF}/dispatches`;
const WEBKIT_H = [10, 22], WEBKIT_TRIES_MS = 2 * HOUR_MS;

/** The slot (10:00 or 22:00 UTC) when `scheduledTime` is a tick that may dispatch it; else null. */
export function webkitSlot(scheduledTime: number): number | null {
  const d = new Date(scheduledTime);
  for (const h of WEBKIT_H) {
    const slot = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h);
    if (scheduledTime >= slot && scheduledTime < slot + WEBKIT_TRIES_MS) return slot;
  }
  return null;
}
export const webkitRanUrl = (slot: number) => `${WEBKIT_WF}/runs?created=${since(slot)}&per_page=1`;
export const webkitUnfinishedUrl = (slot: number) => (status: string) =>
  `${WEBKIT_WF}/runs?status=${status}&created=${since(slot - 3 * HOUR_MS)}&per_page=1`;

/** On a due tick (webkitSlot), the WebKit tier unless a run was created since the slot or one is unfinished. */
export const dispatchWebkit = (token: string | undefined, scheduledTime: number, done = false): Promise<string | null> =>
  dispatchSlot({ name: 'webkit-dispatch', dispatch: WEBKIT_DISPATCH_URL, slot: webkitSlot, ranUrl: webkitRanUrl, openUrl: webkitUnfinishedUrl }, token, scheduledTime, done);

/** A dispatch sent: the workflow (its file's name) and GitHub's status. */
export interface Posted { wf: string; st: number }

/** Everything a cron tick dispatches (the health workflows, Kalori's weekly run, the flake hunt, the WebKit tier), at
 *  once: each POST's status. `flakeDone` / `webkitDone`: this slot's already accepted. Never throws. */
export async function dispatchDue(token: string | undefined, scheduledTime: number, o: { active: boolean; flakeDone: boolean; webkitDone: boolean }): Promise<Posted[]> {
  const [health, kalori, catchUp, flake, webkit] = await Promise.all([
    dispatchHealth(token, scheduledTime, o.active),
    dispatchKalori(token, scheduledTime),
    catchUpKalori(token, scheduledTime),
    dispatchFlake(token, scheduledTime, o.flakeDone),
    dispatchWebkit(token, scheduledTime, o.webkitDone),
  ]);
  const k = sentStatus(kalori) ?? sentStatus(catchUp), f = sentStatus(flake), w = sentStatus(webkit);
  return [
    ...health,
    ...(k === null ? [] : [{ wf: 'kalori-scrape', st: k }]),
    ...(f === null ? [] : [{ wf: 'e2e-flake-hunt', st: f }]),
    ...(w === null ? [] : [{ wf: 'e2e-webkit', st: w }]),
  ];
}

/** A tick that may dispatch anything (dueHealth with `active`, Kalori's weekly or catch-up window, the flake hunt's,
 *  the WebKit tier's). */
export const tickDue = (scheduledTime: number, active: boolean): boolean =>
  dueHealth(scheduledTime, active).length > 0 || kaloriSlot(scheduledTime) !== null || kaloriCatchUpSlot(scheduledTime) !== null ||
  flakeSlot(scheduledTime) !== null || webkitSlot(scheduledTime) !== null;
