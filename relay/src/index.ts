// The live relay (docs/backend.md#live-relay): a Worker that hands browser WebSockets from the allowed origins to one
// Durable Object, the island room (roomObject.ts), which relays each person's intents to the other; the record's and
// the log's objects beside it; the keyed and the public routes; the crons.
import { LIVE_V, LIVE_VS } from '../../app/src/lib/contract/live-protocol.ts';
import type { Who } from '../../app/src/lib/contract/api.ts';
import { admission, originAllowed, roleOfKey } from './auth.ts';
import { IslandRoom, type WxHealth } from './roomObject.ts';
import { IslandStore } from './storeObject.ts';
import { ARCHIVE_CRON } from './archive.ts';
import { isCatchup } from './nightly.ts';
import { IslandLog } from './logObject.ts';
import { adminRoute, apiRoute, pairLimiter } from './storeRoute.ts';
import { logHealthRoute, logRoute } from './logRoute.ts';
import { logDo, record, room, sinkOf } from './objects.ts';
import { STT_DAY_MAX, sttRoute, type SttAi } from './sttRoute.ts';
import { GRADE_DAY_MAX, gradeRoute } from './gradeRoute.ts';
import type { AiModel } from './aiRoute.ts';
import { HIKE_DAY_MAX, hikeRoute } from './hikeRoute.ts';
import { isPushPath, pushRoute } from './pushRoute.ts';
import { IMG_KINDS, imgGetRoute, imgPostRoute } from './img.ts';
import { shareMarkRoute, sharePicRoute, shareRoute } from './share.ts';
import { SHARE_READ_PATH } from '../../app/src/lib/contract/share.ts';
import { CAL_MARK_PATH } from '../../app/src/lib/contract/calendar.ts';
import { placesRoute } from './places.ts';
import { jobsRoute } from './jobs.ts';
import { cfUsage, USAGE_CACHE } from './cfUsage.ts';
import { gateOf, ipOf, netCounter, ShareStop, usageNow, type GateRoute } from './gate.ts';
import { errData, errName, type RelayEvent } from './log.ts';
import type { ReqMeta } from './reqMeta.ts';

export { IslandRoom, IslandStore, IslandLog };

export interface Env {
  ROOM: DurableObjectNamespace<IslandRoom>;
  /** The record (docs/backend.md#the-record): one SQLite-backed object, `idFromName('record')`. */
  STORE: DurableObjectNamespace<IslandStore>;
  /** The log (docs/ops/observability.md): one SQLite-backed object, `idFromName('log')`. */
  LOG: DurableObjectNamespace<IslandLog>;
  /** `1`: the log's off switch (`/log` acknowledges, nothing is kept; the relay sends it nothing). */
  LOG_OFF?: string;
  /** The share of the day's 5M rows read past which optional reads are refused (log.ts SHED_PCT; the test copy's lower). */
  READS_SHED_PCT?: string;
  /** The test copy's share of its own reads while the account's figure isn't known (log.ts LogIO.ownShedPct). */
  READS_OWN_SHED_PCT?: string;
  /** The share of the day's 100k rows written past which the log keeps only errors and the optional work is refused
   *  (log.ts WRITE_SHED_PCT; the test copy's lower: it sees only its own rows). */
  WRITES_SHED_PCT?: string;
  /** The log's day caps as a share of LOG_CAPS (log.ts LogIO.capsPct: the test copy's lower; unset 100). */
  LOG_CAPS_PCT?: string;
  /** The health workflow's token for `/health/log` (a secret: counts only). Unset: no `/health/log`. */
  HEALTH_TOKEN?: string;
  /** Comma-separated page origins allowed to connect (localhost is always allowed). */
  ALLOWED_ORIGINS: string;
  /** The friends' routes' origins (`POST /share`, `POST /share/mark`, `GET /share/p/…` only; docs/sharing.md): the
   *  friends' viewer (umeway.github.io), comma-separated (localhost is always allowed). Never ALLOWED_ORIGINS'. */
  SHARE_ORIGINS?: string;
  /** The friends' requests a Tokyo day (reads, photos and marks), every share's together (share.ts; default
   *  SHARE_DAY_MAX 5,000). */
  SHARE_DAY_MAX?: string;
  /** The person keys (secrets). Unset = nobody gets in. */
  KEY_A?: string;
  KEY_B?: string;
  /** The guest's key (docs/backend.md#the-guest): a secret like the others; unset = no guest. */
  KEY_C?: string;
  /** The places pull's own admin secret (sign.ts placesSecret: places ops only; GitHub's RELAY_PLACES_KEY). Unset: off. */
  PLACES_KEY?: string;
  /** Where the real weather is fetched for (weather.ts): central Tokyo, by the 東京 AMeDAS station. */
  WX_LAT?: string;
  WX_LON?: string;
  /** Workers AI (`/stt`, sttRoute.ts; `/grade`, gradeRoute.ts); `*_OFF` `1`: refused; `*_DAY_MAX`: a role's calls a UTC day. */
  AI?: SttAi & AiModel;
  STT_OFF?: string;
  STT_DAY_MAX?: string;
  GRADE_OFF?: string;
  GRADE_DAY_MAX?: string;
  /** `POST /img` (img.ts): a role's uploads a UTC day (default IMG_DAY_MAX). */
  IMG_DAY_MAX?: string;
  /** `POST /himg` (img.ts HIKE): a role's トレイル photo uploads a UTC day (default HIMG_DAY_MAX; a photo is two). */
  HIMG_DAY_MAX?: string;
  /** The daily backup (archive.ts): the private repo (`owner/name`), its release's tag, the age recipient (public), and
   *  GitHub's token: the GitHub App's (its/worker/src/ghApp.ts: its ID, installation ID and the relay's private key,
   *  PKCS#8 PEM, secrets; narrowed to that repo's contents). Unset: no backup. `ARCHIVE_AUTO` "0": none on its own (the 03:00 slot never armed: the test copy's),
   *  the admin `backup` still runs one. */
  ARCHIVE_AUTO?: string;
  ARCHIVE_REPO?: string;
  ARCHIVE_RELEASE?: string;
  ARCHIVE_RECIPIENT?: string;
  GH_APP_ID?: string;
  GH_APP_INSTALLATION_ID?: string;
  GH_APP_KEY_RELAY?: string;
  /** The bots' state in the same backup (archive.ts runBots): service bindings to its-bot and gym-bot (wrangler.toml;
   *  unset in the test copy: `none`), and gym-bot's GYM_TOKEN (a secret, the same value as gym-bot's) for its
   *  `/gym/state`; its-bot's `/its/status` takes KEY_A. */
  ITS_BOT?: Fetcher;
  GYM_BOT?: Fetcher;
  GYM_TOKEN?: string;
  /** やること's reminders (pusher.ts): Web Push's VAPID pair, its-bot's same one (its/README.md "Keys"): the public
   *  key a var (wrangler.toml), the private scalar a secret. Either missing: push is off. */
  VAPID_PUBLIC?: string;
  VAPID_PRIVATE?: string;
  /** ボット → Jobs' Cloudflare free tier (cfUsage.ts): a token with Account Analytics read only (a secret). Unset:
   *  the page says `no_token`. */
  CF_ANALYTICS_TOKEN?: string;
  /** The deployed commit (scripts/deploy.sh `--var COMMIT:<short sha>`; `-dirty`: the test copy from a dirty tree). */
  COMMIT?: string;
}




export default {
  /** At 03:00 Tokyo (ARCHIVE_CRON): the record's backup and its nightly jobs only. At :15 and :45: the real weather when
   *  it's due (IslandRoom weatherTick), the wet days, the places' categories, the record's alarm checked and, from
   *  04:15, the nightly jobs not done today (nightly.ts; the health workflows' dispatch is its-bot's: its/worker
   *  dispatch.ts). */
  async scheduled(ev: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const t0 = Date.now();
    const log = sinkOf(env, (p) => ctx.waitUntil(p));
    /** A record call off the tick's path; its failure the log's do.error `where`. */
    const kick = (where: string, p: Promise<unknown>) => p.then(
      () => {},
      (e) => {
        console.warn(`${where}-fail`, errName(e));
        log([{ e: 'do.error', l: 3, d: errData(where, e) }]);
      }
    );
    // 03:00 Tokyo: the record's backup and then the bots' state, on its own alarm (archive.ts; storeObject.ts
    // archiveKick), and the nightly jobs (storeObject.ts nightly: the ledgers' check, the 共有リンク sweep, the prunes);
    // nothing else
    if (ev.cron === ARCHIVE_CRON) {
      const store = record(env);
      ctx.waitUntil(kick('backup', store.archiveKick()));
      ctx.waitUntil(kick('nightly', store.nightly(false)));
      // (the alerting's dead-man's switch: /health/log unread for 3 h opens an issue, deadman.ts)
      ctx.waitUntil(kick('deadman', store.healthWatch()));
      return;
    }
    // the record's alarm again if it was lost (やること's reminders), and from 04:15 the nightly jobs not done today
    ctx.waitUntil(kick('armcheck', record(env).armCheck()));
    if (isCatchup(ev.scheduledTime)) ctx.waitUntil(kick('nightly', record(env).nightly(true)));
    // 行きたい場所's categories (storeObject.ts placesTick: logged there; the list itself is places-pull.yml's)
    const places = record(env).placesTick();
    ctx.waitUntil(kick('places', places));
    const wx = room(env).weatherTick(false, true);
    // ボット → 定期処理 (jobs.ts): the tick's outcomes kept, one put, once the weather and the places are done
    ctx.waitUntil(kick('jobs', Promise.allSettled([wx, places]).then(([w, p]) => record(env).jobsTick({
      t: ev.scheduledTime, ms: Date.now() - t0,
      wx: w.status === 'fulfilled' ? { ok: w.value.ok, fetched: w.value.fetched, fail: w.value.fail } : null,
      places: p.status === 'fulfilled' ? { ok: p.value.ok, why: p.value.why, ai: p.value.ai, aiFail: p.value.aiFail } : null
    }))));
    ctx.waitUntil(
      wx.then(
        (r) => {
          // the log's `cron.wx`: a fetch that failed, and the weather's health once a Tokyo day (00:15; 46 ok fetches a
          // day said nothing a reader used). A warn once it fails twice running (an hour's fetch missed) or the hours kept
          // run thin: a single timeout heals at the next tick, the phones none the wiser (it was every WRN of a day).
          if ((r.fetched && !r.ok) || isWxDaily(ev.scheduledTime)) {
            const l = r.ok || (r.health.fails < 2 && r.health.hours >= 12) ? 1 : 2;
            log([{ e: 'cron.wx', l, d: { ok: r.ok, fetched: r.fetched, fail: r.fail, hours: r.health.hours, age: r.health.age, fails: r.health.fails, ms: Date.now() - t0 } }]);
          }
          // the wet days into the record (the fields' rain: store.ts wetTick), every tick (the game mode's too)
          return kick('wet', record(env).wetTick(r.wet).then((kept) => void (kept.length && console.log('wet', kept.join(',')))));
        },
        (e) => {
          console.warn('wx-fail', errName(e));
          log([{ e: 'cron.wx', l: 3, d: { ok: false, fetched: false, fail: errName(e), ms: Date.now() - t0 } }]);
        }
      )
    );
  },
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const logObj = () => logDo(env);
    const log = sinkOf(env, (p) => ctx.waitUntil(p));
    // the keyed routes' common env: the app's origins, whose a key is, the log; `cap`: a role's calls a UTC day (log.ts
    // spend, false when spent or the log failing)
    const keyed = { allowed: env.ALLOWED_ORIGINS ?? '', roleOf: (k: unknown) => roleOfKey(k, env), log, now: Date.now };
    const cap = (prefix: string, max: number) => (r: Who) => logObj().spend(`${prefix}:${r}`, max).catch(() => false);
    if (url.pathname === '/health') {
      // the real weather's age (the runbook, the smoke test): never in the way of the health itself; asked of the room
      // at most once a minute per isolate (an anonymous URL: a flood spends Worker requests, not the room's)
      const now = Date.now();
      if (!wxSeen || now - wxSeen.at > WX_HEALTH_MS) {
        const r = await room(env).wxHealth().catch(() => null);
        wxSeen = { at: now, wx: r && (({ cronAt: _c, ...w }) => w)(r), cronAt: r?.cronAt ?? null };
      }
      // (`cronAt`: the :15/:45 cron's last weather tick, ms; health.yml errors when it is over 2 h old)
      const { wx, cronAt } = wxSeen;
      return Response.json({ ok: true, v: LIVE_V, versions: LIVE_VS, sha: env.COMMIT ?? null, t: Date.now(), wx, cronAt }, { headers: { 'Cache-Control': 'no-store' } });
    }
    // (a keyless `health` that answered ok, the health workflow's every 30 min: no row, ~60 a day that said nothing)
    if (url.pathname === '/api') return apiRoute(req, keyed.allowed, () => record(env), (m, ms) => (m.action === 'health' && m.st === 'ok') || log([reqEvent(m, ms)]), { KEY_A: env.KEY_A, KEY_B: env.KEY_B, KEY_C: env.KEY_C }, pairIp);
    if (url.pathname === '/log') return logRoute(req, { ...keyed, off: env.LOG_OFF === '1' }, logObj);
    if (url.pathname === '/stt') return sttRoute(req, { ...keyed, off: env.STT_OFF === '1', spend: cap('stt', Number(env.STT_DAY_MAX) || STT_DAY_MAX), ai: env.AI });
    // the keyless public routes' gate (gate.ts): the account's day, then the network's minute, before any object
    const gated = (route: GateRoute, path: 'share' | 'sharep' | 'img' | 'himg' | 'mark') => (ip: string) => {
      const out = publicGate(env, ctx, log)(route, ip);
      if (out) refusal('gate.refused', out === 503 ? 'day' : 'net', log, undefined, path);
      return out;
    };
    // the pictures (img.ts IMG_KINDS): マイ食品's `/img`, トレイル's photos' `/himg`, each its own table, caps and day's count
    for (const k of Object.values(IMG_KINDS)) {
      if (url.pathname === `/${k.pre}`) return imgPostRoute(req, { ...keyed, spend: cap(k.pre, Number(env[k.dayVar]) || k.dayMax), put: (r, id, b) => record(env).imgPut(k.name, r, id, b), kind: k });
      if (url.pathname.startsWith(`/${k.pre}/`)) return imgGetRoute(req, url.pathname.slice(k.pre.length + 2), { allowed: keyed.allowed, get: (id) => record(env).imgGet(k.name, id), gate: (r) => gated('img', k.pre)(ipOf(r)) });
    }
    if (url.pathname === '/grade') return gradeRoute(req, { ...keyed, off: env.GRADE_OFF === '1', spend: cap('grade', Number(env.GRADE_DAY_MAX) || GRADE_DAY_MAX), ai: env.AI });
    if (url.pathname === '/hiking') return hikeRoute(req, { ...keyed, spend: cap('hike', HIKE_DAY_MAX), fetch: (u, i) => fetch(u, i) });
    if (isPushPath(url.pathname)) return pushRoute(req, url.pathname, { ...keyed, op: (op, who, b) => record(env).pushOp(op, who, b) });
    if (url.pathname === '/places' || url.pathname === '/places/pics' || url.pathname === '/places/status') {
      const store = record(env);
      return placesRoute(req, url.pathname, { ...keyed, read: (s) => store.placesRead(s), status: () => store.placesStatus(), pics: (id) => store.placesPics(id) });
    }
    if (url.pathname === '/jobs') {
      return jobsRoute(req, {
        ...keyed, read: () => record(env).jobsRead(),
        usage: () => cfUsage(USAGE_CACHE, { now: Date.now, fetch: (u, i) => fetch(u, i), token: env.CF_ANALYTICS_TOKEN, log: (e) => log([e]) })
      });
    }
    // the friends' routes (docs/sharing.md): their own origins, the isolate's stop for the day, then the gate; a record
    // call that throws (answered busy 503) logged
    if (url.pathname === SHARE_READ_PATH) return shareRoute(req, env.SHARE_ORIGINS ?? '', friendRpc('share.read', log, (i) => record(env).shareRead(i)), gated('share', 'share'), shareStop);
    if (url.pathname === CAL_MARK_PATH) return shareMarkRoute(req, env.SHARE_ORIGINS ?? '', friendRpc('share.mark', log, (i) => record(env).shareMark(i)), gated('mark', 'mark'), shareStop);
    if (url.pathname.startsWith('/share/p/')) return sharePicRoute(req, env.SHARE_ORIGINS ?? '', (a) => record(env).sharePic(a), gated('img', 'sharep'), shareStop);
    // (with the saved places' list's age, hours: places-pull.yml is its only reader, its-bot's dispatch its only trigger
    // that runs; -1 never pulled)
    // (and the nightly jobs' ages, hours: nightlyH the oldest, -1 one never done; storeObject.ts nightlyStatus)
    if (url.pathname === '/health/log') return logHealthRoute(req, env.HEALTH_TOKEN, logObj, async () => {
      const store = record(env);
      const [s, n, sh] = await Promise.all([store.placesStatus(), store.nightlyStatus(), store.shareToday()]);
      // (shareFull: the friends' day's budget reached, docs/sharing.md "Guardrails")
      return { placesH: s.syncedAt ? Math.floor((Date.now() - s.syncedAt) / 3_600_000) : -1, ...n, shareFull: sh.n >= sh.max };
    });
    if (url.pathname === '/admin') return adminRoute(req, () => record(env), { KEY_A: env.KEY_A, KEY_B: env.KEY_B, PLACES_KEY: env.PLACES_KEY }, Date.now, (why) => refusal('admin.refused', why, log));
    if (url.pathname !== '/room') return new Response('not found', { status: 404 });
    if (!originAllowed(req.headers.get('Origin'), keyed.allowed)) return refusal('room.refused', 'origin', log, new Response('forbidden', { status: 403 }));
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return refusal('room.refused', 'upgrade', log, new Response('expected a WebSocket', { status: 426 }));
    const adm = await admission(req, env, Date.now());
    if (!adm) return refusal('room.refused', 'ticket', log, new Response('forbidden', { status: 403 }));
    return room(env).fetch(adm);
  }
} satisfies ExportedHandler<Env>;

/** The cron tick that says the weather's health (00:15 Tokyo, 15:15 UTC). */
const isWxDaily = (t: number): boolean => Math.floor((t % 86_400_000) / 60_000) === 15 * 60 + 15;

/** `/health`'s weather as the room last said it (per isolate), and how long that holds. */
let wxSeen: { at: number; wx: WxHealth | null; cronAt: number | null } | null = null;
const WX_HEALTH_MS = 60_000;
/** Pairing redeems a minute per address, counted in the isolate (storeRoute.ts pairLimiter). */
const pairIp = pairLimiter();

/** The public routes' limits a network a minute, and the gate (gate.ts), per isolate. */
const netLimits = { share: netCounter(), img: netCounter(), mark: netCounter() };
function publicGate(env: Env, ctx: ExecutionContext, log: (evs: RelayEvent[]) => void) {
  return gateOf(netLimits, () => usageNow(USAGE_CACHE, { now: Date.now, fetch: (u, i) => fetch(u, i), token: env.CF_ANALYTICS_TOKEN, log: (e) => log([e]) }, (p) => ctx.waitUntil(p)), Date.now);
}
/** The friends' routes' stop for the day, per isolate (gate.ts ShareStop). */
let shareStop = new ShareStop();

/** The refusals the Worker answers itself, counted per isolate (event, why and route): the first said at once, the
 *  rest at most once a minute (the count since the last line), so a flood costs the log one row a minute, not one each. */
const refused = new Map<string, { n: number; at: number }>();
const REFUSED_MS = 60_000;
function refusal<T>(e: 'room.refused' | 'admin.refused' | 'gate.refused', why: string, log: (evs: RelayEvent[]) => void, res?: T, route?: string): T {
  const k = `${e}|${why}|${route ?? ''}`, now = Date.now(), c = refused.get(k) ?? { n: 0, at: 0 };
  c.n++;
  if (now - c.at >= REFUSED_MS) {
    log([{ e, l: 2, d: { why, n: c.n, ...(route ? { route } : {}) } }]);
    c.n = 0;
    c.at = now;
  }
  refused.set(k, c);
  return res as T;
}
/** A friends' route's record call (share.ts friendAnswer answers its throw busy 503): the throw logged warn `do.error`
 *  at `where` (`share.read`, `share.mark`: its class and scrubbed message), then thrown on. */
function friendRpc<A, R>(where: string, log: (evs: RelayEvent[]) => void, call: (a: A) => Promise<R>): (a: A) => Promise<R> {
  return async (a) => {
    try {
      return await call(a);
    } catch (e) {
      log([{ e: 'do.error', l: 2, d: errData(where, e) }]);
      throw e;
    }
  };
}

/** Tests: forget the counts (and the gate's, and the friends' stop). */
export const resetRefused = (): void => {
  refused.clear();
  netLimits.share = netCounter();
  netLimits.img = netCounter();
  netLimits.mark = netCounter();
  shareStop = new ShareStop();
};

/** An `/api` request as the log's `req` (reqMeta.ts): warn when refused, error when the record failed. */
function reqEvent(m: ReqMeta, ms: number): RelayEvent {
  const { role, rid, sid, ...d } = m;
  const l = m.st === 'unavailable' ? 3 : m.st === 'ok' && !m.rej ? 1 : 2;
  return { e: 'req', l, role, rid, sid, d: { ...d, ms } };
}

