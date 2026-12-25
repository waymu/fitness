# ボット: the bots

The app's ボット sheet: the bots' status and settings, and the Jobs page for every scheduled job. Each bot's own doc:
[gym/README.md](../gym/README.md), [its/README.md](../its/README.md), [food-data "Kalori"](food-data.md#kalori).

**ボット** (`bots/BotsSheet.svelte`; read-only for the guest: `bots.viewOnly`): tabs **ジム** · **保養所** · **Jobs**
(`bots/registry.ts`), reopening on the last shown; a driver per bot (`lib/bots/types.ts`, `lib/<bot>/bot.ts`) words
its status.

- **Dots** (`StatusDot`): leaf 順調 · 起動中 · 取得中; yuzu 一部不調, yuzu 「!」 遅れ · 保留 · 要対応; coral 「!」
  不調 · 故障; sunk 待機中 · 停止中 · オフ · まだありません; hollow 不明. On a tab and the menu's ボット only while a
  person must act (`dotShown`, `needsAttention`); what heals itself shows on its page only (ジム: `LATE_GRACE_MS`
  90 min, `SITE_GRACE_MS` 6 h in `lib/gym/status.ts`).
- **Reads** (`useBot`): the shown page (保養所 15 s while running, else 60 s), the others every 5 min while open;
  offline the saved copy with 「HH:MM時点」 and もう一度, never a stuck 更新中.
- **Page** (`BotPage`): a head (空き枠の確認 / 空室の確認; its dot opens the bot's row in Jobs; ⋯, only stops ask
  first), `AttentionCard` (the act, or 保養所's holds), sections, 設定, くわしく. Calendars (`MonthCalendar`): whole
  months from 月; past faint, future dashed.

ジム (`GymPage`): いま空いている枠 (`/gym/config` `open`/`openAt`) with 予約ページを開く; ⋯ 今すぐ確認 · 停止/再開 ·
間隔 ›. `GymCalendar` (select with 選択 or a long press; 完了) opens a day in `GymDayEditor`: its ジム (戸越銀座 |
名古屋, the home gym `HOME_GYM` unless set), 通知 rule, slots and ⏳, ふだんに戻す / リセット (both keep the gym). Every
change applies at once (`POST /gym/act`) with 取り消す. An older page's away period is still read by the Worker
(`AwayAct` in `lib/gym/contract.ts`), never sent by the app. Alone at `/gym#<key>` (`routes/gym`): LINE's menu link
opens it with `LINK_KEY` (member A's, gym only), kept for the tab (`lib/gym/linkKey.ts`); `lib/gym/early.ts` starts
the reads inline.

保養所 (`ItsPage`): ⋯ 開始 / 停止; holds in 確認が必要. `ItsCalendar` (a tap a night, a weekday its column) edits a
保存 draft; 設定: 施設, 間隔と人数, 通知 (自動で確定 in the draft; push per phone, at once).

## Jobs
English only (`i18n/jobs.en.json`, `pinLocale`). Sources: the relay's `GET /jobs` (`relay/src/jobs.ts`), Kalori's
`status.json`, the two bots as their tabs read them; laid out by `lib/jobs/status.ts` (`layout`, `verdictOf`).
- **Verdict card**: the first that applies: read the open alert · merge Chain menus' PR · a bot's step · check
  failing rows · watch late ones · a tight Cloudflare limit; else "All N OK. Nothing to do." The flake hunt and rows
  waiting on another don't count. The tab's dot: the worst of Jobs' and the bots' (`jobsMark`).
- **Needs you** (only while something does): the person's steps, then rows in trouble, red then amber.
- **Groups** (`SectionId`; names → jobs in [runbook §0](ops/runbook.md#0-scheduled-work)): Bots, Data for the app,
  Your data, Behind the scenes, Releases; the last two fold while healthy.
- **Dependencies** (`DEPS`): Server timer late pauses Weather and Place sorting ("Waiting on Server timer",
  neutral); Job trigger likewise for Server check, ITS bot check, Google Maps sync.
- **Rows** (`JobRow`, `ServiceRow`): age, dot, the last 24 runs; a tap shows 14 days. States (`RowWhy`): OK,
  Recovered (a success after a failure in the last day), First run, Running, Late / Stopped (`lateAfter`: 2 / 4
  cadences + 10 min; daily or weekly 1 / 2 + 2 h), Last run failed, Failing (two in a row), Partly failed, Waiting
  on…, No runs yet.
- **Chain menus** (kalori-scrape; kalori-watch past 36 h: Watch stopped) from `status.json`: Held (a failed test,
  main moved) warns with 「!」, the step and the branch's link; a merge past the bands stays healthy with its note;
  Late a day past `next`; detail: next run, items, 8 weeks, links.
- The relay reads GitHub (`group: 'github'` jobs in `contract/jobs.ts`) on its tick or a read ≥ 5 min after the last:
  main's runs only (a PR's checks, Dependabot's on Site deploy and Relay deploy, deploy nothing). Dispatched is a bot's
  dispatch (its-bot, a workflow), Manual a person's. A run's outcome is its conclusion, but the WebKit tier's and the
  hunt's is their `file` job's (`VERDICT_JOB`): a shard GitHub's macOS pool never started fails the run even when a
  retry ran it; a schedule backstop that skipped itself (green, `file` skipped) is no run.
- **Daily limits (Cloudflare)**, last (`UsageRow`, `relay/src/cfUsage.ts`; `FREE_LIMITS` in `contract/jobs.ts`): DO
  rows read 5M, written 100k, DO requests 100k, Worker requests 100k: used / max, a bar, "Resets in Xh" (09:00 JST).
  Green < 60 %, amber, red ≥ 85 % (「!」). From GraphQL Analytics (`CF_ANALYTICS_TOKEN`), cached 10 min; else "Usage
  unavailable (code)". In an outage `/jobs` answers 503 with `usage`, shown under the LoadError
  (`lib/jobs/outage.svelte.ts`).
