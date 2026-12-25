// ボット → 保養所's card (view.ts): the verdict's tones, the edges, the poll's pace, the facts, the words (施設's line
// too), the recent events, 直近1時間 and the driver.
import { describe, expect, it } from 'vitest';
import { STALL_AFTER_SEC, type ItsStatus, type ScanMinute } from './contract.ts';
import { parseStatus } from './client.ts';
import { bookingRows } from './bookings.ts';
import {
  attentionLines, controlLine, edges, errorText, eventLines, factRows, hotelHint, minuteCells, needsAttention, pollMs, saveError, savedLine, scanStrip, stopsAtBooked, verdictView
} from './view.ts';
import { NOW, STATUS, TODAY, example, jst, status } from './example.fixture.ts';

describe('the runner', () => {
  it('claims what the runner does once one has reported', () => {
    expect(stopsAtBooked(status({ runner: null }))).toBe(false);
    expect(stopsAtBooked(status({ runner: { ...STATUS.runner!, settingsAt: null } }))).toBe(true);
    expect(parseStatus({ ...example.status, runner: { ...example.status.runner, settingsAt: 5 } })!.runner!.settingsAt).toBe(5);
    const { settingsAt: _, ...lagging } = example.status.runner;   // a runner that lags behind the contract: null
    expect(parseStatus({ ...example.status, runner: lagging })!.runner!.settingsAt).toBeNull();
    // 施設's line: 申込 only with 自動で確定, a booked night only from a runner that stops
    expect(hotelHint(true, true)).toBe('空きが出た施設はすべて仮押さえし、順に申込します。予約が確定した日はそれ以上探しません。');
    expect(hotelHint(true, false)).toBe('空きが出た施設はすべて仮押さえし、順に申込します。');
    expect(hotelHint(false, true)).toBe('空きが出た施設はすべて仮押さえします。申込はメールから行ってください。');
    expect(hotelHint(false, false)).not.toContain('申込し');
  });
});

describe('the verdict card and the poll', () => {
  it('words the solve’s outcome codes in the last error', () => {
    expect(errorText({ at: NOW, step: 'solve', status: null, cls: 'rejected' })).toBe('認証 · 検証で拒否');
    expect(errorText({ at: NOW, step: 'solve', status: null, cls: 'no_session' })).toBe('認証 · 認証待ち（届かず）');
  });
  it('gives each verdict its tone and the first reason its sentence', () => {
    // the verdict's own word (a hold waiting raises only a fine one's dot: bots/types.ts shown)
    // a hold waiting is all: 要対応 (the card's word); a real partial failure beside it keeps 一部不調
    expect(verdictView(STATUS)).toEqual({ tone: 'warn', w: 'needsYou', word: '要対応', sentence: '' }); // the word and the act say it
    expect(verdictView(status({ reasons: ['scan_failing', 'human_needed'] }))).toMatchObject({ w: 'trouble', word: '一部不調' });
    expect(verdictView(status({ verdict: 'healthy', reasons: [], events: [], bookings: [] }))).toEqual({ tone: 'good', w: 'healthy', word: '順調', sentence: '' });
    expect(verdictView(status({ verdict: 'starting', reasons: ['starting'], events: [], bookings: [] }))).toMatchObject({ tone: 'busy', word: '起動中' });
    expect(verdictView(status({ verdict: 'late', reasons: ['runner_silent'] })).tone).toBe('warn');
    expect(verdictView(status({ verdict: 'degraded', reasons: ['scan_failing'], runner: { ...STATUS.runner!, scanFailures: 4 } }))).toMatchObject({ tone: 'warn', word: '一部不調', sentence: '空室の確認が4回続けて失敗しています。' });
    // stalled for STALL_AFTER_SEC (the Worker's failing): 不調, said plainly, here and on the Jobs page's ITS bot row
    expect(STALL_AFTER_SEC).toBe(3600);   // the sentences say 1時間
    expect(verdictView(status({ verdict: 'failing', reasons: ['solve_failing'] }))).toMatchObject({ tone: 'bad', word: '不調', sentence: '認証が1時間以上通らず、空室を確認できていません。' });
    expect(verdictView(status({ verdict: 'failing', reasons: ['scan_failing', 'solve_failing'] }))).toMatchObject({ tone: 'bad', sentence: '空室の確認が続けて失敗し、1時間以上回復していません。' });
    expect(verdictView(status({ verdict: 'degraded', reasons: ['solve_failing'] })).sentence).toBe('認証が続けて失敗しています。');
    for (const v of ['stopped', 'idle', 'off'] as const) expect(verdictView(status({ verdict: v })).tone).toBe('idle');
  });
  it('the card’s edges: 次回 (15秒ごと only with a live runner; 起動待ち; none while stopped or off) · 予約 (不調: 最後の成功)', () => {
    const e = (x: ItsStatus) => edges(x, bookingRows(x, TODAY), x.now);
    expect(e(STATUS)).toEqual({ next: '15秒ごと', outcome: '予約1' });
    expect(e(status({ now: STATUS.now + 50 * 60_000 })).next).toBe('起動待ち');
    expect(e(status({ settings: { ...STATUS.settings, paused: true } })).next).toBeNull();
    expect(e(status({ mode: 'off' })).next).toBeNull();
    expect(e(status({ runner: null, events: [], bookings: [] }))).toEqual({ next: '起動待ち', outcome: '予約0' });
    expect(e(status({ verdict: 'failing', runner: { ...STATUS.runner!, lastOkAt: STATUS.runner!.lastScanAt! - 3600_000 } })).outcome).toBe('最後の成功 12:10');
  });
  it('polls every 15 s while the runner is on its way or running, else every minute', () => {
    expect(pollMs(STATUS)).toBe(15_000);
    expect(pollMs(status({ verdict: 'starting' }))).toBe(15_000);
    expect(pollMs(status({ verdict: 'stopped', settings: { ...STATUS.settings, paused: true } }))).toBe(60_000);
    expect(pollMs(status({ mode: 'off' }))).toBe(60_000);
    expect(pollMs(status({ verdict: 'late' }))).toBe(60_000);
    expect(pollMs(null)).toBe(60_000);
  });
  it('words a refused 保存 by its code', () => {
    expect(saveError('past_date')).toBe('過ぎた日付が含まれています。日付を確認してください。');
    expect(saveError('bad_hotels')).toBe('施設の名前が長すぎるか、多すぎます。');
    expect(saveError('offline')).toBe('保存できませんでした。もう一度保存してください。');
  });
  it('says who pressed 開始 / 停止 last, and when', () => {
    const name = (m: string) => (m === 'B' ? 'うめ' : 'ウェイ');
    expect(controlLine(status({ control: { action: 'stop', by: 'B', at: jst('2026-11-13T12:03:00') } }), name, TODAY)).toBe('停止（うめ・12:03）');
    expect(controlLine(status({ control: { action: 'start', by: 'A', at: jst('2026-11-12T08:00:00') } }), name, TODAY)).toMatch(/^開始（ウェイ・.+8:00）$/);
    expect(controlLine(status({ control: null }), name, TODAY)).toBeNull();
    expect(controlLine(STATUS, name, TODAY)).toBe('開始（ウェイ・12:20）');
  });
});

describe('factRows', () => {
  const today = '2026-11-13';
  it('reads the last report', () => {
    expect(Object.fromEntries(factRows(STATUS, today).map((f) => [f.id, f.value]))).toEqual({
      phase: '空室を確認中', uptime: '12:50から（20分）', report: '13:10', scan: '13:10（120回）', solves: '成功 2 · 失敗 0（前回 19秒）',
      error: '空室の確認 · 時間切れ（13:01）', run: '#19283746', mode: '稼働', sha: STATUS.sha!.slice(0, 7)
    });
    expect(factRows(STATUS, today).find((f) => f.id === 'run')!.href).toBe('https://github.com/waymu/fitness/actions/runs/19283746');
  });
  it('the run link: the repo’s own (a report from before the account’s rename read as the new name’s), another repo’s none', () => {
    const run = (runUrl: string) => factRows(status({ runner: { ...STATUS.runner!, runUrl } }), today).find((f) => f.id === 'run')?.href;
    expect(run('https://github.com/huangwaylon/fitness/actions/runs/7/attempts/2')).toBe('https://github.com/waymu/fitness/actions/runs/7/attempts/2');
    expect(run('https://github.com/someone/fitness/actions/runs/7')).toBeUndefined();
    expect(run('https://github.com/waymu/fitness/../../someone/x')).toBeUndefined();
  });
  it('without a report, only 最終報告; a failed dispatch, failures and the unsynced are shown when there are any', () => {
    expect(factRows(status({ runner: null, sha: null }), today)).toEqual([{ id: 'report', label: '最終報告', value: 'まだ' }, { id: 'mode', label: 'モード', value: '稼働' }]);
    const r = { ...STATUS.runner!, scanFailures: 3, lastOkAt: STATUS.runner!.lastScanAt! - 60_000, unsynced: 1, runUrl: 'https://evil.example/x' };
    const ids = factRows(status({ runner: r, dispatch: { at: STATUS.now, ok: false, status: 403 } }), today).map((f) => f.id);
    expect(ids).toEqual(['phase', 'scan', 'uptime', 'report', 'ok', 'failures', 'solves', 'error', 'unsynced', 'dispatch', 'mode', 'sha']);
  });
  it('a runner silent past LATE_AFTER_SEC has ended', () => {
    const later = status({ now: STATUS.now + 50 * 60_000 });
    expect(factRows(later, today).find((f) => f.id === 'phase')!.value).toBe('終了');
    expect(factRows(later, today).find((f) => f.id === 'uptime')!.value).toBe('12:50から（20分）');
  });
});

describe('eventLines', () => {
  it('newest first: the time, what, and the stay, facility and why', () => {
    expect(eventLines(STATUS, TODAY)).toEqual([
      { key: '19283746:4', time: '12:55', what: '要対応', info: '11/22（日） · NAGU 勝浦 · 日付が近いため、メールから申込してください', bad: true },
      { key: '19283746:3', time: '12:55', what: '仮押さえ', info: '11/22（日） · NAGU 勝浦', bad: false }
    ]);
    const many = status({ events: Array.from({ length: 15 }, (_, i) => ({ runId: 'r', seq: 15 - i, t: STATUS.now - i, kind: 'run_end' as const, detail: 'time_up' })) });
    expect(eventLines(many, TODAY)).toHaveLength(10);
    expect(eventLines(many, TODAY)[0].info).toBe('時間切れ');
    // the mailbox's failures and the record's, worded
    const err = (detail: string) => eventLines(status({ events: [{ runId: 'r', seq: 1, t: STATUS.now, kind: 'error', detail }] }), TODAY)[0].info;
    expect([err('imap_auth_failed'), err('imap_timeouterror'), err('record_full'), err('something')]).toEqual(['メールの確認 · ログインできず', 'メールの確認 · 時間切れ', '記録がいっぱい', 'something']);
  });
});

describe('the words', () => {
  it('遅れ says how long nothing was heard; 確認が必要’s own line: a failed dispatch the sentence doesn’t say (its holds are bookingRows’)', () => {
    expect(verdictView(status({ verdict: 'late', reasons: ['runner_silent'], now: STATUS.runner!.lastSeen + 52 * 60_000 })).sentence).toBe('52分報告がありません。');
    // the day's automatic restarts spent: why, and that 開始 resumes it
    expect(verdictView(status({ verdict: 'late', reasons: ['restart_cap', 'runner_silent'] }))).toMatchObject({ tone: 'warn', sentence: '自動の再起動は今日の上限に達しました（開始で再開できます）。' });
    expect(attentionLines(STATUS)).toEqual([]);
    expect(attentionLines(status({ dispatch: { at: STATUS.now, ok: false, status: 403 } }))).toEqual(['開始の起動に失敗しました（403）。30分ごとの定期起動を待っています。']);
    expect(attentionLines(status({ dispatch: { at: STATUS.now, ok: false, status: 403 }, reasons: ['dispatch_failed'] }))).toEqual([]);
  });
  it('ボット’s dot: a hold waiting, 不調 or 遅れ; not 要確認, 停止中 or 順調', () => {
    const quiet = (verdict: ItsStatus['verdict']) => needsAttention(status({ events: [], bookings: [], verdict }));
    expect(needsAttention(STATUS)).toBe(true);
    expect([quiet('failing'), quiet('late')]).toEqual([true, true]);
    expect([quiet('healthy'), quiet('degraded'), quiet('stopped'), quiet('off'), quiet('idle'), quiet('starting')]).toEqual([false, false, false, false, false, false]);
  });
  it('who saved the settings last', () => {
    const name = (m: string) => (m === 'B' ? 'うめ' : 'ウェイ');
    expect(savedLine(status({ settings: { ...STATUS.settings, updatedBy: 'B', updatedAt: jst('2026-11-13T12:03:00') } }), name, TODAY)).toBe('設定の変更：うめ・12:03');
    expect(savedLine(status({ settings: { ...STATUS.settings, updatedBy: null, updatedAt: null } }), name, TODAY)).toBeNull();
  });
  it('words the last error: the step and the outcome, an unknown code as it is', () => {
    const e = (step: string, cls: string) => errorText({ at: 0, step, status: null, cls });
    expect(e('calendar_get', 'timeout')).toBe('空室の確認 · 時間切れ');
    expect(e('calendar_get', 'http_503')).toBe('空室の確認 · サイトの応答 503');
    expect(e('solve', 'chrome_TimeoutException')).toBe('認証 · ブラウザの不具合');
    expect(e('step9_final', 'no_completion')).toBe('仮押さえ · 完了画面が出ず');
    expect(e('imap', 'web_login_required')).toBe('メールの確認 · ウェブでのログインが必要');
    expect([e('imap', 'no_credentials'), e('imap', 'login_rejected'), e('imap', 'gaierror'), e('imap', 'sslerror'), e('bookings', 'bad_booking')])
      .toEqual(['メールの確認 · メールの設定なし', 'メールの確認 · ログインできず', 'メールの確認 · 接続できず', 'メールの確認 · 暗号化の失敗', '予約の記録 · 記録の形式違い']);
    expect(e('thread', 'KeyError')).toBe('thread · KeyError');
  });
});

describe('直近1時間', () => {
  const at = (s: string) => jst(`2026-11-13T${s}`);
  const m = (time: string, over: Partial<ScanMinute> = {}): ScanMinute => ({ minute: at(time), n: 4, ok: 4, fail: 0, avail: 0, ...over });
  it('the last 60 Tokyo minutes up to now’s from the Worker’s per-minute aggregate (recentMinutes), oldest first: all failed fail, some warn, else a room avail (the most nights with one), else ok; a gap none', () => {
    const now = at('12:00:30');
    const cells = minuteCells([m('11:00:00'), m('11:01:00', { avail: 2 }), m('11:30:00', { ok: 1, fail: 3, avail: 1, codes: { timeout: 2, http_503: 1 } }), m('11:31:00', { ok: 0, fail: 4 }), m('12:00:00', { n: 2, ok: 2 })], now);
    expect(cells).toHaveLength(60);
    expect(cells[0]).toMatchObject({ time: '11:01', n: 4, avail: 1, state: 'avail', text: '11:01 · 4回 · 空き2日' });
    expect(cells[29]).toMatchObject({ time: '11:30', state: 'warn', text: '11:30 · 4回 · 失敗3（timeout・http_503） · 空き1日' });
    expect(cells[30]).toMatchObject({ time: '11:31', state: 'fail' });
    expect(cells[59]).toMatchObject({ time: '12:00', n: 2, state: 'ok' });
    expect(cells.filter((c) => c.state === 'none')).toHaveLength(56);
    expect(cells[1]).toMatchObject({ state: 'none', text: '11:02 · 確認なし' });
    const strip = scanStrip(cells, true);
    expect(strip).toMatchObject({ summary: '直近1時間：確認14回、失敗7回、空き検出2分', last: { i: 59, label: '12:00' }, empty: { text: '確認なし' } });
    expect(strip.ticks).toEqual([{ i: 14, label: '11:15' }, { i: 29, label: '11:30' }, { i: 44, label: '11:45' }, { i: 59, label: '12:00' }]);
    expect(scanStrip(cells, false).empty).toBeNull(); // stopped: no line, no strip without a read
    // the client reads it, a garbled minute or code left out
    const s = parseStatus({ ...example.status, recentMinutes: [...example.status.recentMinutes, { minute: 'x' }, { minute: 1, n: 1, codes: { 'bad code': 1, ok_code: 2 } }] })!;
    expect(s.recentMinutes).toEqual([...example.status.recentMinutes, { minute: 1, n: 1, ok: 0, fail: 0, avail: 0, codes: { ok_code: 2 } }]);
    const { recentMinutes: _m, ...without } = example.status;
    expect(parseStatus(without)!.recentMinutes).toEqual([]);
  });
  it('a failure without a code says only how many; the Tokyo minute holds whatever the phone’s zone (UTC minutes)', () => {
    const cells = minuteCells([{ minute: Date.parse('2026-11-13T02:59:00Z'), n: 1, ok: 0, fail: 1, avail: 0 }], Date.parse('2026-11-13T03:00:00Z'));
    expect(cells.at(-2)).toMatchObject({ time: '11:59', text: '11:59 · 1回 · 失敗1' });
    expect(cells.at(-1)).toMatchObject({ time: '12:00', state: 'none' });
    expect(minuteCells([], STATUS.now).every((c) => c.state === 'none')).toBe(true);
  });
});

describe('the driver (lib/its/bot.ts)', () => {
  it('its verdict: needsAttention’s 「!」 (a hold waiting: 要対応), the one word table, the 15 s / 60 s poll', async () => {
    const { driver } = await import('./bot.ts');
    const quiet = (verdict: ItsStatus['verdict']) => status({ events: [], bookings: [], reasons: [], verdict });
    const all: ItsStatus['verdict'][] = ['healthy', 'starting', 'idle', 'degraded', 'late', 'failing', 'stopped', 'off'];
    for (const s of [STATUS, ...all.map(quiet)]) expect(driver.verdict(s, NOW).needsLook, s.verdict).toBe(needsAttention(s));
    expect(all.map((v) => driver.verdict(quiet(v), NOW).word)).toEqual(['順調', '起動中', '待機中', '一部不調', '遅れ', '不調', '停止中', 'オフ']);
    expect(driver.verdict(quiet('starting'), NOW).tone).toBe('busy');
    expect(driver.verdict(status({ verdict: 'healthy', reasons: [] }), NOW)).toMatchObject({ tone: 'good', needsLook: true }); // the hold
    expect(driver.pollMs).toBe(pollMs);
  });
});
