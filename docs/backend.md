# Island Fund: backend

The record (a Durable Object's SQLite on the relay), the live room and the client's sync. The contract (tables, rows,
replies, bounds): `app/src/lib/contract/api.ts`, shared by the record (`relay/src/store.ts`) and the client; the relay
imports only `contract/` from the app (`deps.test.ts`), plus its-bot's GitHub App and Web Push code
(`its/worker/src/`). Parts and routes: [architecture](architecture.md); operating: [runbook](ops/runbook.md); log and
costs: [observability](ops/observability.md).

## Overview
An append-only log with slots (a later row replaces the earlier). `IslandStore` alone reads and writes it:
authenticates, checks shapes, stamps `at`, appends; the client derives every number. Actions are `event` rows from a
persisted queue; health data comes from each phone's Shortcut (`ingest`). Workers AI routes have day caps
(`STT_DAY_MAX`, `GRADE_DAY_MAX`; `STT_OFF` / `GRADE_OFF` `"1"` turns one off).

<a id="pictures"></a>**Pictures** (`relay/src/img.ts`): phone-made JPEG / WebP without Exif, named by 128 bits of their
SHA-256 (a capability, never logged); read keyless (`GET /img/<id>`, `/himg/<id>`), sent with a key under a day cap:
`food_img` (マイ食品: 384 px square ≤ 64 KB, 100 a person, `IMG_DAY_MAX` 30) and `hike_img` (トレイル: ≤ 1600 px,
≤ 1 MB, 600 a person, `HIMG_DAY_MAX` 300). The 03:00 sweep drops pictures no op names after an hour. `food_img` rides
in the dump, `hike_img` in its own bundles ([runbook §6](ops/runbook.md#6-backups)).

<a id="tabs"></a>
## Tables
`at`: ISO 8601 UTC with ms, strictly increasing; dates `YYYY-MM-DD` (Tokyo). Only `metrics` and `events` sync.

| Table | Columns | Written by |
|---|---|---|
| `metrics` | `at`, `person`, `date`, `metric`, `value` | `ingest`: `steps` · `exercise_min` · `move_kcal` · `stand_min` · `weight` · `body_fat_pct` · `bmi` · `lean_kg` |
| `events` | `at`, `person`, `id`, `type`, `data` (JSON) | `event` / `events`; `id` client-generated |
| `uploads` | `at`, `person`, `status`, `bytes`, `error` | `ingest`'s audit (never the body or key); 60 days |

Side tables (never synced) include カレンダー's `cal` (`months`, `members`, `opts` JSON: `CalOpts`, the type, the theme,
a 空き予定 one's greeting; an old row's `{}` reads as 日程調整) and `cal_mark` (a row a member, `marks` a packed
`CalRow`), `relay/src/calendar.ts`.

## Events
Exactly `EVENT_TYPES` (else `bad_request`); `data` ≤ 20,000 chars (`wnote` 140,000, `hike_trk` 60,000), else
`too_large`. Fields, bounds and merge: the type's `contract/` module; shapes `contract/record.ts`. Ops on the sender's
clock (`decor`, `board`, `food*`, `pack*`, `w*`) are refused past `AHEAD_MS` (a day) ahead. Per-id ops keep the latest
(a stale one acked `duplicate`); a removal's row goes after 60 days (`contract/tomb.ts`).

| type | module | doc / note |
|---|---|---|
| `spend`, `spend_void`, `harvest` | `rules.ts`, `record.ts` | the ベル wallet (no other type touches ベル); a buy's `day` ≤ 14 days back |
| `pref` | `record.ts`, `goals.ts`, `profile.ts` | [below](#pref) |
| `find` | `api.ts FIND_KINDS` | the shared ずかん's first finds |
| `tally`, `tally_back` | `tally.ts` | <a id="tally"></a>a day's catches, each count the larger (`mergeTally`); give-back after a lost race |
| `island` | `island.ts` | a person's part of a [Shared world](#shared-world) day, yesterday to tomorrow (older: acked, not kept) |
| `decor`, `room_save` | `decor.ts`, `tent.ts`, `roomSave.ts` | [layout](island-layout.md#ops-the-record-and-the-relay), [The tent](design.md#the-tent) |
| `board` | `board.ts` | [board.md](board.md) |
| `food*` | `food.ts` | [food-data.md](food-data.md); own entries only, recipes/custom foods shared |
| `sell`, `buy`, `buy_starts`, `sg_reward` | `shop.ts`, `stock.ts`, `owned.ts` | [The shop](design.md#the-shop); `pocket short` / `wallet short`; from `SHARED_FROM` pieces are the island's (a piece anyone bought: `owned`) |
| `shop_adjust` | `shop.ts adjustOf` | <a id="shop-adjust"></a>admin-only かいがら correction `{v, note}` (`record.ts adjust`); undone by −v |
| `farm`, `farm_water`, `wet` | `farm.ts`, `wet.ts` | [farming.md](farming.md#rules-the-records); `wet` from the weather cron |
| `listen`, `eflag`, `eflag_done` | `listen.ts`, `eflag.ts` | [english.md](english.md#progress); `listen` private (`rowsFor`) |
| `inbody` | `bodyEst.ts` | admin-only InBody sheet (`record.ts inbody`) |
| `pack*`, `trip_note` | `pack.ts` | [travel.md](travel.md#packing-list-relay), [private values](travel.md#private-values) |
| `wtask`, `wdone`, `wconf`, `wnote` | `wedding.ts` | [wedding.md](wedding.md#the-record-relay) |
| `todo` | `todo.ts` | [todo.md](todo.md) |
| `hike`, `hike_trk`, `hike_start` | `hike.ts`, `hikeStart.ts` | [hiking.md](hiking.md) |
| `hike_pic`, `hike_cover` | `hikePic.ts` | [hiking.md](hiking.md#photos); another's removal `forbidden`; `hike_pic full` past 300 a person (meta `hpic_live`, recounted after a load or the 03:00 sweep) |
| `check` | `checks.ts` | [daily checks](design.md#daily-checks) |
| `snowboy` | `snow.ts` | [snowballs](design.md#snowballs): one a day (`sb-<d>`), the perfect verdict checked |
| `fin_e`, `fin_t`, `fin_c`, `fin_b`, `fin_r` | `finance.ts` | [finance.md](finance.md#the-record): members only, `fin_b`, `fin_r` owner only (`FIN_AUDIENCE`) |

<a id="pref"></a>**`pref`** `{key, value, person?}` (`PREF_KEYS`): cosmetic (`locale`, `villager*`, `look`, `savedLooks`,
`tentFavs`); goals (`goals.ts` GOALS; each person's own, else `forbidden`); the profile (`sex`, `birth`,
[design](design.md#profile)), **locked**; island-wide `weatherMode`, `seasonLook`. A new type, key or field deploys the
relay first. **The look** ([players.md](players.md), `contract/look.ts`): `look` (unset = いつもの) and `savedLooks`
(≤ 20), read part by part so a broken field falls back alone.

## API
`POST https://island-fund-relay.island-fund-relay.workers.dev/api`, `text/plain` JSON (no preflight), `{key, action,
...}`. Always HTTP 200: `{ok:true, ...}` or `{ok:false, error, detail?}`, `error` ∈ `unauthorized` · `forbidden` ·
`bad_request` · `too_large` · `busy` · `unavailable`. Body ≤ `MAX_BODY_CHARS` (1 MB).

| `action` | Request | Reply |
|---|---|---|
| `ingest` | Shortcut fields ([Ingest](#ingest)) | `{ok, metrics, skipped?, warnings?}` |
| `event` | `id, type, data, base?` | `{ok, duplicate?, ledgers?, field?}` (a repeated `id`: `duplicate`; a `fin_e` / `fin_t` edit whose `base` isn't the slot's data now: `stale`) |
| `events` | `events: [{id, type, data, group?}]` (≤ `EVENTS_MAX`, group ≤ `GROUP_MAX`) | `{ok, results, ledgers?, field?}` |
| `snapshot` | `since?`, `fseq?`, `rev?` (the cache's epoch: another, the head alone), `page?` (≤ `SNAPSHOT_PAGE_MAX`; absent: one page of that many; the phones ask `SNAPSHOT_PAGE`), `after?` | `{ok, me, now, rev, rows, next?, ledgers?, field?}` |
| `uploads` / `whoami` / `health` | (`health`: no key) | last 20 audit rows / `{me, build}` / `{build}` |
| `share_*` | 共有's: [sharing](sharing.md#the-model) (`contract/share.ts`) | |
| `cal_*` | カレンダー: [below](#calendar-api) | |
| `paircode` / `pairredeem` / `finlog` | the money's ([finance](finance.md#api)): a code redeems for the member's own key; `snapshot` `kinds: 'fin'` its rows alone | |

<a id="calendar-api"></a>**カレンダー** (any key): `cal_list` (no marks), `cal_get`, `cal_save` (an edit's `upd` must match and its
type stay, else `type`; a new one makes its link, a 空き予定 one its one member), `cal_del` (its links too), `cal_mark`;
shapes and refusals in `contract/calendar.ts` and `relay/src/calendar.ts`.

<a id="groups"></a>A **group** (the shop's 全部, a room's change) commits all or none (`detail: 'group'`). **Keys:**
`KEY_A`, `KEY_B`, `KEY_C` (guest `G`), one per person (お金's pairing hands out the same), constant-time;
`storeRoute.ts keyGate` refuses keyless calls before the object, save a small (≤ `PAIR_BODY_MAX`) `health` or
`pairredeem`. **Rate:** `RATE_PER_MINUTE` (120) a key, then `busy`; snapshot pages `PAGES_PER_MINUTE` (600).
<a id="revision"></a>**Revision:** `rev`, the epoch (`e1`, …), changes on a restore or `record.ts rev`; a new `rev` or
`me` drops the client's cache (never the queue).

## Ingest
`relay/src/parse.ts` (header: fields, bounds, steps = max of phone and Watch), a line per day
([shortcut §1](ops/shortcut-health-sync.md#1-what-the-shortcut-sends)). **Latest wins:** a row is appended when
(person, date, metric) changes value; a past day's `0` over a higher value is **held** (`metrics_held`) until
promoted ([runbook §9](ops/runbook.md#9-the-record)). All-zero activity = no Watch
([decisions](decisions.md#no-watch-days)).

## Client sync
`lib/sync/` and `lib/store/`: `storage.ts` registers every `island.*` key; `transport.ts post()` never throws;
`cache.ts` keeps rows in IndexedDB segments (`fetchPages` atomic); `model/snapshot.ts` merges by natural key. The
page's other IndexedDB caches (places, food keys, fields, textures, programs) share one kept connection (`lib/idb.ts`:
reopened once if WebKit's storage process dropped it).

### Compaction
`model/compact.ts` drops from the phone's cache what the model no longer reads (`compactKeep.ts`) and removals past
60 days; the record keeps every Health row.

### Write queue
`sync/queue.ts`: `island.queue`, sent in order in `events` batches (halved when the relay refuses a whole batch).
- An event failing `PARK_AFTER` times is parked (`queue.poison`, counted on the sync pill), never dropped; held events
  (`holdMs`, undo) wait.
- `bad_request` / `too_large` drop with a message; `unauthorized` → pairing; others back off.
- `store/view.ts composeModel` shows queued events at once; かいがら is the cached [ledger](#the-ledger) plus unsent rows.
- Two tabs share the queue: a flush holds the `island.queue` Web Lock; /money flushes only its `fin_*` events.
- As the page goes, the queue, a calendar's marks, a share's 削除 (every transport `keepalive` post) and the log send
  within WebKit's 64 KiB in flight (`sync/keepalive.ts`); what doesn't fit waits for the next open (a transport post
  refused so: the `swallow:keepalive.full` counter, no `api.*` event).

<a id="live-sync"></a>
### When it syncs
Launch, show (≤ every 30 s), a sync tap, `online`, and the relay's `changed` ([Push](#push)): flush, then fetch; no
timer poll. Retries and the socket's backoff: `store/live.ts`, `sync/live.ts`. One socket per device and tab (4002
replaces it).

<a id="the-record"></a>
## The record
- **Where:** `relay/src/store.ts` (`StoreCore`) in `IslandStore` (`storeObject.ts`), split into `store*.ts`; tables
  `storeSchema.ts SCHEMA`, `MIGRATIONS` only append.
- **Rules** (`contract/record.ts`): an event id once, forever; slots (`eventSlot`, …); shop prices
  `contract/shopCheck.ts`; out-of-order rows `late` (`LATE_MARGIN_MS`), a loaded one stamped on the record's clock
  (`max(now, lastAt)`: `storedLastAt` reads every table that sets it, the ledger's and the money's logs too).
- **Admin:** `POST /admin`, signed with a secret derived from `KEY_A:KEY_B` (`sign.ts`, 5-minute window, `restore` /
  `rev` / `logpurge` once per signature); `PLACES_KEY` signs `PLACES_OPS` only. Ops:
  [runbook §9](ops/runbook.md#9-the-record).
- **Health rows** are kept forever (`keepMetrics` refuses any statement that would drop one).
- <a id="the-ledger"></a><a id="the-wallet"></a>**The stored ledger** (`relay/src/ledger.ts`, `contract/ledger.ts`):
  rows per person and part (`hp` かいがら + pocket, `w` pieces, `g` games, `z` ずかん; `F|field` plots) with `seq`,
  stepped by each op in its transaction, never below 0 (an `adjust` past the balance is refused `below 0`, so its undo
  never mints). From `SHARED_FROM` a buy reads the others' `w` rows too (a piece anyone owns: `owned`). `ledger_log`
  60 days; `ledgercheck` at 03:00: the log's chain and, while rows are kept, each part against their fold (the pocket
  between the fold with and without give-backs: one after a sale floors at 0). A load never rolls a held ledger back
  (`ledger held`). `F|field` folds the `farm` rows (meta `farm|t6h` names the rules), sent when changed, when `seq` ≠
  the phone's `fseq`, and with every `farm` ack; a refused `farm` says its first op's reason, dropped ops log
  `farm.refused`.
- **Snapshot size:** a year of three is ~50–100k rows (3–6 MB), so it is paged.
- **Restore:** `/api` is `unavailable` until the restart; a new epoch ([runbook §6](ops/runbook.md#6-backups)).

## Live relay
Presence while the app is open; intents only, never the record. `IslandRoom` (`relay/src/room.ts`) at `/room`;
`GET /health` → `{ok, v, versions, sha, t, wx, cronAt}`.
- **Admission:** `ALLOWED_ORIGINS`, subprotocol `island-v1` plus an HMAC ticket (`contract/ticket.ts`); `hello {key,
  since?, beat?, dev?, …}` → `welcome {me, peer, t, rec?, here, gone?, …}`.
- **Close codes:** 4001 bad key, 4002 replaced (by the device's newer socket; an older socket's late hello is the one
  let go), 4003 no hello, 4004 unknown `v` ([decisions](decisions.md#relay-versions-side-by-side)); the phone's 4000
  ping lost, 4010 no welcome.
- **Before the next protocol version:** the room stamps every message with its newest `v` and answers only that
  version's heartbeat text, so two versions in `LIVE_VS` don't yet work side by side: first stamp each socket's
  messages with its own `v` (its attachment's) and answer its heartbeat in its text.
- **Protocol:** `contract/live-protocol.ts` (client `sync/live.ts`); shared-world intents kept for the day, the rest
  presence; an intent with `c` gets `ack {c, t, ok}` after its write. Messages ≤ `MAX_BYTES` (the room's
  `SERVER_BYTES`, `who` and `t` added); a per-socket token bucket. Where a person is inside (`te`) and their line
  (`fi`) ride the socket's attachment, never storage; a hello hears each other person's newest. Heartbeats are
  auto-answered without waking the room; a `beat` socket silent `SILENT_MS` is a ghost, closed (`sweepSilent`; its
  cost: [costs](ops/observability.md#costs)).
- **Measured:** [perf.md](ops/perf.md) "Measuring". Cost: [budget](ops/observability.md#request-budget).

## The real weather
`relay/src/weather.ts` ([design](design.md#weather)): Open-Meteo (JMA, `WX_LAT` / `WX_LON`, no key, CC BY 4.0) on the
:15/:45 cron or a hello; 12 h back, 36 ahead; a bad answer never replaces a good one (`wx-fail`). Phones get `wx` over
the room (`sync/wx.ts`), never the record; admin op `wx`. Tests: `relay/test/weather.test.ts`, `e2e/realweather.spec.ts`.

## Saved places
`relay/src/places.ts`, `contract/places.ts`: the `places` table, the only copy, filled by `places-pull.yml` through
admin `places_ingest` (Google blocks Cloudflare); categories (`PLACE_CATS`) by rules, then Workers AI each tick. Reads
`GET /places[?since=<ver>]`, `/places/pics?id=` ([places](places.md#details)), `/places/status`. Operating:
[runbook](ops/runbook.md#saved-places).

## The guest
A third player, `KEY_C` (unset = none), who `G` ([decisions](decisions.md#the-guest)). One rule (`contract/guest.ts`):
no body data out (`rowsFor`: weight, body fat, BMI, lean, `inbody`, からだ goals) or in (`ingest`, `uploads`
`forbidden`; `guestMayWrite`); no shared money ([finance](finance.md#members-only)). Its ベル wallet earns nothing.
Members draw its villager as `third` (`ui-state/cast.ts`). Tests: `guest.test.ts`, `e2e/guest.spec.ts`.

## Ambient life
Decided per 10-second Tokyo slot from date, slot and shared world, so every phone agrees without a message
(`components/island/ambient.ts`: `slotAt`, `slotRand`, `villagerBeats`, `crittersAt`; `ambientClock.ts relayOffset`).

## Shared world
Every phone shows the same island ([design](design.md#shared-world)): [Ambient life](#ambient-life) plus intents the
room keeps for the day (`RING_MAX`), folded into a `WorldDay` (`sync/world-day.ts`; first claim wins). A lost race
gives the catch back (`lostRace`, `tally_back`); record row `island`. Each phone moves its own villager
(`island/villagerSync.ts`); an offline person's sleeps ([design](design.md#sleep), `ui-state/presence.ts GRACE_MS`).
Test mode: tabs over a BroadcastChannel.

## Push
A write that added rows makes the room send `changed {what, who, at, rev, …}` to every socket (the guest only what it
may see); the phone refreshes after `PUSH_GATHER_MS`. Web Push for やること: `relay/src/pusher.ts`, `VAPID_PUBLIC` +
secret `VAPID_PRIVATE`.

## Service worker
`app/src/service-worker/` (shells: `caches.ts`; cache bounds: `evict.ts`; routes: `paths.ts`), registered late
(`swLate.ts`).
- **Updates** (`ui-state/update.svelte.ts`): a page takes a deploy only at a safe moment: back after 5 min away, before
  its first touch, nothing in hand; on a `COMPAT` break or a lost chunk also as it hides. A worker change must serve the
  previous build's page; deploys keep older hashed files 3 days (`scripts/deploy-keep.ts`).
- **Stores:** the Cache API holds shells, audio, food data, English, fonts, our own food photos (and those not
  uploaded yet), トレイル's photos not uploaded yet, the map's TileJSON and the worker's counters (`counts.ts`); IndexedDB
  (`blobCache.ts`) models, art, tiles, photos; the saved map areas have their own (`lib/offline/store.ts`).
- **Navigations:** this version's shell at once from its cache; the network's page read in the background only to
  learn whether the build is still the deployed one (`launch.ts`).
- **Offline:** what was shown once reads offline (`e2e/offline.spec.ts`); guides, maps and photos are kept as they
  are seen, never prefetched; a saved map area ahead (`lib/offline/`); a chunk with no copy gives up after 10 s
  (`netFallback.ts`).
- Known gap, left: a page open across two deploys (v1 under v3) may miss a never-opened view's chunk offline (v2's
  dedupe kept it only in v2's shell, which v3's dropOlder drops); online the network serves it.

## Tests
`relay/test/` (node:sqlite); the app's queue, cache, sync and store tests; `GOLDEN_UPDATE=1`; `npm run bench`
([perf.md](ops/perf.md) "Budgets").
