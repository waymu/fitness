// The log's relay events (docs/ops/observability.md): the registry's `r` entries (contract/log.ts: the kinds, the
// rules, the phones' `c` entries), apart so the phones' first load doesn't carry them. The relay (relay/src/log.ts)
// reads the whole registry from here: the phones' and its own. Pure.
import { FARM_REFUSALS } from './farm.ts';
import { cleanFields, LOG_ACTIONS, LOG_EVENTS as PHONE_EVENTS, LOG_STATUS, type Fields, type LogData } from './log.ts';

const RELAY_EVENTS = {
  // rw, rr: the rows the record wrote and read for it (SQLite cursors: the Free plan's 100k rows written a day); kh, on
  // `unauthorized`: the first 4 hex of the SHA-256 of the key it presented (never the key: a stale device, an e2e's
  // fake and a stranger told apart)
  req: { src: 'r', f: { action: LOG_ACTIONS, st: LOG_STATUS, ms: 'n', inB: 'n', outB: 'n', n: 'n', rej: 'n', why: 't', m: 'n', sk: 'n', w: 'n', dup: 'n', exc: 't', pg: 'n', k: ['fin', 'bank'], rw: 'n', rr: 'n', kh: 't', same: 'n', sw: 'n' } },
  // dv: the socket's hello `dev` (this device and tab), as the phone's ws.close says it: one socket joined
  // across the two (with the time)
  "room.close": { src: 'r', f: { code: 'n', secs: 'n', socks: 'n', dv: 't' } },
  // a socket the room closed itself (room.ts shut: these never reach webSocketClose's room.close): its code
  // (4001 unauthorized, 4002 replaced, 4003 no hello or silent, 4004 version), its seconds open, why
  "room.shut": { src: 'r', f: { code: 'n', secs: 'n', why: ['unauthorized', 'replaced', 'nohello', 'silent', 'version', 'other'], dv: 't' } },
  // a message the room dropped (room.ts drop): its kind (as far as it has one), why (unreadable, over the rate limit, a
  // scope or a fruit not the sender's), the drops on that socket folded in since (n); once a socket a minute at most
  "room.drop": { src: 'r', f: { kind: 't', why: ['parse', 'rate', 'scope', 'pick'], n: 'n', dv: 't' } },
  // refusals the Worker answers itself, counted per isolate and said at most once a minute each (the
  // first at once): a socket's (no allowed origin, not a WebSocket, no good admission ticket) and a signed /admin's
  // (a signature of the wrong shape or time, too large, not the keys'); n: since the last line
  "room.refused": { src: 'r', f: { why: ['origin', 'upgrade', 'ticket'], n: 'n' } },
  "admin.refused": { src: 'r', f: { why: ['shape', 'size', 'sig'], n: 'n' } },
  // the keyless public routes' gate (relay/src/gate.ts): refused before any object, the account's day
  // past 60 % of its Worker or DO requests (day) or a network past its minute (net); route: which; n since the last line
  "gate.refused": { src: 'r', f: { why: ['day', 'net'], route: ['share', 'sharep', 'img', 'himg', 'mark'], n: 'n' } },
  // a friends' budget reached (relay/src/share.ts, docs/sharing.md "Guardrails"; warn, once a Tokyo day each): n the
  // requests counted, max the budget. No `what`: the friends' day, every share busy until the day turns; mark: the
  // calendars' writes, every calendar's marks busy; link, pic: one share's reads and marks, a trails share's photos,
  // that share busy
  "share.budget": { src: 'r', f: { n: 'n', max: 'n', what: ['mark', 'link', 'pic'] } },
  // a hello welcomed: the page's build, protocol revision and seat tables (b pr sv), whether its person already had a
  // socket in (re: presence re), the room's sockets, the builds of the others here (bA bB bG)
  "ws.hello": { src: 'r', f: { b: 't', pr: 'n', sv: 't', re: 'b', socks: 'n', bA: 't', bB: 't', bG: 't', dv: 't' } },
  // a weather fetch that failed (warn), and once a Tokyo day (00:15) its health (info): fails since the last good one
  "cron.wx": { src: 'r', f: { ok: 'b', fetched: 'b', fail: 't', hours: 'n', age: 'n', ms: 'n', fails: 'n' } },
  // ボット → Jobs' Cloudflare free tier (relay/src/cfUsage.ts): its GraphQL read failing (warn: timeout, http_<n>, gql,
  // shape, fetch) or well again (info), once per change of state in an isolate
  "cf.usage": { src: 'r', f: { ok: 'b', why: 't', ms: 'n' } },
  // 行きたい場所's tick (relay/src/places.ts placesLog): a change or a whole read (info), a pulled answer refused (error:
  // the last good list kept); the cron's only on a change of state (cronLog): its categoriser failing or the list
  // stale (warn), well again (info); counts only, never a place
  "cron.places": { src: 'r', f: { ok: 'b', full: 'b', why: ['blocked', 'http', 'parse', 'short', 'count', 'coords', 'timeout', 'too_large', 'mass_delete', 'fetch', 'no_list', 'stale'], n: 'n', added: 'n', changed: 'n', gone: 'n', ruled: 'n', ai: 'n', aiFail: 'n', ms: 'n' } },
  // the record's nightly jobs (relay/src/nightly.ts), once a day when the last finishes: the day's ledger drifts, the
  // money check's (fin: 1 drifted), links
  // swept, rows pruned (island days, shop rows + tallies, removals), late: finished by a tick's catch-up
  "cron.nightly": { src: 'r', f: { drift: 'n', fin: 'n', swept: 'n', island: 'n', ledger: 'n', tomb: 'n', late: 'b', ms: 'n' } },
  // the record's daily backup (relay/src/archive.ts): st ok / no_token / empty / github (step, http) / an error's class;
  // its size, rows, the dumps kept and deleted, wall ms (the whole, the dump, the encryption, GitHub's), the record's
  // rows written (0) and read, whose token (by: the GitHub App's, the PAT); then the bots' state (archive.ts runBots): its, gym each ok / none / no_token / http_<n> /
  // bad / github_<step>_<n> / an error's class, their files' kB, its-bot's bookings, the gym state's version, wall ms;
  // appErr, appHttp: why the App's mint failed (its/worker/src/ghApp.ts GhAppError); the bots' counts of
  // the Tokyo day before (their X-Bot-Day header): its-bot's runner reports, those with a scan error, dispatches and
  // those refused, watchdog incidents and alerts, pushes sent and failed; gym-bot's checks, those failed (gymDown: every
  // program), LINE pushes sent and failed, the app's changes
  "cron.backup": { src: 'r', f: { ok: 'b', st: 't', step: 't', http: 'n', kB: 'n', rawkB: 'n', metrics: 'n', events: 'n', kept: 'n', del: 'n', ms: 'n', upMs: 'n', rw: 'n', rr: 'n', fails: 'n', force: 'b', imgDel: 'n', imgLive: 'n', imgDangling: 'n', himgDel: 'n', himgLive: 'n', himgDangling: 'n', hph: 't', hphN: 'n', hphKB: 'n', hphMore: 'n', hphMs: 'n', its: 't', gym: 't', itsKB: 'n', gymKB: 'n', itsN: 'n', gymV: 'n', botsMs: 'n', by: ['app', 'pat'], appErr: ['mint_failed', 'install_missing', 'key_bad'], appHttp: 'n', itsRep: 'n', itsRunErr: 'n', itsDisp: 'n', itsDispFail: 'n', itsInc: 'n', itsAlert: 'n', itsPush: 'n', itsPushFail: 'n', gymChecks: 'n', gymFail: 'n', gymDown: 'n', gymPush: 'n', gymPushFail: 'n', gymActs: 'n', gymViews: 'n', gymPageViews: 'n' } },
  // where: the code that caught it (a cron call's, a nightly job's, the room's, the record's background work: imggc,
  // remind, notify, restored, restoring, alarm, wx); its class and its scrubbed message; warn when it recovers by itself
  "do.error": { src: 'r', f: { where: 't', name: 't', msg: 'msg' } },
  // the record's alarm found lost (missing, or this many s past due) and set again by the cron's armCheck
  "do.alarm": { src: 'r', f: { why: ['missing', 'late'], lateS: 'n' } },
  // a record from before the migrations' ids (relay/src/storeBase.ts migrate): taken as it is up to its schema_v
  "schema.seed": { src: 'r', f: { pre: 'n' } },
  "store.corrupt": { src: 'r', f: { where: ['spend', 'board', 'food', 'tally', 'shop', 'decor', 'pack', 'fin', 'field', 'ledger'] } },
  // the stored ledger (relay/src/ledger.ts): one seeded from the running one (its かいがら, pocket keys, pieces, ずかん
  // keys), and the daily check's part that differs from the running one and the rows (`keys` how many), or a log that
  // doesn't chain, or a kept shop row it refused (`refused`); never fixed by itself
  "ledger.seed": { src: 'r', f: { who: ['A', 'B', 'G'], h: 'n', p: 'n', w: 'n', z: 'n' } },
  // a farm batch's ops the record dropped (relay storeShop.ts farmKept): the first one's reason, how many, how many kept
  "farm.refused": { src: 'r', f: { who: ['A', 'B', 'G'], why: FARM_REFUSALS, n: 'n', kept: 'n' } },
  "ledger.drift": { src: 'r', f: { who: ['A', 'B', 'G'], part: ['h', 'p', 'w', 'g', 'z', 'field', 'chain', 'refused'], stored: 'n', fold: 'n', keys: 'n' } },
  // a signed op's audit (storeObject.ts adminSigned): the reads only when they fail; rw, rr the record's rows written and
  // read by it, ms its time, rej a load's rows refused, via the tool that sent it (scripts/admin.ts: its script and command)
  admin: { src: 'r', f: { op: 't', st: 't', by: ['places'], rw: 'n', rr: 'n', ms: 'n', rej: 'n', via: 't', force: 'b' } },
  "log.cap": { src: 'r', f: { bucket: 't' } },
  // `POST /stt` (relay/src/sttRoute.ts): sizes and times, never the audio or its text
  stt: { src: 'r', f: { ms: 'n', inB: 'n', model: ['turbo'], ok: 'b', err: ['off', 'too_large', 'bad_request', 'capped', 'ai'] } },
  // `POST /img` (relay/src/img.ts): a マイ食品 picture's upload, its size, time and outcome (dup: held already), never its id;
  // `POST /himg` the same for a トレイル photo (k: hike)
  img: { src: 'r', f: { ms: 'n', inB: 'n', ok: 'b', dup: 'b', k: ['hike'], err: ['unauthorized', 'bad_request', 'too_large', 'bad_type', 'bad_dims', 'exif', 'bad_id', 'cap', 'unavailable'] } },
  // 共有リンク (relay/src/share.ts): a link made or changed (`/api`; refused: a bad request or past the caps), a
  // visitor's counted read (`POST /share`; bots, repeats, gone and busy reads say nothing), a calendar link's marks
  // (`POST /share/mark`, op mark: by outcome, ok or why stale, bad, gone (its calendar gone), expired; n the marks folded
  // since the last line, at most one a minute each; an unknown or off token and busy say nothing); never the token,
  // the id, an IP or a hash; a 削除 carries no kind (the link's gone), 全部削除 how many went (n)
  share: { src: 'r', f: { op: ['make', 'set', 'del', 'clear', 'read', 'mark'], kind: ['trips', 'trails', 'calendar', 'other'], ok: 'b', why: ['bad', 'cap', 'live', 'counted', 'stale', 'gone', 'expired'], n: 'n', ms: 'n' } },
  // カレンダー (relay/src/calendar.ts): a calendar made or edited over `/api` (info), its outcome and a refusal's why
  // (cap: past 30 calendars; stale: edited since the editor read it; gone; type: an edit changing its type; bad); never
  // a title or a name. A delete is its req line alone; the keyed marks their req lines (a refusal's why `cal.<detail>`),
  // the friends' `share` op mark
  cal: { src: 'r', f: { op: ['make', 'edit'], ok: 'b', why: ['bad', 'cap', 'stale', 'gone', 'type'] } },
  // `POST /grade` (relay/src/gradeRoute.ts): the sentence's length (inC), the time, the outcome, the verdict and who
  // gave it (the wasei list or the AI), never the sentence or the answer; hedged: a second identical call started
  // (no answer in 2.5 s), won: which call answered first
  grade: { src: 'r', f: { ms: 'n', inC: 'n', ok: 'b', err: ['off', 'too_large', 'bad_request', 'capped', 'ai'], verdict: ['great', 'ok', 'tip'], src: ['ai', 'wasei'], hedged: 'b', won: 'n' } },
  // `POST /hiking` (relay/src/hikeRoute.ts): a YAMAP link read, its outcome, the raw and kept points and the time; never
  // the link, its id or anything of the answer
  "hike.import": { src: 'r', f: { ms: 'n', ok: 'b', err: ['unauthorized', 'bad_request', 'bad_link', 'not_found', 'too_large', 'capped', 'timeout', 'upstream'], pts: 'n', kept: 'n' } },
  // やること's move from lists to one list (relay/src/store.ts todoMigrate, the admin's todo_migrate): counts only
  "todo.migrate": { src: 'r', f: { dry: 'b', lists: 'n', items: 'n', done: 'n', orphans: 'n', cut: 'n', due: 'n', rem: 'n' } },
  // the shared money (relay/src/finance.ts; docs/finance.md), counts only, never an amount, a description or a
  // category: the nightly check (n live entries, drift: the slots' balance or live count not the log's replay; error
  // when it drifts; the links' counts: multi and disagree drift, amt never), the admin's import (rows added, duplicates, refused; dry: counted only), a pairing code minted or redeemed (why: the refusal's)
  "fin.check": { src: 'r', f: { n: 'n', drift: 'b', logN: 'n', ms: 'n', slots: 'n', digest: 'b', head: 't', multi: 'n', disagree: 'n', amt: 'n', uncat: 'n', bad: 'n' } },
  "fin.import": { src: 'r', f: { dry: 'b', added: 'n', dup: 'n', bad: 'n', ms: 'n' } },
  "fin.pair": { src: 'r', f: { op: ['mint', 'redeem'], ok: 'b', why: ['code', 'busy', 'many'] } },
  // やること's reminders and the phones' subscriptions (relay/src/pusher.ts): a push's outcome, a subscription kept,
  // forgotten or dropped (its push service's 404/410), a reminder missed by more than 10 min; `ep` 6 hex of the
  // endpoint's SHA-256, never the endpoint or the item's text
  "todo.push": { src: 'r', f: { op: ['send', 'retry', 'drop', 'skip', 'subscribe', 'unsubscribe', 'test', 'tick'], code: ['ok', 'gone', 'config', 'bug', 'retry', 'expired', 'late'], who: ['A', 'B', 'G'], ep: 't', rem: ['at', 'b10', 'b60', 'eve', 'am'], lang: ['ja', 'en'], status: 'n', reason: 't', lateS: 'n', tries: 'n', ms: 'n', n: 'n', moved: 'b', replaced: 'n', err: 't' } }
} as const satisfies Record<string, { src: 'r'; f: Fields }>;

/** The whole registry: the phones' events and the relay's. @public (relay/src/log.ts) */
export const ALL_LOG_EVENTS = { ...PHONE_EVENTS, ...RELAY_EVENTS };
export type AnyLogEvent = keyof typeof ALL_LOG_EVENTS;
/** @public (relay/src/log.ts) */
export const isLogEvent = (e: unknown): e is AnyLogEvent => typeof e === 'string' && Object.hasOwn(ALL_LOG_EVENTS, e);
/** Any event's payload as the log keeps it (contract/log.ts cleanFields). @public (relay/src/log.ts) */
export const cleanAnyData = (e: AnyLogEvent, d: unknown): LogData => cleanFields(ALL_LOG_EVENTS[e].f, d);
