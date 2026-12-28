# カレンダー

A calendar we share with friends by its link: chosen months (≤ 6), of one of two types (`opts.type`, fixed once made;
the form's 種類):
- **日程調整** (`poll`): names we set (≤ 30); friends open the link and mark days ○ · △ · ✕ as one of the names (pick
  only; the link is the capability).
- **空き予定** (`avail`, [below](#空き予定)): one row, ours, ○ · ✕ a day; friends only see it.

Record and `POST /share/mark`: [sharing](sharing.md); the model `contract/calendar.ts` (rows packed a char a day; ≤ 62
cells a write, last writer wins).

## The board

`components/calboard/Board.svelte` over `lib/calendar/sync.svelte.ts`'s `CalSync`, its month `MonthGrid.svelte` (shared
with 空き予定's board). Results are home, input a task:
名前を選んで入力 (a pick enters), or name ▾ and one slot, 入力する / 入力を変更 → 完了 (sends now, 「n日を入力しました」;
other exits lose nothing). The month: 58 px rows, in view at 375×667; a line under its name only offline or failed.
A cell: its day (today ringed) and the ○ count or ◎, tinted (results; no ○ a soft 0, nobody blank; past days faint),
or my mark (`Mark.svelte`). Under it: holidays, then the hint and この月をまとめて's chips (input, `BulkFill`) or 候補日 (from
today; all once past) and 入力状況 (results). Input taps cycle ○ → △ → ✕ → blank; results taps open `DayDetail`; the
app's link row hides while marking; `FullTitle` shows a cut title whole. The sheet: a save landing after its form was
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

`pub/calendar/CalendarShare.svelte`: the title bar (日本 | EN) over the board, opening on results, on the link's CalIO
(`linkIO.ts`: reads `POST /share`, writes `POST /share/mark`, a gone reply hands back to the page); the name and unsent
cells in localStorage `cal:<FNV-1a of the token>` (`storage.ts` `VIEWER`), never the token.

## 空き予定

Our free days for friends to see (umeway/ume's page, where anyone with it could write).
- **Record:** one member the relay makes and keeps (`わたしたち`, never shown); `opts` `{type: 'avail', theme: 'plain' |
  'fish', to}` (`to`: the greeting's name, ≤ 16). The link's `POST /share/mark` answers `bad` (`CalCore.apply` `friend`).
  A backup row loads only with its one member; one from before the options (none, or `{}`) is a 日程調整 one.
- **Form:** 種類 (new only), タイトル, 月, 呼びかけ（任意） (「陽菜、会いたいよ！」 said under it), 魚のテーマ (a switch).
- **App:** the link row over `calboard/AvailBoard.svelte`: ○ or ✕ large (no counts), the key (○ 空いてる n日 · ✕ 予定あり
  n日); a tap cycles ○ → ✕ → 未入力 ([Saving](#saving)); この月をまとめて 平日を○ · 土日を○ · 未入力を✕ · 消す. The app's look.
- **Viewer:** `pub/calendar/AvailShare.svelte` on `linkIO.ts`, reads only (no name picked: nothing written or kept):
  the title bar, the greeting, the board; fish, [the fish theme](#the-fish-theme). ~5.5 KB gz.

## The fish theme

`pub/calendar/FishScene.svelte` + `lib/calendar/fish.ts` (ume's `fish.js` ported: a seed, the same fish), one chunk
(~6.7 KB gz) loaded with a fish-themed link: the month's sea (following the month shown), sky flowers, bubbles (none
with reduced motion), the month's two fish round the title's sign and the greeting's bubble, the board on paper (a fish
a day, flowers outside the month), 日本 | EN and the signpost. No image file or font: each fish an `<img>` of an SVG
`data:` URL (no `{@html}`), the phone's rounded Gothic.
