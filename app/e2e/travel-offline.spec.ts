// 旅行 › 設定's オフライン地図 (docs/travel.md "Offline"): a row per trip with a map (every trip's now), each its area's
// save from there: its size, saving (the bar, 止める: what's in kept, 一部のみ), saved with its date and size, kept on
// reopening; a save that can't start says why (offline, another saving); the trash asks first (キャンセル keeps it),
// a gone area's only forgets it. The trip's map (日程's top) has no save pill, the title bar the trip's own; offline, a
// saved trip's map says 「保存した範囲のみ」. OpenFreeMap from the fixtures (mapTiles.ts), its tiles held while a test looks at the progress.
// The drawn test (@render, Chromium: Playwright's WebKit doesn't route a worker's fetches): offline, the tiles seen
// forgotten, the map draws from the saved area alone.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PINNED_DATE, expect, howOf, test, type How, type Page, type Route } from './fixtures.ts';
import { fromMenu } from './hud.ts';
import { islandUp } from './island.ts';
import { gotoTrips, mapReady, mapState, pickTrip, tripsSheet, mapsDrawn } from './trips.ts';
import { savedArea, storeKeys } from './swFiles.ts';

test.use({ viewport: { width: 393, height: 852 } });
const row = (p: Page, id: string) => tripsSheet(p).locator(`[data-offline-row="trip-${id}"]`);
const act = (p: Page, id: string, a: string) => row(p, id).locator(`[data-offline-act="${a}"]`);
const AREA = 'trip-okinawa';
const FIX = join(import.meta.dirname, 'fixtures', 'travel');
const CORS = { 'access-control-allow-origin': '*' };
const hasArea = async (page: Page) => !!(await savedArea(page, AREA)).rec;
/** The shown level's ‹ (a level sliding out is inert: just after a push, the last one's ‹ is still there). */
const back = (p: Page) => tripsSheet(p).locator('.navbar:not([inert] .navbar) .nav.back');
/** The list's ⚙ (設定, a level over it). */
const gear = (p: Page) => tripsSheet(p).locator('[data-travel-settings-open]');

/** OpenFreeMap's tiles held until `go()` (the TileJSON answered: the save starts, 0 of its tiles in). */
async function holdTiles(page: Page) {
  const held: Route[] = [];
  let open = false;
  await page.route('https://tiles.openfreemap.org/planet/**/*.pbf', (r) => (open ? r.fallback() : void held.push(r)));
  return { go: () => ((open = true), Promise.all(held.splice(0).map((r) => r.fallback()))) };
}
async function settings(page: Page, how: How) {
  await gotoTrips(page);
  await gear(page)[how]();
  await expect(row(page, 'okinawa')).toBeVisible();
}

test('saved from 設定: progress, saved on reopening and offline on the map; the trash asks first', async ({ page, context }, info) => {
  const how = howOf(info.project.name);
  // (the area's deletions counted, its record's in the store: an area taken back with 取り消す is never deleted after)
  await page.addInitScript((n) => {
    const del = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key: IDBValidKey | IDBKeyRange) {
      if (this.name === 'areas' && key === n) (globalThis as { areaDels?: number }).areaDels = ((globalThis as { areaDels?: number }).areaDels ?? 0) + 1;
      return del.call(this, key);
    };
  }, AREA);
  const tiles = await holdTiles(page);
  await settings(page, how);
  // the trips with a map, in the list's order (coming, then past): all four, Seattle's too
  await expect(tripsSheet(page).locator('[data-offline-row]')).toHaveCount(4);
  await expect(row(page, 'seattle')).toHaveAttribute('data-offline-state', 'none');
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'none');
  await expect(row(page, 'okinawa')).toContainText(/約 \d+\.\d MB/);

  await act(page, 'okinawa', 'save')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saving');
  await expect(row(page, 'okinawa').locator('[role="progressbar"]')).toBeVisible();
  // another save meanwhile: says why, for a moment
  await act(page, 'zao', 'save')[how]();
  await expect(row(page, 'zao').locator('[data-offline-why="busy"]')).toHaveText('ほかの地図を保存中です');
  await tiles.go();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saved', { timeout: 30_000 });
  await expect(row(page, 'okinawa')).toContainText(/保存済み · \d+\/\d+ · \d+\.\d MB/);
  expect(await hasArea(page)).toBe(true);

  // reopened (Esc on 設定 is ‹, then ✕): as it was
  await page.keyboard.press('Escape');
  await expect(gear(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await fromMenu(page, 'travel', how);
  await gear(page)[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saved');

  // the trip's map (日程's top): the trip's title, no save pill; offline: 「保存した範囲のみ」
  await back(page)[how]();
  await pickTrip(page, 'okinawa');
  await expect(tripsSheet(page).locator('[data-travel-map]')).toBeVisible();
  await expect(tripsSheet(page).locator('[data-trip-view] .navbar h2')).toHaveText('沖縄');
  await expect(tripsSheet(page).locator('[data-offline-save], [data-offline-delete]')).toHaveCount(0);
  await context.setOffline(true);
  await expect(tripsSheet(page).locator('[data-map-note="saved"]')).toHaveText('保存した範囲のみ');
  await context.setOffline(false);
  await expect(tripsSheet(page).locator('[data-map-note="saved"]')).toHaveCount(0);

  // the trash: gone at once, 取り消す brings it back (its tiles kept, and never deleted after: 取り消す clicked, the
  // pointer on the banner holding it, then from the keyboard, focused); again, 取り消す focused and the
  // sheet closed with Esc: the banner keeps its time left (never the hold's minute) and as it ends the area's freed, one
  // deletion in all
  await back(page)[how]();
  await gear(page)[how]();
  await act(page, 'okinawa', 'delete')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'none');
  await expect(page.locator('[data-confirm-yes]')).toHaveCount(0);
  const undo = page.getByRole('button', { name: '取り消す' });
  await undo.click();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saved');
  expect(await hasArea(page)).toBe(true);
  await page.mouse.move(0, 0); // (off where the next banner comes: a hover holds it)
  await act(page, 'okinawa', 'delete')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'none');
  await undo.focus();
  await page.keyboard.press('Enter');
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saved');
  await act(page, 'okinawa', 'delete')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'none');
  // (Esc on 設定 is ‹ first: back on the list, 取り消す focused again, then Esc closes the sheet)
  await undo.focus();
  await page.keyboard.press('Escape');
  await expect(gear(page)).toBeVisible();
  await undo.focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  // (UNDO_MS: the banner's 4 s, then the area let go)
  await expect(page.locator('.banner')).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => hasArea(page), { timeout: 10_000 }).toBe(false);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('island.offlineAreas'))).toBe('{}');
  expect(await page.evaluate(() => (globalThis as { areaDels?: number }).areaDels)).toBe(1);

  // saved again, deleted, and the page reloaded at once: unlisted and marked as it went (never back after the reload),
  // the area let go then or when 設定 looks again (areas.refresh finishes a marked one: WebKit cuts its deletion off)
  await fromMenu(page, 'travel', how);
  await gear(page)[how]();
  await act(page, 'okinawa', 'save')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saved', { timeout: 30_000 });
  await act(page, 'okinawa', 'delete')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'none');
  await page.reload();
  await fromMenu(page, 'travel', how);
  await gear(page)[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'none');
  expect(await page.evaluate(() => localStorage.getItem('island.offlineAreas'))).toBe('{}');
  await expect.poll(() => hasArea(page)).toBe(false);
});

test('stopped: 一部のみ, もう一度 goes on; offline: says why; a gone area forgotten without asking', async ({ page, context }, info) => {
  const how = howOf(info.project.name);
  // NZ saved once, its tiles since evicted (Safari): 消えました
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const e = { name: { ja: 'ニュージーランド', en: 'New Zealand' }, source: 'ofm', bytes: 20_400_000, at: Date.now(), done: true, tileVersion: 'fixture' };
    localStorage.setItem('island.offlineAreas', JSON.stringify({ 'trip-nz': e }));
  });
  const tiles = await holdTiles(page);
  await settings(page, how);
  await expect(row(page, 'nz')).toHaveAttribute('data-offline-state', 'gone');
  await expect(row(page, 'nz')).toContainText('消えました');
  await act(page, 'nz', 'delete')[how]();
  await expect(row(page, 'nz')).toHaveAttribute('data-offline-state', 'none');
  await expect(page.locator('[data-confirm-yes]')).toHaveCount(0);

  await act(page, 'okinawa', 'save')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saving');
  await act(page, 'okinawa', 'stop')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'partial');
  await expect(row(page, 'okinawa')).toContainText(/一部のみ · \d+\.\d MB/);
  await expect(act(page, 'okinawa', 'save')).toHaveText('もう一度');

  await context.setOffline(true);
  await expect(act(page, 'okinawa', 'save')).toHaveAttribute('aria-disabled', 'true');
  await expect(row(page, 'okinawa').locator('[data-offline-why="offline"]')).toHaveText('オフラインでは保存できません');
  await context.setOffline(false);
  await expect(row(page, 'okinawa').locator('[data-offline-why]')).toHaveCount(0);
  await expect(act(page, 'okinawa', 'save')).toHaveAttribute('aria-disabled', 'false');

  await tiles.go();
  await act(page, 'okinawa', 'save')[how]();
  await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saved', { timeout: 30_000 });
});

test.describe('with the worker', () => {
  test.use({ serviceWorkers: 'allow' });
  test('drawn: saved from 設定, offline, the tiles seen forgotten, the map draws from the area alone', { tag: ['@chromium', '@render'] }, async ({ page, context }) => {
    // (the island twice, the map twice and an area saved, under software GL: past 30 s in the full tier)
    test.slow();
    // OpenFreeMap from the fixtures on the context (the worker's fetches routed there), a tile it lacks a 200 empty as
    // OpenFreeMap's sea (mapTiles' 204 is saved as nothing to keep); offline, every ask noted and refused
    const missed: string[] = [];
    let offline = false;
    await context.route('https://tiles.openfreemap.org/**', (route) => {
      if (offline) return (missed.push(route.request().url()), route.abort('internetdisconnected'));
      const u = new URL(route.request().url());
      if (u.pathname === '/planet') return route.fulfill({ contentType: 'application/json', body: readFileSync(join(FIX, 'tilejson.json')), headers: CORS });
      const m = /^\/planet\/fixture\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(u.pathname);
      const f = m && join(FIX, 'tiles', m[1], m[2], `${m[3]}.pbf`);
      return route.fulfill({ contentType: 'application/x-protobuf', body: f && existsSync(f) ? readFileSync(f) : Buffer.alloc(0), headers: CORS });
    });
    await mapsDrawn(page);
    await page.goto(`?demo&date=${PINNED_DATE}`);
    await islandUp(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
    // (the map once online: MapLibre's chunk kept by the worker, as on the phone)
    await fromMenu(page, 'travel');
    await pickTrip(page, 'okinawa');
    await mapReady(page);
    await back(page).click();
    await gear(page).click();
    await act(page, 'okinawa', 'save').click();
    await expect(row(page, 'okinawa')).toHaveAttribute('data-offline-state', 'saved', { timeout: 60_000 });
    // offline, nothing seen kept: what draws is the area's
    offline = true;
    await storeKeys(page, 'tiles', true);
    await page.evaluate(() => caches.delete('island-map-meta-v1'));
    await context.setOffline(true);
    await page.reload();
    await islandUp(page);
    await fromMenu(page, 'travel');
    await pickTrip(page, 'okinawa');
    // (the screen reaches past the area's rings at z10+: those tiles fail, so the map may say offline too; the note is
    // the saved one either way)
    await expect(tripsSheet(page).locator('[data-travel-map]')).toHaveAttribute('data-mode', /ready|offline/, { timeout: 30_000 });
    await expect(tripsSheet(page).locator('[data-map-note="saved"]')).toHaveText('保存した範囲のみ');
    await expect.poll(async () => (await mapState(page)).stops, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect.poll(async () => (await mapState(page)).settled, { timeout: 15_000 }).toBe(true);
    // no tile the area holds asked of the network (one past its rings may be: the screen is wider than its 3 km band)
    const held = (await savedArea(page, AREA)).keys.filter((u) => u.endsWith('.pbf')).map((u) => u.split('/planet/_/')[1]);
    expect(held.length).toBeGreaterThan(300);
    expect(missed.map((u) => u.split('/planet/fixture/')[1]).filter((k) => k && held.includes(k))).toEqual([]);
    await context.setOffline(false);
  });
});
