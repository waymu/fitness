# カレンダー

A calendar we share with friends by its link: chosen months (≤ 6), of one of two types (`opts.type`, fixed once made;
the form's 種類):
- **日程調整** (`poll`): names we set (≤ 30); friends open the link and mark days ○ · △ · ✕ as one of the names (pick
  only; the link is the capability).
- **空き予定** (`avail`, [below](#空き予定)): one row, ours, ○ · ✕ a day; friends only see it.

Either type's `opts.theme` (`plain` | `fish`, the form's 見た目 switch 魚のテーマ) is how friends see its link: the
app's look, or [the fish theme](#the-friends-page). The app's own boards keep the app's look.

Record and `POST /share/mark`: [sharing](sharing.md); the model `contract/calendar.ts` (rows packed a char a day; ≤ 62
cells a write, last writer wins).

## The board

`components/calboard/Board.svelte` over `lib/calendar/sync.svelte.ts`'s `CalSync`, its month `MonthGrid.svelte` (shared
with 空き予定's board). Results are home, input a task:
名前を選んで入力 (a pick enters), or name ▾ and one slot, 入力する / 入力を変更 → 完了 (sends now, 「n日を入力しました」;
other exits lose nothing). The month: 58 px rows, in view at 375×667; a line under its name only offline or failed.
A results cell: its day (today ringed), tinted by the ○ share, and with ≤ 3 names a 13 px line each (the mark, then the
name's first two characters, longer only to tell two apart: `summary.ts` `shortNames`; 未入力 a soft dash; rows 66),
else the ○ count or ◎ (no ○ a soft 0, nobody blank); past days faint. 候補日 (`bestDates`: from today, all once past;
the most ○, then △, every tie) are ringed gold, their day on a gold pill, a gold dot on the month arrow toward one in
another month; no list. An input cell: my mark (`Mark.svelte`). Under the month: results, the key (候補日, and with
counts 数字は○の人数) and holidays; input, holidays, the hint and この月をまとめて's chips (`BulkFill`). Who has answered:
入力済み / 未入力 on each row of the name picker (no count on the board). Input taps cycle ○ → △ → ✕ → blank; results
taps open `DayDetail` (everyone's full names); the app's link row hides while marking; `FullTitle` shows a cut title
whole. The sheet: a save landing after its form was
left moves nothing; a calendar found deleted (opening, saving, a write) leaves the list and this phone (its kept name
and unsent marks).

## Saving

Pending cells go 1.2 s after the last tap (62 a request, one in flight); unconfirmed cells lie over the reply. Hidden
or disposed: a keepalive of the cells not in flight or kept (taken after the close, its cells still leave the
store: never resent over a newer mark). Offline retries 5 / 15 / 60 s, then on online, focus or
a tap; busy (or a reply not ours) shows もう一度, retried once at 60 s; no timer runs hidden. Stale reads once; bad
drops; gone: the link's card. Reads on visible or focus (≥ 15 s apart) and every 60 s while touched in the last
3 min, never while writing.

## The viewer

`pub/calendar/CalendarShare.svelte`: always in Japanese (no 日本 | EN, whatever the browser's language, as every
calendar link): the title bar over the board, opening on results, on the link's CalIO
(`linkIO.ts`: reads `POST /share`, writes `POST /share/mark`, a gone reply hands back to the page); the name and unsent
cells in localStorage `cal:<FNV-1a of the token>` (`storage.ts` `VIEWER`), never the token. Fish-themed: the 空き予定
page's scenery (`FishSea.svelte`) and sign, the title on it between the shown month's two fish, the board on a card
over the sand with a fish a day (top-right, clear of the lines and the count); the theme-color and
the page's colours follow the month (`avail.ts` `seaOf`).

## 空き予定

Our free days for friends to see (umeway/ume's page, where anyone with it could write).
- **Record:** one member the relay makes and keeps (`わたしたち`, never shown); `opts` `{type: 'avail', theme: 'plain' |
  'fish', to}` (`to`: the greeting's name, ≤ 16; a 日程調整 one's always ''). The link's `POST /share/mark` answers `bad` (`CalCore.apply` `friend`).
  A backup row loads only with its one member; one from before the options (none, or `{}`) is a 日程調整 one.
- **Form:** 種類 (new only), タイトル, 月, 呼びかけ（任意） (「陽菜、会いたいよ！」 said under it), 魚のテーマ (a switch).
- **App:** the link row over `calboard/AvailBoard.svelte`: ○ or ✕ large (no counts), the key (○ 参加できる n日 · ✕
  参加できない n日); a tap cycles ○ → ✕ → 未入力 ([Saving](#saving)); この月をまとめて 平日を○ · 土日を○ · 未入力を✕ · 消す.
  The app's look; the form says the title is the app's alone.
- **Viewer:** `pub/calendar/AvailShare.svelte` on `linkIO.ts`, reads only (no name picked: nothing written or kept),
  drawing [the friends' page](#the-friends-page).

## The friends' page

`pub/calendar/AvailPage.svelte`: umeway/ume's page, its markup and style.css ported as they were (the app's body and
heading rules undone), read-only and always in Japanese (no 日本 | EN, whatever the browser's language). The banner:
梅田のスケジュール on the wooden sign (every 空き予定 link; the page's title too), 「{name}、会いたいよ！」 in the bubble (none
without a name); the board on paper: ‹ 2027年1月 › (the calendar's months; an end's arrow faded), the legend (○：参加
できる ×：参加できない ―：未回答), the month on the month's grid lines (土 blue, 日・祝 red, today a yellow ring, a
holiday's name in its cell from 560 px), ○ rose and × navy drawn in CSS, ○ n日・× n日 with 今日, the holidays. The
month's colours (avail.ts `seaVars`) and the browser's theme-color follow the month shown. No signpost.
- **Fish theme** (`lib/calendar/fish.ts`, ume's `fish.js` ported: a seed, the same fish; its own chunk, ~4 KB gz,
  loaded with a fish-themed link of either type): the sea over the sand with sky flowers and bubbles (`FishSea.svelte`,
  shared with the 日程調整 viewer; none with reduced motion), the
  month's two fish either side of the sign, each day's fish, flowers on the days outside the month. Each fish an
  `<img>` of an SVG `data:` URL (no image file or font, no `{@html}`). Without it: the same page on the month's pale
  colour, the marks centred.
