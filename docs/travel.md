# 旅行 (trips)

The travel guides (Okinawa, Seattle, New Zealand, Zao). The UI is [design.md §Trips](design.md#trips); this file is the
data, the relay's part and the map.

## Rules
- Everyone edits the packing list, the guest too; ticks are **per person**; no ベル tie-in.
- Booking references, full names and personal URLs never enter the repo: they are trip notes on the relay.
- Maps: MapLibre on OpenFreeMap ([decisions](decisions.md#the-trip-map)); the position never leaves the phone; nothing
  downloads ahead unless asked.
- A trip that's over is read-only (`components/travel/when.ts readOnly`).

## Content
`app/src/lib/travel/trips/<id>.ts` (okinawa, seattle, nz, zao), loaded by `loadTrip(id)`, edited by hand;
`trips.test.ts` pins each trip's counts and fails an ID-like run outside `{p:}`.

### Data shape
[`types.ts`](../app/src/lib/travel/types.ts). Guide text `{ja?, en?}` (the reader's locale, else the other); chrome in
`i18n/travel.{ja,en}.json`. Tokens (`travel/tokens.ts`): `{km:}`, `{m:}`, `{c:}` follow the device's units; `{p:key}` is
a private value. Each trip's dates and `tz` drive "today"; `dayColors`, one a day.

### Rows
A day row's `kind` (`RowKind`): `stop`, `stay` (not `booked`: 「未予約」), `leg` (no line: its time and words in the
details of the stop it reaches; `go`, the way and minutes where no routed `Leg` has them, is data only), `event`,
`flight`, `sun`. Nothing shows a leg's way, minutes or km, nor does a note (`LEG_ECHO` in the test); a gloss follows
「 — 」 (`itinerary.ts DASH`).

## Itinerary
`lib/travel/itinerary.ts itinerary(trip, locale)`: days, their stops, legs and stay. 日程 (`TripView`) is the map over
the list: the map follows the list (`MapTabProps`: the day at its top, the selected line's stop); a pin tapped selects
its line, the empty map deselects (line and pin share the stop's id). 日程's lines are `components/travel/ledger.ts`.

### Private values
One `trip_note` row a trip on the record (whole `v`, latest `at` wins; backed up nightly). Unset keys show 🔒 ・・・.
List the keys with `node scripts/record.ts dump` (filter `trip_note`); set a note by `record.ts load` of a 600-mode
`/tmp` file holding one `trip_note` event with **every** key (the row replaces the note) and a fresh id, then `rm` it.

| trip | keys |
|---|---|
| okinawa | `flightRef`, `ticket`, `carRef`, `onboardingUrl`, `traveller1` |
| nz | `flightRef`, `expediaRef`, `traveller1`, `traveller2` |
| hiking | `kinpu`/`akigawa`/`ono` + `PlanUrl`, `Party`, `Planner` ([hiking.md](hiking.md)) |

## Packing list (relay)
Contract `contract/pack.ts` (relay and phones); store `components/travel/packing.svelte.ts`; rows `pack`, `pack_chk`,
`pack_reset` ([backend](backend.md#events)). The trip's `packing` seeds until an op touches an id; a set replaces an
id's state, `rm` hides it for good; latest `at`, then G > B > A. `ord` is fractional (`ordBetween`); seeds only append.
A tick holds when a person's latest `pack_chk` is `v: 1` after their `pack_reset`. Caps: 300 items, 300 ticks a person.

## Maps
`components/travel/whole/`: `AllDaysMap.svelte` (one map a trip page, atop 日程, kept while 準備 or 持ち物 shows; the
viewer's too), lazy `engine.ts`, `style.ts`, `logic.ts`; shared core in `components/map/` ([design](design.md#maps)).
Tiles: `BASEMAP` (OpenFreeMap), the only map third party (CSP). Overlays: legs in the day's colour, stops (the focused
day fitted, the others faded; the selected stop ringed, panned into view), Okinawa's candidates (campsites, nature,
food), saved places within 2 km of the day's path (never in the viewer). 全体 (top left) shows the whole trip till the
list's day or line changes. States (`data-mode`): loading, ready, offline, failed, lost. Locate asks permission on the
first tap; over 50 km from every stop the map stays on the route.

## Photos
`static/travel/<trip>/`: WebP ≤ 720 px, lazy; a failed one is the paper placeholder (`ui/photoFallback.ts`).

## Sharing
A 共有 link shows the **whole trips page** read-only without a key ([the friends' viewer](sharing.md#the-viewer)) until
it expires or is turned off; made on the 共有 page ([sharing](sharing.md#the-共有-page)). Shown: guides, packing (no
ticks), non-private note values; never `{p:}` values or who packed what. The relay builds it (`sharedTrips`, ≤ 200 KB,
`redactPrivate`, fail closed).

### The relay's part
`relay/src/share.ts`, own tables `share`, `share_visit` (500 a link, trimmed every 50th), `share_seen` (daily-salted
hashes); API, reads and limits: [sharing](sharing.md#the-visitors-reads). A visit keeps its minute, device class,
country and hash; no IP, UA or cookie. The 03:00 cron deletes links 90 days after they end.

## Offline
Caches: [backend](backend.md#service-worker). Plan `lib/offline/plan.ts` (≤ 3,000 tiles and 50 MB an area), saved
from ⚙ 設定 › オフライン地図; past 30 days 更新 replaces each tile in place (a cut-short run keeps the old ones serving).
The trash (there and on a trail's map) deletes at once with 取り消す (`components/offline/forget.ts`).

## Open
- Unchecked on a real iPhone: `text-wrap: pretty`, offline maps on Metal, 日程's lazy days on a fast flick.
- No map night tint; packing has no icon picker, note editing or cross-category moves.

## Trip facts
Each trip module's header holds its verified facts. **Place links:** a real place, never a coordinate (Evertrail's
Google link, `maps/place//data=!4m2!3m1!1s<FID>`, else `?api=1&query=`); never invent an FID; `?cid=` fails silently.
Seattle is English only, no map; its hikes open トレイル ([hiking](hiking.md#entry)).
