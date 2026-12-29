# 共有 (sharing with friends)

A **share** is a link only invited people have (a capability, never indexed): friends see what we see, read-only. A
share is a **kind, nothing picked**: one model on the relay, one management page in the app, one viewer at
`https://umeway.github.io/#<token>`; every visit reads the relay **live**. Trips' part: [travel](travel.md#sharing).

## The model
`share` rows on the record (`relay/src/share.ts`, contract `contract/share.ts`), one kind each (`SHARE_KINDS`: the
tables its snapshot may read, whitelisted fields, maximum size) and a ref by kind (`shareRefOk`, shape only: `all` for
trips and trails, `SHARE_REF`; a calendar's id):
- `trips`: the whole trips page ([travel](travel.md#sharing)).
- `trails`: **every trail**: the 14 guide trails and every registered hike standing, anyone's, each with its photos,
  cover and start time.
- `calendar`: one カレンダー (`contract/calendar.ts`, `relay/src/calendar.ts`): `{cal: CalData}` (title, months,
  members and their packed marks, its options; never who made it); a 空き予定 one's only read (its marks ours). Made with the calendar (`cal_save`; expiry `calShareDays`: the
  smallest preset past its last month + 14 days), deleted with it (`cal_del`: the token then answers gone `off`);
  `share_list` names it by the calendar's title (`name`, null when the calendar is gone after a restore).

A share has a 22-character token (16 random bytes), an expiry (1週間 · 1か月 · 3か月 · 1年), a label and its visits; at
most 20 live a kind (`SHARE_LINKS_MAX`; 2 a calendar). The token rides in the URL's fragment (`shareUrl`): never sent
to Pages, never in a Referer.

**API** (`/api`, any of the three keys; shapes in `relay/src/share.ts`): `share_list` (`today`: the friends' requests),
`share_make` (`cap` past the live links), `share_set`, `share_visits`, `share_del` (an ended link, a calendar's too;
never the calendar itself), `share_clear` (ended links, ≤ 500).

## The visitor's reads
- **`POST /share`** `{t}` (text/plain JSON; `self: true` from a paired phone: not a visit) → `{ok: true, kind, ref,
  exp, data}`, gone `{why: 'off' | 'expired', exp?}` (an unknown token answers `off`) or busy (429, 503).
- `trails`' `data` (`sharedTrailsOf`): the guide's trails, then the hikes, keyed `u1`…, never their ids; a plan's
  `{p:}` values stay tokens; photos as their place on the trail (`n`) and size.
- **`POST /share/mark`** `{t, m, c}` (a `calendar` link's only, ≤ 2,048 characters): member `m`'s cells `c` (1..62
  `[date, 'o' | 'a' | 'x' | '']`, `calCellsOf`) applied cell by cell (last writer wins a cell; idempotent) → the whole
  `CalData` (a write is a refresh); 200 `stale` (the member or a date gone: nothing applied); 200 gone (also a body
  without a token-shaped `t`); 400 `bad` (never retried); 200 `bad` on a 空き予定 calendar (nothing applied); busy.
  Anyone with a 日程調整 link marks as any listed name. Never a visit. Logged past the token: `share` `op: mark`, ok or
  `why` `stale` · `bad` · `gone` (its calendar gone) · `expired`, a line a minute each at most (`n` the marks since);
  an unknown or off token and busy say nothing.
- **`GET /share/p/<token>/<key>/<n>?s=th|full`** (`sharePicPath`): the thumb or the picture from `hike_img`, only while
  the share is live and the photo is in its snapshot (else 404); `private, max-age=86400`. Never a visit.
- All three answer only `SHARE_ORIGINS` (`https://umeway.github.io`, localhost, an `<img>` without an Origin), never
  `ALLOWED_ORIGINS`; the island's routes never answer the friends' origin.
- A visit counts unless a bot, our phone, the same visitor within 30 min, or past 6 an hour from one network a link.
  The owner's card shows 閲覧 n回 (tapped: the visits).

## The 共有 page
`components/shares/`, a lazySheet (`openShares(kind?, over?)`, own chunk and strings `i18n/share.*.json`): the menu's
共有 tile opens it as a page; りょこう's or トレイル's share disc as a sheet over that page (✕ back to it), a new share
starting on its kind. Anyone paired, the guest too; online only. At the top, small: 今日の閲覧 n / 5000. A card per live
share (kind, name, what it shows, who and until when, 閲覧 n回), the ended ones under a fold. Turning off and deleting
undo on the snackbar (a delete sent as it ends or the page hides, `delHeld`), where コピーしました and failures dock too.
新しい共有: the kind (旅行 · トレイル), 名前（任意）, 有効期限 (1年 first). 共有 is the thing, リンク only the URL.

## The viewer
`https://umeway.github.io/#<token>`: `app/src/pub/`, its own build (`app/vite.pub.config.ts`, `npm run build:pub` →
`app/build-pub/`, base `/`). No SvelteKit or service worker; `src/pub/shims.ts` and `soundOff.ts` stand in for the
app's. A module reaching `static/` beyond `travel` and `hiking` fails the build.
- **One read** (`shareRead.ts`): `POST /share {t}` once the page is visible; the token stays in memory only.
- **Drawn by kind**, each kind's pages a chunk loaded with its reply (first load ~50 KB gz): **trips** the app's trips
  pages read-only (`src/pub/trips/`); **trails** `components/hiking/Trails.svelte` on `shareSource.ts`; **calendar**
  the board ([calendar](calendar.md#the-viewer)).
- **A trip** is the app's `travel/TripView.svelte` (持ち物 with the bag, no NH art); its map has no locate button; the
  map and the campsites are their own chunks. A trail's map has no location or compass discs (no hike mode).
- **Fonts** `styles/fonts-viewer.css`: no 700 kanji face (bold kanji take the system's): ~180 KB a cold load, not ~620.
- **States:** a card each for expired (with its date), unusable (no token, off and unknown alike), busy, offline
  (もう一度).
- **JA/EN:** a small 日本 | EN where the app has ✕ (the trips list, トレイル's list and 地図); the browser's language
  first, kept for the session. A calendar link is always Japanese, with none ([カレンダー](calendar.md#the-viewer)).
- **Levels** (a trip, a trail) are history entries (`history.state {lvl}`; the `#token` never rewritten): back is ‹ to
  the list, forward reopens it, a reload starts on the list, another link (hashchange) starts over.
- CSP `<meta>`, `no-referrer`, `noindex`. Tests: `src/pub/*.test.ts`, `npm run e2e:pub`.

**The site:** umeway's `publish.yml` ([template](ops/umeway-publish.yml), [README](ops/umeway-README.md)), nightly and by
hand, no secrets, builds the fitness commit live on island-fund.pages.dev (`robots.txt`: `Disallow: /`).

## Guardrails
All cheap in Durable Object writes (`relay/src/share.ts`, `relay/src/gate.ts`):
- **The friends' day:** every request of a live link, all shares together, at most **5,000 a Tokyo day**
  (`SHARE_DAY_MAX`, also a var; an unknown, ended or off token never spends it), counted in `storage.kv` `share_day` in
  batches (a restart undercounts by ≤ 9). Past it: 503, the isolate shuts the routes till Tokyo midnight
  (`ShareStop`), one warn `share.budget` and `/health/log`'s `shareFull` (health.yml alerts).
- **A share's day:** 1,000 reads and marks (`SHARE_LINK_DAY_MAX`), then 503 for that share; a trails share's photos
  apart, 3,000 (`SHARE_LINK_PIC_DAY_MAX`); `share.budget` `what: link` / `pic` once. **The marks' day:** 2,000 writes, all calendars (`CAL_MARK_DAY_MAX`;
  `share.budget` `what: mark` once), then busy; busy too while the write guard sheds (held 60 s: `writesCached`).
- **The gate** (before any object): 503 past 60 % of the account's day of Worker or DO requests; 429 past a network's
  minute in the isolate (`/share` 30, pictures 120, `/share/mark` 20); `gate.refused` logged at most once a minute.
- **The record's own:** `POST /share` 600 reads a minute in all, 30 a visitor (the hashed address, an IPv6 /64), 20
  unknown tokens an hour; `/share/mark` 20 writes a minute a visitor; a network's photo misses past 20 an hour busy.
- **Rows:** a calendar read ≤ 33, a mark ≤ 34 read and 1 written; a trails read or photo one `share` row (and one
  `hike_img`): the snapshot (≤ 4 M characters, else `gone`) is built once for all trails shares and held till a trail
  row changes or 10 min pass. Every budget spent ≈ 170k rows read, ≤ 8k written, ≤ 6.7k DO requests a day (a few %
  of the Free plan); the rows reach the log object's meter lazily, never per request.

## Not shared, ever
Health, money, guest-only data, `{p:}` values (a plan's party, planner and link; booking refs), hike notes, who did
what, YAMAP refs and ids (`hike`, `hike_pic`, the pictures').
