# カレンダー

A calendar we share with friends by its link: chosen months (≤ 6), of one of two types (`opts.type`, fixed once made):
- **日程調整** (`poll`): names we set (≤ 30); friends open the link and mark days ○ · △ · ✕ as one of the names (picked,
  never typed: the link is the capability).
- **空き予定** (`avail`, [below](#空き予定)): one row, ours, ○ · ✕ a day; friends only see it (the relay refuses their
  marks).

Either type's link may wear [the fish theme](#the-friends-page) (`opts.theme`, the form's 魚のテーマ); the app's boards
keep the app's look. A calendar link's page is always Japanese, whatever the browser's, with no 日本 | EN. The model:
`contract/calendar.ts` (a member's marks packed a character a day; ≤ 62 cells a write, last writer wins a cell); the
record and `cal_*`: [backend](backend.md#calendar-api); the link and `POST /share/mark`: [sharing](sharing.md).

## The sheet

`components/calendar/CalendarSheet.svelte` (the menu's tile; anyone paired, the guest too; online only): the list → a
calendar (its link row: 共有…, or リンクを作成 with none live; ⋯ 編集 · 削除, 削除 asked) → the form
(`CalendarForm.svelte`: 種類 new only, タイトル, 月, a 日程調整 one's names or a 空き予定 one's 呼びかけ, 魚のテーマ; removing a
member with marks asks first). A save after another phone's (`stale`) reads the calendar again and says so: my changes
kept where theirs touched other parts, else the form as the calendar now is. A calendar found deleted (opening,
saving, a write) leaves the list and this phone (its kept name and unsent marks); a save landing after its form was
left moves nothing.

## The board

`components/calboard/Board.svelte`, the sheet's and the viewer's, over `lib/calendar/sync.svelte.ts`'s `CalSync`; its
month `MonthGrid.svelte` (shared with 空き予定's board, the key and the holidays under it): 58 px rows, 66 with three
names; a five-week month above the fold at 375×667 (a six-week one with three names scrolls its last row in); one
status line under the month's name, only offline or failed.
- Results are home; input a task: 名前を選んで入力 (a pick enters), or name ▾ and one slot, 入力する / 入力を変更 → 完了
  (sends now, 「n日を入力しました」; other exits lose nothing). Who has answered: the name picker's rows only (入力済み /
  未入力). The sheet's link row hides while marking.
- A results cell (`DayCell.svelte`): its day (today ringed), tinted by the ○ share (a past day faint); with ≤ 3 members
  a 13 px line each (the mark, then `summary.ts` `shortNames`: two characters, more only to tell two apart; 未入力 a
  dash), else the ○ count (◎ everyone, a soft 0 when nobody who answered can, blank when nobody answered). A tap:
  `DayDetail`, everyone's names by mark (and my own mark, with a name picked).
- 候補日 (`bestDates`: from today, every day once all are past; the most ○, then △, every tie): ringed gold, the day on
  a gold pill, a gold dot on the month arrow toward one in another month; no list.
- An input cell: my mark, a tap cycling ○ → △ → ✕ → blank. Under the grid: results, the key (候補日; with counts
  数字は○の人数) and the holidays; input, the holidays, the hint till my first mark and この月をまとめて (`BulkFill`, undone
  on the snackbar).

## Saving

`CalSync` (its header has the detail), on the app's `appIO.ts` (`cal_get`, `cal_mark`) or the viewer's `linkIO.ts`. A
tap shows at once; pending cells go 1.2 s after the last (62 a request, one in flight). Hidden or closed: a keepalive
of what isn't already out (taken, its cells shown). Offline: retried at 5 / 15 / 60 s, then on online, focus or a tap;
busy: もう一度, retried once at 60 s; stale: read again once, stale again once that read landed is bad; bad: dropped,
もう一度 till a tap; gone: the sheet's list or the link's card; an ended board takes no tap; no timer runs hidden. Reads
on show or focus (≥ 15 s apart) and every 60 s while touched in the last 3 min. The name and unsent cells stay on the
phone (`island.calMe.<id>`; the viewer's `cal:<FNV-1a of the token>`, never the token), sent first next time.

## The viewer

`pub/calendar/CalendarShare.svelte` on `linkIO.ts` (reads `POST /share`, writes `POST /share/mark`; gone hands back to
the page): the title bar over the board, opening on results. Fish-themed: the title on the sign between the month's
two fish, the board on paper over the sand, each day's fish top-right in its cell; the theme turned on mid-visit shows
at the next opening (App loads the fish chunk with a fish-themed link), turned off at once.

## 空き予定

Our free days for friends to see, in place of umeway/ume's page. One member the relay makes (`わたしたち`, never shown);
`opts.to` the greeting's name (≤ 16; '' on a 日程調整 one).
- **App:** the link row over `calboard/AvailBoard.svelte`, the app's look (DayCell's input cells): ○ or ✕; the key ○
  参加できる n日 · ✕ 参加できない n日; a tap cycles ○ → ✕ → 未入力; この月をまとめて 平日を○ · 土日を○ · 未入力を✕ · 消す. The
  title is the app's alone.
- **Viewer:** `pub/calendar/AvailShare.svelte` on `linkIO.ts`, read only (no name: nothing written or kept).

## The friends' page

`pub/calendar/AvailPage.svelte`: umeway/ume's page ported as it was (markup and style.css) and kept so; no signpost.
梅田のスケジュール on the sign (the page's title too), 「{to}、会いたいよ！」 in the bubble (none without `to`); ‹ month ›
within the calendar's months, the legend, ○ n日・× n日 with 今日, the month's holidays; the month's colours (`avail.ts`
`seaVars`) and theme-color (`sea.ts`) follow the month shown.
- **Fish theme** (`lib/calendar/fish.ts`, ume's `fish.js` ported: a seed, the same fish; its own chunk, loaded only with
  a fish-themed link of either type): the sea over the sand with sky flowers and bubbles (`FishSea.svelte`, shared with
  the 日程調整 viewer; no bubbles with reduced motion), the month's two fish beside the sign, a fish a day, flowers on the
  days outside the month. Each fish an `<img>` of an SVG `data:` URL (no image file, font or `{@html}`).

## Logging

Never a title, a name, a token or a mark. The relay logs a make or an edit (`cal`), a keyed refusal's reason (`req`
`why: cal.<detail>`), a friend's marks by outcome (`share` `op: mark`, folded a minute), a snapshot or a friends'
route that threw (`do.error`) and the budgets ([observability](ops/observability.md)); the phone counts cells dropped
and replies that aren't a calendar (`swallow:cal.*`); the friends' viewer logs nothing.
