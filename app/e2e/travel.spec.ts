// りょこう (docs/design.md §Trips) on the unified kit: the menu's pill opens the trips' sheet (the island paused under
// it): the list's boarding passes, no tab bar (coming, then これまで; しまの そら便; the stub 「あと 99 日」 /
// 「いま 2 日目」, a past trip's 「行ってきた」 stamp; km | mi on ⚙'s 設定 level), a trip (NZ): the title bar, the tab
// bar (日程 · 準備 · 持ち物), 日程: the trip map fixed at the top (≈ 40% of the page, never scrolled away) and every day
// on one list under it (a day's heading only its date and weekday, held at the top of the list; one row shape a line,
// no leg minutes or km; a line's details on a tap; the line we're heading to lit by the trip's clock, the list opened on
// it; where it was left when back from another page), 準備's cards (and Okinawa's campsites: the filter, a site's card),
// reopening into the trip on now, ‹ back and ✕, the pill offline; Seattle's hikes (its map too; トレイル's trail
// in the app). The map and the list together (a line ↔ its pin): travel-map.spec. The logic tier: the photos may come
// late, nothing waits on them. Pictures (SHOTS=<dir>) of each screen.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { fromMenu, unfoldMenu } from './hud.ts';
import { islandUp } from './island.ts';
import { shot } from './shots.ts';
import { fixtureTiles, gotoTrips, inList, lineTap, listScroller, listToDay, mapReady, mapSettled, mapsDrawn, pickTrip, tripsSheet as sheet } from './trips.ts';
import { nz } from '../src/lib/travel/trips/nz.ts';
import { okinawa } from '../src/lib/travel/trips/okinawa.ts';
import { seattle } from '../src/lib/travel/trips/seattle.ts';
import { lines } from '../src/lib/components/travel/ledger.ts';

test.use({ viewport: { width: 393, height: 852 } });
const rows = (p: Page) => sheet(p).locator('[data-trip]');
const tab = (p: Page, id: string) => sheet(p).locator(`[data-trip-tab="${id}"]`);
// (the shown level's bar: a popped one fading out is inert)
const hdr = (p: Page) => p.locator('dialog[open] .navbar:not([inert] .navbar)');
const scroller = (p: Page) => listScroller(p);
const days = (p: Page) => sheet(p).locator('[data-itinerary] section[data-day]');
/** A line by its id ('s3-2'), or a day's lines (its n). */
const line = (p: Page, k: string | number) => sheet(p).locator(typeof k === 'number' ? `section[data-day="${k}"] li[data-line]` : `li[data-line="${k}"]`);
/** A line's row (its time, marker, name and tag; the subs and details after it). */
const ln = (p: Page, id: string) => lineTap(p, id);
/** No leg minutes, no 「発」 time, no km, no 「あと…」 on a line (the user's ask 2026-12-28): what a how-line said. */
const HOW = /\d+分|\d+時間|発 ·|\d発|\bkm\b|あと\d|いま移動中|次 ·|\d+ ?min\b|\bDrive\b|\bLeave \d/;
const map = (p: Page) => sheet(p).locator('[data-travel-map]');
const box = async (l: import('./fixtures.ts').Locator) => (await l.boundingBox())!;
const gear = (p: Page) => hdr(p).locator('[data-travel-settings-open]');
const list = (p: Page) => sheet(p).locator('[data-trip-list]');
const tripIds = (p: Page) => rows(p).evaluateAll((els) => els.map((e) => [e.getAttribute('data-trip'), e.getAttribute('data-phase')]));

test('the pill opens the list (coming first, then これまで), no tab bar, 共有 and ⚙ in its bar; ✕ closes', async ({ page }) => {
  await gotoTrips(page, PINNED_DATE);
  // the island paused under it
  await expect(page.locator('[data-covered][data-sheet]')).toHaveCount(1);
  // one page: no tab bar (as the friends' viewer's list), the bar's tools before ✕
  await expect(sheet(page).locator('.tabbar')).toHaveCount(0);
  await expect(hdr(page).locator('[data-share-disc]')).toBeVisible();
  await expect(gear(page)).toHaveAccessibleName('設定');
  // Zao (Jan 2027) and NZ (Feb 2027) coming, NZ's 99 days counted at home; then the past, newest first, each stamped
  expect(await tripIds(page)).toEqual([['zao', 'soon'], ['nz', 'soon'], ['okinawa', 'past'], ['seattle', 'past']]);
  await expect(sheet(page).locator('[data-trip="nz"] [data-days]')).toHaveText('99');
  await expect(sheet(page).locator('[data-trip="nz"]')).toHaveAttribute('aria-label', /あと99日$/);
  await expect(sheet(page).locator('[data-trip="nz"]')).toContainText('TYO ✈ AKL');
  await expect(sheet(page).locator('[data-trip="nz"]')).toContainText('しまの そら便');
  await expect(sheet(page).locator('[data-trip="okinawa"] [data-stamp]')).toHaveText('行ってきた2026');
  await expect(sheet(page).locator('[data-trip="nz"] [data-stamp]')).toHaveCount(0);
  await expect(sheet(page).locator('[data-memories]')).toHaveText('これまで');
  await shot(page, 'list-day');
  await hdr(page).locator('.close').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('[data-sheet]')).toHaveCount(0);
  await fromMenu(page, 'travel');
  await expect(rows(page)).toHaveCount(4);
});

test('⚙ pushes 設定 over the list: ‹ 旅行に戻る back to ⚙; the next opening on the list', async ({ page }) => {
  await gotoTrips(page, PINNED_DATE);
  await gear(page).click();
  await expect(hdr(page).locator('h2')).toHaveText('設定');
  await expect(sheet(page)).toHaveAttribute('data-level', 'settings');
  await expect(sheet(page).locator('[data-travel-settings]')).toBeVisible();
  // a level: ‹ named for the list, no tools, ✕ still the sheet's
  await expect(hdr(page).locator('[data-nav-back]')).toHaveAccessibleName('旅行に戻る');
  await expect(hdr(page).locator('[data-share-disc], [data-travel-settings-open]')).toHaveCount(0);
  await hdr(page).locator('[data-nav-back]').click();
  await expect(list(page)).toBeVisible();
  await expect(gear(page)).toBeFocused();
  // closed on 設定, it opens on the list
  await gear(page).click();
  await expect(sheet(page).locator('[data-travel-settings]')).toBeVisible();
  await hdr(page).locator('.close').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await fromMenu(page, 'travel');
  await expect(rows(page)).toHaveCount(4);
  await expect(sheet(page).locator('[data-travel-settings]')).toHaveCount(0);
});

test('‹ from a trip lands on the list, on its pass', async ({ page }) => {
  await gotoTrips(page, PINNED_DATE);
  await pickTrip(page, 'okinawa');
  await expect(list(page)).toHaveCount(0);
  await hdr(page).locator('.back').click();
  await expect(list(page)).toBeVisible();
  await expect(sheet(page).locator('[data-trip="okinawa"]')).toBeFocused();
});

// (the live crash 12-09, sheet=travel: "null is not an object (evaluating 'n.trip.days')": a scroll's frame or a late
// reveal() ran Itinerary's track() in the outro of a trip just popped, its `trip` already null)
test('‹ as 日程 scrolls: the popped trip sliding out throws nothing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await gotoTrips(page, PINNED_DATE);
  await pickTrip(page, 'okinawa');
  await expect(days(page).first()).toBeVisible();
  const back = await hdr(page).locator('.back').elementHandle();
  // (the scroll's frame lands after the tap, in the outro)
  await scroller(page).evaluate((el, b) => ((el.scrollTop += 300), (b as HTMLElement).click()), back);
  await expect(list(page)).toBeVisible();
  await expect(sheet(page).locator('[data-itinerary]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The days to go turn at Tokyo's midnight, where the travellers are till they leave (結婚式 counts the same), not at
// Auckland's (20:00 in Tokyo: review 11/10 r3 N8, 「あと 91 日」 at noon read 90 at 21:30)
test('the countdown counts at home: the same at 21:30 as at noon, one fewer after midnight', async ({ page }) => {
  for (const [at, days] of [['2026-11-12T21:30', '91'], ['2026-11-13T00:10', '90']] as const) {
    await gotoTrips(page, at);
    await expect(sheet(page).locator('[data-trip="nz"] [data-days]')).toHaveText(days);
  }
});

test('a trip west of Tokyo on its start day at home: 今日, not 明日 (Seattle’s Jul 2 begins at 16:00 Tokyo time)', async ({ page }) => {
  for (const [at, text] of [['2026-07-01T10:00', '明日'], ['2026-07-02T10:00', '今日']] as const) {
    await gotoTrips(page, at);
    await expect(sheet(page).locator('[data-trip="seattle"] [data-days]')).toHaveText(text);
    await expect(sheet(page).locator('[data-trip="seattle"]')).toHaveAttribute('aria-label', new RegExp(`${text}$`));
  }
});

test('単位は設定に: km | mi kept on this phone, none in the title bar', async ({ page }) => {
  await gotoTrips(page, PINNED_DATE);
  await gear(page).click();
  const mi = sheet(page).locator('[data-units="mi"]');
  await expect(mi).toBeVisible();
  await expect(sheet(page).locator('[data-units="km"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => Math.round((await mi.boundingBox())!.height)).toBe(36);
  await expect(sheet(page).locator('[data-units]')).toHaveCount(2);
  await expect(page.locator('.navbar [data-units]')).toHaveCount(0);
  await mi.click();
  await expect(sheet(page).locator('[data-units="mi"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('island.travel.units'))).toBe('mi');
  await page.reload();
  await islandUp(page);
  await fromMenu(page, 'travel');
  await gear(page).click();
  await expect(sheet(page).locator('[data-units="mi"]')).toHaveAttribute('aria-pressed', 'true');
  // a trip's pages have none (設定 is the one place)
  await hdr(page).locator('[data-nav-back]').click();
  await pickTrip(page, 'nz');
  await expect(sheet(page).locator('[data-units]')).toHaveCount(0);
});

test('Okinawa (over): 日程 準備 持ち物; the map over every day, the list from its top; 準備: the cards, then the campsites (one criterion at a time, a site’s card)', async ({ page }) => {
  await gotoTrips(page, PINNED_DATE);
  await pickTrip(page, 'okinawa');
  await expect(sheet(page).locator('[data-trip-tab]')).toHaveText(['日程', '準備', '持ち物']);
  await expect(map(page)).toBeVisible();
  // a past trip: every day, from the top, nothing lit
  await expect(days(page)).toHaveCount(okinawa.days.length);
  expect(await scroller(page).evaluate((el) => el.scrollTop)).toBe(0);
  await expect(sheet(page).locator('[data-now]')).toHaveCount(0);
  await expect(line(page, 1)).toHaveCount(lines(okinawa, okinawa.days[0]).length);
  // one row shape: the time, the name, its gloss after 「 — 」; never how we got there (the airport bus's 「09:40発 · バス
  // 1時間」 was); the night's camp 泊, booked
  await expect(ln(page, 's1-3')).toHaveText(/^\s*11:55\s*キングタコス金武町\s*(—\s*)?タコライス\s*$/);
  for (const id of ['s1-1', 's1-2', 's1-3', 's1-7']) await expect(ln(page, id)).not.toHaveText(HOW);
  await expect(line(page, 's1-7').locator('[data-stay]')).toHaveText('泊');
  await expect(line(page, 's1-7').locator('[data-unbooked]')).toHaveCount(0);

  await tab(page, 'prep').click();
  const flights = sheet(page).locator('[data-card="flights"]');
  await expect(flights.locator('.row.kv')).toHaveCount(okinawa.logistics[0].stats!.length);
  await expect(flights.locator('[data-locked]')).toHaveCount(0);
  const camps = sheet(page).locator('[data-camp]');
  await expect(camps).toHaveCount(okinawa.camps!.length);
  await expect(sheet(page).locator('[data-camp-filter]')).toHaveText([`すべて${okinawa.camps!.length}`, '無料', '有料', 'ビーチ', 'トイレ', 'シャワー']);
  await expect(sheet(page).locator('[data-camp-filter="all"]')).toHaveAttribute('aria-pressed', 'true');
  await sheet(page).locator('[data-camp-filter="paid"]').click();
  await expect(camps).toHaveCount(okinawa.camps!.filter((c) => c.type === 'paid').length);
  await sheet(page).locator('[data-camp-filter="shower"]').click();
  await expect(sheet(page).locator('[data-camp-filter="paid"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(camps).toHaveCount(okinawa.camps!.filter((c) => c.shower).length);
  // a row: its card over the trip (the photo, the facts, Maps out); Esc closes only it
  const first = okinawa.camps!.find((c) => c.shower)!;
  await camps.first().click();
  const card = page.locator(`dialog[open] [data-camp-sheet="${first.id}"]`);
  await expect(card).toBeVisible();
  await expect(card.locator('img')).toHaveCount(1);
  await expect(card.locator('.row.kv')).toHaveCount(3);
  await expect(card.locator('[data-link]')).toHaveAttribute('target', '_blank');
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(sheet(page).locator('[data-pane="prep"]')).toBeVisible();
});

test('Seattle (over, English only): 日程 持ち物, its map over the list as every trip’s; a colour a day; a hike day’s heading opens its figures, photo, level, facts and its trail pushed on a tap', async ({ page }) => {
  await gotoTrips(page, PINNED_DATE);
  await pickTrip(page, 'seattle');
  await expect(sheet(page).locator('[data-trip-tab]')).toHaveText(['日程', '持ち物']);
  // its map at the top (the list under it, down to the tab bar), on day 1 (a past trip: from its top)
  const [mp, list, tabs] = await Promise.all([box(sheet(page).locator('[data-trip-map]')), box(scroller(page)), box(sheet(page).locator('[data-trip-view] .tabbar'))]);
  await expect(map(page)).toHaveAttribute('data-focus', '1');
  expect(Math.abs(list.y - (mp.y + mp.height))).toBeLessThan(4);
  expect(Math.abs(list.y + list.height - tabs.y)).toBeLessThan(4);
  await expect(days(page)).toHaveCount(18);
  const dc = (n: number) => sheet(page).locator(`section[data-day="${n}"]`).evaluate((el) => getComputedStyle(el).getPropertyValue('--dc'));
  expect(await dc(1)).not.toBe(await dc(2));
  const day2 = sheet(page).locator('section[data-day="2"]');
  await expect(day2.locator('[data-day-tip]')).toHaveCount(0);
  // a heading is the date and weekday alone, in the guide's English (never a mix), no title, no Day n; a line no drive
  // (the specs can't load the app's i18n: the dates written out, checked against the trip's own)
  expect([seattle.days[1].date, seattle.days[9].date]).toEqual(['2026-07-03', '2026-07-11']);
  await expect(sheet(page).locator('[data-day-head="2"]')).toHaveText('Fri, Jul 3');
  await expect(sheet(page).locator('[data-day-head="10"]')).toHaveText('Sat, Jul 11');
  await expect(ln(page, 's5-1')).not.toHaveText(HOW);
  // the map follows the list here too: a hike day (2) focused, its hike's line rings its pin; a day with nothing on the
  // map (3: its one plan row kept off it) the whole trip; a plan row with a place (day 4's Kerry Park) a line as any
  // other: selected, its pin ringed, its Googleマップ
  await listToDay(page, 2);
  await expect(map(page)).toHaveAttribute('data-focus', '2');
  await ln(page, 's2-1').click();
  await expect(map(page)).toHaveAttribute('data-selected', 's2-1');
  await expect(map(page).locator('[data-pin="s2-1"]')).toHaveAttribute('aria-pressed', 'true');
  await ln(page, 's2-1').click();
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await listToDay(page, 3);
  await expect(map(page)).toHaveAttribute('data-focus', 'all');
  await listToDay(page, 4);
  await expect(map(page)).toHaveAttribute('data-focus', '4');
  await ln(page, 's4-3').click();
  await expect(line(page, 's4-3')).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-selected', 's4-3');
  await expect(map(page).locator('[data-pin="s4-3"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).locator('[data-more="s4-3"] a')).toHaveAttribute('target', '_blank');
  // a plan row's pin from the map (day 16's Gas Works Park): its row selected, in the list's view
  await map(page).locator('[data-pin="s16-1"]').click();
  await expect(line(page, 's16-1')).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-focus', '16');
  await inList(page, line(page, 's16-1'));
  await listScroller(page).evaluate((el) => (el.scrollTop = 0));
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-focus', '1');
  // a heading with details is a button named by its date; its details: the hike's figures first
  await expect(day2.locator('[data-day-head="2"]')).toHaveAccessibleName('Fri, Jul 3');
  await expect(day2.locator('[data-day-head="2"]')).toHaveAttribute('aria-expanded', 'false');
  await day2.locator('[data-day-head="2"]').click();
  await expect(day2.locator('[data-day-head="2"]')).toHaveAttribute('aria-expanded', 'true');
  const tip = day2.locator('[data-day-tip="2"]');
  await expect(tip.locator('.hike')).toContainText('9.8');
  await expect(tip.locator('.hike')).toContainText(' up · ');
  await expect(tip.locator('img')).toHaveCount(1);
  await expect(tip.locator('.sticker')).toHaveText('Moderate');
  await expect(tip).toContainText('Granite Falls, WA');
  await expect(tip.locator('.row.kv dd')).toHaveText(['1h 30m', 'Out & back', 'NW Forest Pass or day-use fee']);
  // トレイル's own Lake 22 pushed over the trip, inside 旅行; ‹ back to the day
  await tip.locator('[data-trail-open="lake-22"]').click();
  await expect(sheet(page).locator('[data-trail-view="lake-22"]')).toBeVisible();
  await sheet(page).locator('[data-trail-view="lake-22"] [data-nav-back]:visible').click();
  await expect(sheet(page).locator('[data-trail-view]')).toHaveCount(0);
  await expect(tip).toBeVisible();
});

test('NZ before the trip: the map at the top of 日程, every day on the list under it; a day’s heading its date alone; one row shape; a line’s details; 日程 where it was left; the map follows the day read; 準備; ‹ back', async ({ page }) => {
  // the map's stub (its stops as buttons: travel-map.spec draws it)
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await gotoTrips(page, PINNED_DATE);
  await pickTrip(page, 'nz');
  await expect(hdr(page).locator('h2')).toHaveText('ニュージーランド');
  await expect(sheet(page).locator('[data-trip-tab]')).toHaveText(['日程', '準備', '持ち物']);
  await expect(tab(page, 'days')).toHaveAttribute('aria-current', 'page');
  // the map pane right under the title bar, ≈ 40% of the page between the bars (200–360 px), the list right under it
  // down to the tab bar
  const pane = sheet(page).locator('[data-trip-map]');
  await expect(pane.locator('[data-travel-map]')).toBeVisible();
  const [bar, mp, list, tabs] = await Promise.all([box(hdr(page)), box(pane), box(scroller(page)), box(sheet(page).locator('[data-trip-view] .tabbar'))]);
  const area = tabs.y - (bar.y + bar.height);
  expect(Math.abs(mp.y - (bar.y + bar.height))).toBeLessThan(4);
  expect(mp.height).toBeGreaterThanOrEqual(200);
  expect(mp.height).toBeLessThanOrEqual(360);
  expect(Math.abs(mp.height - Math.min(360, Math.max(200, area * 0.4)))).toBeLessThan(8);
  expect(Math.abs(list.y - (mp.y + mp.height))).toBeLessThan(4);
  expect(Math.abs(list.y + list.height - tabs.y)).toBeLessThan(4);
  await expect(days(page)).toHaveCount(nz.days.length);
  // a day's heading: its date and weekday alone (no title, no n日目), named so
  const head3 = sheet(page).locator('[data-day-head="3"]');
  expect(nz.days[2].date).toBe('2027-02-13');
  await expect(head3).toHaveText('2/13（土）');
  await expect(sheet(page).locator('section[data-day="3"] h2')).toHaveAccessibleName('2/13（土）');
  await expect(sheet(page).locator('[data-itinerary]')).not.toContainText('3日目');
  // the day's lines, each fact once; one row: the time, the name (the stay's 泊 未予約), never how we got there
  expect(await line(page, 3).evaluateAll((els) => els.map((e) => e.getAttribute('data-line')))).toEqual(lines(nz, nz.days[2]).map((l) => l.id));
  expect(lines(nz, nz.days[2]).map((l) => l.id)).toEqual(['s3-1', 's3-2', 's3-3']);
  await expect(ln(page, 's3-1')).toHaveText(/^\s*08:00\s*パーネル・ファーマーズマーケット\s*$/);
  await expect(ln(page, 's3-2')).toHaveText(/^\s*11:55\s*ワイトモ鍾乳洞\s*$/);
  await expect(ln(page, 's3-3')).toHaveText(/^\s*16:10\s*ニュープリマス\s*泊\s*未予約\s*$/);
  for (const k of [1, 2, 3, 4, 5, 6]) for (const r of await line(page, k).locator(':scope > .ln').all()) await expect(r).not.toHaveText(HOW);
  // an event under its stop: the same row's time and text
  await expect(line(page, 's3-2').locator('.sub')).toHaveText(/^\s*12:15\s*洞窟ツアー\s*$/);
  await expect(line(page, 's3-3').locator('[data-stay]')).toHaveText('泊未予約');
  const day3 = sheet(page).locator('section[data-day="3"]');
  for (const hidden of ['193', '日没', '09:15']) await expect(day3).not.toContainText(hidden);
  // a line's details on a tap: the leg's start, the note, Googleマップ; no km
  await ln(page, 's3-2').click();
  await expect(line(page, 's3-2')).toHaveAttribute('data-selected', '');
  await expect(ln(page, 's3-2')).toHaveAttribute('aria-expanded', 'true');
  const more = sheet(page).locator('[data-more="s3-2"]');
  await expect(more).toContainText(/09:15\s*パーネルを出発/);
  await expect(more).toContainText('ツアーは事前予約');
  await expect(more).not.toContainText('km');
  await expect(more.locator('a')).toHaveAttribute('target', '_blank');
  // the day holding an open line is drawn in full (never content-visibility'd away); the days below are lazy
  await expect(day3).not.toHaveClass(/lazy/);
  await expect(sheet(page).locator('section[data-day="6"]')).toHaveClass(/lazy/);
  // 準備 and back to 日程: where it was left, the line still selected, the map still on it
  const left = await scroller(page).evaluate((el) => el.scrollTop);
  await tab(page, 'prep').click();
  await expect(map(page)).toBeHidden();
  await tab(page, 'days').click();
  await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBe(left);
  await expect(line(page, 's3-2')).toBeInViewport();
  await expect(line(page, 's3-2')).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-selected', 's3-2');
  // day 5 read (its heading held at the top of the list, under the map, which stays where it is): the line scrolled
  // away let go, the map on day 5
  await listToDay(page, 5, 200);
  await expect.poll(() => sheet(page).locator('section[data-day="5"] .dh').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(Math.round(list.y));
  expect((await box(pane)).y).toBe(mp.y);
  await expect(line(page, 's3-2')).not.toHaveAttribute('data-selected');
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-focus', '5');
  // 準備: a card opens to its lists; the demo's trip note fills the private values
  await tab(page, 'prep').click();
  await expect(hdr(page).locator('h2')).toHaveText('ニュージーランド · 準備');
  const card = sheet(page).locator('[data-card="flights"]');
  await card.locator('.tog').click();
  await expect(card).toHaveAttribute('data-open', 'true');
  await expect(card.locator('li').first()).toBeVisible();
  await expect(card.locator('[data-locked]')).toHaveCount(0);
  await tab(page, 'pack').click();
  await expect(hdr(page).locator('h2')).toContainText('持ち物');
  await hdr(page).locator('.back').click();
  await expect(rows(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('inside a trip: on now first; 日程 opens on the stop we are heading to, the one line lit (no status words), the ones before it quiet, the map on today (the trip’s clock)', async ({ page }) => {
  // Feb 13, 10:30 in Tokyo = 14:30 in Auckland: NZ's day 3, on the road from Waitomo to New Plymouth
  await gotoTrips(page, '2027-02-13T10:30');
  // during a trip, the pill opens straight into it
  await expect(sheet(page).locator('[data-trip-view="nz"]')).toBeVisible();
  const lit = sheet(page).locator('[data-now]');
  await expect(lit).toHaveCount(1);
  await expect(lit).toHaveAttribute('data-line', 's3-3');
  await expect(lit).toHaveAttribute('data-now', 'moving');
  await expect(lit).toHaveAttribute('aria-current', 'time');
  // its band alone says so: the row as any other (no 「いま移動中 · あと1時間40分 · 181 km」)
  await expect(lit.locator(':scope > .ln')).toHaveText(/^\s*16:10\s*ニュープリマス\s*泊\s*未予約\s*$/);
  // the list opened on it: a third of the way down the list (under the map), the map on day 3, nothing selected
  await expect.poll(async () => {
    const [y, l] = [(await lit.boundingBox())!.y, (await scroller(page).boundingBox())!];
    return y > l.y + l.height * 0.15 && y < l.y + l.height * 0.5;
  }).toBe(true);
  await expect(map(page)).toHaveAttribute('data-focus', '3');
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await expect(line(page, 's3-2')).toHaveClass(/past/);
  await expect(line(page, 's2-1')).toHaveClass(/past/);
  await expect(line(page, 's4-1')).not.toHaveClass(/past/);
  await hdr(page).locator('.back').click();
  await expect(rows(page).first()).toHaveAttribute('data-trip', 'nz');
  await expect(rows(page).first()).toHaveAttribute('data-phase', 'now');
  await expect(sheet(page).locator('[data-trip="nz"] [data-day-now]')).toHaveText('3');
  await expect(rows(page).first()).toHaveAttribute('aria-label', /3日目$/);
  await shot(page, 'list-now');
});

test('NZ: the eve’s flight out (Tokyo’s 18:30) lit, 前日 over its time, the trip on', async ({ page }) => {
  // Feb 10, 19:00 in Tokyo (23:00 in Auckland): NZ 98 left Narita at 18:30 (its row dd −1, on Tokyo's clock)
  await gotoTrips(page, '2027-02-10T19:00');
  await expect(sheet(page).locator('[data-trip-view="nz"]')).toBeVisible();
  const lit = line(page, 'r1-0');
  await expect(lit).toHaveAttribute('data-now', 'here');
  await expect(lit.locator('.t small')).toHaveText('前日');
  await expect(ln(page, 'r1-0')).not.toContainText('いま');
  await inList(page, lit);
});

test('NZ day 4, 00:30: the trailhead next, lit with no words', async ({ page }) => {
  // Feb 14, 00:30 in Auckland = Feb 13, 20:30 in Tokyo
  await gotoTrips(page, '2027-02-13T20:30');
  await expect(sheet(page).locator('[data-trip-view="nz"]')).toBeVisible();
  await expect(sheet(page).locator('[data-now]')).toHaveCount(1);
  await expect(line(page, 's4-1')).toHaveAttribute('data-now', 'next');
  await expect(ln(page, 's4-1')).toHaveText(/^\s*03:30\s*マンゴレイ・トラック登山口\s*$/);
  await expect(line(page, 's3-3')).toHaveClass(/past/);
});

test('reopening: the trip and its page as they were left', async ({ page }) => {
  await gotoTrips(page, PINNED_DATE);
  await pickTrip(page, 'nz');
  await tab(page, 'pack').click();
  await hdr(page).locator('.close').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await fromMenu(page, 'travel');
  await expect(sheet(page).locator('[data-trip-view="nz"]')).toBeVisible();
  await expect(tab(page, 'pack')).toHaveAttribute('aria-current', 'page');
  // back to the list, and it stays there
  await hdr(page).locator('.back').click();
  await hdr(page).locator('.close').click();
  await fromMenu(page, 'travel');
  await expect(rows(page)).toHaveCount(4);
});

// A trip with a map is built again after the sheet's close (no map kept closed: TravelSheet), and after ‹; its 日程
// opens where it was left all the same.
test('reopened after a close (built again, its map not kept) or after ‹: 日程 as it was left, its scroll and its selected line', async ({ page }) => {
  await gotoTrips(page, PINNED_DATE);
  await pickTrip(page, 'nz');
  await listToDay(page, 4);
  await ln(page, 's4-2').click();
  await expect(line(page, 's4-2')).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-selected', 's4-2');
  expect(await scroller(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  /** Where the selected line sits in the list's view (px under its top): what the reader sees, the same each opening
   *  (Itinerary restores over the days' real heights, none of the days above lazy: their guessed heights moved it ~5 px
   *  a reopen, compounding). */
  const at = () => page.evaluate(() => {
    const sc = document.querySelector('dialog[open] [data-trip-view] .scroll')!, li = sc.querySelector('li[data-line="s4-2"]')!;
    return Math.round(li.getBoundingClientRect().top - sc.getBoundingClientRect().top);
  });
  const was = await at();
  const asLeft = async () => {
    await expect.poll(async () => Math.abs((await at()) - was)).toBeLessThanOrEqual(1);
    await expect(line(page, 's4-2')).toHaveAttribute('data-selected', '');
    await expect(sheet(page).locator('[data-more="s4-2"]')).toBeVisible();
    await expect(map(page)).toHaveAttribute('data-selected', 's4-2');
    await expect(map(page)).toHaveAttribute('data-focus', '4');
  };
  // ✕ (nothing kept: the map's trip), the pill again: into the trip, as it was
  await hdr(page).locator('.close').click();
  await expect(page.locator('[data-travel-map]')).toHaveCount(0);
  await fromMenu(page, 'travel');
  await expect(sheet(page).locator('[data-trip-view="nz"]')).toBeVisible();
  await asLeft();
  // ‹ to the list, NZ again at once (its page still sliding out: a new page all the same, never the leaving one brought
  // back with its scroll reset): as it was
  await hdr(page).locator('.back').click();
  await expect(rows(page)).toHaveCount(4);
  await pickTrip(page, 'nz');
  await asLeft();
});

test('offline before the first opening: the pill says so, もう一度 opens it once back', async ({ page, context }) => {
  await page.goto(`?demo&date=${PINNED_DATE}`);
  await islandUp(page);
  await context.setOffline(true);
  await unfoldMenu(page);
  await page.locator('[data-hud-travel]').click();
  const banner = page.getByText('オフラインです');
  await expect(banner).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await shot(page, 'offline-pill');
  await context.setOffline(false);
  // (offline, the chunk wasn't asked for: lazySheet's unreachable; WebKit would keep its failed preloads, and the
  // retry reloaded the page) back online, もう一度 opens it in place, no reload
  let reloads = 0;
  page.on('load', () => reloads++);
  await page.getByRole('button', { name: 'もう一度' }).click();
  await expect(rows(page)).toHaveCount(4);
  expect(reloads).toBe(0);
});

test('a guide offline: 読み込めませんでした and もう一度 under the trip’s own header', async ({ page, context }) => {
  await gotoTrips(page, PINNED_DATE);
  await context.setOffline(true);
  await sheet(page).locator('[data-trip="nz"]').click();
  // (a chunk the page already holds opens anyway: either is right, never a blank page)
  await expect(sheet(page).locator('[data-travel-failed]').or(sheet(page).locator('[data-trip-view="nz"] [data-pane]'))).toBeVisible();
  await expect(hdr(page).locator('h2')).toContainText('ニュージーランド');
  await context.setOffline(false);
});

// (the maps drawn on the fixture tiles: Okinawa's corner has a basemap, NZ's routes and pins draw on the bare sea)
test.describe('pictures', () => {
  test.skip(!process.env.SHOTS, 'SHOTS=<dir> only');
  test.beforeEach(async ({ page }) => {
    await mapsDrawn(page);
    await fixtureTiles(page);
  });
  /** A frame's turn (the page's own polling): a lazy day (content-visibility) jumped to is drawn the frame after. */
  const frames = (p: Page) => p.waitForFunction(() => true, null, { polling: 'raf' });
  const still = async (p: Page) => (await mapReady(p), await mapSettled(p), await frames(p));
  test('NZ before the trip: 日程 from its top; a line selected; 準備; 持ち物', async ({ page }) => {
    await gotoTrips(page, PINNED_DATE);
    await shot(page, '01-list');
    await pickTrip(page, 'nz');
    await still(page);
    await shot(page, '02-nz-top');
    await ln(page, 's3-2').click();
    await line(page, 's3-2').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await still(page);
    await shot(page, '03-nz-selected');
    await tab(page, 'prep').click();
    await shot(page, '05-nz-prep');
    await tab(page, 'pack').click();
    await shot(page, '06-nz-pack');
  });
  test('inside the NZ trip, on the road (day 3), the line lit', async ({ page }) => {
    await gotoTrips(page, '2027-02-13T10:30');
    await inList(page, sheet(page).locator('[data-now]'));
    await still(page);
    await shot(page, '04-nz-now');
  });
  test('Okinawa and Seattle', async ({ page }) => {
    await gotoTrips(page, PINNED_DATE);
    await pickTrip(page, 'okinawa');
    await still(page);
    await shot(page, '07-okinawa');
    // (its longest name: 「タウンプラザかねひで大宮市場（名護市）」, the bracket kept whole on its line)
    await line(page, 's1-6').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await frames(page);
    await shot(page, '07b-okinawa-omiya');
    await hdr(page).locator('.back').click();
    await pickTrip(page, 'seattle');
    await still(page);
    await shot(page, '08-seattle');
    // a hike day (2, Lake 22): its hike's line selected
    await listToDay(page, 2);
    await ln(page, 's2-1').click();
    await expect(map(page)).toHaveAttribute('data-selected', 's2-1');
    await still(page);
    await shot(page, '08b-seattle-hike');
    // the city day (4: UW, Pike Place), its plan row Kerry Park selected
    await ln(page, 's2-1').click();
    await listToDay(page, 4);
    await expect(map(page)).toHaveAttribute('data-focus', '4');
    await ln(page, 's4-3').click();
    await expect(map(page)).toHaveAttribute('data-selected', 's4-3');
    await line(page, 's4-3').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await still(page);
    await shot(page, '08c-seattle-city');
    // day 16 (plan rows on the map)
    await ln(page, 's4-3').click();
    await listToDay(page, 16);
    await expect(map(page)).toHaveAttribute('data-focus', '16');
    await still(page);
    await shot(page, '08d-seattle-day16');
  });
});
