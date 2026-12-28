// ボット → 保養所's card (docs/bots.md), so ItsPage stays thin: the verdict, its edges and 直近1時間's strip, the facts,
// the words around them and the recent events (the draft: draft.ts; the facilities: hotels.ts; the bookings:
// bookings.ts). Pure but for t().
import { repoLink } from '#lib/contract/jobs.ts';
import { LATE_AFTER_SEC, type ItsStatus, type LastError, type Member, type ScanMinute, type Verdict } from './contract.ts';
import { bookingRows, needOf, type BookingRow } from './bookings.ts';
import { t } from '#lib/i18n/index.ts';
import '#lib/i18n/its.ts';
import '#lib/i18n/bots.ts';

/** A check interval in words: 「30秒ごと」 / 「5分ごと」 (the draft's summary, the status line, 設定's choices). */
export const intervalText = (sec: number): string => (sec < 60 ? t('its.interval.s', { n: sec }) : t('its.interval.m', { n: sec / 60 }));
import { MIN_MS, clockAt, localDateAt } from '#lib/contract/tokyo.ts';
import { gridStarts, stripTicks, type CardStrip, type CellState, type StripCell } from '#lib/strip.ts';
import type { BotTone, BotWord, Fact, VerdictView } from '#lib/bots/types.ts';
import { shortDay, durationOf, neverOr, timeOn } from '#lib/i18n/when.ts';

// ---- The verdict and the facts ----
const TONE: Record<Verdict, BotTone> = { healthy: 'good', starting: 'busy', idle: 'idle', degraded: 'warn', late: 'warn', failing: 'bad', stopped: 'idle', off: 'idle' };
const WORD: Record<Verdict, BotWord> = { healthy: 'healthy', starting: 'starting', idle: 'waiting', degraded: 'trouble', late: 'late', failing: 'failing', stopped: 'stopped', off: 'off' };

/** The card: its tone, word (bots.w: the verdict's own; a fine one with a hold waiting is drawn 要対応, types.ts shown)
 *  and sentence (遅れ: how long nothing was heard; a failing solve or read that has stalled for STALL_AFTER_SEC: 不調
 *  and its own sentence, the Jobs page's ITS bot row too; none without a reason, or for a hold waiting: the word and
 *  the act say it). */
export function verdictView(s: ItsStatus): VerdictView {
  const why = s.reasons[0];
  const sentence = !why || why === 'human_needed' ? ''
    : why === 'runner_silent' && s.runner ? t('its.reason.silentFor', { dur: durationOf(s.now - s.runner.lastSeen) })
    : s.verdict === 'failing' && (why === 'solve_failing' || why === 'scan_failing') ? t(`its.reason.${why}Stalled`)
    : t(`its.reason.${why}`, { n: s.runner?.scanFailures ?? 0 });
  // 一部不調 for nothing but a hold waiting for a person: 要対応 (the card's and the tab's word); a real partial
  // failure keeps 一部不調
  const w: BotWord = s.verdict === 'degraded' && s.reasons.length > 0 && s.reasons.every((r) => r === 'human_needed') ? 'needsYou' : WORD[s.verdict];
  return { tone: TONE[s.verdict], w, word: t(`bots.w.${w}`), sentence };
}

/** The bookings waiting for a person (要対応: a hold to finish by mail, a failed leg). */
const waiting = (s: ItsStatus): BookingRow[] => bookingRows(s, localDateAt(s.now), s.now).filter((b) => b.state === 'action');

/** The verdict's headline while a person must act: the first hold to finish by mail (「NAGU 勝浦をメールで申込」),
 *  else 確認が必要's own (undefined: the card's 「確認してください」). */
export function actOf(s: ItsStatus): string | undefined {
  const mail = waiting(s).find((b) => b.steps.length);
  return mail ? t('its.act.mail', { hotel: mail.hotel }) : undefined;
}

/** A runner has reported: it applies the allow-list and stops at a booked night (before any report the page claims
 *  neither). */
export const stopsAtBooked = (s: ItsStatus): boolean => !!s.runner;

/** ボット's dot (the menu's pill, the 保養所 tab): a hold waiting for a person (要対応), 不調 or 遅れ. */
export const needsAttention = (s: ItsStatus): boolean => s.verdict === 'failing' || s.verdict === 'late' || waiting(s).length > 0;

/** 確認が必要's own lines (its holds are bookingRows' action rows): 開始's dispatch failed, unless the sentence says it. */
export function attentionLines(s: ItsStatus): string[] {
  return s.dispatch && !s.dispatch.ok && s.reasons[0] !== 'dispatch_failed' ? [t('its.attn.dispatch', { status: s.dispatch.status ?? '—' })] : [];
}

/** A runner reporting now (not past LATE_AFTER_SEC, not stopping). */
const liveOf = (s: ItsStatus): boolean => !!s.runner && s.now - s.runner.lastSeen < LATE_AFTER_SEC * 1000 && s.runner.phase !== 'stopping';

/** The card's edges (docs/bots.md): 次回 (20秒ごと with a live runner; 起動待ち without; none while stopped or off)
 *  and the 成果 term (予約{n}: the stays ahead; 不調: 最後の成功). */
export function edges(s: ItsStatus, rows: readonly BookingRow[], now: number): { next: string | null; outcome: string | null } {
  const r = s.runner;
  const every = intervalText(s.settings.intervalSec);
  const next = s.mode === 'off' || s.settings.paused ? null : liveOf(s) ? t('its.key.every', { every }) : t('its.key.wait');
  const outcome = TONE[s.verdict] === 'bad'
    ? t('bots.strip.lastOk', { time: neverOr(r?.lastOkAt, now) })
    : t('its.strip.bookings', { n: rows.filter((b) => b.state !== 'lapsed').length });
  return { next, outcome };
}

/** 施設's line: what happens to a room (held; applied for in turn, with 自動で確定; else from the mail), and, from a
 *  runner that does, that a booked night is searched no more. */
export const hotelHint = (autoConfirm: boolean, stops: boolean): string =>
  t(!autoConfirm ? 'its.hotel.hintMail' : stops ? 'its.hotel.hint' : 'its.hotel.hintAuto');

/** Running, or about to: polled every 15 s while shown, else every minute. */
export const pollMs = (s: ItsStatus | null): number =>
  s && s.mode === 'on' && !s.settings.paused && ['healthy', 'starting', 'degraded', 'failing'].includes(s.verdict) ? 15_000 : 60_000;

/** The Worker's refusals of a 保存 the page can word (the contract's SettingsError, a too large body, this phone's
 *  key). */
const SAVE_ERRORS = ['bad_date', 'past_date', 'far_date', 'too_many_dates', 'bad_guests', 'bad_hotels', 'too_large', 'unauthorized'];
/** Why 保存 failed, in words: a refusal the page can name, else 「もう一度保存してください」. */
export const saveError = (err: string): string => t(`its.saveWhy.${SAVE_ERRORS.includes(err) ? err : 'other'}`);

/** Who pressed 開始 / 停止 last, and when: 「停止（うめ・12:03）」 (`name`: a member's name), or null (none recorded). */
export const controlLine = (s: ItsStatus, name: (m: Member) => string, today: string): string | null =>
  s.control ? t('its.ctl.by', { action: t(`its.ctl.${s.control.action}`), who: name(s.control.by), time: timeOn(s.control.at, today) }) : null;

/** Who saved the settings last, and when: 「設定の変更：うめ・12:03」, or null (never saved). */
export const savedLine = (s: ItsStatus, name: (m: Member) => string, today: string): string | null =>
  s.settings.updatedBy && s.settings.updatedAt !== null ? t('its.savedBy', { who: name(s.settings.updatedBy), time: timeOn(s.settings.updatedAt, today) }) : null;

const STEPS = ['calendar', 'scan', 'empty_create', 'solve', 'imap', 'worker', 'bookings', 'hold'];
const CLASSES = ['timeout', 'transport', 'session_dead', 'ban', 'no_token', 'unsolved', 'no_calendar', 'record_full', 'id_conflict', 'auth_failed',
  'web_login_required', 'submit_unknown', 'no_completion', 'hold_expired', 'room_taken', 'bad_booking', 'no_credentials', 'ssl',
  // the solve's (its/runner/README.md "Outcome codes")
  'rejected', 'looped', 'click_ignored', 'not_ready', 'no_session', 'no_widget', 'no_frame',
  // the scan's: a month whose cells the reader can't read (its markup changed)
  'cells_unread'];
/** The mailbox's failures as the runner names them (its exception's class lower-cased, an older runner's
 *  login_rejected): the class they are. */
const CLASS_OF: Record<string, string> = {
  login_rejected: 'auth_failed', timeouterror: 'timeout', sockettimeout: 'timeout', gaierror: 'transport', oserror: 'transport',
  connectionrefusederror: 'transport', connectionreseterror: 'transport', connectionabortederror: 'transport', sslerror: 'ssl', sslcertverificationerror: 'ssl'
};
/** An error class or outcome code in words (時間切れ, サイトの応答 503), else as it is. */
function clsText(code: string): string {
  const cls = CLASS_OF[code] ?? code;
  const http = /^http_(\d{3})$/.exec(cls);
  return http ? t('its.cls.http', { n: http[1] }) : CLASSES.includes(cls) ? t(`its.cls.${cls}`) : cls.startsWith('chrome_') ? t('its.cls.chrome') : code;
}
/** The last error in words: 「空室の確認 · 時間切れ」 (a code the page doesn't know stays as it is). */
export function errorText(e: LastError): string {
  const step = e.step.startsWith('calendar_') ? 'calendar' : /^step\d/.test(e.step) ? 'hold' : e.step;
  return [STEPS.includes(step) ? t(`its.step.${step}`) : e.step, clsText(e.cls)].join(' · ');
}

/** くわしく: 状態, 確認 (the count), 実行, 稼働, 最終報告, 最後の成功 (unless it's the last scan), 連続失敗 (when any), 認証,
 *  直近のエラー, 未記録, 起動 (when the dispatch failed), the mode and the version. Without a report yet only 最終報告
 *  (まだ). */
export function factRows(s: ItsStatus, today: string): Fact[] {
  const r = s.runner;
  const out: Fact[] = [];
  const tail: Fact[] = [{ id: 'mode', label: t('bots.fact.mode'), value: t(`its.mode.${s.mode}`) }, ...(s.sha ? [{ id: 'sha', label: t('bots.fact.sha'), value: s.sha.slice(0, 7) }] : [])];
  if (s.dispatch && !s.dispatch.ok) tail.unshift({ id: 'dispatch', label: t('its.fact.dispatch'), value: t('its.fact.dispatchFailed', { status: s.dispatch.status ?? '—' }) });
  if (!r) return [...out, { id: 'report', label: t('its.fact.report'), value: timeOn(null, today) }, ...tail];
  const live = liveOf(s);
  out.push(
    { id: 'phase', label: t('its.fact.phase'), value: live ? t(`its.phase.${r.phase}`) : t('its.phase.ended') },
    { id: 'scan', label: t('its.fact.scan'), value: r.lastScanAt === null ? timeOn(null, today) : t('its.fact.scans', { time: timeOn(r.lastScanAt, today), n: r.scans }) }
  );
  const run = repoLink(r.runUrl);
  if (run) out.push({ id: 'run', label: t('its.fact.run'), value: `#${r.runId}`, href: run });
  const more: Fact[] = [
    { id: 'uptime', label: t('its.fact.uptime'), value: t('its.fact.since', { time: timeOn(r.startedAt, today), dur: durationOf((live ? s.now : r.lastSeen) - r.startedAt) }) },
    { id: 'report', label: t('its.fact.report'), value: timeOn(r.lastSeen, today) }
  ];
  if (r.lastOkAt !== r.lastScanAt) more.push({ id: 'ok', label: t('its.fact.ok'), value: timeOn(r.lastOkAt, today) });
  if (r.scanFailures > 0) more.push({ id: 'failures', label: t('its.fact.failures'), value: t('its.fact.failuresN', { n: r.scanFailures }) });
  const sv = r.solves;
  more.push({ id: 'solves', label: t('its.fact.solves'), value: sv.lastSecs === null ? t('its.fact.solvesN', sv) : t('its.fact.solvesLast', { ...sv, secs: sv.lastSecs }) });
  if (r.lastError) more.push({ id: 'error', label: t('its.fact.error'), value: `${errorText(r.lastError)}（${timeOn(r.lastError.at, today)}）` });
  if (r.unsynced > 0) more.push({ id: 'unsynced', label: t('its.fact.unsynced'), value: t('its.fact.unsyncedN', { n: r.unsynced }) });
  return [...out, ...more, ...tail];
}

// ---- 直近1時間: the scans a minute at a time (the shared strip: lib/strip.ts) ----
export interface ScanCell { t: number; time: string; n: number; fails: number; avail: number; state: CellState; text: string }
const STRIP_MIN = 60;

/** One cell: its state (fail when every read failed, warn when some did, else avail when a read saw a room, else ok;
 *  none read: none)
 *  and its line 「15:32 · 4回 · 失敗1（timeout） · 空き2日」 (`dates`: the most nights with a room in one read). */
function cell(start: number, n: number, fails: number, dates: number, codes: readonly string[]): ScanCell {
  const avail = dates > 0 ? 1 : 0;
  const state: CellState = !n ? 'none' : fails >= n ? 'fail' : fails ? 'warn' : avail ? 'avail' : 'ok';
  const parts = [clockAt(start), n ? t('its.scan.n', { n }) : t('its.scan.none')];
  if (fails) parts.push(codes.length ? t('its.scan.failsWhy', { n: fails, why: codes.join('・') }) : t('its.scan.fails', { n: fails }));
  if (avail) parts.push(t('its.scan.availDates', { n: dates }));
  return { t: start, time: clockAt(start), n, fails, avail, state, text: parts.join(' · ') };
}

/** The last STRIP_MIN Tokyo minutes up to `now`'s, oldest first, from the Worker's per-minute aggregate
 *  (`recentMinutes`: every read of the hour, however many runs); a minute with a room counts once. (Tokyo is whole
 *  hours off UTC: its minutes are UTC's.) */
export function minuteCells(minutes: readonly ScanMinute[], now: number): ScanCell[] {
  const by = new Map(minutes.map((m) => [Math.floor(m.minute / MIN_MS) * MIN_MS, m]));
  return gridStarts(now, MIN_MS, STRIP_MIN).map((start) => {
    const m = by.get(start);
    return m ? cell(start, m.n, m.fail, m.avail, Object.keys(m.codes ?? {})) : cell(start, 0, 0, 0, []);
  });
}

/** 直近1時間 as the card draws it: the cells, the quarter hours under them, 前回 (the newest minute read), the states'
 *  words, its line (the slider's name) 「直近1時間：確認238回、失敗2回、空き検出3分」; `live` (running), a neutral 確認なし in
 *  its place while it has none (the warning is runner_silent's sentence, never twice). */
export function scanStrip(cells: readonly ScanCell[], live: boolean): Omit<CardStrip, 'next' | 'outcome'> {
  const sum = (k: 'n' | 'fails' | 'avail') => cells.reduce((a, c) => a + c[k], 0);
  const strip = cells.map((c): StripCell => ({ start: c.t, end: c.t + MIN_MS, state: c.state, label: c.text }));
  const i = cells.findLastIndex((c) => c.n > 0);
  return {
    cells: strip, ticks: stripTicks(strip, 15 * MIN_MS), last: i < 0 ? null : { i, label: cells[i].time },
    words: { ok: t('its.scan.legend.ok'), avail: t('its.scan.legend.avail'), warn: t('its.scan.legend.warn'), fail: t('its.scan.legend.fail') },
    summary: t('its.scan.summary', { n: sum('n'), fails: sum('fails'), avail: sum('avail') }), empty: live ? { text: t('its.scan.empty') } : null
  };
}

// ---- Recent events ----
const EVENTS_SHOWN = 10;
const RUN_DETAILS = ['schedule', 'dispatch', 'local', 'time_up', 'paused', 'no_dates', 'mode_off', 'ban', 'lease_lost', 'error'];

/** The last EVENTS_SHOWN events, newest first: the time, what happened, and for whom (a stay, a facility, why). */
export function eventLines(s: ItsStatus, today: string): { key: string; time: string; what: string; info: string; bad: boolean }[] {
  return s.events.slice(0, EVENTS_SHOWN).map((e) => {
    const d = e.detail ?? '';
    const why = e.kind === 'run_start' || e.kind === 'run_end' ? (RUN_DETAILS.includes(d) ? t(`its.run.${d}`) : d)
      : e.kind === 'human_needed' ? t(`its.need.${needOf(d)}`)
      : e.kind === 'error' && d.startsWith('imap_') ? `${t('its.step.imap')} · ${clsText(d.slice(5))}`
      : e.kind === 'error' && CLASSES.includes(d) ? clsText(d)
      : e.kind === 'confirmed' && d ? t('its.booking.number', { number: d }) : d;
    const info = [e.date ? shortDay(e.date) : '', e.hotel ?? '', why].filter(Boolean).join(' · ');
    return { key: `${e.runId}:${e.seq}`, time: timeOn(e.t, today), what: t(`its.ev.${e.kind}`), info, bad: ['ban', 'error', 'human_needed', 'solve_failed', 'prev_unclean'].includes(e.kind) };
  });
}
