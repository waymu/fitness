// The record's Durable Object (docs/backend.md#the-record): one instance (`idFromName('record')`), SQLite-backed, apart
// from the island room (which holds the sockets and the day's shared world), so the record's code and the room's change
// independently. The Worker hands it the bodies of `/api` and `/admin` (storeRoute.ts) as they came: the parsing and
// the JSON happen here, on the object's CPU budget. After a write it tells the room, which passes `changed` to the
// open phones.
import { GH_TIMEOUT_MS } from './gh.ts';
import { DurableObject } from 'cloudflare:workers';
import type { Notice } from '../../app/src/lib/contract/live-protocol.ts';
import { StoreCore } from './store.ts';
import { EVENTS_MAX, type Who } from '../../app/src/lib/contract/api.ts';
import type { StoreRoom } from './storeRoute.ts';
import type { Env } from './index.ts';
import { apiWithMeta, countingSql, type ReqMeta } from './reqMeta.ts';
import { roleOfKey } from './auth.ts';
import { logDo, room, sinkOf, warnOf } from './objects.ts';
import { isToken, scrubMsg } from '../../app/src/lib/contract/log.ts';
import { errData, errName, ROWS_DAY, WRITE_SHED_PCT } from './log.ts';
import type { ShareMarkIn, ShareMarkOut, ShareReadIn, SharePicAsk, SharePicOut } from './share.ts';
import type { ShareReadReply, ShareToday } from '../../app/src/lib/contract/share.ts';
import { after, BOTS as BOT_NAMES, due, nextRunAt, nextSlotAt, NO_STATE, runArchive, runBots, slotOf, type ArchiveRun, type ArchiveState } from './archive.ts';
import { HPH_CURSOR, runHikePhotos } from './hikeBak.ts';
import { IMG_KINDS, type ImgCursor, type ImgKindName } from './img.ts';
import { Pusher, PUSH_HOSTS, type PushAnswer, type PushDeps } from './pusher.ts';
import type { PushOp } from './pushRoute.ts';
import { vapidOf } from '../../its/worker/src/push.ts';
import { appConfigured, dropToken, ghAuth, type TokenStore } from '../../its/worker/src/ghApp.ts';
import { deadmanCheck, HEALTH_READ, NOTE_MS, type DeadmanOut } from './deadman.ts';
import { cronLog, ingestOp, placesLog, placesTick, type ListGot, type TickOut } from './places.ts';
import type { PlacesStatus } from '../../app/src/lib/contract/places.ts';
import { JobsKeeper } from './jobsKeeper.ts';
import type { Sql } from './sql.ts';

/** A call, and once more if it fails (a reset between two objects: the room's `changed`); the second's error if both do. */
export async function twice<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch {
    return f();
  }
}

/** The backups' state (archive.ts): one key of the object's storage, never the record's tables. */
const ARCHIVE = 'archive';
/** The GitHub App's installation token for the backup (its/worker/src/ghApp.ts TokenStore): a key beside it. */
const GH_TOKEN = 'gh_token';
/** The App's token for the dead-man's switch's issue (deadman.ts: `issues: write`). */
const GH_TOKEN_ALERT = 'gh_token_alert';
/** An alarm this far past its time is lost, not late (armCheck: an alarm runs within seconds). */
const ALARM_LATE_MS = 5 * 60_000;
/** The record's rows outside a request are told the log (meter) once this many are read, any written, or this long
 *  after the last time: a gauge (an instance gone first loses its few). The friends' routes' meter is lazy: written
 *  rows only past METER_LAZY_RW (each friends' request no log-object request of its own). */
const METER_ROWS = 1_000, METER_MS = 10 * 60_000, METER_LAZY_RW = 50;
/** How long the write guard's answer (log.ts writes) is held for the friends' marks (writesCached). */
const WRITES_HOLD_MS = 60_000;
/** A signed admin op (IslandStore ops): its work, and `gate`, what refuses it (429 `budget`):
 *  - `essential`: never (served over the day's budgets: a restore and its bookmark, an epoch, a load, the corrections,
 *    the counts, a backup by hand, the weather, a purge);
 *  - `read`: the read budget alone (log.ts reads `rshed`; not the write guard's): those that only read, and a places
 *    pull (a few rows a change; held back, its staleness would alert);
 *  - `logs`: the log's own reads' budget (`logsShed`);
 *  - `write`: the day's budget (`shed`, log.ts SHED_PCT and the write guard).
 *  `quiet`: no audit row when it succeeds: it only reads (the log's, the counts, the places runners' status and ids:
 *  ~50 rows a day that said nothing), or another line says it already (places_ingest: cron.places on a change,
 *  /health/log's placesH). */
interface AdminOp {
  gate: 'essential' | 'read' | 'logs' | 'write';
  quiet?: true;
  run(o: Record<string, unknown>): Promise<Record<string, unknown>> | Record<string, unknown>;
}

/** How often `needle` occurs in `text`. */
const countOf = (text: string, needle: string): number => {
  let n = 0;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) n++;
  return n;
};

export class IslandStore extends DurableObject<Env> implements StoreRoom {
  private core: StoreCore;
  /** The rows each request wrote and read (reqMeta.ts countingSql): the log's `req` `rw`, `rr`. */
  private rows: () => { rw: number; rr: number };
  /** The rows the record wrote and read outside a request (the cron's, the alarm's, the admin's, the places' and
   *  share's routes) not told the log yet (meter). */
  // (`at` the instance's start: a cold start's first look tells nothing by itself)
  private bg = { rw: 0, rr: 0, at: Date.now() };
  /** やること's reminders and the phones' subscriptions (pusher.ts). */
  private pusher: Pusher;
  /** The push services' hosts and the fetch that calls them: tests inject a fake push service here (never an env flag). */
  pushDeps: PushDeps = { hosts: PUSH_HOSTS, fetch: (req) => fetch(req) };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const counted = countingSql(ctx.storage.sql as unknown as Sql);
    this.rows = counted.take;
    this.core = new StoreCore({
      sql: counted.sql,
      tx: (fn) => ctx.storage.transactionSync(fn),
      keys: { KEY_A: env.KEY_A, KEY_B: env.KEY_B, KEY_C: env.KEY_C, PLACES_KEY: env.PLACES_KEY },
      build: env.COMMIT,
      now: () => Date.now(),
      notify: (n, guest, to) => this.tellRoom(n, guest, to),
      // a stored row that isn't JSON, skipped by a fold: an error (storeBase.ts rowRec: damage or a bug, never fixed by itself)
      corrupt: (where) => this.log([{ e: 'store.corrupt', l: 3, d: { where } }]),
      // the stored ledger's (storeShop.ts ledgerReady, ledgerCheck): a seed is news (info), a drift an error (never fixed by
      // itself: the admin's to settle); the money check's drift an error (finance.ts check); the friends' budget and a share
      // build's failure (share.ts: served as gone) warnings
      log: (e, d) => this.log([{ e, l: e === 'ledger.drift' || (e === 'fin.check' && d.drift === true) ? 3 : e === 'share.budget' || e === 'do.error' ? 2 : 1, d }]),
      // a kept `todo` row may move the next reminder: the alarm again (after the write's transaction)
      onTodo: () => this.ctx.waitUntil(this.arm()),
      // 共有's friends' day (share.ts ShareDay): its one key a row, the next meter's
      kv: { get: <T>(k: string) => (this.bg.rr++, ctx.storage.kv.get<T>(k)), put: <T>(k: string, v: T) => (this.bg.rw++, ctx.storage.kv.put(k, v)) },
      shareDayMax: Number(env.SHARE_DAY_MAX) || undefined
    });
    this.pusher = new Pusher({
      // (the counted sql: its rows the log's, as the record's are)
      sql: counted.sql,
      now: () => Date.now(),
      vapid: vapidOf(env.VAPID_PUBLIC, env.VAPID_PRIVATE),
      deps: () => this.pushDeps,
      todos: () => this.core.books.todoItems(),
      log: (l, d) => this.log([{ e: 'todo.push', l, d }])
    });
    // ボット → 定期処理 (jobsKeeper.ts): the rings and the GitHub / gym copy, in this object's storage
    this.jobs = new JobsKeeper({
      // (its storage counted too: each key read or written a row, the next meter's)
      storage: this.countedStorage,
      now: Date.now, fetch: (u, i) => fetch(u, i),
      app: this.ghApp,
      ...(env.GYM_BOT ? { gym: () => env.GYM_BOT!.fetch('https://gym-bot/status', { signal: AbortSignal.timeout(GH_TIMEOUT_MS) }) } : {}),
      nightlyAges: () => this.core.nightlyStatus().nightly, syncedAt: () => this.core.places.status().syncedAt,
      waitUntil: (p) => ctx.waitUntil(p)
    });
  }

  private jobs: JobsKeeper;

  /** Today's rows read against the budget (log.ts reads: the log object's memory). The log not answering counts as
   *  over: an optional read waits, the phones' never asks. */
  private async budget(): Promise<{ shed: boolean; rshed?: boolean; logsShed: boolean; pct: number }> {
    try {
      return await logDo(this.env).reads();
    } catch (e) {
      this.warn('budget', e);
      return { shed: true, rshed: true, logsShed: true, pct: -1 };
    }
  }

  /** RPC from `GET /jobs` (index.ts; jobs.ts jobsRoute): its body. */
  async jobsRead(): Promise<string> {
    return JSON.stringify(await this.jobs.read());
  }

  /** RPC from the cron's :15/:45 tick (index.ts): its outcomes kept (jobsKeeper.ts tick). */
  async jobsTick(o: Parameters<JobsKeeper['tick']>[0]): Promise<void> {
    await this.jobs.tick(o);
    this.meter(null);
  }

  /** The record's own events to the log (objects.ts sinkOf: best effort, off the reply's path). */
  private readonly log = sinkOf(this.env, (p) => this.ctx.waitUntil(p));
  /** Background work that failed and is tried again by itself (objects.ts warnOf). */
  private readonly warn = warnOf(this.log);

  /** The rows since the last look that no request carries, told the log's daily counts (log.ts meter: /health/log's
   *  rowsPct, rowsReadPct) past METER_ROWS read, any written (`lazy`: past METER_LAZY_RW), METER_MS on, or `now`.
   *  Returns `v`. */
  private meter<T>(v: T, o: { now?: boolean; lazy?: boolean } = {}): T {
    const t = this.rows(), b = this.bg;
    b.rw += t.rw;
    b.rr += t.rr;
    const wrote = o.lazy ? b.rw >= METER_LAZY_RW : b.rw > 0;
    if ((b.rw || b.rr) && (o.now || wrote || b.rr >= METER_ROWS || Date.now() - b.at >= METER_MS) && this.env.LOG_OFF !== '1') {
      const m = { rw: b.rw, rr: b.rr };
      this.bg = { rw: 0, rr: 0, at: Date.now() };
      this.ctx.waitUntil(Promise.resolve().then(() => logDo(this.env).meter(m)).catch((e) => console.warn('meter', errName(e))));
    }
    return v;
  }

  /** The record changed: the room passes `changed` to the open phones (after the commit, off the reply's path; once
   *  more, on a fresh stub, if the first call fails: a phone's push is otherwise only caught up by its next poll). */
  private tellRoom(n: Notice, guest?: boolean, to?: Who): void {
    this.ctx.waitUntil(twice(() => Promise.resolve(room(this.env).notify(n, guest, to))).then(() => undefined, (e) => this.warn('notify', e)));
  }

  /** RPC from the room's alarm after a restore (roomObject.ts restoring): this is the restored record's first session, so
   *  a new epoch (every phone drops its cache and refetches; bumpRev tells the open ones). */
  restored(): { ok: true; rev: string } {
    this.ctx.waitUntil(this.arm());
    return this.meter({ ok: true as const, rev: this.core.bumpRev() });
  }

  /** RPC from the Worker's cron at each weather tick (index.ts): the wet days into the record (store.ts wetTick). */
  wetTick(real: string[]): string[] {
    return this.meter(this.core.wetTick(real));
  }

  /** RPC from the Worker's cron (index.ts): the nightly jobs not done today (nightly.ts; at 03:00 Tokyo, then from
   *  04:15 each tick's catch-up, `late`): the stored ledgers' check (store.ts ledgerCheck: a drift logged
   *  `ledger.drift`, never fixed), the ended 共有リンク's sweep (share.ts sweep), the island days before yesterday
   *  (store.ts islandPrune, with the old farm_water rows), the shop's old rows and day tallies (ledgerPrune), the
   *  removals past their keep (tombPrune), each prune PRUNE_BATCH rows a run, none over the budget. A job that threw: `do.error`; the day's
   *  counts once, `cron.nightly`, when the last one finishes. */
  async nightly(late = false): Promise<{ ok: true; ran: string[]; failed: string[]; left: string[] }> {
    // (the prunes only once this slot's backup is up: every row they delete is in a dump; and not past the write guard
    // or the read budget, log.ts reads(): each deletes up to PRUNE_BATCH rows a tick, a backlog's catch-up thousands
    // a tick. Till then they're left, and nightlyH shows it)
    const t0 = Date.now();
    const s = await this.archiveState();
    const prune = s.ok === slotOf(Date.now()) && !(await this.budget()).shed;
    const r = this.core.nightly(late, prune, {
      // (once a job a Tokyo day while it keeps failing: nightly.ts failDay; nightlyH carries it on)
      fail: (job, e) => {
        console.warn(`${job}-fail`, errName(e));
        this.log([{ e: 'do.error', l: 3, d: errData(job, e) }]);
      },
      done: (d) => this.log([{ e: 'cron.nightly', l: 1, d }])
    });
    this.ctx.waitUntil(this.jobs.nightly(r, t0).catch((e) => console.warn('jobs nightly', errName(e))));
    return this.meter({ ok: true as const, ...r });
  }

  /** RPC from `/health/log` (index.ts): hours since each nightly job last finished, `nightlyH` the oldest. The read's
   *  time noted (deadman.ts: at most every NOTE_MS, a row each). */
  async nightlyStatus(): Promise<ReturnType<StoreCore['nightlyStatus']>> {
    const now = Date.now();
    if (this.healthReadAt === null) (this.bg.rr++, (this.healthReadAt = (await this.ctx.storage.get<number>(HEALTH_READ)) ?? 0));
    if (now - this.healthReadAt >= NOTE_MS) {
      this.healthReadAt = now;
      this.bg.rw++;
      await this.ctx.storage.put(HEALTH_READ, now);
    }
    return this.meter(this.core.nightlyStatus());
  }
  /** `/health/log`'s last read as noted (null: not read from storage yet in this instance). */
  private healthReadAt: number | null = null;

  /** RPC from the 03:00 cron (index.ts): the alerting's dead-man's switch (deadman.ts), its GitHub calls on the App's
   *  token narrowed to `issues: write`. Not configured (the test copy: no HEALTH_TOKEN, or no App): nothing. */
  async healthWatch(): Promise<DeadmanOut | 'off'> {
    const app = this.ghApp;
    if ((this.env.HEALTH_TOKEN?.trim().length ?? 0) < 32 || !appConfigured(app)) return 'off';
    const storage = this.ctx.storage, now = Date.now();
    const store: TokenStore = { get: () => storage.get(GH_TOKEN_ALERT), put: (v) => storage.put(GH_TOKEN_ALERT, v) };
    let appErr = '';
    const r = await deadmanCheck({
      storage: this.countedStorage,
      now, fetch: (u, i) => fetch(u, i),
      token: async () => (await ghAuth(app, { repositories: ['fitness'], permissions: { issues: 'write' } }, { now, store, onFail: (e) => (appErr = e.code) }))?.token ?? null
    });
    if (r === 'no_token' || r.startsWith('gh_')) this.warn('deadman', new Error(appErr || r));
    else if (r !== 'ok') console.log('deadman', r);
    return this.meter(r);
  }

  /** RPC from each :15/:45 tick (index.ts): the alarm again if it is missing or past due (a lost やること reminder's
   *  back within 30 minutes). Only the alarm's time is read; arm() only then. */
  async armCheck(): Promise<{ armed: boolean }> {
    const at = await this.ctx.storage.getAlarm(), now = Date.now();
    if (at !== null && at > now - ALARM_LATE_MS) return this.meter({ armed: false }, { now: true });
    await this.arm();
    // (logged only when it set one: with nothing due and no daily backup, the test copy's, none is wanted)
    if ((await this.ctx.storage.getAlarm()) !== null) this.log([{ e: 'do.alarm', l: 2, d: at === null ? { why: 'missing' } : { why: 'late', lateS: Math.round((now - at) / 1000) } }]);
    return this.meter({ armed: true }, { now: true });
  }

  /** RPC from the Worker's cron at 03:00 Tokyo (index.ts): the backup is due, so the alarm runs it (on the object's
   *  CPU budget, not the cron's); a failure's retry is the alarm's own. */
  async archiveKick(): Promise<{ due: string }> {
    const s = await this.archiveState();
    const d = due(s, Date.now());
    await this.arm();
    return { due: d };
  }

  /** The one alarm, two duties: the backup (archive.ts: due now, or a failure's retry) and やること's next reminder
   *  (pusher.ts next); set to the earlier, or to the next backup slot's start when neither wants it sooner (so a
   *  missing alarm is always a lost one: armCheck). Each write that moves either calls it. */
  private async arm(): Promise<void> {
    const now = Date.now(), auto = this.auto;
    const s = await this.archiveState();
    const backup = auto ? nextRunAt(s, now) : null;
    let remind: number | null = null;
    try {
      remind = this.pusher.next(now);
    } catch (e) {
      this.warn('remind', e);
    }
    const t = Math.min(backup ?? Infinity, remind ?? Infinity, auto ? nextSlotAt(now) : Infinity);
    const at = await this.ctx.storage.getAlarm();
    if (t === Infinity) {
      if (at !== null) await this.ctx.storage.deleteAlarm();
    } else if (at !== t) await this.ctx.storage.setAlarm(t);
  }

  /** The backups' state (archive.ts), none yet: NO_STATE. */
  private async archiveState(): Promise<ArchiveState> {
    return (await this.ctx.storage.get<ArchiveState>(ARCHIVE)) ?? NO_STATE;
  }

  /** The GitHub App (its/worker/src/ghApp.ts): the backup's, the dead-man's switch's, the jobs' token. */
  private get ghApp() {
    return { appId: this.env.GH_APP_ID, installationId: this.env.GH_APP_INSTALLATION_ID, key: this.env.GH_APP_KEY_RELAY };
  }

  /** The object's storage, each key read or written a row of the next meter's (the jobs' rings, the dead-man's switch). */
  private get countedStorage() {
    const s = this.ctx.storage;
    return {
      get: <T>(k: string) => (this.bg.rr++, s.get<T>(k)),
      put: <T>(k: string, v: T) => (this.bg.rw++, s.put(k, v)),
      delete: (k: string) => (this.bg.rw++, s.delete(k))
    };
  }

  /** The daily backup on its own (ARCHIVE_AUTO not "0"): else only the admin `backup` runs one (the test copy). */
  private get auto(): boolean {
    return this.env.ARCHIVE_AUTO?.trim() !== '0';
  }

  /** The reminders due first (a minute matters to them, pusher.ts tick: never throws), then the backup if it is due
   *  (after 03:00 with today's not up: the cron's kick, a failure's retry, or a reminder's alarm finding it missed),
   *  then the alarm again. */
  async alarm(): Promise<void> {
    await this.pusher.tick(Date.now());
    const s = await this.archiveState();
    if (this.auto && due(s, Date.now()) === 'run') await this.archive(s);
    await this.arm();
    this.meter(null);
  }

  /** RPC from the push routes (pushRoute.ts): the state, a subscription kept or forgotten, a test (pusher.ts). A
   *  subscription may wake a reminder pending for its person: the alarm again. */
  async pushOp(op: PushOp, who: Who, b: Record<string, unknown>): Promise<PushAnswer> {
    const p = this.pusher;
    const r = op === 'subscribe' ? await p.subscribe(who, b) : op === 'unsubscribe' ? await p.unsubscribe(who, b.endpoint) : op === 'test' ? await p.test(who, b.endpoint) : await p.state(who, b.endpoint);
    if (op === 'subscribe' || op === 'unsubscribe') await this.arm();
    return this.meter(r);
  }

  /** The backup now (the alarm's, or the admin `backup`'s with `force`), one at a time; logged; never throws. */
  private archiving: Promise<ArchiveRun> | null = null;
  private archive(s: ArchiveState, force = false): Promise<ArchiveRun> {
    return (this.archiving ??= this.archiveRun(s, force).finally(() => (this.archiving = null)));
  }

  private async archiveRun(s: ArchiveState, force: boolean): Promise<ArchiveRun> {
    const t0 = Date.now();
    // the pictures no custom food names any more, swept first (img.ts imgGc: its counts on the backup's line)
    // (and the trails' photos no standing `hike_pic` names: img.ts HIKE)
    let gc = {};
    for (const k of ['food', 'hike'] as const) {
      try {
        gc = { ...gc, ...this.core.imgGc(k) };
      } catch (e) {
        this.warn(`${IMG_KINDS[k].pre}gc`, e);
      }
    }
    this.meter(null);
    // (GitHub: the App's installation token narrowed to the archive repo's contents)
    const repo = this.env.ARCHIVE_REPO ?? '', storage = this.ctx.storage;
    const app = this.ghApp;
    const narrow = { repositories: [repo.split('/').pop() ?? ''], permissions: { contents: 'write' as const } };
    const store: TokenStore = { get: () => storage.get(GH_TOKEN), put: (v) => storage.put(GH_TOKEN, v) };
    let appErr: { appErr: string; appHttp: number } | null = null;
    const auth = await ghAuth(app, narrow, { now: Date.now(), store, onFail: (e) => (appErr = { appErr: e.code, appHttp: e.status }) });
    const gh = { fetch: (u: string, i: RequestInit) => fetch(u, i), token: auth?.token, repo, tag: this.env.ARCHIVE_RELEASE ?? '' };
    const recipient = this.env.ARCHIVE_RECIPIENT?.trim();
    const r = await runArchive({
      dump: () => {
        const rows = { metrics: 0, events: 0 };
        return { empty: !this.core.dumper.holds('metrics') || !this.core.dumper.holds('events'), pieces: this.core.dumper.dumpText(undefined, rows), rows };
      },
      gh, recipient, now: Date.now
    });
    // the App's token refused (the App suspended, its permissions changed): dropped, so the retry mints another
    if (!r.ok && r.http === 401 && auth) await dropToken(app, narrow, store);
    // the record's rows the run wrote (0: it only reads) and read
    const { rw, rr } = this.rows();
    const next = after(s, r, Date.now());
    await this.ctx.storage.put(ARCHIVE, next);
    await this.arm();
    // then the bots' state (archive.ts runBots), the record's dump already up and its state kept: their outcome only
    // fields of the same line, never its `ok`
    const bots = await runBots({ bots: this.botReads(), gh, recipient, slot: r.slot, now: Date.now });
    const botsBad = BOT_NAMES.some((b) => bots[b] !== 'ok' && bots[b] !== 'none');
    // then トレイル's photos added since the last run (hikeBak.ts: never in the dump), their fields on the same line
    const hph = await runHikePhotos({ sql: this.core.sql, cursor: { get: () => storage.get<ImgCursor>(HPH_CURSOR), put: (c) => storage.put(HPH_CURSOR, c) }, gh, recipient, now: Date.now });
    // (a picture the bundles didn't take: the night a warning as a bot's is, never silent)
    const photosBad = hph.hph !== 'ok' && hph.hph !== 'none';
    const { slot: _slot, ...d } = r;
    await this.jobs.backup({ ok: r.ok, st: r.st, botsBad, photosBad, by: auth?.by }, t0).catch((e) => console.warn('jobs backup', errName(e)));
    this.log([{ e: 'cron.backup', l: r.ok ? (botsBad || photosBad ? 2 : 1) : r.st === 'no_token' ? 2 : 3, d: { ...d, rw, rr, fails: next.fails, ...gc, ...bots, ...hph, ...(auth ? { by: auth.by } : {}), ...(appErr ?? {}), ...(force ? { force } : {}) } }]);
    return r;
  }

  /** The bots' reads through their service bindings (wrangler.toml ITS_BOT, GYM_BOT): its-bot's status with a member's
   *  key (the relay's KEY_A, the one its-bot holds), gym-bot's state with GYM_TOKEN. A missing binding or credential:
   *  that bot is `none`. */
  private botReads(): Partial<Record<'its' | 'gym', (signal: AbortSignal) => Promise<Response>>> {
    const { ITS_BOT, GYM_BOT, KEY_A, GYM_TOKEN } = this.env;
    const get = (svc: Fetcher, url: string, token: string) => (signal: AbortSignal) => svc.fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal });
    return {
      ...(ITS_BOT && KEY_A?.trim() ? { its: get(ITS_BOT, 'https://its-bot/its/status?day=1', KEY_A.trim()) } : {}),
      ...(GYM_BOT && GYM_TOKEN?.trim() ? { gym: get(GYM_BOT, 'https://gym-bot/gym/state', GYM_TOKEN.trim()) } : {})
    };
  }

  /** RPC from `POST /share` (share.ts shareRoute: the gate passed): the visitor's read; a counted visit logged (`share`:
   *  the kind; never the token, the IP or a hash). The rest (a bot, a repeat, gone, busy) say nothing: a flood of
   *  them would spend the log's rows (docs/sharing.md "Guardrails"). `spent`: the friends' day's budget is used up. */
  async shareRead(i: ShareReadIn): Promise<{ status: number; reply: ShareReadReply; spent?: true }> {
    const t0 = Date.now();
    const r = await this.core.share.read(i);
    if (r.why === 'counted') this.log([{ e: 'share', l: 1, d: { op: 'read', kind: r.kind ?? 'other', ok: r.reply.ok, why: r.why, ms: Date.now() - t0 } }]);
    return this.meter({ status: r.status, reply: r.reply, ...(r.spent ? { spent: r.spent } : {}) }, { lazy: true });
  }

  /** RPC from `GET /share/p/…` (share.ts sharePicRoute: the gate passed): a `trails` share's photo (ShareCore.pic).
   *  Unlogged. */
  sharePic(a: SharePicAsk): SharePicOut {
    return this.meter(this.core.share.pic(a), { lazy: true });
  }

  /** RPC from `POST /share/mark` (share.ts shareMarkRoute: the gate and the shape passed): a friend's calendar marks
   *  (ShareCore.mark: its outcomes past the token logged, folded, there), the write guard as writesCached holds it. */
  async shareMark(i: ShareMarkIn): Promise<ShareMarkOut> {
    const w = await this.writesCached();
    const r = await this.core.share.mark(i, w.shed);
    return this.meter({ status: r.status, reply: r.reply, ...(r.spent ? { spent: r.spent } : {}) }, { lazy: true });
  }

  /** The write guard's answer (writes) held WRITES_HOLD_MS from its ask, the ask itself while under way (concurrent
   *  marks share one: the log object asked at most once a minute); the log not answering counts as not shed (and is
   *  held too). */
  private writesHeld: { p: Promise<{ n: number; shed: boolean }>; at: number } | null = null;
  private writesCached(): Promise<{ n: number; shed: boolean }> {
    const now = Date.now();
    if (!this.writesHeld || now - this.writesHeld.at >= WRITES_HOLD_MS) {
      this.writesHeld = { p: this.writes().then((w) => ({ n: w?.n ?? 0, shed: w?.shed === true })), at: now };
    }
    return this.writesHeld.p;
  }

  /** RPC from `/health/log` (index.ts): the friends' reads today and the day's budget (the alert's `shareFull`). */
  shareToday(): ShareToday {
    return this.meter(this.core.share.todayCount());
  }

  /** The places tick under way (one at a time: a slow one never overlaps the next). */
  private placesBusy: Promise<TickOut> | null = null;

  /** RPC from the Worker's cron (index.ts): 行きたい場所's categories (places.ts placesTick); with `got`, places-pull.yml's
   *  answer first (admin places_ingest: the newest, or `full` the whole), logged `cron.places` (placesLog). One at a
   *  time: an answer waits for the tick under way, then is read; the cron's gets that tick's outcome. */
  async placesTick(full = false, got?: ListGot): Promise<TickOut> {
    // (the cron's categories wait out a day over the read budget; places-pull's answer is the admin's, gated there)
    if (!got && (await this.budget()).shed) return { ok: true, full: false, ms: 0 };
    while (this.placesBusy) {
      if (!got) return this.placesBusy;
      await this.placesBusy.catch(() => {});
    }
    this.placesBusy = placesTick({ core: this.core.places, ai: this.env.AI, now: Date.now }, full, got)
      .then((r) => {
        // (an answer's outcome each time; the cron's only when its state changes: places.ts cronLog)
        let ev = got ? placesLog(r) : null;
        if (!got) {
          const c = cronLog(r, this.core.places.state().syncedAt, Date.now(), this.core.places.warned());
          if (c.ev) this.core.places.setWarned(c.st);
          ev = c.ev;
        }
        if (ev) this.log([ev]);
        return this.meter(r);
      })
      .finally(() => {
        this.placesBusy = null;
      });
    return this.placesBusy;
  }

  /** RPC from `GET /places` (places.ts placesRoute). */
  placesRead(since: number | null): { ver: number; body: string } {
    return this.meter(this.core.places.read(since));
  }

  /** RPC from `GET /places/pics`. */
  placesPics(id: string): string[] {
    return this.meter(this.core.places.pics(id));
  }

  /** RPC from `GET /places/status`. */
  placesStatus(): PlacesStatus {
    return this.meter(this.core.places.status());
  }

  /** RPC from `POST /img` and `/himg` (img.ts imgPostRoute): a picture kept, or why not. */
  imgPut(kind: ImgKindName, who: Who, id: string, b: Uint8Array): ReturnType<StoreCore['imgPut']> {
    return this.meter(this.core.imgPut(kind, who, id, b));
  }

  /** RPC from `GET /img/<id>` and `/himg/<id>`: its type and bytes, or null. */
  imgGet(kind: ImgKindName, id: string): ReturnType<StoreCore['imgGet']> {
    return this.meter(this.core.imgGet(kind, id));
  }

  /** The same, with the request's meta for the log's `req` (reqMeta.ts; the Worker times it and sends it). A body that
   *  may be the money's history (`finlog`, or any JSON escape) first asks the read budget (log.ts reads: in memory, no
   *  SQL): its feed is optional, refused `budget` past the shed share (finance.ts history readsShed). */
  apiMeta(text: string): { body: string; meta: ReqMeta } | Promise<{ body: string; meta: ReqMeta }> {
    const keys = { KEY_A: this.env.KEY_A, KEY_B: this.env.KEY_B, KEY_C: this.env.KEY_C };
    this.meter(null);
    const answer = (shed: boolean) => {
      this.core.fin.readsShed = shed;
      return apiWithMeta(this.core, text, (k) => roleOfKey(k, keys), this.rows);
    };
    const escaped = text.includes('\\u');
    // (a keyed `health`, or a body that may be a bulk `events` (more than EVENTS_MAX `"type"`s): today's rows written
    // first, store.ts rowsToday; a phone's batches of EVENTS_MAX never ask)
    const rows = escaped || (text.includes('"health"') && text.includes('"key"')) || (text.includes('"events"') && countOf(text, '"type"') > EVENTS_MAX);
    if (!rows) return text.includes('finlog') ? this.budget().then((b) => answer(b.rshed !== false)) : answer(false);
    return Promise.all([escaped || text.includes('finlog') ? this.budget() : null, this.writes()]).then(([b, w]) => {
      this.core.rowsToday = w && { n: w.n, cap: ROWS_DAY, shedPct: this.writeShedPct };
      this.core.writesShed = w?.shed !== false;
      return answer(b ? b.rshed !== false : false);
    });
  }

  /** Today's rows written (log.ts writes: in memory, no SQL); null: the log not answering (told, as budget). */
  private async writes(): Promise<{ n: number; shed: boolean } | null> {
    try {
      return await logDo(this.env).writes();
    } catch (e) {
      this.warn('budget', e);
      return null;
    }
  }

  /** The write guard's share (log.ts WRITE_SHED_PCT; the test copy's lower, as the log's). */
  private get writeShedPct(): number {
    return Number(this.env.WRITES_SHED_PCT) || WRITE_SHED_PCT;
  }

  /** A signed `/admin` body (storeRoute.ts): `{op, ...}` → its status and JSON reply; `via` the tool's label. */
  async adminSigned(text: string, t: string | null, sig: string | null, via?: string | null): Promise<{ status: number; body: string }> {
    const v = await this.core.signedOp(text, t, sig);
    if ('status' in v) return v;
    // each signed op that changes or exports something in the log (an audit: its name, outcome, the record's rows it
    // wrote and read, its time, the tool); a read (the log's own, the counts, a check without `fix`) only when it
    // fails: reading the log wrote to it (~40 rows a day)
    const op = String(v.op.op);
    // (a check without `fix` only reads; `fincheck {ack}` re-anchors the money log's digest: a write, audited)
    const quiet = !!this.opOf(op)?.quiet || (/check$/.test(op) && v.op.fix !== true && v.op.ack !== true);
    this.meter(null);
    const t0 = Date.now();
    const audit = (st: string, r?: Record<string, unknown>) => {
      // (the op's rows, then the tally's as before: meter)
      const rows = this.rows();
      this.bg.rw += rows.rw;
      this.bg.rr += rows.rr;
      if (quiet && st === 'ok') return;
      const rej = (r?.refused && typeof r.refused === 'object' ? Object.values(r.refused) : []).reduce((n: number, x) => n + (Number(x) || 0), 0);
      // (a forced op, a load over a held ledger: a warning, said as such)
      const force = v.op.force === true;
      this.log([{ e: 'admin', l: st === 'ok' && !force ? 1 : 2, d: { op: isToken(op) ? op : 'other', st, ...(v.by === 'places' ? { by: 'places' } : {}), rw: rows.rw, rr: rows.rr, ms: Date.now() - t0, ...(rej ? { rej } : {}), ...(isToken(via) ? { via } : {}), ...(force ? { force: true } : {}) } }]);
    };
    try {
      const r = await this.admin(v.op);
      audit(r.ok === true ? 'ok' : String(r.error ?? 'refused'), r);
      return this.meter({ status: r.error === 'budget' ? 429 : 200, body: JSON.stringify(r) });
    } catch (e) {
      audit('unavailable');
      // (its class and scrubbed message: a thrown message can quote a row or a body, docs/ops/observability.md)
      return this.meter({ status: 200, body: JSON.stringify({ ok: false, error: 'unavailable', detail: `${errName(e)}: ${scrubMsg(e instanceof Error ? e.message : '')}` }) });
    }
  }

  /** The signed admin ops (relay/scripts/record.ts and the runbook call them), each its gate and its run. */
  private readonly ops: Record<string, AdminOp> = {
    // the real weather, the room's (roomObject.ts wxAdmin): a fetch now, a fixture timeline, or how it is
    wx: { gate: 'essential', run: (o) => room(this.env).wxAdmin(o) },
    // the daily backup now (archive.ts), whether or not today's is up (it replaces it); its outcome
    backup: {
      gate: 'essential', run: async () => {
        const r = await this.archive(await this.archiveState(), true);
        return { ...r, ok: r.ok, state: await this.ctx.storage.get<ArchiveState>(ARCHIVE) };
      }
    },
    // rows per table, the revision, the newest `at`
    counts: { gate: 'essential', quiet: true, run: () => ({ ok: true, counts: this.core.dumper.counts(), rev: this.core.rev(), newest: this.core.newestAt(), schema_v: this.core.schemaV() }) },
    // point-in-time recovery's bookmark now and `ms` ago (default 1 h)
    bookmark: {
      gate: 'essential', run: async (o) => {
        const ms = typeof o.ms === 'number' ? o.ms : 3600_000, storage = this.ctx.storage;
        return { ok: true, now: await storage.getCurrentBookmark(), ago: await storage.getBookmarkForTime(Date.now() - ms) };
      }
    },
    // the record restored to `bookmark` (the object restarts; every phone refetches: a new epoch)
    restore: {
      gate: 'essential', run: async (o) => {
        if (typeof o.bookmark !== 'string') return { ok: false, error: 'bad_request' };
        // from here every request is `unavailable` (retried), never acknowledged: a write kept between this and the
        // restart would be acked and then dropped by the bookmark
        this.core.freeze();
        try {
          await this.ctx.storage.onNextSessionRestoreBookmark(o.bookmark);
        } catch (e) {
          this.core.thaw();
          throw e;
        }
        // the room calls `restored` a few seconds after the restart (a new epoch: every phone refetches); its own
        // storage, since this object's is about to be the bookmark's
        const told = await room(this.env).restoring().then(() => true, (e) => (this.warn('restoring', e), false));
        setTimeout(() => this.ctx.abort('restoring a bookmark'), 200); // after the reply
        return { ok: true, restoring: o.bookmark, note: told ? 'a new epoch follows by itself in a few seconds (counts shows the rev)' : 'the room was not told: after it restarts, run {op:"rev"} so the phones refetch' };
      }
    },
    // a new epoch (every phone drops its cache and fetches everything)
    rev: { gate: 'essential', run: () => ({ ok: true, rev: this.core.bumpRev() }) },
    // 行きたい場所's categories now (the cron's tick; the test copy has no cron): its outcome and the status
    places: { gate: 'write', run: async () => ({ ok: true, tick: await this.placesTick(), status: this.core.places.status() }) },
    // places-pull.yml's fetch of the list (record.ts places-pull: Google refuses the relay's), and the status
    places_ingest: { gate: 'read', quiet: true, run: async (o) => ({ ...(await ingestOp(o, (full, got) => this.placesTick(full, got))), status: this.core.places.status() }) },
    places_status: { gate: 'read', quiet: true, run: () => ({ ...this.core.places.status() }) },
    // places-details.yml's ids (record.ts places-ids): the live places with a Google page, ids and coordinates only
    places_ids: { gate: 'read', quiet: true, run: () => ({ ok: true, ids: this.core.places.ids() }) },
    // the daily scrape's details (record.ts places-details; the seed's): counts answered
    places_details: { gate: 'write', run: (o) => this.core.places.setDetails(o) },
    // the values an ingest held back (a past day's 0: store.ts metrics_held), and one made a row of the history
    held: { gate: 'read', quiet: true, run: (o) => ({ ok: true, rows: this.core.heldRows(typeof o.person === 'string' ? o.person : undefined) }) },
    promote: { gate: 'essential', run: (o) => this.core.promoteHeld(o) },
    // the stored field against the fold of the farm rows (`fix`: the fold's taken)
    shopcheck: { gate: 'write', run: (o) => this.core.shop.shopCheck(o) },
    // a correction of someone's かいがら {id, who, v, note} (a `shop_adjust` row; undone by another of −v)
    adjust: { gate: 'essential', run: (o) => this.core.shop.adjust(o) },
    // an InBody sheet {id, who, date, muscle_kg, smm_kg}: a member's estimates' calibration (store.ts inbody)
    inbody: { gate: 'essential', run: (o) => this.core.inbody(o) },
    // the かいがら as the stored ledgers keep them, the fold beside them, and one set (walletset {id, who, h, note}, logged)
    wallet: { gate: 'read', quiet: true, run: () => this.core.shop.wallets() },
    walletset: { gate: 'essential', run: (o) => this.core.shop.walletSet(o) },
    // the island days before yesterday and the old farm_water rows deleted (`dry`: counted only; store.ts islandPrune)
    island_prune: { gate: 'write', run: (o) => ({ ok: true, ...this.core.shop.islandPrune(o.dry === true) }) },
    // the removals past their keep deleted (`dry`: counted, their ids; store.ts tombPrune)
    tomb_prune: { gate: 'write', run: (o) => ({ ok: true, ...this.core.tombPrune(o.dry === true) }) },
    // やること's lists made one list's items, once (store.ts todoMigrate; `dry`: counted only)
    todo_migrate: { gate: 'write', run: (o) => this.core.todoMigrate(o) },
    // the stored ledgers (ledger.ts): read (`log: who`, its ops, newest first), and the daily check by hand (each
    // against the fold of the rows while kept, and its log's chain)
    ledger: { gate: 'read', quiet: true, run: (o) => this.core.shop.ledgerRead(o) },
    ledgercheck: { gate: 'write', run: () => this.core.shop.ledgerCheck() },
    // the shop's rows and the old day tallies deleted, the stored ledger the record's alone (storeShop.ts ledgerRetire:
    // {confirm: 'retire-ledger-rows', dry?})
    ledger_retire: { gate: 'write', run: (o) => this.core.shop.ledgerRetire(o) },
    // the decor caps' kept counts against the rows' (`fix`: the rows' taken)
    decorcheck: { gate: 'write', run: (o) => this.core.books.decorCheck(o) },
    // the money's nightly check now (finance.ts check; its balance the operator's alone, never logged; `ack`: a
    // drifted digest re-anchored)
    fincheck: { gate: 'write', run: (o) => ({ ok: true, ...this.core.fin.check(o.ack === true) }) },
    // rows that already have their `at` (a dump's) into the record, by its rules (idempotent: what it has is skipped)
    load: {
      gate: 'essential', run: async (o) => {
        const r = this.core.load(o);
        await this.arm();
        return r;
      }
    },
    // the rows a page at a time {limit?, after?, all?} (the backup, docs/ops/runbook.md#9-the-record; `next` the next
    // page's `after`)
    dump: { gate: 'write', run: (o) => ({ rev: this.core.rev(), ...this.core.dumper.dumpPage(o) }) },
    // the custom foods' pictures (img.ts): a page at a time, a dump's in, one set as `who` would (img-set {who, custom,
    // data, ig?, dry?}), the 03:00 sweep now; the same for トレイル's photos (img.ts HIKE; their backup: hikeBak.ts)
    imgdump: { gate: 'read', quiet: true, run: (o) => this.core.imgDump(o) },
    imgload: { gate: 'write', run: (o) => this.core.imgLoad('food', o) },
    'img-set': { gate: 'write', run: (o) => this.core.imgSet(o) },
    imggc: { gate: 'write', run: () => ({ ok: true, ...this.core.imgGc('food') }) },
    himgload: { gate: 'write', run: (o) => this.core.imgLoad('hike', o) },
    himggc: { gate: 'write', run: () => ({ ok: true, ...this.core.imgGc('hike') }) },
    // the log (docs/ops/observability.md; log.ts query, relay/scripts/logs.ts): its events, its health, deletes
    logs: { gate: 'logs', quiet: true, run: async (o) => ({ ok: true, ...(await logDo(this.env).query(o)) }) },
    logstats: { gate: 'logs', quiet: true, run: async () => ({ ...(await logDo(this.env).stats()) }) },
    logpurge: { gate: 'essential', run: async (o) => ({ ...(await logDo(this.env).purge(o)) }) }
  };

  /** A signed op run: refused 429 `budget` past what its gate reads (AdminOp), `bad_request` when it is none. */
  private async admin(o: Record<string, unknown>): Promise<Record<string, unknown>> {
    const op = this.opOf(o.op);
    if (!op) return { ok: false, error: 'bad_request' };
    if (op.gate !== 'essential') {
      const b = await this.budget();
      if (op.gate === 'logs' ? b.logsShed : op.gate === 'read' ? b.rshed : b.shed) return { ok: false, error: 'budget', pct: b.pct };
    }
    return op.run(o);
  }

  private opOf(name: unknown): AdminOp | null {
    return typeof name === 'string' && Object.hasOwn(this.ops, name) ? this.ops[name] : null;
  }
}
