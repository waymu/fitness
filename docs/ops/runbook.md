# Runbook

Operating the relay (`relay/`, a Worker on the Free plan) and the app (a static PWA on Cloudflare Pages,
https://island-fund.pages.dev/): scheduled work, deploys, keys, backups, recovery. How it works:
[backend.md](../backend.md). Code cites these sections by number: renumber them together.

Always: never print a key or token (keys come from `~/.config/island-fund/keys`, never a shared command line); try a
change on the test relay (`--test`, `deploy:test`, `.smoke-keys`) before production; never decrypt a backup on mbp3.

## 0. Scheduled work
Alerts: one issue per area, `Ops: <area>: <why>` (`.github/scripts/ops-issue.sh`), closed when healthy. its-bot
dispatches the workflows (`dispatch.ts`); their schedules are the backstop. It skips health, its-health or places-pull
while a run of it from the last 90 min is unfinished (`its health-dispatch skip`; unreadable runs: it dispatches);
places-pull's checkout retries once after 60 s.
Every cron must be here; [brackets]: its name in ボット → Jobs ([bots.md](../bots.md) "Jobs").

| Job | Cron (UTC) | Fired by (JST) | Does | Alert → label |
|---|---|---|---|---|
| relay tick [Server timer] | `15,45 * * * *` | Cloudflare | weather, wet days, place categories, catch-up | `relay_cron_stale` → `alert` |
| relay nightly [Nightly cleanup, Backup] | `0 18 * * *` | Cloudflare, 03:00 | `relay/src/nightly.ts`; the backup (§6); the dead-man's switch (`deadman.ts`) | `nightlyH`, `backupH` > 30 h → `alert`; `/health/log` unread 3 h → `Ops: alerting:` ([who watches](observability.md#the-alert)) |
| its-bot [Job trigger] | `*/5 * * * *` | Cloudflare | ITS watchdog; dispatches | `dispatch_stopped` → `alert`; `dispatch_failed` → `its-alert` |
| gym-bot | `7 * * * *` | Cloudflare | re-arms its alarm | `verdict_*`, `checks_stale` → `gym-alert` |
| health.yml [Server check] | `17 * * * *` | its-bot :15/:45 | §2; gym-bot's /status | `relay_down`, `site_down`, `log_down`, the log's → `alert` |
| its-health.yml [ITS bot check] | `23,53 * * * *` | its-bot :15/:45 | /health/its | `its-alert` |
| its-runner.yml | `7,37 * * * *` | schedule; 開始, the watchdog | the booker | its-health's |
| places-pull.yml [Google Maps sync] | `23,53 * * * *` | its-bot :15/:45 | §9 the list | failed twice → `places-alert`; `placesH` ≥ 3 → `alert` |
| places-details.yml [Place hours] | `41 19 * * *` | its-bot 03:30 | the details | failed, none in 48 h → `places-alert` |
| e2e-flake-hunt.yml [Flaky-test hunt] | `30 19 * * *` | its-bot 04:30 (skips after a run in 20 h) | testing.md "CI" | failures, `hunt_broken`, `out_of_time`, `no_machine` (GitHub's macOS pool: a shard never run; red only while the issue's `hunt_broken` / `out_of_time` may lie in it) → `flake` |
| e2e-webkit.yml [WebKit test run] | `0 22,10 * * *` | its-bot 07:00, 19:00 (skips after a run in 11 h) | testing.md "CI" (macOS WebKit) | failed both tries, `tier_broken`, `no_machine` (GitHub's macOS pool: a shard never run, or its machine lost before the tests; red while the issue holds a failure or `tier_broken` that shard may hold, the reason kept) → `flake` |
| kalori-scrape.yml [Chain menus] | `41 17 * * 2` | Wed 02:41; its-bot if missed | §13 | status.json |
| kalori-watch.yml | `29 */6 * * *` | schedule only | §13: late, stuck, the deploy | → `kalori-alert` |
| Deploy UI [Site deploy], e2e logic full [After-deploy checks], Relay checks [Relay deploy], ITS booker checks, Gym bot checks | — | a push | testing.md, §8; its-bot and gym-bot deploy themselves from main once green (its.yml, gym.yml `deploy`; skipped when the live Worker bundles the same files) | the red run, mailed |
| automerge.yml | — | a Dependabot PR's check ends | merges it all-green (majors too; retried if main moved) as the App (its push deploys); after a GITHUB_TOKEN fallback, dispatches the deploys | red: re-run once, then left open; a failed merge comments. A workflows bump needs the App granted Workflows: write (the owner's). /app ignores TS majors till svelte-check takes them, holds three (§15) |
| restore drill | — | by hand, monthly | §6 | — |

## 1. Deploy the UI
A push touching `app/**` or `relay/src/**` (pages.yml's `paths`) runs *Deploy UI*
([testing.md](testing.md#ci-githubworkflowspagesyml)) with repo secrets `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`
(*Cloudflare Pages → Edit*); its wrangler is `tools/pages-deploy/`'s lockfile (`npm ci --ignore-scripts`; Dependabot
weekly, a week's cooldown). By hand from `app/`: `npm run build`, `npx wrangler pages deploy build-pages
--project-name island-fund --branch main`. `404.html` is `index.html` on purpose (the stale-chunk reload needs a real
404). The build fails on a file over 20 MiB or past Pages' 20,000 files with the 3,000 kept chunks
(`scripts/pages-files.ts`; static/'s share: `lib/static-budget.ts`). Not served: re-run the job. Before a model change:
`npm run bench`.

## 2. Check the backend
```sh
curl -sS https://island-fund-relay.island-fund-relay.workers.dev/health                     # the Worker and the room
curl -sS https://island-fund-relay.island-fund-relay.workers.dev/api --data '{"action":"health"}'   # the record
```
Both `{"ok":true,…}` (`health.yml` runs them; test it with `gh workflow run health.yml -f simulate=relay_down`).
Red: one down, `dispatch_stopped` (its-bot's cron or App token, its/README.md "GitHub App"), `relay_cron_stale`
(`cronAt` > 2 h). `/health`'s `wx` stale (`age` > ~35 min or `hours` < 30): `npm run logs -- --event cron.wx
--since 2d`, admin op `{"op":"wx","refresh":true}` (`relay/scripts/admin.ts`). Rows vs the plan: `npm run logs -- stats`.

**Stuck runs** (`stuck_runs`, the issue only): `gh api "repos/waymu/fitness/actions/runs?status=queued"`, and per
run `gh api repos/waymu/fitness/actions/runs/<id>/jobs --jq .total_count`. Jobs listed but waiting: the account's 20
concurrent jobs are busy (`gh api repos/huangwaylon/ft-scrape/actions/runs?status=in_progress`; ft-scrape isn't
ours: tell the user). No job: GitHub's delay (12-29: two runs got theirs 40 min late) or its ghost (never: cancel and
force-cancel answer 409, delete 403). A ghost blocks nothing (the watchdog and the health dispatches trust a run 25 min
at most, its/README.md "Watchdog"); after a day with no job, add its id to `KNOWN_GHOSTS` in health.yml. Only GitHub
Support can delete one.

## 3. Rotate a key
`openssl rand -hex 32` into the password manager; `npx wrangler secret put KEY_A` (or `KEY_B`) from `relay/`, `gym/`
and `its/worker/` (the old key fails at once); the person pastes it on the pairing screen and in their Shortcut's
**Key**; update the keys file (`~/.config/island-fund/keys`; `/admin` signs with `KEY_A:KEY_B`), `relay/.smoke-keys`
(`npx wrangler secret bulk .smoke-keys --env test`) and the secrets bundle (§6).

**A lost or given-away device:** rotate that member's key (it also ends any お金 app or desk paired with a code);
their other phones re-pair.

**`KEY_C`** (guest): `secret put KEY_C` (rotate) / `secret delete KEY_C` (end guest access) from `relay/`, `gym/` and
`its/worker/`, all three: each bot checks the key itself (unset on a bot = no guest there). Then the keys file's
`KEY_C=` line, `.smoke-keys` for the test copy, and the bundle (§6; it holds the relay's: the bots' is the same value).
Ending access: first have the guest turn its-bot's notifications off on their phone (the page unsubscribes while the
key still works); else its-bot keeps pushing to that phone for up to 30 days (a subscription lapses only unrefreshed;
`/its/status` `push.G` counts them).

**`PLACES_KEY`** (§9): `npx wrangler secret put PLACES_KEY` (and `--env test`), `gh secret set RELAY_PLACES_KEY`, a
`PLACES_KEY=` line in the keys file; delete it to turn the places path off.

## 4. A new epoch (rev)
`rev` (`e1`, `e2`, …) changes on a restore (§9) or `node scripts/record.ts rev`; every phone then refetches all rows.

## 5. When sync fails
「まだ設定されていません」: the build lacked `VITE_LIVE_URL` / `VITE_RECORD_URL`. Unreachable: §2, `npx wrangler tail`.
`unauthorized`: re-paste the key. `busy`: > 120 requests/minute (retried). `too_large`: > 1 MB, send a baseline in
chunks. Health numbers didn't move: the `uploads` audit ([shortcut §6](shortcut-health-sync.md#6-troubleshooting)):
```sh
curl -sS https://island-fund-relay.island-fund-relay.workers.dev/api --data "{\"key\":\"$KEY\",\"action\":\"uploads\"}"
```

## 6. Backups
The record is the only copy of buys, settings and the shared money (`fin_*`, `fin_log`); health can be re-sent
([shortcut §5](shortcut-health-sync.md#5-one-time-baseline-optional)). The dump's tables: `relay/src/dumpTables.ts`
(`cal` before its marks `cal_mark`). PITR keeps 30 days.

- **The daily dump** (`relay/src/archive.ts`, 03:00): gzipped, age-encrypted to `ARCHIVE_RECIPIENT`, in release `dumps`
  of `waymu/fitness-archive` (test `dumps-test`), 90 kept, logged `cron.backup`; with it the bots' state
  (`/its/status`, `/gym/state` via `ITS_BOT`, `GYM_BOT`). Token: the GitHub App's
  ([its/README](../../its/README.md#github-app)), else `no_token`. By hand: `record.ts backup [--test]`; check
  `verify-dump [date]` (counts only, the bots' state, fin_log against `finHead`); read: `gh release download dumps -R
  waymu/fitness-archive -p <name>`, then `record.ts load` or `age -d -i ~/.config/island-fund/archive-age.key
  <name> | gunzip`.
- **トレイル's photos** (`relay/src/hikeBak.ts`, after the dump, not in it): each picture once, in age-encrypted bundles
  of ≤ 8 MB (3 a night, a backlog the next) in release `dumps-photos` (test `dumps-test-photos`), kept for good; the
  cursor is the record's `hph_bak`, the counts (`hph*`) on `cron.backup` (a failure there makes the night's backup a
  warning, `photos`, on the bots tab). The release is made with the first bundle: none yet while `hph=none` and
  `himgLive=0`. Restore after the dump's `load`: `gh release download dumps-photos -R waymu/fitness-archive -p
  'hike-photos-*'`, then `record.ts photos-load <files…>` (idempotent).

**Restore:** a bookmark from before the bad change (§9), or `load <file>` into an empty record, then `rev`; then
`fincheck` ([finance runbooks](../finance-runbooks.md#restore): a digest drift stays till understood and `ack`ed);
re-check the 共有 page's links (a restore revives links turned off since); then each phone opens once online and
syncs before anyone edits on one left offline (the dump keeps no replaced op's id: a long-queued resend would count
as new). **A bot:** from its decrypted file (`rm` it after), its README's "Operations".

**The restore drill** (monthly, on this Mac, never mbp3, ~3 min; the decrypted record never leaves it):
1. `mkdir -m 700 /tmp/restore-drill`; put throwaway `KEY_A=` / `KEY_B=` / `KEY_C=` lines in its `keys`, and the newest
   record, `its-` and `gym-` files.
2. From `relay/`: `npx wrangler dev --local --persist-to /tmp/restore-drill/state --port 8790 --ip 127.0.0.1
   --env-file /tmp/restore-drill/keys`.
3. With `env -u KEY_A -u KEY_B -u KEY_C RELAY_ORIGIN=http://127.0.0.1:8790 KEYS_FILE=/tmp/restore-drill/keys`, `load`
   the record, then compare `counts` (`events` ~1 % fewer), `wallet`, `shopcheck`, `decorcheck` and `fincheck` (slots
   and digest) with live.
4. Bots: `wrangler dev --local --var MODE:off` in `its/worker/` (8799) and `gym/` (8798) with `KEY_A`,
   `ITS_RUNNER_TOKEN`, `GYM_TOKEN`; restore, read back equal.
5. Stop all; `rm -rf /tmp/restore-drill`.

**The secrets bundle:** `~/.config/island-fund/secrets-bundle.age` (600) holds every Worker and Actions secret this Mac
has, encrypted to `archive-age.pub`; remake after a rotation (`sh relay/scripts/secrets-bundle.sh`). Not in it
(reissue): `HEALTH_TOKEN` ([observability](observability.md#the-alert)), `CLOUDFLARE_API_TOKEN`, `ITS_IMAP_USER` /
`ITS_IMAP_APP_PASSWORD` (a Gmail app password), `ITS_ADDR` … `ITS_ZOKUGARA`.

## 7. Refresh the official art
From `app/` (needs `cwebp`): `npm run assets:fetch` (`SPECS` in `app/scripts/fetch-assets.ts`), `npm run
catalog:build`, `NH_MODELS=<models dir> npm run icons:nh`, `npm run art:models` (`JOBS` in `app/scripts/models.ts`,
Chrome). Never commit the model folder.

## 8. Deploy the live relay
**Automatic:** a push touching the relay (`relay.yml`'s paths ⊇ `relay-first.ts RELAY_PATHS`,
`relay/test/paths.test.ts`) runs *Relay checks*: `test` (step 1), then `deploy` (environment `relay`, newest pending
wins): steps 2–3 unless live has the last relay commit. Secrets: `CLOUDFLARE_*` (§1, plus *Workers Scripts → Edit*),
`RELAY_TEST_SMOKE_KEYS` (`relay/.smoke-keys`; else no smoke). **Redeploy:** *Run workflow*. **By hand** from `relay/`:
1. `npm ci`, `npm run check`, `npm run knip`, `npm test`.
2. `npm run deploy:test`, `npm run smoke` (every line `ok`; Open-Meteo unreachable — a timeout, 5xx/429, the network — is
   a warning and its sky check skipped, never a red; a bad body still fails).
3. `npm run deploy` (`scripts/deploy.sh` refuses uncommitted changes or a commit not on `origin/main`: migrations are
   account-wide). Then §2.

**Record check:** after the deploy, keyless `health`'s `schema_v` must equal `relay/src/schemaV.ts` (bump it with a
migration; `schema.test.ts` holds it to `MIGRATIONS.length`); else `wrangler rollback` and the run is red. `schema_ok`
says the migrations run are the code's by id (`storeSchema.ts MIGRATION_IDS`: a new one takes a new id, never a
reverted one's; the smoke checks it on the test copy); false logs `do.error` `schema`. A migration that threw: `npm run
logs -- --event do.error --since 1h`. Both: fix forward.

**Is live main's?** From a checkout at `origin/main` (it reads HEAD; gh's token), exit 0 when live has the last relay
commit:
```sh
RELAY_HEALTH=https://island-fund-relay.island-fund-relay.workers.dev/health RELAY_FIRST_ONCE=1 node app/scripts/relay-first.ts
```
*Deploy UI* asks the same, waits 15 min, then fails `Relay behind`: fix *Relay checks*, re-run. Never `wrangler
delete`. **Roll back:** `npx wrangler rollback <version-id>` (migrations can't); the app: revert + push
(`scripts/deploy-order.ts` refuses older runs) or Pages' *Rollback*.

## 9. The record
From `relay/`: `node scripts/record.ts <command>` (its header documents every command; it signs `POST /admin`) with
the keys file (§3; or `KEY_A=… KEY_B=…` in the environment; `--test` the test relay; `RELAY_ORIGIN` + `KEYS_FILE` a
local one). Before running one:
- `restore <bookmark>` (PITR, 30 days, from `bookmark [ms]`): `rev` only if the reply's `note` asks.
- `dump > file.json`: never in the repo. `load <file>`: into an empty record only (a dump's ledger over one the record
  holds is refused `ledger held`, its rows still load; `--force` for a restore drill, logged).
- `shopcheck [fix]`, `decorcheck [fix]` (`fix` takes the recount), `ledgercheck` (read only): kept counts vs a full fold
  ([the ledger](../backend.md#the-ledger)).
- **Only when asked:** `adjust <A|B|G> <v> <note>` ([backend](../backend.md#shop-adjust)), `walletset` (backup
  first). `ledger-retire [dry]`: once, dump and `dry` first.
- `todo-migrate [dry]` ([todo](../todo.md#the-move-from-lists)): rerun after a `load` (a second run changes nothing).
  `fincheck [ack]`: [finance runbooks](../finance-runbooks.md#nightly-check). `held` / `promote`: ingest's held-back
  zeros ([backend](../backend.md#ingest)).

<a id="saved-places"></a>**Saved places** ([backend](../backend.md#saved-places)): `places-pull.yml` runs
`places-pull [--recent] [--force]` (signed with `RELAY_PLACES_KEY`); `places-ids` / `places-details <file>` feed
`places-details.yml` (docs/places.md "Details"); `places` runs a tick. Parsing broke (`cron.places` error): the last
good list serves; fix `itemOf`/`parseList`. `why=short` (a warning): an unreadable answer under 1 KB, Google's blip;
the next pull retries. Healthy: `/places/status` `syncedAt` < 35 min.

## 10. Pair a phone
Safari → https://island-fund.pages.dev/ → Share → **Add to Home Screen** *first*, then paste the key in the installed
app (its own storage). Then the Shortcut: [shortcut-health-sync.md](shortcut-health-sync.md) §2–4. **お金's app** (a
member's): 設定 → ホームに追加 in the island's お金 shows the steps and a code (5 minutes, once); open
https://island-fund.pages.dev/money/, Add to Home Screen, type the code ([finance](../finance.md#the-money-app)).

### The guest
The same with `KEY_C` (§3), no Shortcut. Send them:

> 1. iPhone の Safari で https://island-fund.pages.dev/ を ひらいて、きょうゆう → **ホーム画面に追加**。
> 2. ホーム画面の しまの貯金箱 を ひらいて、この キーを はりつけて **接続**：`<KEY_C>`
> 3. 設定 → 姿 で すきな すがたと なまえを えらんでね。

## 11. The log
[observability.md](observability.md): `npm run logs`, the checklist, the alert, `LOG_OFF`.

## 12. The bots
[gym/README.md](../../gym/README.md) "Operations"; [its/README.md](../../its/README.md) "Operations",
"Investigating" (Gmail is the ground truth); Chain menus §13.

## 13. Refresh Kalori
How it works: [food-data "Kalori"](../food-data.md#kalori). One run at a time; its-bot dispatches a missed week and,
from the next day, redoes one not accepted on main ("the catch-up": one default run a day at 18:41 UTC, `its
kalori-catchup`), so none waits on a person. Pause: `gh workflow disable` both kalori workflows (cancel a queued retry
too). The `KALORI_TAG` release must be published.

1. **Past the bands** merges anyway (status.json notes it). Reject a release: undo (2), `gh release delete
   <tag> --cleanup-tag`. **Held** (`tests`, `main_moved`): branch `kalori-update/<tag>`, no PR; the catch-up redoes it
   on main as it is then.
2. **Undo an automatic merge:** `git revert` "Kalori: <tag> (auto)", push, `gh workflow run pages.yml --ref main`, then
   `GH_REPO=waymu/fitness .github/scripts/kalori-status.sh undo --tag <tag> --fetch-py
   food-data/scripts/fetch.py --kalori app/static/food/kalori.json`.
3. **By hand:** `gh workflow run kalori-scrape.yml` (`refetch_before`; `-f wip_tag=kalori-wip-<name>` never
   publishes). **Locally:** bump `KALORI_TAG` in `food-data/scripts/fetch.py`; `python3 -I food-data/scripts/fetch.py
   kalori`; `python3 -I food-data/scripts/build.py kalori`; `cd app && npm run food:data && npm run verify`; commit.

**Alerts** (`status.json` on branch `kalori-status`; `kalori-alert`):

| Status | Do |
|---|---|
| `drift`, `nonut` | fix fixtures (`food-data/scripts/tests/fixtures/`) and parsers, bump `PARSER_VERSION` (`RECORDS_FROM` if records change); the catch-up runs it |
| `limits`, `incomplete` | none: the retry round, else the catch-up (the site blocks an IP after ~1,000 requests a day, whatever the rate: a lower `total_rate` doesn't help) |
| `diff_gate` (> 15 % changed or 5 % gone) | none: held 48 h, then the catch-up publishes it with `allow_big_diff`, merged as past a band (red Food data checks revert the deploy); sooner: dispatch with `allow_big_diff` |
| `tests`, `main_moved` | held (1): the catch-up redoes it (`main_moved` passes then); a red test stays red till fixed |
| `crash`, `publish`, `update`, `reverted` | the job's log, fix, dispatch or (3) |
| `deploy_failed` | a green Deploy UI run on main whose head holds the merge (`gh run list --workflow pages.yml --branch main`), else `gh workflow run pages.yml --ref main` and wait for it; then record it: `GH_REPO=waymu/fitness .github/scripts/kalori-status.sh deploy --sha <merge> --deploy ok --run-url <its URL>`. Or undo (2). (Not `gh run rerun`: a cancelled run has no failed jobs) |
| `late` (none in 8 days), `stuck` (a run > 2 days, or `running` 8 h with no run) | `gh run cancel <id>` if stuck; dispatch |

## 14. The friends' site
`https://umeway.github.io/` ([sharing](../sharing.md#the-viewer), [its README](umeway-README.md)) reads the relay
live. Published by umeway's **Publish** workflow ([`umeway-publish.yml`](umeway-publish.yml)): nightly (03:17 JST) or
`gh workflow run publish.yml -R umeway/umeway.github.io` (waymu is a collaborator there). GitHub fires its schedule
6-15 h late and turns it off after 60 days without a commit to that repo: Backend health's alert says
`umeway_publish_stale` past 3 days; then `gh api -X PUT repos/umeway/umeway.github.io/actions/workflows/publish.yml/enable`
and run it. Locally: `npm run build:pub && npx vite preview -c
vite.pub.config.ts`, open `/#<token>`.

## 15. Bump three.js
Held at r170 with `@types/three` (`.github/dependabot.yml`): the island copies and leans on three's internals, so a bump
is a port, its tripwires (bones.test, progCache.test) moved to the new revision with what they guard, judged drawn:
world3d.spec's `@render` tests in Chromium and WebKit on the Mac, the iOS Simulator (`?ktx2=0`) side by side with the
live build, then the phones' `perf.boot`. The gate draws nothing: its e2e passed r188 unported. What r171–r188 changed
under it (bisected):
- **r182, shadows:** a map is a depth texture compared in hardware (`sampler2DShadow`); three keeps a map made ahead, so
  engine.ts's colour one would refuse every shadowed draw; `PCFSoftShadowMap` becomes PCF only at the first shadow pass
  (removed r186), after programs compiled ahead took the soft type's key and a plain sampler. Port: `PCFShadowMap` in
  world3d/engine.ts, tent/engine.ts, world3d/threePreview.ts and editor/Preview3D.svelte; the map engine.ts makes ahead
  made as the pass makes it (a `DepthTexture`, `LessEqualCompare`, linear filtering); hold.ts's plain depth material
  without RGBA packing; both pinned by a test that runs three's own `WebGLShadowMap` on a stand-in renderer. Shadows
  look different (a Vogel disk, `shadow.radius`).
- **r182, programs:** `WebGLPrograms` finds a program by key in a private Map, so progCache.ts's programs, pushed onto
  `renderer.info.programs`, are never taken (`progHit` 0: world3d.spec "the launch's programs linked ahead"). It needs
  a new way in, say a guarded patch of three's `acquireProgram` at build time (as vite.config.ts `basisModule`), or the
  launch's `prog` wait back; chosen by the phones' numbers.
- **r186:** attribute 0 is bound to `position` when the geometry has one (in the key): progCache.ts `rawParams` sets
  `hasPositionAttribute`.
- **r188:** `Mesh.getVertexPosition` calls `this.getVertexAttribute`, which a `SkinnedMesh` skins: curator.test's own
  skinning reads its vertex with `Mesh.prototype.getVertexAttribute` (through the other, every pose went on twice).
- **r171:** three.core.js under three.module.js, a chunk each: load-budget.ts `LAZY_NAMES` takes `three.core`.
- **Typings:** `boneMatrices` may be null, `Texture.version` is read-only and its `image` unknown, `LightShadow.map` a
  `RenderTarget`.
- **The look, besides shadows (by r188):** opaque draws sort plain, skinned, instanced within a `renderOrder`; a
  flat-shaded two-sided face's normal flips; `vColor` is always a vec4; additive blending adds alpha 1:1.

The same in r188: `Skeleton.update` (bones.ts), the raw shader prefix (progCache.ts), the Basis transcoder and its wasm
(static/room/basis/), the chunk anchors the shader hooks replace, GLTFLoader's plugins and `loadTextureImage`.
