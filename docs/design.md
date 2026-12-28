# Island Fund: design

What the app is and how it behaves; the backend is [backend.md](backend.md), the reasons [decisions.md](decisions.md),
the budgets [ops/perf.md](ops/perf.md). `config/rules.ts` and `contract/rules.ts` win over the numbers here.

## Product
A two-player Animal Crossing: New Horizons (NH) style island for a couple in Tokyo (A and B, each with an iPhone and an
Apple Watch) plus an optional guest ([The guest](#the-guest)). Activity grows fruit and earns **ベル** (+1 per daily
goal) into each person's wallet, spent on two treats. Japanese first, English per person.

- **Data:** an iOS Shortcut posts Health's daily totals as `metrics` rows
  ([fields](ops/shortcut-health-sync.md)); a day's value is its latest row; no health number is typed. The app's own
  rows: [backend.md "Events"](backend.md#events). Every number is computed on the phone from raw rows (`lib/model/`).
- **Principles:** zero required taps a day; both see all data; notifications only opt-in.
- **Simplicity:** no tab bar (島, the health popup, the menu's sheets); one focal point a screen; a number in full in one
  place, elsewhere a doorway to it; per screen ≤ 40 Japanese characters of non-numeric text, 3 cards, 5 rows a card,
  and one しずえ line (≤ 16 characters) only with news. Trip guides are exempt.

<a id="maps"></a>**Maps:** controls, status and the location dot live in `components/map/`; features import it, not
each other.

## Screens

### Island
The HUD row, a sync chip only when sync fails, the 3D scene ([World](#world)), しずえ's box only with news. One finger
scrolls まえ → おく, two pinch-zoom, a tap on empty ground walks.

- **HUD row** (top-right, `--hud-top`): [やること's disc](todo.md#the-disc-and-the-peek) (only when due), health, menu.
- **Menu** (`island/HudMenu.svelte`, `ui-state/menuGrid.ts`): the leaf drops one fixed grid, the same for everyone:

  | Row | Tiles |
  |---|---|
  | 毎日 | やること ([todo.md](todo.md)), 英語 ([english.md](english.md)), ベル ([the panel](#panel)) |
  | お出かけ | 旅行 ([Trips](#trips)), 地図 ([places.md](places.md)), 登山 ([hiking.md](hiking.md)) |
  | ほか | 結婚式 ([wedding.md](wedding.md)), ボット ([bots.md](bots.md)), お金 (members, [finance.md](finance.md#the-phone)) |
  | (no label) | [カレンダー](calendar.md), 共有 ([sharing.md](sharing.md#the-共有-page)), [設定](#settings) |

  Tiles: 56px squircles in their hue (`--tile-*`), a white line icon, the name under. Badges: ボット's 「!」, 英語's
  dot, ベル's number. The foot (and /money's 設定): `ui/AppVersion`, the build's Tokyo time · 最新, or 更新待ち.
- **Health button** (`island/HudHealth.svelte`): the popup on its last tab, [健康](#kenkou) or [ごはん](#gohan).
- **Coins** (`island/HudCoins.svelte`): a newly met goal flies +1 (+2 with がんばり) into the leaf.
- **Say button** (`island/SayButton.svelte`): the phrase picker ([Villager taps](#villager-taps)), in rooms too.
- Controls are named buttons (`aria-label`; the specs find them by it), ≥ 44px.

### Wallet
<a id="panel"></a>**ベル**, the menu tile (`panel/IslandPanel.svelte`; `/jar` redirects here): both wallets as jars with
today's ベル; the two [rewards](#rewards) (ごほうび), bought from my wallet after a confirm and sent after its 取り消す; 貯めたベル
([Kiroku](#kiroku)); 買い物の記録 (`wallet/Purchases.svelte`), where anyone voids any buy.

### Settings
**設定** (`panel/SettingsSheet.svelte`): プロフィール, 姿, サウンド ([Sound settings](#sound-settings)), 言語, 季節
([Seasonal look](#seasonal-look), [Weather](#weather)'s switch), 図鑑 ([Zukan](#zukan)).

<a id="sugata"></a>**すがた** (`look/LookPage.svelte`): [players.md "The dresser"](players.md#the-dresser).

<a id="profile"></a>**プロフィール** (`model/profile.ts`): read-only, sex and birth date locked
([backend](backend.md#pref)). Height = √(weight ÷ BMI); resting energy (`bmrOn`) = InBody's 370 + 21.6 × lean mass on
the lean trend within 60 days, else Mifflin–St Jeor; daily energy = resting + the mean Move of the last 28 Watch-worn
days (≥ 7 needed), else resting × 1.4, always 1.2–2.2 × resting. These feed ごはん's default goals and the BMI category
(Asian cut-offs 23 / 25).

### Kiroku
The ベル ledger (`model/bells.ts`, `components/kiroku/`), read-only in [ベル](#wallet): weeks newest first, each person's
ベル beside their four fruits; per day each goal, +1 and がんばり.

### Kenkou
健康 (`model/health.ts`, `components/health/`, charts `components/chart/`; its own chunk): one person's Health data
over time. Bar: whose (shared with ごはん) · 健康 | ごはん · ✕; 活動 · 体 (the guest: 活動 only); 1週 · 1か月 · 3か月 ·
1年; 平均 · 最新 (every card's big number: the period's average, the default, or its last measurement and its day;
this phone's, `session.svelte.ts` healthShow; 最新 drops the change of averages). Cards: bars solid on goal days;
body dots and a trend line (傾向線を表示); muscle estimated ([decisions](decisions.md) "筋肉量 and 骨格筋量 estimated").

- <a id="pace"></a>**ペース** (`model/pace.ts`, [why](decisions.md#weight-pace-a-forecast-on-request)): 体's first card:
  verdict, ETA month, progress on the trend, weekly rate, streak; its 計算 counts a day's Move only with ≥ 60 min Stand.
- <a id="goals-in-place"></a>**Goals in place** (`GoalEdit`): a card's chip opens a tray, one's own goals only;
  they apply from today; the ベル goals stay 60 / 120 ([Goals](#goals)).
- <a id="goal-directions"></a>**Goal directions** (GOALS `dir`, [why](decisions.md#goal-directions)): at least (steps,
  Move, Exercise, Stand, lean, muscle, protein, fibre), at most (body fat, fat, salt), near (weight ±1.5 %, BMI ±4 %,
  kcal ±10 %, carbs ±15 %).
- **Rules:** no record, no row; today is drawn, not counted; **a day without the Watch** has no Move/Exercise/Stand
  ([decisions](decisions.md#no-watch-days)); steps stay.

### Gohan
ごはん (`model/food.ts`, `components/food/`; data [food-data.md](food-data.md)): a typed meal log, never ベル; all see
all, the owner edits. A day renders from its entries' snapshots
([why](decisions.md#recalculation-future-automatic-past-by-hand)); food data loads in a worker at first search or idle.

- **記録 · グラフ:** kcal against the goal (coral past 20 % over), P · F · C · 塩分, every nutrient, PFC balance against
  食事摂取基準 2025; meals 朝 · 昼 · 夜 · おやつ. My past day with 2+ main meals under my resting energy gets a gentle
  note (drinks, snacks, oil?) and still counts.
- **Goals:** kcal, protein, fat, carbs, salt, fibre; defaults from [Profile](#profile)
  ([fibre](decisions.md#fibre-no-alcohol); [low kcal warns](decisions.md#low-kcal-goals-warn-allow)).
- **Search** (ranking `food/search.ts`, golden queries `food/load.test.ts`): recent, best matches, 近いもの; empty,
  さいきん lists this meal's items at their amount first. Chain menus ([Kalori](food-data.md#kalori)) rank under generic
  foods unless the shop is named.
- **Barcode** (`FoodScan`, [food-data.md](food-data.md#barcodes)): not found → この商品を登録.
- **Amount:** past 15 g salt, 2,500 kcal or 200 g of a seasoning mix, 「量を確認」 (never blocking). A name stating its
  weight takes grams too.
- **Forgotten items** (`food/quick.ts`): chips on my meals (drink, oil, alcohol, snack, kinds logged there before) add
  my most-logged item of the kind (90 days); the snackbar undoes.
- **いつもの:** a meal on set weekdays; changes apply from tomorrow. **My recipes and foods:** everyone's; the maker
  deletes.

### Sheets and harvest
One sheet skin, `ui/Sheet.svelte` (a `<dialog>`). **Harvest** (`sheets/HarvestOverlay.svelte`): Sunday 19:30 until
both tap, the week's recap. **Pair** (`routes/pair`): paste the key or open a `#key=` link in the installed app.

### Navigation
One rule app-wide (`ui/nav.test.ts`; its v2 rules list the files still breaking them).

- **‹ and ✕** (`ui/NavBar`, 48px): ‹ top-left only with a level below, one step back; ✕ top-right always, closing
  the whole presentation (a paper sheet: that sheet); never swapped or merged, お金 too. Titles 18/700, centred, one
  line. Tools: a top level ≤ 2 + ✕, a level ≤ 1 + ✕, more in ⋯ (お金: ＋ ↻ ⚙). Scrolled: a dashed stitch under the bar.
- **Every other way out is ‹ or ✕:** Esc = ‹ if shown, else ✕ (what's open inside first). Paper sheets: the backdrop
  and a drag down from the title bar = ✕; no grabber but お金's. Routes and rooms: the pill 「‹ しま」
  (`ui-state/leave.ts`). No per-level history (the viewer's levels excepted).
- **Names:** ‹ 「〇〇に戻る」; a page's ✕ 「〇〇を閉じる」, a paper sheet's 閉じる. A push focuses the new level's heading, a
  pop what opened it (`ui-state/levels.svelte.ts`).
- **Buttons:** `ui/NavButton` (`.disc`, 32 in 44; a tool's ⚙ ＋ ⋯ `ui/ToolButton`); over a map or the world `float` (44 in 48). No words but the title.
- **Tabs:** `TabBar` for sibling sections, `Segmented` for views of one content; the same bar tools on every tab; 設定
  is a ⚙ level, never a tab; the tab is kept for the session; tapping it scrolls to the top.
- **Forms and confirms:** a form is ✕ + one verb in the footer (no キャンセル); an inline edit キャンセル + its verb. A
  changed draft asks once on any way out (「入力した内容を破棄しますか？」; a Sheet with a text field declares its draft or
  `navNoDraft`). A confirm (`ConfirmSheet`: [キャンセル][verb], titled with the question, never はい / いいえ) only when
  irreversible, affecting someone else, bulk, or お金; else act at once with 取り消す; never both, never tap-twice.
  `ActionSheet`: actions + ✕; a follow-up replaces it.
- **Undo outlives the sheet:** the banner moves with its time left to the next host.
- **Motion:** full sheets from the island open and close at once; a level slides and fades (240 ms in, 200 out),
  paper rises 240, sinks 200. Reduced motion makes these (and お金's spinner and swipe) a 120 ms crossfade.

### Unified kit
One look for every sheet: theme.css and `ui/` (shown on `/dev/kit`).

- <a id="sizes"></a>**Sizes:** title bar 48, controls 32–36px in a 44px hit, rows 44–52; the world keeps the game's
  sizes. **Type:** `--font-ui` 700 (Zen Maru Gothic), `--font-num` 600 (Fredoka); 18 · 15 · 13 · 11.
- **Controls:** `Segmented` one of ≤ 6, `.chip` many, `.prow` + `.sw` on/off, `.btn` a verb; selected = yuzu;
  steppers `.disc` + Icon 20; a row's bare ✕/🗑 `.icon-btn`; a text field's 3px `--focus` ring. `LoadError`:
  「読み込めませんでした」（cause）.
- **Can't act** (theme.css only): a `.btn` or `.chip` sunk; a `.disc` or `.icon-btn` faded; a dense row's text soft.
- **Heads:** `.card-title` (18), `.group-head` (15), `.sec-label` outside the cards.
- <a id="rows"></a>**Rows** (two looks only): **information** in a dense card (`.card.dense > .row`, 44px+, stitched;
  a topic's rows share a card); **a control** its own `.prow` (brown edge, 52px, label then switch, slider, select or
  chevron), which can't act: label soft, control faded, never sunk.
- **The chevron** `.chev`: 22 on a control row, 18 on an information row. **Folds:** `details.card.dense >
  summary.row` or `.sec-label.fold`; the chevron points down, up once open.
- **Language:** `Segmented` 日本語 | English; the viewer's bar 日本 | EN; each name carries its `lang`.
- **Icons:** `ui/Icon` only (24 grid, 2px stroke; its ‹ ✕ ↻ drawn by `ui/Glyph` in the first load, which leaves the table out); NH art only where named; no emoji in chrome but the health sheet's
  switches (💪 健康 · 🍙 ごはん, 👟 活動 · 🧸 体, 📝 記録 · 📊 グラフ), drawn by CSS.

## Economy
Rule `scoring/bells.ts`, on read `model/bells.ts`, values `config/rules.ts` and `contract/rules.ts`; pinned by tests and
golden fixtures. Earnings are recomputed from rows.

### Goals
Per person per Tokyo day, all or nothing: **+1 ベル per goal met**.

| Fruit | Metric (Shortcut → stored) | Goal |
|---|---|---|
| 🍐 Move | `calories` → `move_kcal` | `pref` moveGoal |
| 🍑 Exercise | `exercise_minutes` → `exercise_min` | 60 min |
| 🍒 Stand | `stand_minutes` → `stand_min` | 120 min |
| 🍎 Steps | max of `steps`, `steps_watch` | `pref` stepsGoal |

A day's Move and steps goals are the last set on or before it. **がんばり:** +1 per goal at 1.5× (`STRETCH`), ≤ +2 a
person a day. **ふたりでぜんぶ:** +2 shared when both meet all four. A day pays the pair 0–14.

### Rewards
`SHOP`: **おやつ 20 ベル**, **外食 35 ベル** (doubled before `PRICE_HALVED_MS`). A buy may name a day ≤ 14 days back;
anyone voids one (`spend_void`).

### Harvest and lock
**The first week** is the first with an activity row stamped by that week's lock. **Sunday 19:30 JST** the recap;
**Wednesday 04:00 JST** the week's earnings lock (internal).

### Wallet and buys
`walletAt`: own ベル plus half of ふたりでぜんぶ; buys and voids replay by `at`; a buy counts only if covered, so no
balance goes negative. Buys never lock.

## Weight
`model/weight.ts`: a day's latest row; never earns. Dots raw, the line a local linear fit over ±21 days (`smoothLine`),
which also gives the からだ cards' change. Body fat, BMI and lean mass alike (their ranges: the Shortcut's).

## Island scene
`components/island/`, `world3d/`; rules in `lib/world/`. Day-only things load when due. The DOM animates only
`transform`/`opacity`; `data-paused` (hidden), `data-covered` (a sheet pauses life), `data-sheet` (nothing drawn). Dev
URL params: [ops/testing.md](ops/testing.md#url-params).

### World
`world3d/engine.ts`, mounted by `island/IslandScene.svelte`, in layout coordinates; a villager is 80u. **No WebGL:** a
line (`[data-no3d]`), the rest works. **In 3D:** no island DOM.

- **The camera** (`world3d/islandCam.ts`): zoom 1 to 3.2, out to the land's width, springing back only past the ends;
  x centred; one finger scrolls, never a snap or an automatic move.
- **Layout** ([island-layout.md](island-layout.md), `npm run layout`; edited in /editor only): home A left, B right.
  **The sea's wash**: `layout/swash.ts`. The bulletin board: [board.md](board.md).
- **Decor** (`world/fixedDecor.ts`): NH's outdoor furniture standing for good and the seasons' pieces, answering a tap
  in place. **Sitting** (`island/sitting.ts`): a seat tap walks to the nearest free seat.
- **Lights** (`world3d/lights.ts`): the models' own lights at dusk and night. Winter swaps in NH's snowy models
  ([world3d-assets](world3d-assets.md#rules)).

### Startup
[ops/perf.md](ops/perf.md). The 3D import starts while the week loads (`ui-state/boot.ts`); the ground's fields come
from a worker or the cache (`layout/fieldsPrime.ts`). **A failed load retries** (`ui-state/retry.ts`); **a failed chunk
reloads** into a newer build once a session (`ui-state/reload.ts`). Cache rules: `scripts/headers.ts`.

### Frame rate
The island, museum and rooms draw at most **30** fps (`ui-state/frameRate.ts`, paced by `world3d/pace.ts`): a steady
30 while anything moves, nothing when still, hidden or under a sheet. On the island only what's in view or near counts
(the water, a fire, a critter); at rest the shadow map redraws slower. One renderer (`world3d/stage.ts`), one model
cache (`world3d/modelCache.ts`); a room's models are let go in the background once left (`rooms/roomCaches.ts`).

### Buildings
`world/buildings.ts`: the campsite, the homes, [the museum](#the-museum), [the shop](#the-shop). A tap walks in; ‹ しま
comes out at the door, facing out, on every phone (`island/doorOut.ts`).

### Environment
Seasons (`ui-state/season.ts`): winter Dec 11 – Feb 24, spring to May 31, summer to Sep 15, autumn to Dec 10. The sky
by Tokyo time: dawn 05, day 07, dusk 16, night 19 (never black).

### Particles and events
≤ 3 particles; petals and leaves float (`floats3d.ts`); cherry blossom Apr 1–10, maple Nov 16–25, Toy Day Dec 24.

### Weather
`world/weather.ts`: Tokyo's real hourly weather ([backend](backend.md#the-real-weather)) or the seeded day, the same on
every phone. **The switch** (設定 → 季節 → 天気): 自動 / ゲーム island-wide; 晴れ / 雨 / 雪 / 大雪 force the look only.
Winter rain is snow, a downpour heavy snow (NH's 大雪: ~2× flakes, greyer, hazier, snow for every
rule; seeded about half, Dec 24–30 most);
event nights stay fine; rain critters and shooting stars follow the weather.

### Trees
`island/FruitTree.svelte`: one per person, four fruits filling toward the goals. A met fruit falls
and the owner's tap (within 22u) picks it up for 60 かいがら (`contract/pocket.ts`); all four make a gold one, 150. Other
taps open the popup: goals, [daily checks](#daily-checks), meals.

### Daily checks
`model/checks.ts`: 顔, HIIT, Core, ticked by the owner, never from Health; 0 ベル.

### Shaking a tree
`island/treeShake.ts`: three quick taps (within 1.2 s) shake any tree but bamboo: nests, bugs, branches, coconuts,
never fruit; presents `island/treeGifts.ts`; shared. Wasps chase the shaker ([Event music](#event-music)).

### Scene interactions
`island/sceneTaps.ts`: everything answers a tap softly, ≤ 4 flourishes; water casts ([Critters](#critters)), flowers
get watered ([Island care](#island-care)), empty ground walks ([Walking](#walking)). **Tap targets**
(`world3d/pick3d.ts`, `island/hitbox.ts`): a thing's visible body, ≥ 44px, front wins; overlays own their taps; nothing
on a building's footprint; WebKit never retargets (`ui-state/exactTaps.ts`).

### Balloon
`island/balloon.svelte.ts`: by day every 45–90 s; the present lands clear of the controls; contents by NH's rates
(`island/catalog.ts`, `npm run catalog:build`).

### Shared world
[backend](backend.md#shared-world): catches, pick-ups and drops on all
phones, villagers and fishing in step; first claim wins; a partner's act within 12 s plays here, older ones only change
the island.

### Sleep
`ui-state/presence.ts` ([decisions](decisions.md#sleep-by-presence)): a villager is awake while its person's app is open
(45 s grace), else asleep where it stands; a tap wakes it for a minute.

### The guest
`contract/guest.ts` ([backend](backend.md#the-guest), [decisions](decisions.md#the-guest)): ゲスト, its own key
([runbook](ops/runbook.md#10-pair-a-phone)); tests `?demo&as=G`. A member's app and island life, except: 健康 is 活動
only (no body data in its snapshot); ボット read-only; its ベル read 0; its harvest tap marks only its own recap seen.
Who is "the partner": `ui-state/cast.ts` islandActors.

### Decorating
`world/decor.ts`, `island/decor.svelte.ts`: anyone places NH's outdoor furniture in /editor
([island-layout.md](island-layout.md#phone-editing)); ≤ 1,500 objects. On the island a piece jiggles in place on a tap;
a seat is walked up to. **The gym** (ジム), in rooms and on the island: a tap uses a piece in a loop
(`tent/uses.ts`); **stood-at** pieces (`standFx.ts`) sync as seats.

### The tent
`tent/`, `store/tent.svelte.ts`, `contract/tent.ts`; the homes are the same system; one place at a time
(`store/where.svelte.ts`). Sizes `ROOM_SIZES`, ≤ 120 pieces; the camera `rooms/pan.ts` or [First person](#first-person);
arches pass between posts (`scripts/room-pass.ts`); **stereos** (`tent/stereo.ts`) play on the room's
[stage](#shared-music). **Table tops:** one small thing a tile, carried with the table. **Whose room:** anyone arranges
any room; a home's look stays its owner's. **Saved arrangements:** three a room (`contract/roomSave.ts`). Models:
[world3d-assets.md](world3d-assets.md#room-packs).

### Critters
`world/critters.ts`: NH species on the Tokyo clock, seeded ([backend](backend.md) "Ambient life"); catches shared by
id; seasons 3× in NH's months, hours hold. **Fishing** (`world/fishing.ts`): a tap on water casts, any tap but a door
reels. **Bugs:** a tap nets; **how the bugs move**: NH's paces. Diving: `world/sea.ts`.

### Beach finds
`world/beach.ts`: shells, four dig spots a day, mushrooms, bottles, star fragments; seeded and
shared; first finds go in the ずかん.

### Island care
`world/care.ts`: weeds, watering, the rock; fields [farming.md](farming.md). A flower watered
yesterday by anyone is 1 in 4 a hybrid today (seeded, the same on every phone), greeted once per phone.

### Snowballs
`world/snowball.ts`, `island/snowballs.svelte.ts`: winter only, two shared balls a day on snowy grass, never on a field
(one left there goes back to its spot); the live `roll` and the record's `snow` row share them.
- **Kick and push:** a tap kicks a ball in place (from size 0.45 a short shove, which frees a big ball from a corner).
  Touching it, a tap beyond pushes it along the walk (if it can't move, you walk). It grows on snow, shrinks off it.
- **Blocked:** it slides along obstacles and a field's edge; in a corner it stops, a kick there takes the turn that
  rolls farthest, a short one bounces back. It breaks in water or off a drop, back in 10 min or after a building visit.
- **Snowboy** (`island/snowboys.svelte.ts`): one ball pushed into the other stacks them, the larger as the body (a
  `snowboy` row). Perfect = both ≥ 85 and the head 80–95 % of the body. He stands his day and the next three, melting.
- **Gifts:** a perfect snowboy (or your first) gives a large snowflake (125 かいがら), a perfect one also one a day for
  talking to him the next 3 days, and the island NH's next Frozen piece nobody has (`tent/frozen.ts`: 12 in NH's order,
  in もようがえ from his day; his line names it). It stands in for NH's DIY recipe: a fold of the `snowboy` rows, no
  writes.
- **Throw** (`world/snowThrow.ts`): a 420 ms still hold on another character lobs a ball hand to chest over what's
  between, any distance (0.5–1.2 s, higher the farther; 「あたらない…」 only when no arc clears); a hold where a tap
  would act elsewhere does nothing. Live `snow`, presence only, ≤ 1 / 700 ms. しずえ explains it once a phone.

### Pond
`world/pondFish.ts`: fresh-water fish by where you cast; rare river fish (weight ≤ 0.4) stray into the pond at half odds
in their months and hours (~1–7 % of shadows).

### Zukan
`model/finds.ts`: from 設定; a row per kind, shared first finds, each person's tally
([backend](backend.md#tally)).

### The museum
`museum/` ([island-layout.md](island-layout.md#the-islands-buildings)): rooms in `plan.ts`, one drawn at a time; a
doorway changes the music ([Place music](#place-music)); baked light; visitors; NEW tags.

### First person
`rooms/firstPerson.ts`: the eye button in rooms, the museum and the shop (off by default, `island.fpv2`); a drag turns
the head, a walk never does; a pinch is the lens, 50°–130° (`rooms/lens.svelte.ts`). The island has none.

### The shop
`shop/`, `contract/shop.ts` (`npm run shop:prices`): タヌキ商店, paid in かいがら, never ベル
([decisions](decisions.md#the-shops-かいがら)); everyone has a pocket. 24 pieces a day, one stock for all three. A piece
is the island's (from `SHARED_FROM`, `contract/owned.ts`): anyone's buy, find or gift is everyone's to place and leaves
the stock; one bought today shows 持っている for everyone (a second buy is refused `owned`); pieces everyone places free
are never sold. With everything had, the day's 24 still show, each 持っている, under 「島の家具はすべてそろっています」.
Wallets and pockets stay each person's. Prices NH ÷ 20 (a sell ≥ 3); catches and beach finds sell × 10; ≤ 10,000.

### Dialogue
`island/Talk.svelte`: NH's box, 33 ms a glyph, two lines a page, auto-turn after 6 s.

### Villager taps
Mine: a squish. **Phrases** (`island/SayPicker.svelte`): ≤ 20 characters, 4 s on every phone. The partner's: a
ハイタッチ on both (`world/highFives.ts`).

### Players
[players.md](players.md).

### Visitors
`world/visitors.ts`: at most one (K.K. aside), seeded by date. Priority: an event's host, the wedding couple, Celeste,
Pavé, nobody Saturday from 18:00 ([K.K.](#kk-on-his-stool)), Daisy Mae (Sunday 05–12), else the day's `ROTATION`
visitor (Mon–Sat, each once a cycle, a week apart across cycles, Wisp never Saturday). Hours: Wisp 20–04, the beach ones
06–18, the rest 06–22. They stand at the visitors' spot; Gulliver, Gullivarrr and Wendell wash up on the beach.

### Visitors: roles
`world/visitorRoles.ts`: shops (Gracie, Wardell), gifts (Pete, Leilani, Lottie), Katrina's
fortune, Wendell's fish, cheers (Chip, Nat), chat; plaza and chat/cheer characters ask おねがい ([farming.md](farming.md)).

### K.K. on his stool
`island/kk.svelte.ts`: a fixed layout piece (`?kk=show|day|asleep`): the show Saturday 18:00–24:00, strumming by day,
asleep 00–06; a tap offers a song on the island's [shared stage](#shared-music).

### Visitors: life
`island/visitorLife.ts`: the director's fourth actor; Gulliver wakes on the fifth tap.

### Halloween
`island/Halloween.svelte`: Oct 31, pumpkins all day, lit 17:00–24:00 with Jack.

### Holiday hosts
`world/events.ts`: Franklin (Turkey Day), Jingle (Toy Day), Zipper (Bunny Day week: eggs from
balloons, digs and the line).

### Birthdays
`world/birthday.ts`: from `PEOPLE` in `config/rules.ts` (Feb 29 → Feb 28); hats and a cake
whose tap plays ハッピーバースデー on the [shared stage](#shared-music).

### Wedding countdown
`world/wedding.ts`: the 結婚式 board's date ([wedding.md](wedding.md)); milestones bring Reese and Cyrus, the day
fireworks from 19:00.

### Shooting stars
`world/stars.ts`: clear nights 19:00–04:00, a streak in open sky only; a sky tap during one is a wish, a star fragment
next morning. <a id="celeste-and-meteor-showers"></a>**Celeste and meteor showers** (`world/meteor.ts`): about one
night in ten, ≤ one a week, a star every 3–8 s.

### Fireworks
`world/fireworks.ts`: August Sundays, New Year's, the wedding night, and when both meet every goal; a sky tap adds one;
≤ 4 bursts.

### Group stretching
`island/stretching.ts`: the tape deck plays on a day either met Exercise, or 06–08; a tap plays ラジオ体操 on the
[shared stage](#shared-music) and awake villagers stretch; once a day.

### Trips
旅行 ([travel.md](travel.md)): `travel/TravelSheet.svelte`. <a id="offline-maps"></a>**Offline maps**:
`offline/SaveButton`, `travel/OfflineMaps`.

- **The list** (the viewer's too): no tab bar; 共有, ⚙. **A trip:** 日程 · 準備 · 持ち物.
- **日程:** the trip's map on top (~40% of the page between the bars, 200–360px; it never scrolls away), every day on
  one page under it; a trip without a map (Seattle) the list alone. A day's heading is its date and weekday
  (「● 2/11（木）」, held at the list's top; a tap opens its photo, tip and hike facts). One row grid for every line:
  time · marker (its pin's dot; a hollow ring off the map) · name (its gloss soft) · 「泊」 / **未予約**; events and
  plan rows smaller on the same grid. No pass card, no how-line, no minutes or km. A tapped line is selected (a tap
  again lets go, as does scrolling it out of view): its pin ringed, its day focused on the map, its legs' times, notes,
  sun and Googleマップ under it; a tapped pin selects its line. Each fact once a screen.
- **Now:** one yuzu line on the stop we're heading to; the page opens on it.

### Seasonal look
`panel/SeasonSection.svelte`: forces the island's look only (`pref seasonLook`).

## Motion
`motion/director.svelte.ts` (one state per actor), `motion/idleLife.svelte.ts` (ambient life's slots); reactions
`REACTIONS`, never on first render.

### Walking
`island/tapWalk.ts`, `layout/nav.ts`.

- **Only empty ground walks:** anything to do acts in place; doors, the board and seats are walked up to. Off-limits
  ground snaps to the nearest reachable point.
- **Position persists**; a gone phone leaves its villager asleep there. **No teleports** on other phones. **The camera
  never follows a walk.**
- A newly met goal walks the villager to its tree; ふたりでぜんぶ brings both together for a high-five.

## Chrome and tokens
- **Banner** (`ui/Toast.svelte`): one at a time, wrapped by phrase
  (`i18n/phrases.ts`); undo and retry as the one bottom snackbar (4 s). English in Japanese copy: `lang="en"`.
- **Buttons:** primary leaf, secondary cream ([Unified kit](#unified-kit)); "can't now" = `aria-disabled`.
- **Text:** `--text`, `--text-soft`, `--leaf-text`, `--coral-text`, `--sky-text`; ≥ 13px; 4.5:1
  (`styles/contrast.test.ts`). **Focus:** one `:focus-visible` ring (`ui/modality.ts`).
- **Tokens:** `styles/tokens.css` only (`styles/vars.test.ts`); coral for errors; `--person-a` / `--person-b`
  CVD-checked. **Theme:** light only (`e2e/night.spec.ts`); only the scene follows `data-tod`.

## Copy
Two zones by where a string shows (`i18n/linebreaks.test.ts`):

- **The world** (island, rooms, HUD, bubbles, world toasts): spaced kana, `word-break: keep-all`, no run over 12.
- **Everything opened from it** (sheets, dialogs, the editor, the board, the shop's list) **and the leaf menu**: kanji
  Japanese, `word-break: normal`. A bubble is keep-all anywhere; a banner takes its act's zone.
- **Dots:** 「・」 inside a phrase, 「 · 」 between items. **Register:** English Study and すごろく casual.
- **One spelling a term:** 設定 · 記録 · 目標 · 歩数 · 体重 · 完了 · 削除 · 取り消す · 保存 · 編集 · 決定 · キャンセル ·
  閉じる · 戻る · 元に戻す · もう一度 · 今日 · 変更 · 並び順 · 同期 · オフライン · 住民 · ゲスト · 姿 · 模様替え · 片付ける ·
  季節 · 天気 · カテゴリー · 図鑑 · 捕まえた · 作る · 資料 · 詳しく · 並べ替え · すべて · 準備 (結婚式's tasks; やること is
  only the shared list); a day `11/4（水）`, alone `11月4日（水）`. Game words (ベル, かいがら, がんばり, ふたりで全部,
  いつもの, ごはん, ごほうび) and NH's names stay.

## Small screens
Compact = `(max-height: 700px) or (max-width: 359px)`, tiny = `(max-width: 339px)`; portrait; wider screens centre
480px. No horizontal scroll at 320, inputs ≥ 16px (`inputs.test.ts`), targets ≥ 44px; the keyboard via
`ui/keyboardInset.svelte.ts` (`--kb`); safe areas only via `--safe-*`, `--ui-top`, `--pad-foot`. Check 393×852,
375×667, 320×568.

## Official art
NH art only from `static/art/` via `<OfficialArt>` (a missing file never breaks a screen); WebP, never upscaled;
Japanese names; one file a picture (`scripts/art-dedupe.ts`). Manifest and pipeline: `lib/art.ts`,
`scripts/art-packs.ts`, [runbook §7](ops/runbook.md#7-refresh-the-official-art); models
[world3d-assets.md](world3d-assets.md).

## Sound
`lib/sound/`. <a id="sound-settings"></a>**Sound settings** (設定 → サウンド): ミュージック, 効果音, 音量 0–10; off at
first, per phone. Nothing sounds without a visible reason; effects are placeholders (`synth.ts`).

### Hourly music
One track per Tokyo hour (`hourly.ts`) in sunny / rain / snow, 3 s crossfade, gapless; the opening theme first;
low-passed under a sheet.

### Event music
NH's event tracks replace the hour's (`events.ts`). **Cut-ins** (per phone): the wasps' chase and sting, Franklin's
jingle. Now Playing and Media Session name the track.

### Place music
A room's own track (`places.ts`): the museum's rooms, the shop; the tent and homes none. Priority (`choose.ts`):
opening, cut-in, shared stage, room, island.

### Shared music
`sound/stage.svelte.ts`: music someone starts is a **stage** (K.K., stretching, the cake, each room's stereo), heard
wherever audio is on; mechanism [sound-sync.md](sound-sync.md). <a id="kk-slider"></a>**K.K. Slider** (`kk.ts`): live
files on the stool, airchecks on stereos; never the last song twice.

### Ambience
`ambient.ts` by hour, month and weather (waves always; nothing alive in rain or snow); procedural beds
(`ambientSynth.ts`) unless a file `ambient.<id>` exists.

### Cues
`cues.ts` maps moments to sounds; nothing calls `play()` directly: outcomes call `cue()`. The day's first open plays a
radio jingle (`radio.ts`); a missing file borrows a `like`'s; world cues skip while covered. Dialogue is silent.

### Taps
No text selection or iOS callout (`.selectable` opts in). Every tappable names its sound in `data-sfx`; one listener
(`taps.ts`) plays it; `aria-disabled="true"` swallows the click with `boop`.

### Mix
`mix.ts`: music, ambience, effects; 音量 squared (default 0.8); jingles duck the music; effects decode at unlock, `lazy`
ones at first play.

### Engine lifecycle
`player.svelte.ts` drives `engine.ts`; rules in `session.ts` (`engine.test.ts`). The chunk loads at launch with a
setting on, else at the first tap. **Unlock:** the first tap creates the context; nothing queues. **Suspend:** idle
effects sleep, hidden pauses, music off frees files. **iOS session:** `ambient`; a playing video switches it to
`playback`.

### Audio files
`static/audio/manifest.json`, `static/audio/kk.json`; `v` is a content hash, so `/audio/*` is immutable
([backend.md](backend.md#service-worker)); never precached. `npm run audio:music -- <dir>`; `sound.test.ts` checks
paths, hashes, budgets.
