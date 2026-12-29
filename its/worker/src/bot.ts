// The record (README "How it works"): one Durable Object holding the settings, the bookings, the runner's last report,
// the lease, the dispatch, the events and the seen names, each under its own storage key. All of it is read once at
// start (one storage call) and kept in memory: a status read touches no storage, and each change is one batched put
// of the keys it changed (a report's heartbeat one key, BEAT). The Worker calls it by RPC (index.ts) with bodies
// already checked; the rules are rules.ts.
import { DurableObject } from 'cloudflare:workers';
import {
  DEFAULT_SETTINGS, LEASE_SEC, PUSH_HOSTS, PUSH_TEST_EVERY_SEC,
  type BookingInput, type ClaimInput, type ClaimReply, type ItsEvent, type ItsPushStatus, type ItsSettingsInput, type ItsStatus, type Member, type Person,
  type PushEndpointInput, type PushOutcome, type PushReply, type PushSubscribeInput, type RunInput, type RunnerConfig, type RunnerReport,
  type SessionInput, type SessionReply,
} from '../../../app/src/lib/its/contract.ts';
import { localDateAt } from '../../../app/src/lib/contract/tokyo.ts';
import { cancelRun, dispatchDue, dispatchRun, flakeSlot, tickDue, unfinishedRuns, webkitSlot, type Posted } from './dispatch.ts';
import { errName, GH_NARROW, ghConfigOf, hasGitHub, type Env } from './env.ts';
import { dropToken, ghAuth, type GhAuth, type TokenStore } from './ghApp.ts';
import {
  PUSHQ_KEPT, addSub, emptyPushLog, endpointOk, epOf, jobsFor, keysOk, liveSubs, noticesFor, outcomeOf, payloadOf, pushStatusOf, reasonOf,
  retryAt, SILENT_TTL_MS, silentJobs, topicOf, vapidOf, type PushJob, type PushLog, type PushSub,
} from './push.ts';
import {
  addBookings, addEvents, addMinutes, addRestarts, restartsToday, RESTART_DAY_CAP, addOwnEvent, addSeen, claimLease, freshScans, healthOf, leaseTaken, liveSettings, runnerConfig, runnerOf, statusOf,
  counted, dayCount, heardAt, listedPlan, watchAlert, watchAt, watchOf, WATCH_FAST_MS, WATCH_QUIET_MS, type ItsRecord,
  bookerActive, noteDispatch, sessionReply, type ItsHealthOut, type ListedRun,
} from './rules.ts';
import { pushRequest } from './webpush.ts';

const KEYS = ['settings', 'bookings', 'dispatch', 'control', 'events', 'seen', 'acks', 'preflight', 'subs', 'pushq', 'pushlog', 'watch', 'restarts', 'gh', 'session'] as const satisfies readonly (keyof ItsRecord)[];

/** A second 開始 this soon after a dispatch that no report has followed yet sends nothing (one run is on its way; the
 *  dispatch is recorded before GitHub is asked, so a double tap while it's asked is one too), unless a 停止 came after
 *  that dispatch: its run may have seen paused at its preflight and skipped, so 開始 → 停止 → 開始 dispatches again. */
const DISPATCH_AGAIN_MS = 2 * 60_000;
/** Phases of a run that will keep going: 開始 then needs no new run. */
const RUNNING = new Set(['starting', 'solving', 'scanning']);

const empty = (): ItsRecord => ({
  settings: { ...DEFAULT_SETTINGS }, bookings: [], runner: null, lease: null, dispatch: null, control: null,
  events: { routine: [], important: [] }, seen: {}, acks: [], preflight: null, scanned: [], minutes: [], subs: [], pushq: [], pushlog: emptyPushLog(), watch: null, restarts: null, gh: {},
  session: null,
});

/** The day's counts (the relay's 03:00 backup line reads them: GET /its/status?day=1's X-Bot-Day header): today's and
 *  the Tokyo day before's, in the heartbeat's key (BEAT). */
/** What is counted: runner reports (rep), those with a scan error (runErr), dispatches (disp: 開始's and the
 *  watchdog's) and those GitHub refused (dispFail), watchdog incidents (inc) and alerts (alert), pushes sent (push) and
 *  failed for good (pushFail). */
type DayKey = 'rep' | 'runErr' | 'disp' | 'dispFail' | 'inc' | 'alert' | 'push' | 'pushFail';
type DayCounts = { d: string } & Partial<Record<DayKey, number>>;
type Days = { cur: DayCounts; prev: DayCounts | null };
/** A report's parts that change every 30 s (the runner shown, the lease's renewal, the scans' marks) and the day's
 *  counts: one storage key, BEAT, written with every change (a key is a row written: four a report were the account's
 *  biggest writer while the booker ran; the object is let go between reports, so nothing is held in memory
 *  for later). */
const BEAT = 'beat';
const BEAT_KEYS = ['runner', 'lease', 'scanned', 'minutes'] as const satisfies readonly (keyof ItsRecord)[];
type Beat = Pick<ItsRecord, (typeof BEAT_KEYS)[number]> & { days: Days };

/** A name or detail in a log line: one line, short (they are checked already; this only keeps lines readable). */
const q = (s: string | undefined) => JSON.stringify((s ?? '').slice(0, 120));

export class ItsBot extends DurableObject<Env> {
  rec: ItsRecord = empty();
  days: Days = { cur: { d: '' }, prev: null };
  private dayDirty = false;
  /** The alarm as stored, read once an instance (arm): a report's arm then writes one only when it moves. */
  private alarmKnown = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => this.load());
  }

  private async load(): Promise<void> {
    const saved = await this.ctx.storage.get<unknown>([...KEYS, BEAT]);
    const beat = saved.get(BEAT) as Partial<Beat> | undefined;
    const days = beat?.days;
    if (days?.cur && typeof days.cur.d === 'string') this.days = days;
    const rec = empty() as unknown as Record<string, unknown>;
    for (const k of KEYS) if (saved.get(k) !== undefined) rec[k] = saved.get(k);
    for (const k of BEAT_KEYS) if (beat?.[k] !== undefined) rec[k] = beat[k];
    this.rec = rec as unknown as ItsRecord;
  }

  /** One put of these keys, then into memory: a put that throws leaves the record as it was, so nothing it carried is
   *  acknowledged (the request fails). The runtime's input gate holds other requests while the put runs. */
  private async save(patch: Partial<ItsRecord>): Promise<void> {
    const keys = Object.keys(patch);
    if (!keys.length && !this.dayDirty) return;
    // the heartbeat's parts and the day's counts as one key (BEAT), the rest a key each
    const rest = Object.fromEntries(Object.entries(patch).filter(([k]) => !(BEAT_KEYS as readonly string[]).includes(k)));
    const beatMoved = this.dayDirty || keys.some((k) => (BEAT_KEYS as readonly string[]).includes(k));
    const next = { ...this.rec, ...patch } as ItsRecord;
    const beat: Beat | null = beatMoved ? { runner: next.runner, lease: next.lease, scanned: next.scanned, minutes: next.minutes, days: this.days } : null;
    await this.ctx.storage.put({ ...rest, ...(beat ? { [BEAT]: beat } : {}) });
    if (beat) this.dayDirty = false;
    Object.assign(this.rec, patch);
  }

  /** `k` counted on today's (Tokyo) counts; a new day moves today's to the day before's, and saves them soon. */
  count(k: DayKey, n = 1): void {
    const today = localDateAt(Date.now());
    if (this.days.cur.d !== today) this.days = { cur: { d: today }, prev: this.days.cur.d ? this.days.cur : null };
    this.days.cur[k] = (this.days.cur[k] ?? 0) + n;
    this.dayDirty = true;
  }

  /** The Tokyo day before's counts, as the X-Bot-Day header says them (JSON), or null when none was kept. */
  async dayLine(): Promise<string | null> {
    const yesterday = localDateAt(Date.now() - 86_400_000);
    const d = [this.days.cur, this.days.prev].find((x) => x?.d === yesterday);
    return d ? JSON.stringify(d) : null;
  }

  private get mode(): 'on' | 'off' {
    return this.env.MODE === 'on' ? 'on' : 'off';
  }

  /** The token for a GitHub call (ghApp.ts): the App's (cached in memory and under GH_TOKEN_KEY), else null. */
  private gh(): Promise<GhAuth | null> {
    return ghAuth(ghConfigOf(this.env), GH_NARROW, { now: Date.now(), store: this.tokenStore() });
  }

  private tokenStore(): TokenStore {
    const storage = this.ctx.storage;
    return { get: async () => (await storage.get([GH_TOKEN_KEY])).get(GH_TOKEN_KEY), put: (v) => storage.put({ [GH_TOKEN_KEY]: v }) };
  }

  /** The App's token refused by GitHub (a 401 among `sts`): dropped (ghApp.ts dropToken), so the next gh() mints
   *  another; true when it was. */
  private async refused(auth: GhAuth | null, sts: number[]): Promise<boolean> {
    if (!auth || !sts.includes(401)) return false;
    console.warn('its gh token refused status=401: dropped, minted again');
    await dropToken(ghConfigOf(this.env), GH_NARROW, this.tokenStore());
    return true;
  }

  /** The record's `gh` with these dispatches (rules.ts noteDispatch: written only on a change, or hourly), as a patch;
   *  a change of status is one line. */
  private noted(sent: Posted[], by: GhAuth['by'], now: number): Partial<ItsRecord> {
    let gh = this.rec.gh;
    for (const { wf, st } of sent) {
      const next = noteDispatch(gh, wf, st, by, now);
      if (!next) continue;
      const was = gh[wf];
      if (was?.st !== st || was.by !== by) (st === 204 ? console.log : console.warn)(`its gh dispatch wf=${wf} status=${st} by=${by} was=${was ? `${was.st}/${was.by}` : '-'}`);
      gh = next;
    }
    return gh === this.rec.gh ? {} : { gh };
  }

  /** The cron's dispatches (index.ts scheduled; dispatch.ts dispatchDue): its-health every 15 min while the booker is
   *  active, the flake hunt and the WebKit tier unless the record has their slot's accepted; recorded (noted). Never
   *  throws but a save's. */
  async dispatchTick(scheduledTime: number): Promise<Posted[]> {
    const now = Date.now();
    const active = bookerActive(this.rec, this.mode, now);
    if (!tickDue(scheduledTime, active)) return [];
    let auth = hasGitHub(this.env) ? await this.gh() : null;
    const accepted = (wf: string, slot: number | null) => slot !== null && this.rec.gh[wf]?.st === 204 && this.rec.gh[wf].at >= slot;
    const o = { active, flakeDone: accepted('e2e-flake-hunt', flakeSlot(scheduledTime)), webkitDone: accepted('e2e-webkit', webkitSlot(scheduledTime)) };
    let sent = await dispatchDue(auth?.token, scheduledTime, o);
    // (the App's token refused and nothing accepted: once more with a new one)
    if ((await this.refused(auth, sent.map((x) => x.st))) && !sent.some((x) => x.st === 204)) {
      auth = await this.gh();
      sent = await dispatchDue(auth?.token, scheduledTime, o);
    }
    if (auth) await this.save(this.noted(sent, auth.by, Date.now()));
    return sent;
  }

  async status(): Promise<ItsStatus> {
    const now = Date.now();
    return { ...statusOf(this.rec, this.mode, this.env.COMMIT ?? null, now), push: this.pushStatus(now) };
  }

  /** /health/its: codes and counts only. */
  async health(): Promise<ItsHealthOut> {
    return healthOf(this.rec, this.mode, Date.now());
  }

  /** The page's 保存: refused (ok false, the current status) when someone saved since the edit began (a 409: routine,
   *  logged at info). A body without `search` (an older page) keeps the saved allow-list. */
  async putSettings(input: ItsSettingsInput, by: Member, rid: string): Promise<{ ok: boolean; status: ItsStatus }> {
    const now = Date.now();
    const cur = this.rec.settings;
    if (input.baseUpdatedAt !== cur.updatedAt) {
      console.log(`its settings conflict by=${by} base=${input.baseUpdatedAt} current=${cur.updatedAt} current_by=${cur.updatedBy ?? '-'} rid=${rid}`);
      return { ok: false, status: await this.status() };
    }
    const { baseUpdatedAt: _, ...edit } = input;
    const search = edit.search ?? cur.search;
    // strictly later than the last save, so a draft from before it always conflicts
    const settings = { ...edit, ...(search && { search }), v: 1 as const, paused: cur.paused, updatedAt: Math.max(now, (cur.updatedAt ?? 0) + 1), updatedBy: by };
    const was = bookerActive(this.rec, this.mode, now);
    await this.save({ settings });
    console.log(`its settings by=${by} dates=${settings.dates.length} skip=${settings.skip.length} pri=${settings.priority.length} int=${settings.intervalSec} guests=${settings.guests} auto=${settings.autoConfirm ? 1 : 0} search=${settings.search?.length ?? '-'}${!edit.search && search ? ' search_kept=1' : ''} list=${settings.dates.join(',') || '-'} rid=${rid}`);
    // a save that wakes an idle bot (a date added, not stopped): the watchdog's tick now, not the cron's in ≤ 5 min,
    // so a run is dispatched and the answer says starting, never late (the last report is the idle days' old one)
    if (!was && bookerActive(this.rec, this.mode, now)) {
      try {
        await this.watch();
      } catch (e) {
        console.error(`its watchdog failed err=${errName(e)}`);
      }
    }
    return { ok: true, status: await this.status() };
  }

  /** 開始 / 停止, at once and outside the draft (`updatedAt` doesn't move: no one's draft conflicts with it), recorded as
   *  `control` (who, when). 開始 dispatches a run unless one wouldn't run (MODE off, no date), one is running, or one
   *  was just dispatched: the dispatch is recorded (ok, no status yet) before GitHub is asked, so a 開始 meanwhile is
   *  `recent`, and a 停止 meanwhile stays (only `dispatch` is written after). */
  async run(input: RunInput, by: Member, rid: string): Promise<ItsStatus> {
    const now = Date.now();
    const settings = { ...this.rec.settings, paused: input.action === 'stop' };
    const control = { action: input.action, by, at: now };
    if (input.action === 'stop') {
      await this.save({ settings, control });
      console.log(`its run stop by=${by} runner=${this.rec.runner?.runId ?? '-'} rid=${rid}`);
      return this.status();
    }
    const { lease, runner, dispatch, control: last } = this.rec;
    const stoppedSince = last?.action === 'stop' && !!dispatch && last.at >= dispatch.at;
    const skip = this.mode === 'off' ? 'mode_off'
      : !liveSettings(settings, now).dates.length ? 'no_dates'
        : leaseTaken(lease, null, now) && runner?.runId === lease?.holder && RUNNING.has(runner?.phase ?? '') ? 'running'
          : dispatch?.ok && now - dispatch.at < DISPATCH_AGAIN_MS && (runner?.lastSeen ?? 0) < dispatch.at && !stoppedSince ? 'recent'
            : null;
    if (skip) {
      await this.save({ settings, control });
      console.log(`its run start by=${by} dispatch=skip_${skip}${skip === 'recent' ? ` last=${Math.round((now - dispatch!.at) / 1000)}s` : ''} rid=${rid}`);
      return this.status();
    }
    await this.save({ settings, control, dispatch: { at: now, ok: true, status: null } });   // = no token: nothing sent
    let auth = hasGitHub(this.env) ? await this.gh() : null;
    if (auth) {
      let dispatch = await dispatchRun(auth.token, now);
      if (await this.refused(auth, [dispatch.status ?? 0])) {
        const again = await this.gh();
        if (again) [auth, dispatch] = [again, await dispatchRun(again.token, now)];
      }
      this.count('disp');
      if (!dispatch.ok) this.count('dispFail');
      await this.save({ dispatch, ...this.noted([{ wf: 'its-runner', st: dispatch.status ?? 0 }], auth.by, Date.now()) });
    }
    console.log(`its run start by=${by} dispatch=${this.rec.dispatch?.status ?? 'no_token'}${restartsToday(this.rec, now) >= RESTART_DAY_CAP ? ' restart_cap=bypassed' : ''} rid=${rid}`);
    await this.arm(now);
    return this.status();
  }

  /** The handoff (rules.ts handoffDue): the successor dispatched at once, unless GitHub lists one: a young run (a
   *  schedule tick's), or one `pending` (whatever its age: it waits in the group for this run's job, and starts as that
   *  ends; if it doesn't, the watchdog dispatches 90 s on). Decided once (`handedOff`); recorded as 開始's dispatch is
   *  (on its way for START_GRACE_SEC, then the watchdog's as ever). No incident: an end at the deadline is expected.
   *  Answers the tick's outcome code. */
  private async handOff(runs: ListedRun[] | 'unknown' | undefined, auth: GhAuth | null, now: number): Promise<string> {
    const r = this.rec.runner!;
    const runner = { ...r, end: { ...r.end!, handedOff: true } };
    const wait = runs && runs !== 'unknown' ? listedPlan(this.rec, runs, null, false, now).wait ?? runs.find((x) => x.status === 'pending') ?? null : null;
    let out: string;
    if (!auth) {
      await this.save({ runner });
      out = 'no_token';
      console.warn(`its handoff no_token run=${r.runId}`);
    } else if (wait) {
      await this.save({ runner });
      out = 'github_run';
      console.log(`its handoff skip=github_run run=${r.runId} id=${wait.id} status=${wait.status}`);
    } else {
      // recorded before GitHub is asked (as 開始's): a 開始 meanwhile is `recent`
      await this.save({ runner, dispatch: { at: now, ok: true, status: null } });
      const dispatch = await dispatchRun(auth.token, now);
      await this.refused(auth, [dispatch.status ?? 0]);
      this.count('disp');
      if (!dispatch.ok) this.count('dispFail');
      await this.save({ dispatch, ...this.noted([{ wf: 'its-runner', st: dispatch.status ?? 0 }], auth.by, Date.now()) });
      out = `handoff_${dispatch.status}`;
      console.log(`its handoff dispatch=${dispatch.status} run=${r.runId} runs=${runs === 'unknown' ? 'unknown' : runs?.length ? `stale:${runs.length}` : 'none'}`);
    }
    this.lastWhy = '';
    await this.arm(now, true);
    return out;
  }

  /** The watchdog (README "Watchdog"): the cron's tick (index.ts scheduled: WATCH_QUIET_MS, and the alarm re-armed if
   *  it was lost) or the alarm's (`fast`: WATCH_FAST_MS). One at a time: a second waits for the first, then decides on
   *  the record as the first left it (no double dispatch). */
  async watch(fast = false): Promise<string> {
    const turn = this.watching.then(() => this.watchOnce(fast));
    this.watching = turn.catch(() => '');
    return turn;
  }

  private watching: Promise<unknown> = Promise.resolve();
  /** The last quiet `why` this instance logged (the line only on a change). */
  private lastWhy = '';

  /** While a runner should run and none is alive or on its way (rules.ts watchOf), dispatch one with
   *  GitHub (the App's token: gh), backing off (across incidents WATCH_COOLDOWN_MS apart) and at most WATCH_DAY_CAP a Tokyo day,
   *  unless GitHub shows the holder's run in progress or a run younger than ARRIVE_MS (on its way: rules.ts listedPlan;
   *  GitHub's word lasts no longer); a hung holder's run, or one past ARRIVE_MS that never brought a runner, that GitHub
   *  shows in progress is cancelled (force-cancelled the second time), and the next tick dispatches (the lease keeps it
   *  to one runner); decided again after GitHub's answer (a report, 開始 or 停止 may land meanwhile); recorded
   *  as `dispatch`, as 開始's is. The push once per incident, and once per run of recurring ones (watchAlert); a
   *  report, the lease or a stop closes the incident and drops its queued push. Writes only on a change. Answers the
   *  tick's outcome code (the log's, the tests'). */
  private async watchOnce(fast: boolean): Promise<string> {
    const quietMs = fast ? WATCH_FAST_MS : WATCH_QUIET_MS;
    let now = Date.now();
    let plan = watchOf(this.rec, this.mode, now, quietMs);
    const auth = (plan.dispatch || plan.cancel !== null) && hasGitHub(this.env) ? await this.gh() : null;
    const token = auth?.token;
    let runs: Awaited<ReturnType<typeof unfinishedRuns>> | undefined;
    if ((plan.dispatch || plan.cancel !== null) && token) {
      runs = await unfinishedRuns(token, now);
      const was = plan;
      now = Date.now();
      plan = watchOf(this.rec, this.mode, now, quietMs);
      if (!plan.dispatch && plan.cancel === null) console.log(`its watchdog rechecked why=${plan.why} dispatch=0${was.cancel !== null ? ' cancel=0' : ''}`);
    }
    if (plan.why === 'handoff') return this.handOff(runs, auth, now);
    const before = this.rec.watch;
    let w = plan.watch;
    const patch: Partial<ItsRecord> = {};
    if (before?.since != null && w?.since == null) {
      patch.pushq = this.rec.pushq.filter((j) => j.kind !== 'runner_silent');
      console.log(`its watchdog closed why=${plan.why} after=${Math.round((now - before.since) / 1000)}s dispatches=${before.n} alerted=${before.alerted ? 1 : 0}`);
    }
    if (!w || w.since === null) {
      if (w !== before) patch.watch = w;
      if (patch.pushq?.length === this.rec.pushq.length) delete patch.pushq;
      await this.save(patch);
      // (only a change of why: every 5-minute tick and alarm said `inactive`, ~288 lines a day that said nothing)
      if (plan.why !== this.lastWhy) console.debug(`its watchdog ${plan.why}${fast ? ' fast=1' : ''}${this.lastWhy ? ` was=${this.lastWhy}` : ''}`);
      this.lastWhy = plan.why;
      await this.arm(now, !fast);
      return plan.why;
    }
    this.lastWhy = '';
    const quietFor = now - heardAt(this.rec);
    if (before?.since == null) {
      this.count('inc');
      const r = this.rec.runner;
      console.warn(`its watchdog missing last_report=${r ? `${Math.round((now - r.lastSeen) / 1000)}s` : '-'} run=${r?.runId ?? '-'} lease=${this.rec.lease ? 'expired' : 'free'} n=${w.n} incidents_2h=${w.starts.length}${fast ? ' fast=1' : ''}`);
    }
    let out = plan.capped ? 'capped' : 'waiting';
    // (the dispatch right after a cancel is no new recovery: it cancels nothing more)
    const listed = runs && runs !== 'unknown' ? listedPlan(this.rec, runs, plan.cancel, plan.dispatch && !plan.afterCancel, now) : null;
    const target = listed?.cancel ?? null;
    if ((plan.dispatch || plan.cancel !== null) && !token) {
      out = 'no_token';
      if (!w.noToken) {
        w = { ...w, noToken: true };
        console.warn('its watchdog no_token: nothing dispatched (README "GitHub App")');
      }
    } else if (target !== null) {
      // hung: the lease's holder, silent past WATCH_HUNG_MS, its run still in progress on GitHub; stuck: a run in progress
      // past ARRIVE_MS that never brought a runner
      const force = w.cancelId === target;
      const dayN = dayCount(w, now) + 1;
      w = counted({ ...w, lastAt: now, day: localDateAt(now), dayN, n: w.n + 1, cancelId: target, cancelAt: now });
      await this.save({ watch: w });   // before GitHub is asked: a tick meanwhile waits out the backoff
      const status = await cancelRun(token!, target, force);
      await this.refused(auth, [status]);
      w = { ...w, failed: status === 202 || status === 409 ? 0 : w.failed + 1 };   // 409: it finished meanwhile
      out = `cancel_${status}`;
      console.warn(`its watchdog cancel run=${target} status=${status}${force ? ' force=1' : ''} holder=${this.rec.lease?.holder ?? '-'} silent=${Math.round(quietFor / 1000)}s n=${w.n} failed=${w.failed} today=${dayN} why=${listed!.why}`);
    } else if (plan.dispatch && listed?.wait) {
      out = 'github_run';
      const age = now - listed.wait.at;
      console.log(`its watchdog skip=github_run id=${listed.wait.id} status=${listed.wait.status}${Number.isFinite(age) ? ` age=${Math.round(age / 1000)}s` : ''}`);
    } else if (plan.dispatch && token) {
      // the dispatch after a cancel is that recovery's second half: no new count, no new wait
      const dayN = plan.afterCancel ? dayCount(w, now) : dayCount(w, now) + 1;
      w = counted({ ...w, lastAt: now, day: localDateAt(now), dayN, cancelAt: null });
      // recorded before GitHub is asked (as 開始's): a 開始 meanwhile is `recent`
      await this.save({ dispatch: { at: now, ok: true, status: null }, watch: w });
      patch.dispatch = await dispatchRun(token, now);
      await this.refused(auth, [patch.dispatch.status ?? 0]);
      Object.assign(patch, this.noted([{ wf: 'its-runner', st: patch.dispatch.status ?? 0 }], auth!.by, Date.now()));
      w = { ...w, n: plan.afterCancel ? w.n : w.n + 1, failed: patch.dispatch.ok ? 0 : w.failed + 1 };
      this.count('disp');
      if (!patch.dispatch.ok) this.count('dispFail');
      out = `dispatch_${patch.dispatch.status}`;
      console.log(`its watchdog dispatch=${patch.dispatch.status} n=${w.n} failed=${w.failed} today=${dayN} incident=${Math.round((now - w.since!) / 1000)}s runs=${runs === 'unknown' ? 'unknown' : listed?.stale ? `stale:${listed.stale}` : 'none'}${plan.afterCancel ? ' after_cancel=1' : ''}`);
    }
    const alert = watchAlert(w, now, plan.capped, quietFor, plan.crashLoop);
    if (alert) {
      this.count('alert');
      w = { ...w, alerted: true, loopAlerted: true };
      if (this.vapid) {
        const jobs = silentJobs(w.since!, this.rec.subs, now);
        patch.pushq = [...this.rec.pushq, ...jobs].slice(-PUSHQ_KEPT);
        console.log(`its push queued kind=runner_silent id=watch:${w.since} urgency=high ttl=${SILENT_TTL_MS / 1000}s subs=${jobs.length}`);
      } else console.warn('its push skip no_vapid kind=runner_silent');
      console.warn(`its watchdog alert=${alert} incident=${Math.round((now - w.since!) / 1000)}s dispatches=${w.n} failed=${w.failed} today=${dayCount(w, now)} incidents_2h=${w.starts.length} no_token=${w.noToken ? 1 : 0} restarts=${restartsToday(this.rec, now)}`);
    }
    if (w !== this.rec.watch) patch.watch = w;
    await this.save(patch);
    await this.arm(now, !fast);
    return out;
  }

  async claim(input: ClaimInput): Promise<ClaimReply> {
    const now = Date.now();
    const lease = claimLease(this.rec.lease, input.runId, input.host, now);
    if (!lease) {
      const held = this.rec.lease!;
      console.warn(`its claim run=${input.runId} host=${input.host} ok=0 holder=${held.holder} holder_host=${held.host} for=${Math.round((held.until - now) / 1000)}s`);
      return { ok: false, lease: held };
    }
    // a lease still on the record and someone else's: its holder never released it (no run_end): it died or was cancelled
    const takeover = this.rec.lease && this.rec.lease.holder !== input.runId ? this.rec.lease.holder : null;
    if (takeover) {
      const events = addOwnEvent(this.rec.events, { runId: input.runId, t: now, kind: 'prev_unclean', detail: takeover });
      await this.save({ lease, events });
      console.warn(`its claim run=${input.runId} host=${input.host} ok=1 took_over=${takeover} event=prev_unclean`);
    } else {
      await this.save({ lease });
      console.log(`its claim run=${input.runId} host=${input.host} ok=1`);
    }
    await this.arm(now);
    return { ok: true, lease, config: runnerConfig(this.rec, this.mode, input.runId, now) };
  }

  /** The solver's session for the runner (one put; the latest only). Logged without its contents. */
  async putSession(input: SessionInput): Promise<SessionReply> {
    const now = Date.now();
    await this.save({ session: { ...input, at: now } });
    console.log(`its session put run=${input.runId}`);
    return sessionReply(this.rec, this.mode, input.runId, now);
  }

  /** The solver's poll and the runner's take: the latest session, whether the runner wants one, whether to stop. */
  async session(runId: string | null): Promise<SessionReply> {
    return sessionReply(this.rec, this.mode, runId, Date.now());
  }

  /** A run's config read; without a runId, a run's preflight (deciding whether to start): stamped `preflight`. */
  async config(runId: string | null): Promise<RunnerConfig> {
    const now = Date.now();
    if (runId === null) await this.save({ preflight: now });
    const c = runnerConfig(this.rec, this.mode, runId, now);
    console.log(`its config run=${runId ?? '-'} stop=${c.stopReason ?? 0}`);
    return c;
  }

  /** A heartbeat: the holder's renews the lease (a `run_end` releases it) and becomes the runner shown; the holder whose
   *  lease expired with nobody claiming it renews it too (`renewed_late`); a free lease (released) is not granted by a
   *  report (claim first). Events and seen names are taken from any run (a stray run's hold is still a fact). */
  async report(r: RunnerReport): Promise<RunnerConfig> {
    const now = Date.now();
    this.count('rep');
    if (r.lastError && r.scanFailures) this.count('runErr');
    const patch: Partial<ItsRecord> = {};
    const ev = addEvents(this.rec, r.runId, r.events, now);
    if (ev) Object.assign(patch, { events: ev.events, acks: ev.acks });
    const restarts = ev ? addRestarts(this.rec, ev.added, now) : null;
    if (restarts) {
      patch.restarts = restarts;
      console.warn(`its restart run=${r.runId} today=${restarts.n}`);
    }
    const seen = addSeen(this.rec.seen, r.seen, now);
    if (seen) patch.seen = seen;
    const scans = freshScans(this.rec.scanned, r.runId, r.scansLog);
    if (scans.scanned) patch.scanned = scans.scanned;
    const minutes = addMinutes(this.rec.minutes, scans.fresh, now);
    if (minutes) patch.minutes = minutes;
    const held = this.rec.lease;
    const ended = r.events.some((e) => e.kind === 'run_end');
    const late = !ended && held?.holder === r.runId && held.until <= now;
    if (held?.holder === r.runId) {
      patch.runner = runnerOf(r, now, this.rec.runner);
      patch.lease = ended ? null : { ...held, until: now + LEASE_SEC * 1000 };
    } else if (!leaseTaken(held, r.runId, now)) {
      patch.runner = runnerOf(r, now, this.rec.runner);   // nobody holds it: still the runner to show (a retried last report)
    } else {
      console.warn(`its report no_lease run=${r.runId} holder=${held!.holder}`);
    }
    const queued = ev ? this.queuePushes(ev.added, ev.events.important, now) : null;
    if (queued) Object.assign(patch, { pushq: queued.pushq, pushlog: queued.pushlog });
    await this.save(patch);
    await this.arm(now);
    if (late) console.warn(`its lease renewed_late run=${r.runId} late=${Math.round((now - held!.until) / 1000)}s`);
    const c = runnerConfig(this.rec, this.mode, r.runId, now, true);
    console.log(`its report run=${r.runId} host=${r.host} phase=${r.phase} scans=${r.scans} fail=${r.scanFailures} solves=${r.solves.ok}/${r.solves.failed} unsynced=${r.unsynced} ev=${ev?.added.length ?? 0}/${r.events.length} seen=${r.seen.length}${seen ? '+' : ''} lease=${patch.lease === undefined ? 'kept' : patch.lease ? 'renewed' : 'released'} stop=${c.stopReason ?? 0}`);
    for (const e of ev?.added ?? []) {
      // (a `confirmed` event's detail is the booking's number: said only as there, as the bookings' line does)
      if (e.kind !== 'available' && e.kind !== 'filtered') console.log(`its event ${e.kind} run=${r.runId} seq=${e.seq} date=${e.date ?? '-'} hotel=${q(e.hotel)} detail=${e.kind === 'confirmed' ? (e.detail ? 'yes' : 'no') : q(e.detail)}`);
    }
    if (r.lastError && r.scanFailures) console.warn(`its runner error step=${r.lastError.step} status=${r.lastError.status} cls=${r.lastError.cls} streak=${r.scanFailures}`);
    return c;
  }

  /** The runner's booking entries: appended (a known id with the same content ignored), never changed, pruned
   *  BOOKINGS_KEEP_DAYS after the stay. Refused (`ok: false`, the HTTP status for index.ts): an id reused for other
   *  content (409 id_conflict, nothing kept), or entries past the record's bound (507 record_full, those that fit kept):
   *  either way the runner keeps them unsynced. */
  async bookings(list: BookingInput[], runId: string | null): Promise<BookingsReply> {
    const now = Date.now();
    const r = addBookings(this.rec.bookings, list, now);
    if (r.conflict) {
      const had = this.rec.bookings.find((b) => b.id === r.conflict) ?? list.find((b) => b.id === r.conflict)!;
      const got = list.findLast((b) => b.id === r.conflict)!;
      console.error(`its bookings refused id_conflict run=${runId ?? '-'} id=${r.conflict} had=${had.kind}/${had.date}/${q(had.hotel)} got=${got.kind}/${got.date}/${q(got.hotel)}`);
      return { ok: false, status: 409, error: 'id_conflict' };
    }
    if (r.bookings !== this.rec.bookings) await this.save({ bookings: r.bookings });
    console.log(`its bookings run=${runId ?? '-'} got=${list.length} new=${r.added.length} kept=${r.bookings.length}`);
    for (const b of r.added) console.log(`its booking ${b.kind} id=${b.id} date=${b.date} hotel=${q(b.hotel)}${b.number ? ' number=yes' : ''}`);
    if (r.refused) {
      console.error(`its bookings refused record_full run=${runId ?? '-'} n=${r.refused} kept=${r.bookings.length}`);   // back it up and look
      return { ok: false, status: 507, error: 'record_full' };
    }
    return { ok: true, config: runnerConfig(this.rec, this.mode, runId, now) };
  }

  // ---- Web Push (README "Push"; the rules are push.ts) ----

  /** The push services' hosts and the fetch that calls them: tests inject a fake push service here (never an env flag). */
  pushDeps: { hosts: readonly string[]; fetch: (req: Request) => Promise<Response> } = { hosts: PUSH_HOSTS, fetch: (req) => fetch(req) };

  private get vapid() {
    return vapidOf(this.env.VAPID_PUBLIC, this.env.VAPID_PRIVATE);
  }

  private pushStatus(now: number): ItsPushStatus {
    return pushStatusOf(this.rec.subs, this.rec.pushlog, this.vapid, now);
  }

  /** POST /its/push/subscribe: stored (or refreshed) for `by`; its endpoint moved from whoever had it. */
  async subscribe(input: PushSubscribeInput, by: Person, rid: string): Promise<PushAnswer> {
    const now = Date.now();
    if (!this.vapid) return { ok: false, status: 503, error: 'push_off' };
    if (!endpointOk(input.endpoint, this.pushDeps.hosts)) return { ok: false, status: 400, error: 'bad_push_endpoint' };
    if (!(await keysOk(input.keys.p256dh, input.keys.auth))) return { ok: false, status: 400, error: 'bad_push_keys' };
    const ep = await epOf(input.endpoint);
    const sub: PushSub = { ep, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, who: by, lang: input.lang, at: now, lastOk: null, fails: 0 };
    const r = addSub(this.rec.subs, sub, now);
    await this.save({ subs: r.subs });
    const s = this.pushStatus(now);
    console.log(`its push subscribe by=${by} ep=${ep.slice(0, 6)} lang=${input.lang} subs=A${s.A}/B${s.B}/G${s.G} moved=${r.moved ? 1 : 0} replaced=${r.replaced} rid=${rid}`);
    return { ok: true, push: s };
  }

  /** POST /its/push/unsubscribe: forgotten if it is `by`'s (another person's stays: ok either way, nothing told). */
  async unsubscribe(input: PushEndpointInput, by: Person, rid: string): Promise<PushAnswer> {
    const now = Date.now();
    const ep = await epOf(input.endpoint);
    const subs = this.rec.subs.filter((s) => !(s.ep === ep && s.who === by));
    const removed = this.rec.subs.length - subs.length;
    if (removed) await this.save({ subs, pushq: this.rec.pushq.filter((j) => j.ep !== ep) });
    console.log(`its push unsubscribe by=${by} ep=${ep.slice(0, 6)} removed=${removed} rid=${rid}`);
    return { ok: true, push: this.pushStatus(now) };
  }

  /** POST /its/push/test: one notification to the caller's own subscription, sent now (the outcome in the answer's
   *  lastOutcome); PUSH_TEST_EVERY_SEC apart (no daily cap). */
  async testPush(input: PushEndpointInput, by: Person, rid: string): Promise<PushAnswer> {
    const now = Date.now();
    const vapid = this.vapid;
    if (!vapid) return { ok: false, status: 503, error: 'push_off' };
    const ep = await epOf(input.endpoint);
    const sub = liveSubs(this.rec.subs, now).find((s) => s.ep === ep && s.who === by);
    if (!sub) return { ok: false, status: 404, error: 'not_subscribed' };
    if (now - (sub.lastTest ?? 0) < PUSH_TEST_EVERY_SEC * 1000) {
      console.warn(`its push test refused rate_limited by=${by} ep=${ep.slice(0, 6)} rid=${rid}`);
      return { ok: false, status: 429, error: 'rate_limited' };
    }
    await this.save({ subs: this.rec.subs.map((s) => (s.ep === ep ? { ...s, lastTest: now } : s)) });
    const job: PushJob = { key: `test|${ep}`, ep, kind: 'test', id: 'test', urgency: 'high', until: now + 60_000, tries: 0, next: now };
    const sent = await this.deliver(job, sub, vapid, now);
    await this.save(this.recordSent([sent], now));
    return { ok: true, push: this.pushStatus(now) };
  }

  /** A report's new events as outbox entries, one per live subscription (push.ts noticesFor), or null (nothing to
   *  send). Never throws: a push never fails a report. */
  private queuePushes(added: ItsEvent[], important: ItsEvent[], now: number): { pushq: PushJob[]; pushlog: PushLog; n: number } | null {
    try {
      const r = noticesFor(added, { settings: this.rec.settings, bookings: this.rec.bookings, events: important, done: this.rec.pushlog.done }, now);
      for (const s of r.skipped) console.log(`its push skip ${s.why} kind=${s.kind} id=${s.id}${s.left !== undefined ? ` left=${s.left}s` : ''}`);
      if (!r.notices.length) return null;
      if (!this.vapid) {
        console.warn(`its push skip no_vapid notices=${r.notices.length}`);
        return null;
      }
      const jobs = jobsFor(r.notices, this.rec.subs, now);
      for (const n of r.notices) console.log(`its push queued kind=${n.kind} id=${n.id} urgency=${n.urgency} ttl=${Math.round((n.until - now) / 1000)}s subs=${jobs.filter((j) => j.id === n.id).length}`);
      return { pushq: [...this.rec.pushq, ...jobs].slice(-PUSHQ_KEPT), pushlog: { ...this.rec.pushlog, done: r.done }, n: jobs.length };
    } catch (e) {
      console.error(`its push queue failed err=${errName(e)}`);
      return null;
    }
  }

  /** The alarm's time as last set by this instance (null: unknown, or it fired). */
  private armed: number | null = null;

  /** The one alarm, at the earliest of its duties: the outbox's next send, the watchdog's next look (rules.ts watchAt:
   *  WATCH_FAST_MS after the last report or claim; only with a GitHub identity (hasGitHub), else the cron alone). `check` (the
   *  cron's): asks storage for the alarm first, so a lost one is set again. A failure is logged, never thrown (the next
   *  report or tick sets it again). */
  private async arm(now: number, check = false): Promise<void> {
    try {
      const watchdog = hasGitHub(this.env) ? watchAt(this.rec, this.mode, now) : null;
      const times = [...this.rec.pushq.map((j) => j.next), ...(watchdog === null ? [] : [watchdog])];
      if (!times.length) return;
      const at = Math.max(now, Math.min(...times));
      // (a new instance, the object let go between reports: the stored one read first, a read, so a report writes none
      // while it stands)
      if (check || !this.alarmKnown) [this.armed, this.alarmKnown] = [await this.ctx.storage.getAlarm(), true];
      // (one set already due sooner stays: firing early it looks, finds nothing due and sets the next; a report every
      // 30 s moving the watchdog's look on by 30 s wrote a row each)
      if (this.armed !== null && this.armed > now && this.armed <= at) return;
      await this.ctx.storage.setAlarm(at);
      this.armed = at;
    } catch (e) {
      console.error(`its alarm failed err=${errName(e)}`);
    }
  }

  /** The alarm: the outbox (every entry due sent), then the watchdog's fast look (with a GitHub identity), then set
   *  again for the earliest next duty. Neither duty's throw stops the other (logged; never thrown: no runtime retry). */
  async alarm(): Promise<void> {
    this.armed = null;
    try {
      await this.sendDue();
    } catch (e) {
      console.error(`its push alarm failed err=${errName(e)}`);
    }
    if (hasGitHub(this.env)) {
      try {
        await this.watch(true);
      } catch (e) {
        console.error(`its watchdog failed fast=1 err=${errName(e)}`);
      }
    }
    await this.arm(Date.now());
  }

  /** The outbox: every entry due is sent (concurrently), a success or a final answer removed, a retry kept with its
   *  backoff until its TTL. */
  private async sendDue(): Promise<void> {
    const now = Date.now();
    const vapid = this.vapid;
    const due = this.rec.pushq.filter((j) => j.next <= now);
    if (!due.length && this.rec.pushq.every((j) => j.until > now)) return;
    const sent = await Promise.all(due.map((j) => {
      const sub = this.rec.subs.find((s) => s.ep === j.ep);
      return sub && vapid ? this.deliver(j, sub, vapid, now) : Promise.resolve(null);
    }));
    // the record as it is now: a report may have queued more while these were sent
    const done = new Map(due.map((j, i) => [j.key, sent[i]]));
    const pushq: PushJob[] = [];
    for (const j of this.rec.pushq) {
      if (!done.has(j.key)) {
        if (j.until > now) pushq.push(j);
        else console.warn(`its push expired kind=${j.kind} id=${j.id} ep=${j.ep.slice(0, 6)} tries=${j.tries}`);
        continue;
      }
      const s = done.get(j.key);
      if (!s) { console.warn(`its push dropped why=${vapid ? 'no_sub' : 'no_vapid'} kind=${j.kind} id=${j.id} ep=${j.ep.slice(0, 6)}`); continue; }
      if (s.code !== 'retry') continue;
      const next = retryAt(j, now, s.retryAfter);
      if (next) pushq.push({ ...j, tries: j.tries + 1, next });
      else { s.code = 'expired'; console.warn(`its push gave_up kind=${j.kind} id=${j.id} ep=${j.ep.slice(0, 6)} tries=${j.tries + 1}`); }
    }
    for (const s of sent) if (s && s.code !== 'retry') this.count(s.code === 'ok' ? 'push' : 'pushFail');
    const rs = this.recordSent(sent.filter((s) => s !== null), now);
    const live = new Set(rs.subs.map((s) => s.ep));
    await this.save({ ...rs, pushq: pushq.filter((j) => live.has(j.ep)) });
  }

  /** One push, sent: its outcome (push.ts outcomeOf) and the log line; never throws. */
  private async deliver(j: PushJob, sub: PushSub, vapid: NonNullable<ItsBot['vapid']>, now: number): Promise<Sent> {
    const t0 = Date.now();
    const line = (code: string, status: number, extra = '') =>
      `its push kind=${j.kind} id=${j.id} ep=${j.ep.slice(0, 6)} who=${sub.who} status=${status} ms=${Date.now() - t0} outcome=${code}${extra}`;
    if (j.until <= now) {
      console.warn(line('expired', 0));
      return { j, sub, code: 'expired', status: 0, retryAfter: null };
    }
    if (!endpointOk(sub.endpoint, this.pushDeps.hosts)) {
      console.error(line('gone', 0, ' why=endpoint_not_allowed'));
      return { j, sub, code: 'gone', status: 0, retryAfter: null };
    }
    let req: Request;
    try {
      const tag = j.date && j.hotel ? await topicOf(j.date, j.hotel) : `its-${j.kind}`;
      const payload = JSON.stringify(payloadOf(j, sub.lang, tag));
      req = await pushRequest(sub, payload, vapid, now, { ttl: (j.until - now) / 1000, urgency: j.urgency, ...(j.date && j.hotel && { topic: tag }) });
    } catch (e) {
      console.error(line('bug', 0, ` why=${e instanceof Error ? e.message.split(' ')[0] : 'build'}`));
      return { j, sub, code: 'bug', status: 0, retryAfter: null };
    }
    let res: Response;
    try {
      res = await this.pushDeps.fetch(new Request(req, { signal: AbortSignal.timeout(PUSH_TIMEOUT_MS) }));
    } catch (e) {
      console.warn(line('retry', 0, ` why=${e instanceof Error ? e.name : 'network'}`));
      return { j, sub, code: 'retry', status: 0, retryAfter: null };
    }
    const code = outcomeOf(res.status);
    const reason = code === 'ok' ? undefined : reasonOf((await res.text().catch(() => '')).slice(0, 1000));
    const ra = Number(res.headers.get('Retry-After'));
    const msg = line(code, res.status, reason ? ` reason=${reason}` : '');
    if (code === 'ok' || code === 'gone') console.log(msg);
    else if (code === 'retry') console.warn(msg);
    else console.error(code === 'config' ? `${msg} why=vapid_refused` : msg);   // config: README "Push"
    return { j, sub, code, status: res.status, ...(reason && { reason }), retryAfter: res.headers.has('Retry-After') && Number.isFinite(ra) ? ra : null };
  }

  /** What sends did to the record: a gone subscription deleted (and its entries), an ok one's lastOk, the others'
   *  fails; the last outcome; the stale subscriptions dropped. */
  private recordSent(sent: Sent[], now: number): Pick<ItsRecord, 'subs' | 'pushlog'> & { pushq?: PushJob[] } {
    const gone = new Set(sent.filter((s) => s.code === 'gone').map((s) => s.j.ep));
    const by = new Map(sent.map((s) => [s.j.ep, s]));
    const subs = liveSubs(this.rec.subs, now).filter((s) => !gone.has(s.ep)).map((s) => {
      const r = by.get(s.ep);
      if (!r) return s;
      return r.code === 'ok' ? { ...s, lastOk: now, fails: 0 } : { ...s, fails: s.fails + 1 };
    });
    const last = sent.at(-1);
    const pushlog = {
      ...this.rec.pushlog,
      ...(sent.some((s) => s.code === 'ok') && { lastSentAt: now }),
      ...(last && { lastOutcome: { at: now, kind: last.j.kind, code: last.code, status: last.status, ...(last.reason && { reason: last.reason }) } }),
    };
    return { subs, pushlog, ...(gone.size && { pushq: this.rec.pushq.filter((j) => !gone.has(j.ep)) }) };
  }
}

const PUSH_TIMEOUT_MS = 10_000;
/** The App's installation token's storage key (ghApp.ts TokenStore): outside the record (never loaded, never shown). */
const GH_TOKEN_KEY = 'ghtoken';

/** A push sent (or not: expired, unbuildable) and how it went. */
interface Sent { j: PushJob; sub: PushSub; code: PushOutcome; status: number; reason?: string; retryAfter: number | null }

/** A push route's outcome: the push status, or a refusal for index.ts to answer. */
export type PushAnswer = PushReply | { ok: false; status: 400 | 404 | 429 | 503; error: string };

/** POST /runner/bookings's outcome: the RunnerConfig, or a refusal for index.ts to answer. */
export type BookingsReply = { ok: true; config: RunnerConfig } | { ok: false; status: 409 | 507; error: 'id_conflict' | 'record_full' };
