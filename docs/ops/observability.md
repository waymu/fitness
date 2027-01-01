# Observability: the log, its reader, the alert

What the phones and the relay log, how to read it, and what the relay costs against the Free plan. Code:
`contract/log.ts` (schema, the phones' registry), `logRelay.ts` (the relay's events), `sync/log.ts` (phone),
`relay/src/log.ts` · `logRoute.ts` · `reqMeta.ts` · `logObject.ts`, `relay/scripts/logs.ts` (reader).

## Pieces
| Piece | Holds | Kept | Read with |
|---|---|---|---|
| **The log** (`IslandLog`, binding `LOG`) | phone events (`src c`) and the relay's (`src r`) | 30 days | `npm run logs` (signed `/admin` op `logs`) |
| **Workers Logs** (no invocation logs) | the relay's `console` lines | 3 days | dashboard; `npx wrangler tail` |
| **`/health/log`** (`HEALTH_TOKEN`) | counts only | — | `health.yml` ([The alert](#the-alert)) |

Not used: Logpush, Analytics Engine, the record's SQLite, invocation logs ([decisions](../decisions.md)).

## The event
`POST /log` (text/plain JSON, `keepalive` when leaving; the batch format: `contract/log.ts`). Stored: `id`, `ct`
(phone clock), `lvl` (0 debug · 1 info · 2 warn · 3 error), `ev` (a registry name, else dropped), `src`, `role` (from
the key, never kept), `sid` (session), `rid` (request: joins `api.*` to the relay's `req`), `q`, `build`, `os`, `d`
(only the registry's fields).

**What we log.** Every event, level and field is in `LOG_EVENTS` (`contract/log.ts` for the phones, `logRelay.ts` for
the relay, off the phones' first load). Names are `area.verb` / `area.noun`, never renamed. Error = lost data or a
bug; warn = degraded or refused; info = lifecycle and samples. An ok path is sampled (`api.ok`: 10 %, plus every call
≥ `API_SLOW_MS` 1 s, weighed back in the report) or a daily summary. Routine failures are `swallow:<name>` counters,
user actions `act:<name>`; `api.*` carry the request's timing phases (`sync/apiLog.ts`).

**Never logged:** keys, health values, food names, board text, names, e-mails, URL queries or fragments, IPs, user
agents, the record's `detail` / `warnings`. `js.error` messages are scrubbed (120 chars), stacks cut to four frames.
Tests: `contract/log.test.ts`, `relay/test/log.test.ts` ("privacy"), `sync/log.test.ts`, `e2e/log.spec.ts`. Only the
signed `/admin` ops (`logs`, `logstats`, `logpurge`) read the log.

## The phone
`sync/log.ts` (its header: caps, timings): a ring persisted to `island.log`, capped a session and a UTC day (`DAY_MAX`
900), drops counted (`log.drop`); batches kept till acked; errors flush in 5 s, warnings in 30 s, info at hide (within
the 64 KiB keepalive budget it shares with the transport's keepalive posts, `sync/keepalive.ts`). Errors carry
`sheet`. Off in the demo and under automation (unless `?log=on`).

## The relay
- `POST /log`: origin, size and key checked before the object; a capped role is answered by the Worker till midnight
  UTC; `LOG_OFF=1` acks and keeps nothing. **Caps** (UTC day, `LOG_CAPS`): a phone 1,000, the relay's own 4,000,
  8,000 in all; past one, `log.cap` once. Retention: `relay/src/log.ts` header.
- `req` for each `/api` request (`reqMeta.ts`; not a keyless `health`) and each `admin` op that changes or exports. A
  fast ok `ingest`, `event(s)` or `snapshot` is kept 1 in 10 per action, weighed `sw` (row budgets count rows whole),
  so most `--rid` joins of such a call find no relay row.
- Refusals `room.refused`, `admin.refused`, `gate.refused`, each ≤ a line a minute; the gate (`relay/src/gate.ts`)
  sheds the keyless `/share`, `/share/p`, `/img/<id>`, `/himg/<id>` before any object past 60 % of the account's
  Worker or DO requests (`day`) or a network's minute (`net`).
- Failures: warn `do.error` (recovered); error for a cron's or job's (a job's once a day), scrubbed `msg`; `do.alarm`
  a lost alarm. `dv` joins `ws.hello`, `room.*`, `ws.close`.
- By area: `share` (a link changed, a counted visit, a calendar link's marks: `op: mark` by outcome, `n` folded a
  minute), `share.budget` (`what`: none the friends' day, `mark`, `link`, `pic`; [sharing](../sharing.md#guardrails));
  `do.error` `share.read` / `share.mark` (a friends' route's record call threw: busy) and `share.trips` / `share.trails`
  / `share.calendar` (a snapshot not built: gone); `cal` (a calendar made or edited: `ok`, `why` bad · cap · stale ·
  gone · type; a delete and the keyed marks are their `req` alone, a refusal's `why` `cal.<detail>`); `cron.backup`
  (the App's mint failure, the bots' counts); `cron.places`; `cf.usage` (Jobs' usage read); `fin.import`, `fin.pair`
  (counts only), `req` `forbidden` `why: 'fin'` (a guest at the money's gate); `cron.nightly` (`nightly.ts`: ledger
  check, `fin.check` [money check](../finance.md#the-nightly-check), link sweep, prunes).
- **The bare pages** (`/money`, `/gym`, the friends' viewer) have no log of their own, by design: the report's "Bare
  pages" table reads them from `req`'s `k` (`fin` the /money app and desk, `bank` the desk's lines), gym-bot's
  `gymViews` / `gymPageViews` on `cron.backup`, and `share` (`op: read` the visits, `op: mark`'s `n` the marks).

## Reading
From `relay/`. Keys come from `KEYS_FILE` or `~/.config/island-fund/keys` (`.smoke-keys` with `--test`). Times: `90m`,
`2h`, `7d`, ISO or ms; printed in Tokyo time. Reading over ~50k rows needs `--force`.
```sh
npm run logs -- --since 2h --level warn                    # newest last; --limit 200 (≤ 1000)
npm run logs -- --since 1d --event js.error --person A     # an event or a prefix (--event api.)
npm run logs -- --rid <rid>                                # one request; --sid <sid>: one session
npm run logs -- report --since 1d [--os ios]               # the summary (--help: all options)
npm run logs -- stats                                      # the alert's numbers
npm run logs -- purge --before … [--person A]              # delete before 30 days
```
**Investigating:** `stats` (incl. `rowsPct`, `rowsReadPct`), then `report --since 1d` (what fails, for whom, since
which build), then `--level warn`, `--sid`, `--rid`; live: `npx wrangler tail`. Keep `--since` to a day (a report reads
every row of its window; each scan prints its rows-read estimate first, on stderr). Off switch: `LOG_OFF = "1"` in
`[vars]`, deploy.

The report's performance and "Storage" tables count only the phones' Home Screen app: a Mac's rows, a desktop
`/editor` tab's and a Safari tab's are left out (by the session's `app.open` `route` / `pwa`; `storage.use` carries
both itself).

## The alert
`health.yml` ([runbook §0](runbook.md#0-scheduled-work), §2) reads `/health/log` and opens `alert` when, in the last
6 h, any of these holds:
- errors > 20, `unavailable` > 5, a cap reached, the day's events > 50 % of the cap;
- rows written or read > 50 % of the Free plan's (the account's, every object's, once Cloudflare has said);
- any data-integrity event (`crit6h`: a phone's write dropped or parked, `store.corrupt`, `ledger.drift`, a job's
  `do.error`);
- the oldest event > 32 days; no backup or nightly in 30 h (`backupH`, `nightlyH`); the places list unpulled 3 h
  (`placesH`);
- the money check drifted (`finDrift`); the friends' daily budget reached (`shareFull`);
- the relay, record or site down;
- the friends' site unpublished 3 days (`umeway_publish_stale`, [runbook §14](runbook.md#14-the-friends-site)): the
  issue only, the run stays green;
- a run of this repo queued over an hour, not a known ghost (`stuck_runs`, [runbook §2](runbook.md#2-check-the-backend)):
  the issue only.

A green run closes it. Token: `openssl rand -hex 32` → `npx wrangler secret put HEALTH_TOKEN` (and `--env test`),
`gh secret set HEALTH_TOKEN`.

**Who watches the alert:** the relay notes each `/health/log` read (`health|read`, ≤ every 30 min). Its 03:00 cron
opens `Ops: alerting: no health run in 3 h` when the last read is older (`relay/src/deadman.ts`, the App's token
narrowed to `issues: write`; one issue, commented each night, closed by a fresh read). Its GitHub calls time out after
10 s (`relay/src/gh.ts`). Failures: `do.error` `where: deadman` (`no_token`, the App's mint error, `gh_<status>`:
`gh_403` the App lacks Issues).

## Costs
### The rows-read budget (the account's 5M a day)
Past 5M every Durable Object throws until midnight UTC (the phones go offline). Heavy readers: long log scans, the
record, smokes against the test copy (same quota: keep them to a few rows).
- **The guard** (log.ts `reads`) watches the account's rows read: Cloudflare's last figure (GraphQL, every 10 min)
  plus this copy's own since. Production sheds at `SHED_PCT` 75, the test copy at `READS_SHED_PCT` 60 (it yields
  first); without the account figure (no `CF_ANALYTICS_TOKEN`: the test copy) on its own reads at
  `READS_OWN_SHED_PCT` 20.
- Shed: optional admin ops get **429 `budget`** (all but storeObject.ts's `essential`), the places tick waits,
  `/health/log` skips its scan (`shed`); `logs` also stops past `LOG_READS_MAX` (2M of the log's own). The phones'
  `/api`, ingest and the room are never refused. A `logs` page seeks to its cursor (log.ts `query`).
- Per object: GraphQL `durableObjectsPeriodicGroups` (never print the token). At a glance: ボット → Jobs → **Daily
  limits (Cloudflare)** (cached 10 min; amber 60 %, red 85 %: [bots.md](../bots.md)).

### The rows-written budget (the account's 100k a day)
A slot op writes ~11–12 rows: the new row and its 4 index entries, its `ids` row, the replaced row and its 4 entries
deleted (storeBase.ts). **A new index writes a row per existing row**
([decisions](../decisions.md#the-events-schema-is-frozen)). An editor session writes ~6k an hour; places-details ~3.5k a
run.
- **The guard** (log.ts `writes`, `WRITE_SHED_PCT` 80; test copy `WRITES_SHED_PCT` 20) uses the account's count, else
  the log's own. Shed: the log keeps only errors, optional writing admin ops get **429 `budget`**, `/health/log` says
  `wshed`; the phones' writes go on.
- **Bulk writes** (an `events` group past `EVENTS_MAX` 50: the desk's import, a tool's) are refused **`budget`** past
  the guard or when the log doesn't answer; a phone's batch never asks. A keyed `{"action":"health"}` says
  `rows {n, cap, shedPct}`; the desk's import and `fin-rules.ts` warn when ops × 12 (`ROWS_PER_OP`) would pass it.
- **Measured and kept** (re-propose only with new numbers): the log's `log_ev` index, ~0.3–0.8k rows a day (a partial
  warn+ one saves < 0.5 % of the cap but makes an info `--event` lookup scan 30 days); the room's ghost watch
  (`sweepSilent`, an alarm every 25–45 s while anyone is in), ~25–70 rows an hour connected, 1.8k on a day with games
  (a coarser one gives up the 45 s ghost latency).

### Request budget
Free plan, daily: 100k Worker requests; 100k DO requests (a WebSocket connect is one, incoming messages 20:1), 13,000
GB-s (hibernated sockets are free), 5M rows read, 100k written, 5 GB. A generous day for three uses ~0.4–7.5 % of each
(rows written the most: the room's intents, Shortcut ingests, the log).

### Account-wide
Shared by relay, relay-test, gym-bot and its-bot ([gym](../../gym/README.md#quotas), [its](../../its/README.md#quotas)
quotas); 5 cron triggers, 4 used. Busiest measured day: ~7k Worker, ~21k DO requests, ~38k of 100k rows written.
