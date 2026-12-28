// The app offline (docs/backend.md "Service worker" › Offline): once visited online, a trip's cover and the photos seen
// come from the service worker's caches, a trail's track (precached) draws its chart and its map's route, and a photo
// never seen shows the paper placeholder, not WebKit's "?"; the sync pill counts the taps waiting. The logic tier (maps are
// stubs), but the drawn map offline (@render).
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { close } from './nav.ts';
import { fromMenu } from './hud.ts';
import { BASE } from './island.ts';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { mapReady, mapSettled, mapsDrawn, mapState, pickTrip, tripsSheet } from './trips.ts';
import { newRecord } from './record.ts';
import { RELAY_ORIGIN } from './relay.ts';
import { savedArea, storeKeys } from './swFiles.ts';

test.use({ viewport: { width: 393, height: 852 } });

const loaded = (img: import('@playwright/test').Locator) => expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 1 && !('missing' in i.dataset)), { timeout: 15_000 }).toBe(true);
/** A day's heading on 日程: a tap opens its details (its photo, a hike's facts). */
const dayHead = (p: Page, d: number) => tripsSheet(p).locator(`[data-day-head="${d}"]`);
const dayPhoto = (p: Page, d: number) => tripsSheet(p).locator(`[data-day-tip="${d}"] img`);
const hiking = (p: Page) => p.locator('dialog[open] [data-hiking]');
const URL_ = `${BASE}/?demo&date=${PINNED_DATE}`;
/** The island up, its first models in when it's 3D (trips.ts openTrips' wait): drawn, their load held the main thread
 *  for seconds, and the menu's check after a tap on it timed out with the menu long open (the render tier at mbp3's
 *  load 40, 12-10). A boolean, never a handle to the island's hooks (leaks.spec counts what holds an island). */
const up = (page: Page) => page.waitForFunction(() => {
  const w = window as unknown as { __world?: unknown; __world3d?: { loaded(): boolean; fxWarmed(): boolean; stats(): { drawn: boolean } } };
  // (drawn, the flourishes' warm-up over too: island.ts loaded3d)
  return !!w.__world && (!document.querySelector('.if-scene[data-3d]') || (!!w.__world3d?.loaded() && (!w.__world3d.stats().drawn || w.__world3d.fxWarmed())));
}, null, { timeout: 30_000 });

test.describe('offline after a visit', () => {
  test.use({ serviceWorkers: 'allow' });

  // (in Chromium: WebKit's Playwright build doesn't route a service worker's fetches, nor takes it offline)
  test("a trip's cover and a photo seen, a trail's track and chart; a photo never seen is the placeholder", { tag: '@chromium' }, async ({ page, context }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
    await page.goto(URL_);
    await up(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });

    // online: the list's covers, then Seattle's day 2, its hike's photo in the heading's details (cached on first view)
    await fromMenu(page, 'travel');
    await loaded(tripsSheet(page).locator('[data-trip="seattle"] img'));
    await pickTrip(page, 'seattle');
    await dayHead(page, 2).click();
    await loaded(dayPhoto(page, 2));
    await expect.poll(async () => (await storeKeys(page, 'photos')).some((u) => u.endsWith('/travel/seattle/lake-22.webp')), { timeout: 10_000 }).toBe(true);

    await context.setOffline(true);
    const again = await page.reload();
    expect(again?.fromServiceWorker()).toBe(true);
    await up(page);
    await fromMenu(page, 'travel');
    // the cover and the photo, both seen online (PHOTO_CACHE)
    await loaded(tripsSheet(page).locator('[data-trip="seattle"] img'));
    await pickTrip(page, 'seattle');
    await dayHead(page, 2).click();
    await loaded(dayPhoto(page, 2));
    await close(page, 'x'); // (✕: Esc on a trip is ‹)
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // トレイル: the list's photos never seen (the placeholder), a trail never opened: its track (precached), its chart
    await fromMenu(page, 'hiking');
    const card = hiking(page).locator('[data-trail="enchantments"]');
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('img')).toHaveAttribute('data-missing', ''); // (its row's thumb)
    await card.click();
    const view = hiking(page).locator('[data-trail-view="enchantments"]');
    await expect(view.locator('[data-map-stub] polyline')).toHaveCount(1);
    await expect(view.locator('[data-elev]')).toBeVisible();
    await expect(view.locator('[data-elev] svg path').first()).toBeVisible();
    await context.setOffline(false);
  });

  test('drawn: a map drawn online draws offline, MapLibre and the tiles it showed from the caches', { tag: ['@chromium', '@render'] }, async ({ page, context }) => {
    test.setTimeout(120_000);
    // OpenFreeMap from the fixtures (trips.ts fixtureTiles), on the context: the worker's fetches are routed there
    const FIX = join(import.meta.dirname, 'fixtures', 'travel');
    let offline = false;
    const missed: string[] = [];
    const cors = { 'access-control-allow-origin': '*' };
    await context.route('https://tiles.openfreemap.org/**', (route) => {
      if (offline) return (missed.push(route.request().url()), route.abort('internetdisconnected'));
      const u = new URL(route.request().url());
      if (u.pathname === '/planet') return route.fulfill({ contentType: 'application/json', body: readFileSync(join(FIX, 'tilejson.json')), headers: cors });
      const m = /^\/planet\/fixture\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(u.pathname);
      const f = m && join(FIX, 'tiles', m[1], m[2], `${m[3]}.pbf`);
      // (no fixture: an empty tile, a 200 as OpenFreeMap's sea)
      return route.fulfill({ contentType: 'application/x-protobuf', body: f && existsSync(f) ? readFileSync(f) : Buffer.alloc(0), headers: cors });
    });
    await mapsDrawn(page);
    await page.goto(URL_);
    await up(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
    await fromMenu(page, 'travel');
    await pickTrip(page, 'nz');
    await mapReady(page);
    const kept = () => page.evaluate(async () => {
      const shell = (await caches.keys()).filter((k) => k.startsWith('island-shell-')).at(-1)!;
      const has = async (c: string, re: RegExp) => (await (await caches.open(c)).keys()).filter((r) => re.test(r.url)).length;
      return { chunk: await has(shell, /\/chunks\/maplibre\./), worker: await has(shell, /maplibre-gl-worker-/), meta: await has('island-map-meta-v1', /\/planet$/) };
    });
    await expect.poll(async () => { const k = await kept(), tiles = (await storeKeys(page, 'tiles')).filter((u) => /\/planet\/_\//.test(u)).length; return k.chunk > 0 && k.worker > 0 && tiles > 0 && k.meta > 0; }, { timeout: 20_000 }).toBe(true);

    offline = true;
    await context.setOffline(true);
    await page.reload();
    await up(page);
    await fromMenu(page, 'travel');
    await pickTrip(page, 'nz');
    await mapReady(page);
    await expect.poll(async () => (await mapState(page)).stops).toBeGreaterThan(0);
    await mapSettled(page);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // every tile it drew came from the cache: none went out, no offline note
    expect(missed).toEqual([]);
    await expect(page.locator('dialog[open] [data-map-note="offline"]')).toHaveCount(0);
    expect((await mapState(page)).mode).toBe('ready');
    await context.setOffline(false);
  });
});

// Offline, the island's art not yet kept (models, textures, critter art, a lazy chunk) fails quietly: each loader has
// its fallback and its `swallow:` count, never an uncaught error or an unhandled rejection (walk-through 11-24 #10).
// WebKit itself logs a failed fetch ("Load failed", "Fetch API cannot load …", the worker's "respondWith received an
// error"), which Playwright's WebKit hands on as page errors with no stack: those aren't the page's own, so the page's
// own listeners are what's read, and a page error with a stack.
for (const sw of ['allow', 'block'] as const) {
  test.describe(`offline, the island's art (worker: ${sw})`, () => {
    test.use({ serviceWorkers: sw });
    test('fails quietly: no uncaught error, no unhandled rejection', async ({ page, context }) => {
      const errors: string[] = [];
      let failed = 0;
      page.on('pageerror', (e) => e.stack && errors.push(`pageerror: ${e.message}`));
      page.on('requestfailed', () => failed++);
      await page.exposeFunction('__uncaught', (m: string) => errors.push(m));
      await page.addInitScript(() => {
        const say = (window as unknown as { __uncaught: (m: string) => void }).__uncaught;
        addEventListener('error', (e) => say(`error: ${e.message}`));
        addEventListener('unhandledrejection', (e) => say(`unhandledrejection: ${String(e.reason)}`));
      });
      // (night: the most art asked; offline before most of it is in)
      await page.goto(`${BASE}/?demo&date=2026-11-04T22:00`);
      if (sw === 'allow') {
        await up(page);
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await context.setOffline(true);
        await page.reload();
        await up(page);
      } else {
        // offline once the world runs, before its models and art are in (after `up` they all were on a fast run, and
        // nothing was left to fail: red at random, review T3-10)
        await page.waitForFunction(() => !!(window as unknown as { __world?: unknown }).__world);
        await context.setOffline(true);
      }
      await expect.poll(() => failed).toBeGreaterThan(0);
      // (the island goes on: its first models in or given up, the step after them idle)
      await page.waitForFunction(() => {
        const w = window as unknown as { __world3d?: { loaded(): boolean }; __world?: { idle(): boolean } };
        return !!w.__world3d?.loaded() && !!w.__world?.idle();
      });
      expect(errors).toEqual([]);
      await context.setOffline(false);
    });
  });
}

// Saved ahead (offline phase B, lib/offline): a trail's area saved on fixture tiles (a blank PNG for every USGS tile,
// never the network), in its own cache; offline, the map draws from it alone; せってい lists it and 削除 frees it.
test.describe('a map area saved ahead', () => {
  test.use({ serviceWorkers: 'allow' });
  const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');
  const AREA = 'trail-talapus-lake';
  const trail = (p: Page) => hiking(p).locator('[data-trail-view="talapus-lake"]');
  /** USGS from the fixture; offline, every tile asked is noted and refused. */
  async function usgs(context: import('@playwright/test').BrowserContext) {
    const s = { offline: false, missed: [] as string[], asked: 0, headers: [] as string[] };
    await context.route(/^https:\/\/basemap\.nationalmap\.gov\//, (route) => {
      if (s.offline) return (s.missed.push(route.request().url()), route.abort('internetdisconnected'));
      s.asked++;
      s.headers.push(...Object.keys(route.request().headers()).filter((h) => h.startsWith('x-')));
      return route.fulfill({ contentType: 'image/png', body: TILE, headers: { 'access-control-allow-origin': '*' } });
    });
    return s;
  }
  /** The area's files in the store (lib/offline/store.ts), -1 with no record. */
  const count = async (page: Page, id: string) => {
    const a = await savedArea(page, id);
    return a.rec ? a.keys.length : -1;
  };
  async function saveTalapus(page: Page) {
    await page.goto(URL_);
    await up(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
    await fromMenu(page, 'hiking');
    await hiking(page).locator('[data-trail="talapus-lake"]').click();
    const save = trail(page).locator('[data-offline-save]');
    await expect(save).toHaveAttribute('data-offline-save', 'none', { timeout: 15_000 });
    await expect(save).toContainText(/オフライン用に保存（\d+\.\d MB）/);
    await save.click();
    await expect(save).toHaveAttribute('data-offline-save', 'saved', { timeout: 60_000 });
    await expect(save).toContainText(/保存済み · \d+\.\d MB/);
  }

  test('saved in the saved areas\' store, never the seen tiles; its trash pill frees it', { tag: '@chromium' }, async ({ page, context }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
    const net = await usgs(context);
    await saveTalapus(page);
    // the plan's 91 tiles; none of them among the seen tiles; no header of ours on the wire (the record read first: on
    // a miscount it says which, a tile answered empty or one not written)
    const manifest = (await savedArea(page, AREA)).rec;
    expect(await count(page, AREA), `the area: ${JSON.stringify({ ...manifest, have: undefined })}; tiles asked of USGS ${net.asked}`).toBe(91);
    expect((await storeKeys(page, 'tiles')).filter((u) => !u.endsWith('-index'))).toEqual([]);
    expect(net.headers).toEqual([]);
    expect(manifest).toMatchObject({ id: 'trail-talapus-lake', source: 'usgs', tileVersion: null, tiles: 91, stored: 91, done: true });
    // 削除 beside it: gone at once (取り消す on the banner), the pill back to its save
    const del = trail(page).locator('[data-offline-delete="trail-talapus-lake"]');
    await expect(del).toHaveAttribute('aria-label', /タラパス.*を削除/);
    await del.click();
    await expect(del).toHaveCount(0);
    await expect(trail(page).locator('[data-offline-save]')).toHaveAttribute('data-offline-save', 'none');
    // (its tiles kept while 取り消す shows: freed as the banner ends)
    expect(await count(page, AREA)).toBe(91);
    await expect.poll(() => count(page, AREA), { timeout: 10_000 }).toBe(-1);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('island.offlineAreas'))).toBe('{}');
  });

  test('drawn: offline, the saved area draws from the store alone, with 「保存した範囲のみ」', { tag: ['@chromium', '@render'] }, async ({ page, context }) => {
    test.setTimeout(150_000);
    const net = await usgs(context);
    await mapsDrawn(page);
    await saveTalapus(page);
    // the tiles the map drew online forgotten: what draws offline is the area's
    await storeKeys(page, 'tiles', true);
    net.offline = true;
    await context.setOffline(true);
    await page.reload();
    await up(page);
    await fromMenu(page, 'hiking');
    await hiking(page).locator('[data-trail="talapus-lake"]').click();
    await expect(trail(page).locator('[data-trail-map]')).toHaveAttribute('data-mode', 'ready', { timeout: 30_000 });
    await expect(trail(page).locator('[data-map-note="saved"]')).toHaveText('保存した範囲のみ');
    await expect(trail(page).locator('.maplibregl-ctrl-attrib')).toContainText('USGS');
    // (at rest, every tile it asked for answered: none goes out after; was a 1.5 s hold)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __trailMap: { state(): { settled: boolean } } }).__trailMap.state().settled), { timeout: 15_000 }).toBe(true);
    // the saved tiles from the area's cache; past it (the screen is wider than the 1 km band) none asked of the network
    expect(net.missed).toEqual([]);
    await expect(trail(page).locator('[data-trail-map]')).toHaveAttribute('data-mode', /ready|offline/);
    await expect(trail(page).locator('[data-map-note="saved"]')).toBeVisible();
    await context.setOffline(false);
  });

  // GSI's topo goes to z18, an area is saved to z16: once saved the source is capped at z16, online too (a dead valley
  // can still say online: a pinch there showed blank z17–18). Offline, never seen, the map draws from the area alone:
  // its tiles, the track and the reference trails (the net file, never precached, from the area too).
  test("drawn: a Japan trail saved: the topo capped at z16 (online too), its net file in the area; offline, never seen, the map draws from it", { tag: ['@chromium', '@render'] }, async ({ page, context }) => {
    test.setTimeout(120_000);
    const s = { offline: false, deep: [] as string[], served: [] as string[] };
    await context.route(/^https:\/\/cyberjapandata\.gsi\.go\.jp\//, (r) => r.fulfill({ contentType: 'image/png', body: TILE, headers: { 'access-control-allow-origin': '*' } }));
    // offline: any z17–18 tile asked at all, and the tiles the worker answered from the area
    page.on('request', (r) => s.offline && /cyberjapandata.*\/std\/1[78]\//.test(r.url()) && s.deep.push(r.url()));
    page.on('response', (r) => s.offline && /cyberjapandata.*\/std\//.test(r.url()) && r.ok() && r.fromServiceWorker() && s.served.push(r.url()));
    await mapsDrawn(page);
    const view = () => hiking(page).locator('[data-trail-view="akagi-kurobi"]');
    const state = () => page.evaluate(() => (window as unknown as { __trailMap: { state(): { topoMax: number; z: number; settled: boolean; track: number; net: number } } }).__trailMap.state());
    await page.goto(URL_);
    await up(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
    await fromMenu(page, 'hiking');
    await hiking(page).locator('[data-trail="akagi-kurobi"]').click();
    await expect(view().locator('[data-trail-map]')).toHaveAttribute('data-mode', 'ready', { timeout: 30_000 });
    await expect.poll(async () => (await state()).topoMax).toBe(18);
    const save = view().locator('[data-offline-save]');
    await expect(save).toHaveAttribute('data-offline-save', 'none', { timeout: 15_000 });
    await save.click();
    await expect(save).toHaveAttribute('data-offline-save', 'saved', { timeout: 60_000 });
    // saved: capped at once, online
    await expect.poll(async () => (await state()).topoMax).toBe(16);
    const url = new URL('hiking/net/akagi-kurobi.json', page.url().replace(/[?#].*$/, '').replace(/[^/]*$/, '')).href;
    const akagi = await savedArea(page, 'trail-akagi-kurobi');
    expect(akagi.keys).toContain(url);
    expect(akagi.rec).toMatchObject({ done: true, stored: akagi.rec!.tiles });
    // the tiles seen and the net file's copy on the way forgotten: offline, what draws is the area's
    await storeKeys(page, 'tiles', true);
    await storeKeys(page, 'photos', true);
    s.offline = true;
    await context.setOffline(true);
    await page.reload();
    await up(page);
    await fromMenu(page, 'hiking');
    await hiking(page).locator('[data-trail="akagi-kurobi"]').click();
    // (the screen reaches past the area's 1 km band at z14–16: those tiles fail, so the map may say offline too)
    await expect(view().locator('[data-trail-map]')).toHaveAttribute('data-mode', /ready|offline/, { timeout: 30_000 });
    await expect(view().locator('[data-map-note="saved"]')).toHaveText('保存した範囲のみ');
    await expect.poll(async () => { const m = await state(); return [m.topoMax, m.track > 0, m.net > 0]; }, { timeout: 15_000 }).toEqual([16, true, true]);
    await expect.poll(() => s.served.length).toBeGreaterThan(3);
    // zoomed in to the topo's z18, a step at a time (the map's keyboard): scaled up from the saved z16, no z17–18 tile
    // asked once settled
    await view().locator('[data-trail-map] canvas').focus();
    for (let i = 0; i < 6; i++) {
      const z = (await state()).z;
      await page.keyboard.press('=');
      await expect.poll(async () => (await state()).z).toBeGreaterThan(Math.min(z + 0.5, 17.5));
    }
    await expect.poll(async () => { const m = await state(); return m.z > 17 && m.settled; }).toBe(true);
    expect(s.deep).toEqual([]);
    expect(s.served.some((u) => /\/std\/16\//.test(u))).toBe(true);
    await context.setOffline(false);
  });
});

test('a photo that fails to load is the paper placeholder with its box kept, and the photo once it comes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  let fail = true;
  await page.route('**/travel/seattle/lake-22.webp', (r) => (fail ? r.abort() : r.fallback()));
  await page.goto(URL_);
  await up(page);
  await fromMenu(page, 'travel');
  await pickTrip(page, 'seattle');
  await dayHead(page, 2).click();
  const img = dayPhoto(page, 2);
  await img.scrollIntoViewIfNeeded();
  await expect(img).toHaveAttribute('data-missing', '');
  // its box the photo's own shape (720 × 480 at the details' width)
  expect(await img.evaluate((i: HTMLImageElement) => [i.src.startsWith('data:image/svg+xml'), i.naturalWidth > 0, Math.round((i.getBoundingClientRect().width * 480) / 720 - i.getBoundingClientRect().height)])).toEqual([true, true, 0]);
  fail = false;
  await img.evaluate((i: HTMLImageElement) => (i.src = new URL('travel/seattle/lake-22.webp', document.baseURI).href));
  await loaded(img);
});

test('offline, the sync pill counts the taps waiting to go', async ({ page, context }) => {
  const rec = newRecord();
  await rec.pair(context, 'A');
  await page.goto('?x=1');
  await up(page);
  // the record's copy kept on the phone (the first sync)
  const kept = () => page.evaluate(() => new Promise<boolean>((ok) => {
    const q = indexedDB.open('island');
    q.onerror = () => ok(false);
    q.onsuccess = () => {
      const db = q.result;
      if (!db.objectStoreNames.contains('cache')) return (db.close(), ok(false));
      const g = db.transaction('cache').objectStore('cache').get('meta');
      g.onsuccess = () => (db.close(), ok(!!g.result));
      g.onerror = () => (db.close(), ok(false));
    };
  }));
  await expect.poll(kept, { timeout: 15_000 }).toBe(true);
  // the relay gone; two taps waiting
  await context.route(`${RELAY_ORIGIN}/**`, (r) => r.abort('internetdisconnected'));
  await page.evaluate(() => {
    const ev = (id: string) => ({ id, type: 'pref', data: { key: 'locale', value: 'ja' }, queuedAt: Date.now(), tries: 0, nextAt: Date.now() });
    localStorage.setItem('island.queue', JSON.stringify([ev('e2e-q-1'), ev('e2e-q-2')]));
  });
  await page.reload();
  await up(page);
  const pill = page.locator('button[data-sfx="sync"]');
  await expect(pill).toHaveAttribute('data-sync-waiting', '2');
  await expect(pill).toContainText('オフライン');
  await expect(pill).toContainText('2けん まち');
  await expect(pill).toHaveAttribute('aria-label', /2けん まだ おくっていない/);
});
