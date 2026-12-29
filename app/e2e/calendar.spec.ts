// カレンダー (docs/calendar.md; the menu's tile: docs/design.md "Island" Menu) on a phone paired with a record of its own
// (e2e/record.ts: the relay's real code; another phone's saves and deletes made straight on it: rec.act). A new calendar
// from the paste box (25 names, the chips, a 31st flagged and 作成 held; 魚のテーマ, the app's board still plain), its
// page's link row (共有… stubbed: sendStubs.ts) and its board; the board marks through the record (the name kept on this phone; the link row hidden while marking, back at
// 完了); 編集 renames and keeps the marks, a member
// with marks removed asks first; a save after another phone's says so (a different part kept, the same one theirs);
// deleted on another phone (opening, saving, the board's write): back to the list, said, the kept name gone; a draft asks
// before ‹ ✕; a link turned off made again for calShareDays' days; a 7th month's hint; まとめて追加; 削除 asks, then the
// link is gone; offline says so; the 共有 page lists either type's link as カレンダー; nothing wider than the screen at
// 375×659, the month (three names) on the first screen.
// A 空き予定 one: made from the form, our row marked by taps, edited keeping its type and marks.
// WebKit taps. Shots at 393×659 and 375×667 (SHOTS=<dir>).
import { expect, howOf, test, type Browser, type How, type Page } from './fixtures.ts';
import { newRecord, phone as recPhone } from './record.ts';
import { RELAY_ORIGIN } from './relay.ts';
import { fromMenu } from './hud.ts';
import { shot } from './shots.ts';
import { friendRead, sentOf, stubSend } from './sendStubs.ts';
import { calShareDays } from '../src/lib/contract/calendar.ts';

type Rec = ReturnType<typeof newRecord>;
const VIEW = { width: 393, height: 659 };

/** `who`'s phone on `rec` at the island, share and clipboard stubbed (sendStubs.ts). */
const phone = (browser: Browser, rec: Rec, who: 'A' | 'B' | 'G', touch: boolean, viewport = VIEW): Promise<Page> =>
  recPhone(browser, rec, who, { viewport, touch, init: stubSend });
/** One of the relay's actions as this phone's key sends it: the record's reply. */
const call = (page: Page, body: Record<string, unknown>): Promise<Record<string, any>> =>
  page.evaluate(async ([url, b]) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...b, key: localStorage.getItem('island.key') }) })).json(), [`${RELAY_ORIGIN}/api`, body] as const);
/** The low banner's words. */
const banner = (page: Page) => page.locator('[data-toast-live]').first();

const sheet = (page: Page) => page.locator('dialog[open] [data-calendar]');
const verb = (page: Page) => page.locator('dialog[open] [data-cal-save]');
const NAMES = Array.from({ length: 25 }, (_, i) => `友だち${i + 1}`);
/** A calendar made straight on the record (January and February next year, `names`): its id and first member's. */
async function made(page: Page, names = ['うめ', 'ウェイ', 'たろう']) {
  const r = await call(page, { action: 'cal_save', title: '新年会', months: ['2027-01', '2027-02'], members: names.map((name) => ({ name })) });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.cal as { id: string; upd: string; members: { id: string; name: string }[] };
}
async function openCal(page: Page, how: How, id?: string) {
  await fromMenu(page, 'calendar', how);
  await expect(sheet(page)).toHaveAttribute('data-level', 'list');
  if (id) {
    await sheet(page).locator(`[data-cal-row="${id}"]`)[how]();
    await expect(sheet(page)).toHaveAttribute('data-level', 'cal');
  }
}

test('a new calendar from the paste box (a 31st flagged), 魚のテーマ (the app’s board still plain), its link card', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  await openCal(a, how);
  await sheet(a).locator('[data-cal-new]')[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'form');
  const form = sheet(a).locator('[data-cal-form="new"]');
  await form.locator('[data-cal-title]').fill('新年会');
  await form.locator('[data-cal-month="2027-01"]')[how]();
  await expect(form.locator('[data-cal-month="2027-01"]')).toHaveAttribute('aria-pressed', 'true');
  // 31 names: the 31st in coral, the count past 30, 作成 held
  await form.locator('[data-cal-paste]').fill([...NAMES, ...Array.from({ length: 6 }, (_, i) => `ほか${i}`)].join('\n'));
  await expect(form.locator('[data-cal-count]')).toHaveAttribute('data-cal-count', '31');
  await expect(form.locator('[data-cal-chip="over"]')).toHaveCount(1);
  await verb(a)[how]();
  await expect(form.locator('[data-cal-problem]')).toBeVisible();
  await expect(sheet(a)).toHaveAttribute('data-level', 'form');
  if (process.env.SHOTS) await shot(a, `calendar-form-${browserName}`);
  // 25, a twin among them in another width: flagged too; then as typed
  await form.locator('[data-cal-paste]').fill([...NAMES, '友だち１'].join('、'));
  await expect(form.locator('[data-cal-chip="dup"]')).toHaveCount(1);
  await form.locator('[data-cal-paste]').fill(NAMES.join('\n'));
  await expect(form.locator('[data-cal-chip="ok"]')).toHaveCount(25);
  // (魚のテーマ for a 日程調整 one too: how friends see its link)
  await form.locator('[data-cal-fish]')[how]();
  await expect(form.locator('[data-cal-fish]')).toHaveAttribute('aria-checked', 'true');
  await verb(a)[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  expect((await call(a, { action: 'cal_list' })).cals[0].opts).toEqual({ type: 'poll', theme: 'fish', to: '' });
  await expect(sheet(a).locator('[data-cal-board]')).toBeVisible();
  await expect(sheet(a).locator('[data-day] img.fish, [data-cal-fish]')).toHaveCount(0);
  await expect(sheet(a).locator('[data-cal-link="live"]')).toBeVisible();
  await expect(sheet(a).locator('[data-cal-board]')).toBeVisible();
  // (the link one row over the board: 共有… only, the share sheet's own コピー with it)
  const link = await sheet(a).locator('[data-cal-link]').getAttribute('data-cal-url');
  expect(link).toMatch(/^https:\/\/umeway\.github\.io\/#\S{20,}$/);
  await sheet(a).locator('[data-cal-send]')[how]();
  await expect.poll(async () => (await sentOf(a)).shared.map((s) => s.url)).toEqual([link]);
  // ‹ the list: the card says the months, the members and the link
  await sheet(a).locator('[data-nav-back]')[how]();
  const row = sheet(a).locator('[data-cal-row]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('1月（2027）');
  await expect(row).toContainText('メンバー 25人');
  await expect(row.locator('[data-cal-row-link="live"]')).toBeVisible();
});

test('空き予定: made from the form (種類, 呼びかけ, 魚のテーマ; no members), a tap cycles ○ → ✕ → 未入力 straight to the record, the link row stays', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  await openCal(a, how);
  await sheet(a).locator('[data-cal-new]')[how]();
  const form = sheet(a).locator('[data-cal-form="new"]');
  await form.locator('[data-cal-type="avail"]')[how]();
  await expect(form).toHaveAttribute('data-cal-type', 'avail');
  await expect(form.locator('[data-cal-paste]')).toHaveCount(0);
  await expect(form.locator('[data-cal-type-note]')).toContainText('友だちは見るだけ');
  await form.locator('[data-cal-title]').fill('冬の空き予定');
  await form.locator('[data-cal-month="2027-01"]')[how]();
  await form.locator('[data-cal-to]').fill('陽菜');
  await expect(form.locator('[data-cal-hi]')).toContainText('「陽菜、会いたいよ！」');
  await form.locator('[data-cal-fish]')[how]();
  await expect(form.locator('[data-cal-fish]')).toHaveAttribute('aria-checked', 'true');
  if (process.env.SHOTS) await shot(a, `calendar-avail-form-${browserName}`);
  await verb(a)[how]();
  const board = sheet(a).locator('[data-cal-board]');
  await expect(board).toHaveAttribute('data-cal-type', 'avail');
  await expect(board).toHaveAttribute('data-mode', 'input');
  await expect(sheet(a).locator('[data-cal-pick], [data-cal-done]')).toHaveCount(0);
  await expect(sheet(a).locator('[data-cal-link="live"]')).toBeVisible();
  const day = (d: string) => sheet(a).locator(`[data-day="${d}"]`);
  await day('2027-01-02')[how]();
  await expect(day('2027-01-02')).toHaveAttribute('data-mine', 'o');
  await day('2027-01-02')[how]();
  await expect(day('2027-01-02')).toHaveAttribute('data-mine', 'x');
  await day('2027-01-03')[how]();
  await expect(sheet(a).locator('[data-cal-key] [data-key="o"]')).toContainText('1日');
  const r = (await call(a, { action: 'cal_list' })).cals[0];
  expect(r).toMatchObject({ opts: { type: 'avail', theme: 'fish', to: '陽菜' } });
  expect(r.members).toHaveLength(1);
  await expect.poll(async () => (await call(a, { action: 'cal_get', id: r.id })).marks[r.members[0].id]?.['2027-01']?.slice(0, 3)).toBe('-xo');
  if (process.env.SHOTS) await shot(a, `calendar-avail-board-${browserName}`);
});

test('空き予定: listed as 空き予定; 未入力を✕; 編集 keeps the type (no 種類), its greeting and marks, the theme switched off', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const made = await call(a, { action: 'cal_save', title: '冬の空き予定', months: ['2027-01'], members: [], opts: { type: 'avail', theme: 'fish', to: '陽菜' } });
  const { id, members: [me] } = made.cal as { id: string; members: { id: string }[] };
  expect((await call(a, { action: 'cal_mark', id, m: me.id, c: [['2027-01-02', 'x'], ['2027-01-03', 'o']] })).ok).toBe(true);
  await openCal(a, how);
  await expect(sheet(a).locator('[data-cal-row]')).toContainText('空き予定');
  await expect(sheet(a).locator('[data-cal-row]')).not.toContainText('メンバー');
  await sheet(a).locator(`[data-cal-row="${id}"]`)[how]();
  const day = (d: string) => sheet(a).locator(`[data-day="${d}"]`);
  await expect(day('2027-01-03')).toHaveAttribute('data-mine', 'o');
  await sheet(a).locator('[data-cal-bulk] [data-action="empty-x"]')[how]();
  await expect(day('2027-01-20')).toHaveAttribute('data-mine', 'x');
  await expect(day('2027-01-03')).toHaveAttribute('data-mine', 'o');
  await sheet(a).locator('[data-cal-more]')[how]();
  await a.locator('dialog[open] [data-cal-act-edit]')[how]();
  const edit = sheet(a).locator('[data-cal-form="edit"]');
  await expect(edit).toHaveAttribute('data-cal-type', 'avail');
  await expect(edit.locator('[data-cal-type]')).toHaveCount(0);
  await expect(edit.locator('[data-cal-to]')).toHaveValue('陽菜');
  await edit.locator('[data-cal-fish]')[how]();
  await expect(edit.locator('[data-cal-fish]')).toHaveAttribute('aria-checked', 'false');
  await verb(a)[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  const read = () => call(a, { action: 'cal_get', id });
  await expect.poll(async () => (await read()).cal.opts).toEqual({ type: 'avail', theme: 'plain', to: '陽菜' });
  expect((await read()).marks[me.id]['2027-01'].slice(1, 3)).toBe('xo');
});

test('the board: a name picked, a day tapped goes to the record (cal_mark); the name kept on this phone', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  const [ume] = cal.members;
  await openCal(a, how, cal.id);
  await expect(sheet(a).locator('[data-cal-board]')).toBeVisible();
  await sheet(a).locator('[data-cal-pick]')[how]();
  await a.locator(`dialog[open] [data-cal-name="${ume.id}"]`)[how]();
  // (marking: the task's screen the board's alone, the link row back at 完了)
  await expect(sheet(a).locator('[data-cal-link]')).toHaveCount(0);
  await sheet(a).locator('[data-day="2027-01-02"]')[how]();
  await sheet(a).locator('[data-cal-done]')[how]();
  await expect.poll(async () => (await call(a, { action: 'cal_get', id: cal.id })).marks[ume.id]?.['2027-01']?.[1]).toBe('o');
  await expect(sheet(a).locator('[data-cal-link]')).toBeVisible();
  await expect(banner(a)).toContainText('1日を入力しました');
  expect(await a.evaluate((id) => JSON.parse(localStorage.getItem(`island.calMe.${id}`) ?? 'null')?.me, cal.id)).toBe(ume.id);
  if (process.env.SHOTS) await shot(a, `calendar-board-${browserName}`);
});

test('編集: a rename keeps the marks; a member with marks removed asks first', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  const [ume, wei] = cal.members;
  expect((await call(a, { action: 'cal_mark', id: cal.id, m: ume.id, c: [['2027-01-02', 'o']] })).ok).toBe(true);
  expect((await call(a, { action: 'cal_mark', id: cal.id, m: wei.id, c: [['2027-01-03', 'x']] })).ok).toBe(true);
  await openCal(a, how, cal.id);
  await sheet(a).locator('[data-cal-more]')[how]();
  await a.locator('dialog[open] [data-cal-act-edit]')[how]();
  const form = sheet(a).locator('[data-cal-form="edit"]');
  await expect(form.locator('[data-cal-member]')).toHaveCount(3);
  await form.locator(`[data-cal-member-id="${ume.id}"] input`).fill('うめちゃん');
  await form.locator(`[data-cal-member-id="${wei.id}"] [data-cal-member-del]`)[how]();
  await verb(a)[how]();
  await expect(a.locator('dialog[open] [data-cal-remove-ask]')).toBeVisible();
  await a.locator('dialog[open] [data-cal-remove-yes]')[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  const now = await call(a, { action: 'cal_get', id: cal.id });
  expect(now.cal.members).toEqual([{ id: ume.id, name: 'うめちゃん' }, cal.members[2]]);
  expect(Object.keys(now.marks)).toEqual([ume.id]);
});

test('a save after another phone’s: said; a part only theirs changed is theirs, mine kept; the same part, the form as it now is', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  const form = await edit(a, how, cal.id);
  await form.locator('[data-cal-month="2027-03"]')[how]();
  // B renames it meanwhile: my month kept, their title taken
  expect(rec.act('B', 'cal_save', { id: cal.id, upd: cal.upd, title: 'しんねんかい', months: ['2027-01', '2027-02'], members: cal.members }).ok).toBe(true);
  // (the re-read held: the form stays busy till it's back, 保存 can't send the old upd again meanwhile)
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await a.route(`${RELAY_ORIGIN}/**`, async (route) => {
    if (route.request().postData()?.includes('"cal_get"')) await held;
    return route.fallback();
  });
  const reread = a.waitForRequest((r) => !!r.postData()?.includes('"cal_get"'));
  await verb(a)[how]();
  await reread;
  expect(await form.getAttribute('aria-busy')).toBe('true');
  release();
  await expect(banner(a)).toContainText('他の人が変更しました');
  await expect(form).toHaveAttribute('aria-busy', 'false');
  await expect(form.locator('[data-cal-title]')).toHaveValue('しんねんかい');
  await expect(form.locator('[data-cal-month="2027-03"]')).toHaveAttribute('aria-pressed', 'true');
  await verb(a)[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  const now = (await call(a, { action: 'cal_get', id: cal.id })).cal;
  expect(now.months).toEqual(['2027-01', '2027-02', '2027-03']);
  // both of us retitle it: theirs taken, the form as the calendar now is
  await a.unroute(`${RELAY_ORIGIN}/**`);
  await sheet(a).locator('[data-cal-more]')[how]();
  await a.locator('dialog[open] [data-cal-act-edit]')[how]();
  const again = sheet(a).locator('[data-cal-form="edit"]');
  await again.locator('[data-cal-title]').fill('Aの題');
  expect(rec.act('B', 'cal_save', { id: cal.id, upd: now.upd, title: 'Bの題', months: now.months, members: now.members }).ok).toBe(true);
  await verb(a)[how]();
  await expect(banner(a)).toContainText('他の人が変更しました');
  await expect(again.locator('[data-cal-title]')).toHaveValue('Bの題');
  await verb(a)[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  expect((await call(a, { action: 'cal_get', id: cal.id })).cal.title).toBe('Bの題');
});

test('削除 asks, then the list and the link are gone; the 共有 page lists the link as カレンダー', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  expect(rec.act('A', 'cal_save', { title: '冬の空き予定', months: ['2027-01'], members: [], opts: { type: 'avail' } }).ok).toBe(true);
  await fromMenu(a, 'shares', how);
  // (either type's link: カレンダー, never 日程調整 for a 空き予定 one)
  const shares = a.locator('dialog[open] [data-shares] [data-share-kind="calendar"]');
  await expect(shares.locator('[data-share-kind-label]')).toHaveText(['カレンダー', 'カレンダー']);
  await expect(shares.locator('[data-share-name]')).toHaveText(['冬の空き予定', '新年会']);
  await expect(shares.locator('[data-share-what]')).toHaveText(['「冬の空き予定」のカレンダー', '「新年会」のカレンダー']);
  await a.keyboard.press('Escape');
  await openCal(a, how, cal.id);
  const url = (await sheet(a).locator('[data-cal-link]').getAttribute('data-cal-url'))!;
  expect((await friendRead(a, url)).ok).toBe(true);
  await sheet(a).locator('[data-cal-more]')[how]();
  await a.locator('dialog[open] [data-cal-act-delete]')[how]();
  await expect(a.locator('dialog[open] [data-cal-delete-ask]')).toBeVisible();
  await a.locator('dialog[open] [data-cal-delete-yes]')[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'list');
  await expect(sheet(a).locator('[data-cal-row]')).toHaveCount(1);
  await expect(sheet(a).locator(`[data-cal-row="${cal.id}"]`)).toHaveCount(0);
  expect(await friendRead(a, url)).toMatchObject({ ok: false, error: 'gone' });
});

test('offline: said, with もう一度; back online it reads', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  await made(a);
  rec.offline(true);
  await fromMenu(a, 'calendar', how);
  const err = sheet(a).locator('[data-cal-offline]');
  await expect(err).toBeVisible();
  rec.offline(false);
  await err.getByRole('button')[how]();
  await expect(sheet(a).locator('[data-cal-row]')).toHaveCount(1);
});

test('the guest makes one too; at 375×659 nothing wider than the screen, a three-name month on the first screen (marking too), 25 names in 編集', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord(), viewport = { width: 375, height: 659 };
  const g = await phone(browser, rec, 'G', how === 'tap', viewport);
  const big = await made(g, NAMES), cal = await made(g);
  await openCal(g, how);
  if (process.env.SHOTS) await shot(g, `calendar-list-${browserName}`);
  await noSideScroll(g);
  await sheet(g).locator(`[data-cal-row="${cal.id}"]`)[how]();
  await expect(sheet(g).locator('[data-cal-board]')).toBeVisible();
  await noSideScroll(g);
  // (the link one row, the board under it: the whole month on the first screen)
  const grid = (await sheet(g).locator('[data-cal-grid]').boundingBox())!;
  expect(grid.y + grid.height).toBeLessThanOrEqual(viewport.height);
  if (process.env.SHOTS) await shot(g, `calendar-page-${browserName}`);
  // (marking: the link row hidden, the whole month on the first screen too)
  await sheet(g).locator('[data-cal-pick]')[how]();
  await g.locator(`dialog[open] [data-cal-name="${cal.members[0].id}"]`)[how]();
  await expect(sheet(g).locator('[data-cal-done]')).toBeVisible();
  await noSideScroll(g);
  const marking = (await sheet(g).locator('[data-cal-grid]').boundingBox())!;
  expect(marking.y + marking.height).toBeLessThanOrEqual(viewport.height);
  await sheet(g).locator('[data-cal-done]')[how]();
  await sheet(g).locator('[data-nav-back]')[how]();
  await sheet(g).locator(`[data-cal-row="${big.id}"]`)[how]();
  await sheet(g).locator('[data-cal-more]')[how]();
  await g.locator('dialog[open] [data-cal-act-edit]')[how]();
  await expect(sheet(g).locator('[data-cal-member]')).toHaveCount(25);
  await noSideScroll(g);
});

/** Nothing in the sheet wider than its column: the sheet, its scroller and every element inside within the screen (the
 *  visually hidden text aside: clipped to 1 px by design). */
async function noSideScroll(page: Page) {
  // (each level's slide-in over first: a pushed level comes in from the right)
  await expect.poll(() => sheet(page).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  expect(await sheet(page).evaluate((el) => {
    const w = document.documentElement.clientWidth;
    const wide = [el, ...el.querySelectorAll('*:not(.sr-only)')].filter((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible' || n.getBoundingClientRect().right > w + 1);
    return wide.map((n) => `${n.tagName}.${n.className}`);
  })).toEqual([]);
}
/** 編集 of `id` open on its calendar's page. */
async function edit(page: Page, how: How, id: string) {
  await openCal(page, how, id);
  await page.locator('dialog[open] [data-calendar] [data-cal-more]')[how]();
  await page.locator('dialog[open] [data-cal-act-edit]')[how]();
  await expect(sheet(page)).toHaveAttribute('data-level', 'form');
  return sheet(page).locator('[data-cal-form="edit"]');
}
const gone = async (page: Page) => {
  await expect(sheet(page)).toHaveAttribute('data-level', 'list');
  await expect(banner(page)).toContainText('このカレンダーは削除されています');
  await expect(sheet(page).locator('[data-cal-row]')).toHaveCount(0);
  // (the level left out of the document: a draft sliding out still counts as unsaved to the next ✕)
  await expect(sheet(page).locator('[data-cal-form]')).toHaveCount(0);
};

test('deleted on another phone: on opening it, on saving its form, and from the board: back to the list, said, its name off this phone', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  // opening it
  let cal = await made(a);
  await openCal(a, how);
  expect(rec.act('B', 'cal_del', { id: cal.id }).ok).toBe(true);
  await sheet(a).locator(`[data-cal-row="${cal.id}"]`)[how]();
  await gone(a);
  await a.keyboard.press('Escape');
  // saving its form
  cal = await made(a);
  const form = await edit(a, how, cal.id);
  await form.locator('[data-cal-title]').fill('新年会2');
  expect(rec.act('B', 'cal_del', { id: cal.id }).ok).toBe(true);
  await verb(a)[how]();
  await gone(a);
  await a.keyboard.press('Escape');
  // the board's write
  cal = await made(a);
  await openCal(a, how, cal.id);
  await sheet(a).locator('[data-cal-pick]')[how]();
  await a.locator(`dialog[open] [data-cal-name="${cal.members[0].id}"]`)[how]();
  await expect.poll(() => a.evaluate((id) => localStorage.getItem(`island.calMe.${id}`), cal.id)).not.toBeNull();
  expect(rec.act('B', 'cal_del', { id: cal.id }).ok).toBe(true);
  await sheet(a).locator('[data-day="2027-01-05"]')[how]();
  await gone(a);
  expect(await a.evaluate((id) => localStorage.getItem(`island.calMe.${id}`), cal.id)).toBeNull();
});

test('a form typed in asks before ‹ or ✕ throw it away (編集を続ける keeps it)', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  await openCal(a, how);
  await sheet(a).locator('[data-cal-new]')[how]();
  await sheet(a).locator('[data-cal-title]').fill('下書き');
  for (const bar of ['[data-nav-back]', '[data-nav-close]']) {
    await sheet(a).locator(`.top ${bar}`)[how]();
    await expect(a.locator('dialog[open] [data-discard-ask]')).toBeVisible();
    await a.locator('dialog[open] [data-discard-keep]')[how]();
    await expect(sheet(a).locator('[data-cal-title]')).toHaveValue('下書き');
  }
  await sheet(a).locator('.top [data-nav-back]')[how]();
  await a.locator('dialog[open] [data-discard-yes]')[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'list');
});

test('a link turned off: リンクを作成 makes a new one, for the days the months need (calShareDays)', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  const list = await call(a, { action: 'share_list' });
  const was = list.rows.find((r: { ref: string }) => r.ref === cal.id);
  expect((await call(a, { action: 'share_set', id: was.id, off: true })).ok).toBe(true);
  const made_: Record<string, unknown>[] = [];
  a.on('request', (r) => r.postData()?.includes('"share_make"') && made_.push(JSON.parse(r.postData()!)));
  await openCal(a, how, cal.id);
  await expect(sheet(a).locator('[data-cal-link="none"]')).toBeVisible();
  await sheet(a).locator('[data-cal-make-link]')[how]();
  await expect(sheet(a).locator('[data-cal-link="live"]')).toBeVisible();
  expect(made_).toHaveLength(1);
  expect(made_[0]).toMatchObject({ kind: 'calendar', ref: cal.id, days: calShareDays(['2027-01', '2027-02'], rec.now()) });
  expect(await sheet(a).locator('[data-cal-link]').getAttribute('data-cal-url')).not.toContain(was.token);
});

test('a link still on its way when ‹ opens another calendar: that one stays shown as it is; the first’s link on the list', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const first = await made(a), second = await call(a, { action: 'cal_save', title: '花見', months: ['2027-04'], members: [{ name: 'うめ' }] });
  expect(second.ok).toBe(true);
  // (both links off: the second's page then shows リンクを作成, sunk while a link is being made)
  for (const r of (await call(a, { action: 'share_list' })).rows) expect((await call(a, { action: 'share_set', id: r.id, off: true })).ok).toBe(true);
  // (share_make held until the other calendar is open)
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let asked = 0;
  await a.route(`${RELAY_ORIGIN}/**`, async (route) => {
    if (!route.request().postData()?.includes('"share_make"')) return route.fallback();
    asked++;
    await held;
    return route.fallback();
  });
  await openCal(a, how, first.id);
  await sheet(a).locator('[data-cal-make-link]')[how]();
  await expect.poll(() => asked).toBe(1);
  await sheet(a).locator('[data-nav-back]')[how]();
  await sheet(a).locator(`[data-cal-row="${second.cal.id}"]`)[how]();
  const make = sheet(a).locator('[data-cal-make-link]');
  await expect(make).toHaveAttribute('aria-disabled', 'true');
  release();
  // the reply taken (the button up again): the second's page still has no link, the first's never written over it
  await expect(make).not.toHaveAttribute('aria-disabled', 'true');
  await expect(sheet(a).locator('[data-cal-link]')).toHaveAttribute('data-cal-link', 'none');
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  // ‹ the list: the first's row has its new link
  await sheet(a).locator('[data-nav-back]')[how]();
  await expect(sheet(a).locator(`[data-cal-row="${first.id}"] [data-cal-row-link="live"]`)).toBeVisible();
  await expect(sheet(a).locator(`[data-cal-row="${second.cal.id}"] [data-cal-row-link="live"]`)).toHaveCount(0);
});

test('months: a 7th pick takes nothing and says so; まとめて追加 adds the sound names, its flagged ones stay and hold 保存', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  const form = await edit(a, how, cal.id);
  for (const m of ['2027-03', '2027-04', '2027-05', '2027-06']) await form.locator(`[data-cal-month="${m}"]`)[how]();
  await expect(form.locator('[data-cal-months-max]')).toHaveCount(0);
  await form.locator('[data-cal-month="2027-07"]')[how]();
  await expect(form.locator('[data-cal-months-max]')).toBeVisible();
  await expect(form.locator('[aria-pressed="true"]')).toHaveCount(6);
  await form.locator('[data-cal-month="2027-06"]')[how]();
  // まとめて追加: two new, one twin of a row (stays in the box)
  await form.locator('[data-cal-bulk-open]')[how]();
  await form.locator('[data-cal-bulk] [data-cal-paste]').fill('はなこ\nじろう\nうめ');
  await form.locator('[data-cal-bulk-add]')[how]();
  await expect(form.locator('[data-cal-member]')).toHaveCount(5);
  await expect(form.locator('[data-cal-bulk] [data-cal-paste]')).toHaveValue('うめ');
  await verb(a)[how]();
  await expect(form.locator('[data-cal-problem="cal.need.bulk"]')).toBeVisible();
  // a sound name left in the box goes in with 保存
  await form.locator('[data-cal-bulk] [data-cal-paste]').fill('さぶろう');
  await verb(a)[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  const now = await call(a, { action: 'cal_get', id: cal.id });
  expect(now.cal.months).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
  expect(now.cal.members.map((m: { name: string }) => m.name)).toEqual(['うめ', 'ウェイ', 'たろう', 'はなこ', 'じろう', 'さぶろう']);
});
