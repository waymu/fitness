// The verdict (src/rules.ts verdictOf): each reason on its own, the order (the verdict is the first's), and which ones
// only count while a runner should be running.
import { describe, expect, it } from 'vitest';
import example from '../../contract-example.json';
import {
  DEFAULT_SETTINGS, LATE_AFTER_SEC, SESSION_FRESH_SEC, SETTINGS_STALE_SEC, STALL_AFTER_SEC, START_GRACE_SEC,
  type BookingEntry, type ItsEvent, type ItsSettings, type RunnerReport,
} from '../../../app/src/lib/its/contract.ts';
import { CONFIRM_GRACE_MS, runnerOf, sessionReply, verdictOf, type ItsRecord, type Mode, type RunnerRecord } from '../src/rules.ts';
import { MIN, NOW } from './fakeBot.ts';

const HOUR = 60 * MIN;
const settings: ItsSettings = { ...(example.config.settings as ItsSettings) };
const { v: _v, events: _e, seen: _s, ...reported } = example.report;
const runner = (x: Partial<RunnerRecord> = {}): RunnerRecord => ({ ...(structuredClone(reported) as unknown as RunnerRecord), lastSeen: NOW - 10_000, lastOkAt: NOW - 20_000, okSeenAt: NOW - 10_000, solveOkSeenAt: NOW - 3 * 3600_000, ...x });
const event = (kind: ItsEvent['kind'], t: number, x: Partial<ItsEvent> = {}): ItsEvent => ({ runId: '19283746', seq: 1, t, kind, ...x });
const entry = (kind: BookingEntry['kind'], at: number, x: Partial<BookingEntry> = {}): BookingEntry =>
  ({ id: `r:${at}`, kind, date: '2026-11-22', hotel: 'NAGU 勝浦', at, runId: 'r', ...x });

/** A healthy record: running, reported 10 s ago; with changes. */
function rec(x: Partial<ItsRecord> = {}): ItsRecord {
  return { settings, bookings: [], runner: runner(), lease: null, dispatch: null, control: null, events: { routine: [], important: [] }, seen: {}, acks: [], preflight: null, scanned: [], minutes: [], subs: [], pushq: [], pushlog: { lastSentAt: null, lastOutcome: null, done: [] }, watch: null, restarts: null, gh: {}, session: null, ...x };
}
const verdict = (r: ItsRecord, mode: Mode = 'on', now = NOW) => verdictOf(r, mode, now);

describe('verdictOf', () => {
  it('healthy: running and reporting', () => {
    expect(verdict(rec())).toEqual({ verdict: 'healthy', reasons: [] });
  });

  it('mode_off → off, paused → stopped, no_dates → idle; then a silent runner doesn’t count', () => {
    const silent = runner({ lastSeen: NOW - 2 * LATE_AFTER_SEC * 1000 });
    expect(verdict(rec({ runner: silent }), 'off')).toEqual({ verdict: 'off', reasons: ['mode_off'] });
    expect(verdict(rec({ runner: silent, settings: { ...settings, paused: true } }))).toEqual({ verdict: 'stopped', reasons: ['paused'] });
    expect(verdict(rec({ runner: silent, settings: { ...settings, dates: [] } }))).toEqual({ verdict: 'idle', reasons: ['no_dates'] });
    // dates all past count as none
    expect(verdict(rec({ settings: { ...settings, dates: ['2026-11-01'] } })).reasons).toEqual(['no_dates']);
    // a fresh record: stopped, nothing else
    expect(verdict(rec({ settings: DEFAULT_SETTINGS, runner: null }))).toEqual({ verdict: 'stopped', reasons: ['paused', 'no_dates'] });
  });

  it('starting: dispatched, no report since, within START_GRACE_SEC; then never_ran / runner_silent', () => {
    const d = { at: NOW - MIN, ok: true, status: 204 };
    expect(verdict(rec({ runner: null, dispatch: d }))).toEqual({ verdict: 'starting', reasons: ['starting'] });
    expect(verdict(rec({ runner: null, dispatch: d }), 'on', NOW + START_GRACE_SEC * 1000)).toEqual({ verdict: 'late', reasons: ['never_ran'] });
    expect(verdict(rec({ runner: null }))).toEqual({ verdict: 'late', reasons: ['never_ran'] });
    // a report after the dispatch: started
    expect(verdict(rec({ dispatch: { ...d, at: NOW - 20_000 } })).reasons).toEqual([]);
    const old = runner({ lastSeen: NOW - 3 * HOUR });
    expect(verdict(rec({ runner: old }))).toEqual({ verdict: 'late', reasons: ['runner_silent'] });
    expect(verdict(rec({ runner: runner({ lastSeen: NOW - LATE_AFTER_SEC * 1000 + 1 }) })).reasons).toEqual([]);
  });

  it('runner_silent: past LATE_AFTER_SEC, late whatever is on its way; the silence counts from a wake (開始, a save), not idle days', () => {
    const d = { at: NOW - MIN, ok: true, status: 204 };
    const old = runner({ lastSeen: NOW - 3 * HOUR });
    const stale = { ...settings, updatedAt: NOW - 4 * HOUR };
    // a dispatch during a long silence (the watchdog's, a handoff's): no runner yet, so late, not starting
    expect(verdict(rec({ runner: old, dispatch: d, settings: stale }))).toEqual({ verdict: 'late', reasons: ['runner_silent'] });
    // set going a minute ago after idle days (開始, or a save adding a date): starting, then late LATE_AFTER_SEC after it
    const start = { action: 'start' as const, by: 'A' as const, at: NOW - MIN };
    expect(verdict(rec({ runner: old, dispatch: d, settings: stale, control: start }))).toEqual({ verdict: 'starting', reasons: ['starting'] });
    expect(verdict(rec({ runner: old, dispatch: d, settings: { ...settings, updatedAt: NOW - MIN } })).verdict).toBe('starting');
    expect(verdict(rec({ runner: old, dispatch: d, settings: stale, control: start }), 'on', NOW + LATE_AFTER_SEC * 1000)).toEqual({ verdict: 'late', reasons: ['runner_silent'] });
    // a 停止's time is no wake
    expect(verdict(rec({ runner: old, settings: stale, control: { ...start, action: 'stop' } })).reasons).toEqual(['runner_silent']);
  });

  it('dispatch_failed: the dispatch was refused and no report has come since', () => {
    const d = { at: NOW - MIN, ok: false, status: 403 };
    expect(verdict(rec({ runner: null, dispatch: d }))).toEqual({ verdict: 'degraded', reasons: ['dispatch_failed', 'starting'] });
    expect(verdict(rec({ dispatch: { ...d, at: NOW - HOUR } })).reasons).toEqual([]);   // reported since
    expect(verdict(rec({ runner: null, dispatch: d, settings: { ...settings, paused: true } })).reasons).toEqual(['paused']);
  });

  it('banned → failing, until the Worker receives a report whose lastOkAt moved after the ban', () => {
    const ban = event('ban', NOW - HOUR);
    const r = (okSeenAt: number | null, lastOkAt: number | null = okSeenAt) => rec({ runner: runner({ lastOkAt, okSeenAt }), events: { routine: [], important: [ban] } });
    expect(verdict(r(NOW - 2 * HOUR))).toEqual({ verdict: 'failing', reasons: ['banned'] });
    expect(verdict(r(null)).reasons).toEqual(['banned']);   // a new run, no good scan yet
    expect(verdict(r(NOW - MIN)).reasons).toEqual([]);
    // the runner's clock an hour fast: its lastOkAt reads after the ban, but the Worker saw it move before
    expect(verdict(r(NOW - 2 * HOUR, NOW)).reasons).toEqual(['banned']);
  });

  it('scan_failing → degraded at 3 failed reads in a row (a blip), failing once no read has succeeded for STALL_AFTER_SEC', () => {
    expect(verdict(rec({ runner: runner({ scanFailures: 2 }) })).reasons).toEqual([]);
    expect(verdict(rec({ runner: runner({ scanFailures: 3 }) }))).toEqual({ verdict: 'degraded', reasons: ['scan_failing'] });
    const since = (ms: number) => rec({ runner: runner({ scanFailures: 40, scanProgressAt: NOW - ms }) });
    expect(verdict(since(STALL_AFTER_SEC * 1000 - 1))).toEqual({ verdict: 'degraded', reasons: ['scan_failing'] });
    expect(verdict(since(STALL_AFTER_SEC * 1000))).toEqual({ verdict: 'failing', reasons: ['scan_failing'] });
    // a record from before the stamps: degraded, never failing for want of one
    expect(verdict(rec({ runner: runner({ scanFailures: 40 }) })).verdict).toBe('degraded');
  });

  it('solve_failing → degraded: 3 solve_failed events since the last solve', () => {
    const fails = (n: number, since: number) => Array.from({ length: n }, (_, i) => event('solve_failed', since + i * 1000, { seq: i + 1 }));
    const r = (n: number, seenAt: number | null, lastOkAt = seenAt) => rec({
      runner: runner({ solves: { ok: lastOkAt ? 1 : 0, failed: n, lastOkAt, lastSecs: 19, lastSpot: 'centre' }, solveOkSeenAt: seenAt }),
      events: { routine: fails(n, NOW - 10 * MIN), important: [] },
    });
    expect(verdict(r(3, null))).toEqual({ verdict: 'degraded', reasons: ['solve_failing'] });
    expect(verdict(r(2, null)).reasons).toEqual([]);
    expect(verdict(r(3, NOW - MIN)).reasons).toEqual([]);   // solved after them (the Worker saw it)
    // the runner's clock fast: its lastOkAt reads after them, the Worker's receive time doesn't
    expect(verdict(r(3, NOW - HOUR, NOW)).reasons).toEqual(['solve_failing']);
  });

  it('solve_failing → failing once no solve has succeeded for STALL_AFTER_SEC (the 12-18 outage: 6 days degraded, no alert)', () => {
    const fails = (n: number) => Array.from({ length: n }, (_, i) => event('solve_failed', NOW - 10 * MIN + i * 1000, { seq: i + 1 }));
    const r = (n: number, solveProgressAt: number, ok = 0) => rec({
      runner: runner({ solves: { ok, failed: n, lastOkAt: null, lastSecs: null, lastSpot: null }, solveOkSeenAt: null, lastOkAt: null, solveProgressAt }),
      events: { routine: fails(n), important: [] },
    });
    expect(verdict(r(3, NOW - 59 * MIN))).toEqual({ verdict: 'degraded', reasons: ['solve_failing'] });
    expect(verdict(r(3, NOW - STALL_AFTER_SEC * 1000))).toEqual({ verdict: 'failing', reasons: ['solve_failing'] });
    // a run handed off in the middle of it: no solve of its own yet, not 3 failures yet, the stall carried: still failing
    expect(verdict(r(1, NOW - 3 * HOUR))).toEqual({ verdict: 'failing', reasons: ['solve_failing'] });
    expect(verdict(r(0, NOW - 3 * HOUR))).toEqual({ verdict: 'failing', reasons: ['solve_failing'] });
    // …but a run that has solved isn't stalled by an old stamp alone, and a fresh one (no stall) needs its 3 failures
    expect(verdict(r(1, NOW - 3 * HOUR, 1)).reasons).toEqual([]);
    expect(verdict(r(1, NOW - MIN)).reasons).toEqual([]);
    // stopped: none of it
    expect(verdict({ ...r(3, NOW - 3 * HOUR), settings: { ...settings, paused: true } }).reasons).toEqual(['paused']);
  });

  it('a stall makes both failing, whichever is listed first (the verdict is the first reason’s)', () => {
    const fails = Array.from({ length: 3 }, (_, i) => event('solve_failed', NOW - 5 * MIN + i, { seq: i + 1 }));
    const both = (x: Partial<RunnerRecord>) => rec({
      runner: runner({ scanFailures: 4, solves: { ok: 2, failed: 3, lastOkAt: NOW - 2 * HOUR, lastSecs: 20, lastSpot: 'centre' }, solveOkSeenAt: NOW - 2 * HOUR, ...x }),
      events: { routine: fails, important: [] },
    });
    // the solve stalled (2 h), the reads failing only lately: scan_failing comes first and is failing too
    expect(verdict(both({ solveProgressAt: NOW - 2 * HOUR, scanProgressAt: NOW - 5 * MIN }))).toEqual({ verdict: 'failing', reasons: ['scan_failing', 'solve_failing'] });
    expect(verdict(both({ solveProgressAt: NOW - 30 * MIN, scanProgressAt: NOW - 5 * MIN }))).toEqual({ verdict: 'degraded', reasons: ['scan_failing', 'solve_failing'] });
  });

  it('unsynced → degraded while the runner holds entries the Worker hasn’t got', () => {
    expect(verdict(rec({ runner: runner({ unsynced: 1 }) }))).toEqual({ verdict: 'degraded', reasons: ['unsynced'] });
  });

  it('human_needed → degraded: a human_needed event or a failed leg within 24 h, unless a later 予約確定 settles that stay', () => {
    const need = event('human_needed', NOW - HOUR, { date: '2026-11-22', hotel: 'NAGU 勝浦', detail: 'near_date' });
    expect(verdict(rec({ events: { routine: [], important: [need] } }))).toEqual({ verdict: 'degraded', reasons: ['human_needed'] });
    expect(verdict(rec({ runner: runner({ lastSeen: NOW + 24 * HOUR }), events: { routine: [], important: [need] } }), 'on', NOW + 24 * HOUR).reasons).toEqual([]);
    expect(verdict(rec({ bookings: [entry('failed', NOW - HOUR)] })).reasons).toEqual(['human_needed']);
    // settled: a confirmed for the same stay (the name compared as the runner does), after it
    const settled = [entry('failed', NOW - HOUR), entry('confirmed', NOW - MIN, { hotel: 'ＮＡＧＵ　勝浦', number: '1' })];
    expect(verdict(rec({ bookings: settled, events: { routine: [], important: [need] } })).reasons).toEqual([]);
    // another stay's confirmation doesn't
    expect(verdict(rec({ bookings: [entry('failed', NOW - HOUR), entry('confirmed', NOW - MIN, { date: '2026-11-21' })] })).reasons).toEqual(['human_needed']);
    // an earlier one doesn't either
    expect(verdict(rec({ bookings: [entry('confirmed', NOW - 2 * HOUR), entry('failed', NOW - HOUR)] })).reasons).toEqual(['human_needed']);
    // a hold the runner finishes itself (auto-confirm on, the stay ≥ 11 days away) is not
    const auto = { ...settings, autoConfirm: true, dates: ['2026-11-24'] };
    expect(verdict(rec({ settings: auto, bookings: [entry('hold', NOW - MIN, { date: '2026-11-24' })] })).reasons).toEqual([]);
  });

  it('human_needed: a hold within its 30 min that a person must finish (auto-confirm off, or a near stay)', () => {
    const hold = (at: number, x: Partial<BookingEntry> = {}) => entry('hold', at, x);
    expect(verdict(rec({ bookings: [hold(NOW - MIN)] })).reasons).toEqual(['human_needed']);   // auto-confirm off
    expect(verdict(rec({ bookings: [hold(NOW - 30 * MIN)] })).reasons).toEqual([]);           // lapsed
    const auto = { ...settings, autoConfirm: true, dates: ['2026-11-22', '2026-11-24'] };
    expect(verdict(rec({ settings: auto, bookings: [hold(NOW - MIN)] })).reasons).toEqual(['human_needed']);   // 9 days: near
    expect(verdict(rec({ settings: auto, bookings: [hold(NOW - MIN, { date: '2026-11-24' })] })).reasons).toEqual([]);
    // a later step for that stay settles it
    expect(verdict(rec({ bookings: [hold(NOW - 2 * MIN), entry('confirming', NOW - MIN)] })).reasons).toEqual([]);
  });

  it('human_needed: a confirming without its confirmed or failed past the grace (24 h window)', () => {
    const c = entry('confirming', NOW - CONFIRM_GRACE_MS - MIN);
    expect(verdict(rec({ bookings: [c] })).reasons).toEqual(['human_needed']);
    expect(verdict(rec({ bookings: [entry('confirming', NOW - MIN)] })).reasons).toEqual([]);   // in flight
    expect(verdict(rec({ bookings: [c, entry('confirmed', NOW - MIN, { number: '1' })] })).reasons).toEqual([]);
    expect(verdict(rec({ bookings: [entry('confirming', NOW - 25 * HOUR)] })).reasons).toEqual([]);
    // settled by a failed: that one's own rule then (till a 予約確定)
    expect(verdict(rec({ bookings: [c, entry('failed', NOW - MIN)] })).reasons).toEqual(['human_needed']);
  });

  it('mail_failing → degraded: the last IMAP check failed while auto-confirm is on (a running runner only)', () => {
    const auto = { ...settings, autoConfirm: true };
    expect(verdict(rec({ settings: auto, runner: runner({ mailOk: false }) }))).toEqual({ verdict: 'degraded', reasons: ['mail_failing'] });
    expect(verdict(rec({ runner: runner({ mailOk: false }) })).reasons).toEqual([]);   // auto-confirm off: holds wait for a person anyway
    for (const mailOk of [true, null, undefined]) expect(verdict(rec({ settings: auto, runner: runner({ mailOk }) })).reasons, String(mailOk)).toEqual([]);
    expect(verdict(rec({ settings: { ...auto, paused: true }, runner: runner({ mailOk: false }) })).reasons).toEqual(['paused']);
  });

  it('settings_stale → degraded: the run holding the lease still applies older settings SETTINGS_STALE_SEC after a save', () => {
    const saved = { ...settings, updatedAt: NOW - 3 * MIN };
    const lease = { holder: '19283746', host: 'actions' as const, until: NOW + 4 * MIN };
    const r = (settingsAt: number | null, x: Partial<ItsRecord> = {}) => rec({ settings: saved, lease, runner: runner({ settingsAt }), ...x });
    expect(verdict(r(NOW - 3 * HOUR))).toEqual({ verdict: 'degraded', reasons: ['settings_stale'] });
    expect(verdict(r(null)).reasons).toEqual(['settings_stale']);   // never got any
    expect(verdict(r(NOW - 3 * MIN)).reasons).toEqual([]);          // applied
    // within four reports (two minutes) of the save: two cycles flickered
    expect(SETTINGS_STALE_SEC).toBe(120);
    expect(verdict(r(NOW - 3 * HOUR, { settings: { ...saved, updatedAt: NOW - 90_000 } })).reasons).toEqual([]);
    expect(verdict(r(NOW - 3 * HOUR, { settings: { ...saved, updatedAt: NOW - SETTINGS_STALE_SEC * 1000 } })).reasons).toEqual([]);
    // the run has ended (lease released) or someone else's holds it: nothing to apply them
    expect(verdict(r(NOW - 3 * HOUR, { lease: null })).reasons).toEqual([]);
    expect(verdict(r(NOW - 3 * HOUR, { lease: { ...lease, holder: 'other' } })).reasons).toEqual([]);
    expect(verdict(r(NOW - 3 * HOUR, { lease: { ...lease, until: NOW - 1 } })).reasons).toEqual([]);
  });

  it('lists every reason in REASONS order, the verdict the first’s', () => {
    const r = rec({
      runner: runner({ scanFailures: 5, unsynced: 2 }),
      events: { routine: [], important: [event('ban', NOW - HOUR), event('human_needed', NOW - HOUR)] },
      bookings: [],
    });
    r.runner!.okSeenAt = NOW - 2 * HOUR;
    expect(verdict(r)).toEqual({ verdict: 'failing', reasons: ['banned', 'scan_failing', 'unsynced', 'human_needed'] });
    expect(verdict(r, 'off').reasons).toEqual(['mode_off', 'banned', 'unsynced', 'human_needed']);
  });
});

describe('runnerOf: the stall’s stamps (scanProgressAt / solveProgressAt)', () => {
  const { v: _v2, events: _e2, seen: _s2, ...base } = example.report;
  const rep = (x: Partial<RunnerReport> = {}): RunnerReport => ({ ...(structuredClone(example.report) as unknown as RunnerReport), lastOkAt: null, solves: { ok: 0, failed: 0, lastOkAt: null, lastSecs: null, lastSpot: null }, ...x });
  const kept = (x: Partial<RunnerRecord> = {}): RunnerRecord => ({ ...(structuredClone(base) as unknown as RunnerRecord), lastOkAt: null, solves: { ok: 0, failed: 0, lastOkAt: null, lastSecs: null, lastSpot: null }, lastSeen: NOW - 30_000, okSeenAt: null, solveOkSeenAt: null, unsyncedSince: null, scanProgressAt: NOW - 3 * HOUR, solveProgressAt: NOW - 3 * HOUR, ...x });

  it('start at the first report, and after a silence', () => {
    expect(runnerOf(rep(), NOW, null)).toMatchObject({ scanProgressAt: NOW, solveProgressAt: NOW });
    expect(runnerOf(rep(), NOW, kept({ lastSeen: NOW - LATE_AFTER_SEC * 1000 - 1 }))).toMatchObject({ scanProgressAt: NOW, solveProgressAt: NOW });
  });

  it('carry on while reports keep coming, from run to run, until a good scan or solve moves them', () => {
    const prev = kept();
    expect(runnerOf(rep(), NOW, prev)).toMatchObject({ scanProgressAt: NOW - 3 * HOUR, solveProgressAt: NOW - 3 * HOUR });
    // the next run (a handoff) inherits them
    expect(runnerOf(rep({ runId: 'next-1' }), NOW, prev)).toMatchObject({ scanProgressAt: NOW - 3 * HOUR, solveProgressAt: NOW - 3 * HOUR });
    // a good solve moves its own; the reads' stays
    const solved = runnerOf(rep({ solves: { ok: 1, failed: 0, lastOkAt: NOW - 5_000, lastSecs: 20, lastSpot: 'centre' } }), NOW, prev);
    expect(solved).toMatchObject({ scanProgressAt: NOW - 3 * HOUR, solveProgressAt: NOW });
    // the same lastOkAt reported again is no news
    expect(runnerOf(rep({ solves: solved.solves }), NOW + 30_000, solved).solveProgressAt).toBe(NOW);
    expect(runnerOf(rep({ lastOkAt: NOW - 1_000 }), NOW, prev).scanProgressAt).toBe(NOW);
    // a record from before the stamps starts them now
    const { scanProgressAt: _a, solveProgressAt: _b, ...old } = prev;
    expect(runnerOf(rep(), NOW, old as RunnerRecord)).toMatchObject({ scanProgressAt: NOW, solveProgressAt: NOW });
  });
});

describe('sessionReply: the solver’s want and stop', () => {
  const RUN = (reported as { runId: string }).runId;
  const session = (at: number) => ({ runId: RUN, url: 'https://as.its-kenpo.or.jp/calendar_apply/calendar_select?s=x', ua: 'UA', jar: '', at });
  const lease = (holder: string, until = NOW + 60_000) => ({ holder, host: 'actions' as const, until });
  const reply = (x: Partial<ItsRecord> = {}, runId: string | null = RUN, mode: Mode = 'on') => sessionReply(rec(x), mode, runId, NOW);

  it('wants one while the runner reports solving and none came in SESSION_FRESH_SEC', () => {
    const solving = runner({ phase: 'solving', lastSeen: NOW - 20_000 });
    expect(reply({ runner: solving, lease: lease(RUN) })).toMatchObject({ session: null, want: true, stop: false });
    expect(reply({ runner: solving, lease: lease(RUN), session: session(NOW - 10_000) }).want).toBe(false);   // on its way
    expect(reply({ runner: solving, lease: lease(RUN), session: session(NOW - SESSION_FRESH_SEC * 1000) }).want).toBe(true);
    expect(reply({ runner: runner({ phase: 'scanning' }), lease: lease(RUN) }).want).toBe(false);
    expect(reply({ runner: runner({ phase: 'solving', lastSeen: NOW - 5 * MIN }) }).want).toBe(false);   // a silent runner asks nothing
  });

  it('answers the session without its run id', () => {
    expect(reply({ session: session(NOW - MIN) }).session).toEqual({ url: session(0).url, ua: 'UA', jar: '', at: NOW - MIN });
  });

  it('stops for a bot not to run, a run that ended, or one that lost the lease; not before its run first reports', () => {
    expect(reply({ lease: lease(RUN) }).stop).toBe(false);
    expect(reply({ lease: lease(RUN) }, RUN, 'off').stop).toBe(true);
    expect(reply({ lease: lease(RUN), settings: { ...settings, paused: true } }).stop).toBe(true);
    expect(reply({ lease: lease('next-1') }).stop).toBe(true);                       // a newer run holds it
    expect(reply({ lease: null }).stop).toBe(true);                                  // this run reported, then released it
    expect(reply({ lease: lease(RUN, NOW - 1) }).stop).toBe(true);                   // or let it lapse
    expect(reply({ runner: runner({ runId: 'prev-1' }), lease: null }).stop).toBe(false);   // ours hasn't claimed yet
    expect(reply({ lease: null }, null).stop).toBe(false);                           // no run named: the bot alone
  });
});
