// Memory leaks across the scenes (docs/ops/testing.md "Memory"): the PWA stays open for days, so going in and out of
// the rooms and the home picker must leave nothing behind. Each WebGL context made is watched (a WeakRef: alive only
// while something still holds its canvas), and the window's and document's listeners counted, after a forced GC
// (Chromium's CDP, hence @chromium). Before the fixes: one more context a home picker opened (three's dispose listeners
// on the cached home models held the picker's renderer), one more an /editor visit (and a document keydown listener),
// one more and ~700 DOM nodes a すがた visit (the page-wide white stand-in texture's listeners: world3d/stage.ts).
import { PINNED_DATE, expect, test } from './fixtures.ts';
import { close } from './nav.ts';
import { BASE, loaded3d, nav, villager } from './island.ts';
import { hideAndShow, measure, watch, watched, type Probe } from './memory.ts';
import { roomUp } from './rooms.ts';
import { fixtureTiles, listToDay, mapReady, mapsDrawn, openTrip, tripsSheet } from './trips.ts';
import { fromMenu } from './hud.ts';

test.use({ viewport: { width: 393, height: 852 } });
const Q = `?demo&date=${PINNED_DATE}&as=B`;
/** A blank topo tile (トレイル's map: hiking.spec's). */
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');


test('the rooms and the home picker, in and out: no WebGL context or window listener left behind', { tag: '@chromium' }, async ({ page }) => {
  test.setTimeout(120_000);
  await watch(page);
  await page.goto(Q);
  await loaded3d(page);
  const back = async () => (await nav(page, `${BASE}/${Q}`), await loaded3d(page));
  /** The contexts alive in each room: its own only (the island's gone with its renderer). */
  const inRoom: number[] = [];
  const trips = async () => {
    // the shop: its room (the twins, the day's stock) up, a piece's card and the counter's list opened
    await nav(page, `${BASE}/shop${Q}`);
    await roomUp(page, 'shop', { frames: 1 });
    inRoom.push((await measure(page)).gl);
    await page.waitForFunction(() => !!(window as unknown as { __shop?: object }).__shop);
    await page.evaluate(() => (window as unknown as { __shop: { talk(): void } }).__shop.talk());
    await page.locator('[data-shop-tab="buy"]').click();
    await page.locator('[data-shop-panel] [data-nav-close]').click();
    await back();
    await nav(page, `${BASE}/museum${Q}`);
    await roomUp(page, 'museum', { frames: 1 });
    inRoom.push((await measure(page)).gl);
    await back();
    // うめ's house, as うめ: いえを かえる opened, two homes previewed, closed
    await nav(page, `${BASE}/tent${Q}&home=B`);
    await roomUp(page, 'tent', { frames: 1 });
    inRoom.push((await measure(page)).gl);
    for (let i = 0; i < 2; i++) {
      await page.locator('[data-home-look]').click();
      const models = page.locator('[data-home-picker] [data-model]');
      await expect(models.first()).toBeVisible();
      for (const k of [1, 0]) await models.nth(k).click();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-home-picker]')).toHaveCount(0);
    }
    await back();
  };
  await trips();
  const first = await measure(page);
  for (let i = 0; i < 2; i++) await trips();
  const after = await measure(page);
  // the island's own context: never one a trip (2 before a lazy chunk's CSS link stopped holding the first island;
  // before the picker's fix, 5 after one round and 11 after three); in a room the room's alone (2 before things.ts
  // freed every cached model's textures with the island: a lazy find's held the dead island's renderer; 2 in the first
  // shop and museum ~1 run in 3 before world3d/engine.ts cleared its keepLinks timer: it held the first island 2 s)
  expect(inRoom, 'WebGL contexts alive in the shop, the museum and the tent').toEqual(inRoom.map(() => 1));
  expect(first.gl, 'WebGL contexts alive after one round').toBe(1);
  expect(after.gl, 'WebGL contexts alive after three').toBeLessThanOrEqual(first.gl);
  expect(after.ls, 'window and document listeners').toBeLessThanOrEqual(first.ls);
  // a room's page held would be ~2,000 nodes and its buffers; the JS heap only warms up (code compiled on first use,
  // ~0.5 MB a round trip for ~10, then flat: review 11-18 r3, `npm run leak -- tent 24`)
  test.info().annotations.push({ type: 'memory', description: `rooms: JS heap ${first.heap} → ${after.heap} MB, ArrayBuffers ${first.ab} → ${after.ab} MB, nodes ${first.nodes} → ${after.nodes}` });
  expect(after.ab - first.ab, 'ArrayBuffers (MB)').toBeLessThan(1.5);
  expect(after.nodes - first.nodes, 'DOM nodes alive, attached or not').toBeLessThan(400);
  expect(after.heap - first.heap, 'JS heap (MB)').toBeLessThan(6);
});

// The villagers' worn props (world3d/villagers.ts wearOf: a birthday's hats, NH's rod, loaded on every island): each
// Villagers3 its own cache, its clones sharing their source's geometry and materials, never disposed by hand (R9a-M9,
// regraded): going into a room takes the island's renderer and them with it. Proven here, not assumed.
test('the villagers\' hats and rod: a room and back three times leaves no island renderer behind', { tag: '@chromium' }, async ({ page }) => {
  await watch(page);
  const BDAY = '?demo&date=2027-03-04T12:00&as=B';
  await page.goto(BDAY);
  await loaded3d(page);
  const hats = async () => (await Promise.all(['mine', 'partner'].map((s) => villager(page, s)))).filter((a) => a?.hat).length;
  await expect.poll(hats, { message: 'both wear their birthday hats' }).toBe(2);
  const inTent: number[] = [];
  const trip = async () => {
    await nav(page, `${BASE}/tent${BDAY}`);
    await roomUp(page, 'tent', { frames: 1 });
    inTent.push((await measure(page)).gl);
    await nav(page, `${BASE}/${BDAY}`);
    await loaded3d(page);
    await expect.poll(hats).toBe(2);
  };
  await trip();
  const first = await measure(page);
  for (let i = 0; i < 2; i++) await trip();
  const after = await measure(page);
  expect(inTent, 'WebGL contexts alive in the tent (its own only: the island with its hats and rod gone)').toEqual([1, 1, 1]);
  expect(after.gl, 'WebGL contexts alive after three').toBeLessThanOrEqual(first.gl);
  test.info().annotations.push({ type: 'memory', description: `worn props: ArrayBuffers ${first.ab} → ${after.ab} MB, JS heap ${first.heap} → ${after.heap} MB` });
  expect(after.ab - first.ab, 'ArrayBuffers (MB)').toBeLessThan(1.5);
});

// The rooms' decoded models (components/rooms/roomCaches.ts): the museum's let go of as it's left (a few visits a month,
// ~200 MB kept for nothing), every room's unused ones as the app goes to the background (iOS ends large backgrounded
// apps first); a room come back to loads them again.
test('the rooms\' models: the museum\'s freed as it\'s left, the shop\'s as the app hides; back in, loaded again', async ({ page }) => {
  type Stats = { loaded: number; used: number; idle: number };
  const caches = () => page.evaluate(() => (window as unknown as { __roomCaches: () => Record<string, Stats> }).__roomCaches());
  const loadedIn = (name: string) => page.waitForFunction((n) => ((window as unknown as { __roomCaches?: () => Record<string, Stats> }).__roomCaches?.()[n]?.loaded ?? 0) > 0, name, { timeout: 30_000 });
  const back = async () => (await nav(page, `${BASE}/${Q}`), await loaded3d(page));
  await page.goto(Q);
  await loaded3d(page);
  for (let i = 0; i < 2; i++) {
    await nav(page, `${BASE}/museum${Q}`);
    await roomUp(page, 'museum', { frames: 1 });
    await loadedIn('museum');
    await back();
    expect((await caches()).museum, `the museum left (${i + 1})`).toEqual({ loaded: 0, used: 0, idle: 0 });
  }
  // the shop: its furniture and shell kept on the island (back at once) till the app hides
  await nav(page, `${BASE}/shop${Q}`);
  await roomUp(page, 'shop', { frames: 1 });
  await loadedIn('furniture');
  await back();
  const kept = await caches();
  expect(kept.furniture.idle, 'the shop\'s furniture kept on the island').toBeGreaterThan(0);
  expect(kept.shells.idle).toBe(1);
  await hideAndShow(page);
  const hidden = await caches();
  expect([hidden.furniture, hidden.shells], 'the app hidden').toEqual([{ loaded: 0, used: 0, idle: 0 }, { loaded: 0, used: 0, idle: 0 }]);
  await nav(page, `${BASE}/shop${Q}`);
  await roomUp(page, 'shop', { frames: 1 });
  await loadedIn('furniture');
  await loadedIn('shells');
});

// すがた (docs/design.md "すがた"): せってい → すがた, its 3D stage up, two tops worn and いつもの, back
// and closed, twice, as ウェイ. Its renderer goes with it (before world3d/stage.ts endRenderer: one context and ~700 DOM
// nodes more a visit, held by the page-wide white stand-in texture's dispose listeners).
test('すがた in and out, dressed: no WebGL context, listener or DOM node left behind', { tag: '@chromium' }, async ({ page }) => {
  await watch(page);
  // (as ウェイ: his island's player is NH's human player, so the island and the stage share player3d's textures)
  await page.goto(`?demo&date=${PINNED_DATE}`);
  await loaded3d(page);
  const sheet = page.locator('dialog[open]').first();
  const live: number[] = [];
  const round = async () => {
    await fromMenu(page, 'settings');
    await sheet.locator('[data-push=look]').click();
    await expect(sheet.locator('[data-look-preview][data-look-3d=on]')).toBeVisible({ timeout: 30_000 });
    live.push((await measure(page)).gl);
    await sheet.locator('[data-look-tab=wear]').click();
    const tops = sheet.locator('[data-closet=top] [data-item]:not([data-item=none])');
    for (const k of [1, 2]) await tops.nth(k).click();
    await sheet.locator('[data-look-tab=coord]').click();
    await sheet.locator('[data-look-chip="usual"]').click();
    await sheet.locator('.titlebar .back').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  };
  await round();
  const first = await measure(page);
  await round();
  const after = await measure(page);
  // (the island's and the stage's while it's open: 2 each visit)
  expect(live, 'WebGL contexts alive in すがた').toEqual([2, 2]);
  expect(after.gl, 'WebGL contexts alive after two').toBeLessThanOrEqual(first.gl);
  expect(after.ls, 'window and document listeners').toBeLessThanOrEqual(first.ls);
  // (a few: the island's own life between rounds; a visit's whole page was ~700)
  expect(after.nodes - first.nodes, 'DOM nodes alive, attached or not').toBeLessThan(100);
});

// The museum (docs/design.md "The museum", "First person"): in first person and out, the eye button on and off, a
// bench sat on and left, its lazy wings woken (the fossils', the art's and the sea creatures', each with a find on
// show: their packs fetched and drawn). In the museum only its own context is alive, the island it came from gone
// (before the fixes one more: the island's hooks, its sleep clock and a lazy chunk's CSS link held a whole island, its
// DOM and context; and ui/Lazy.svelte's `{#await}`, MuseumRoom's since it's lazy: Svelte's await block kept the
// navigation's batch, whose old values held the island).
test('the museum in first person and out, the eye button, a bench, its fossils, art and sea creatures: no context or listener left, the island gone inside', { tag: '@chromium' }, async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    if (localStorage.getItem('island-demo.events')) return;
    const at = Date.parse('2026-11-04T09:00:00+09:00');
    const finds = [['fossil', 't-rex-skull'], ['fossil', 'amber'], ['item', 'famous-painting'], ['item', 'gallant-statue'], ['sea', 'octopus'], ['sea', 'sea-star']];
    const events = finds.map(([kind, id], i) => ({ id: `seed-${i}`, type: 'find', data: { kind, id }, queuedAt: at + i, tries: 0, nextAt: 0, ackedAt: at + i, person: 'A' }));
    localStorage.setItem('island-demo.events', JSON.stringify({ day: '2026-11-04', events }));
  });
  /** A function of the museum's hooks (MuseumRoom.svelte hooks()), its value. */
  const mu = <T>(fn: string) => page.evaluate(`(${fn})(window.__museum)`) as Promise<T>;
  await watch(page);
  await page.goto(Q);
  await loaded3d(page);
  const back = async () => (await nav(page, `${BASE}/${Q}`), await loaded3d(page));
  const inside: number[] = [];
  // the eye button: on (at the eyes) or off (the room's camera)
  const eye = async (on: boolean) => {
    await page.locator('[data-fpv]').click();
    await expect.poll(() => mu<boolean>(`m => (f => !!f && f.on === ${on} && f.inside === ${on} && !f.busy)(m.fpv())`), { timeout: 15_000 }).toBe(true);
  };
  const round = async () => {
    await nav(page, `${BASE}/museum${Q}`);
    await roomUp(page, 'museum', { frames: 1 });
    await eye(true);
    await back();
    // in again: in first person from the first frame (kept on this phone), then off
    await nav(page, `${BASE}/museum${Q}`);
    await roomUp(page, 'museum', { frames: 1 });
    await expect.poll(() => mu<boolean>('m => !!m.fpv()?.inside && !m.fpv().busy'), { timeout: 15_000 }).toBe(true);
    await eye(false);
    // a bench: a tap sits my villager on it, a tap on the floor gets it up
    await page.evaluate("window.__museum.spot('room:fish').then(([x, z]) => window.__museum.put(x, z))");
    await expect.poll(() => mu<boolean>('m => m.still()'), { timeout: 10_000 }).toBe(true);
    const [bx, by] = await mu<[number, number]>('m => m.benchPx("dmbench1", 0)');
    await page.mouse.click(bx, by);
    await expect.poll(() => mu<boolean>('m => !!m.seat() && m.still()'), { timeout: 15_000 }).toBe(true);
    const [fx, fy] = await page.evaluate("window.__museum.spot('room:fish').then(([x, z]) => window.__museum.px(x, z))") as [number, number];
    await page.mouse.click(fx, fy);
    await expect.poll(() => mu<boolean>('m => !m.seat() && m.still()'), { timeout: 15_000 }).toBe(true);
    // the lazy wings: each woken where it is, its finds drawn
    for (const [name, id] of [['fossil:t-rex-skull', 't-rex-skull'], ['art:famous-painting', 'famous-painting'], ['tank:reef', 'octopus']] as const) {
      await page.evaluate(`window.__museum.spot('${name}').then(([x, z]) => window.__museum.put(x, z))`);
      await expect.poll(() => mu<boolean>(`m => m.shown().includes("${id}") && !m.stats().loading && m.still()`), { timeout: 20_000 }).toBe(true);
    }
    inside.push((await measure(page)).gl);
    await back();
  };
  await round();
  const first = await measure(page);
  for (let i = 0; i < 2; i++) await round();
  const after = await measure(page);
  expect(inside, 'WebGL contexts alive in the museum (its own only)').toEqual([1, 1, 1]);
  expect(after.gl, 'WebGL contexts alive after three').toBeLessThanOrEqual(first.gl);
  expect(after.ls, 'window and document listeners').toBeLessThanOrEqual(first.ls);
});

// The trip map (docs/travel.md "Maps"), drawn: in and out three times (its trip's 日程 in the trips' sheet on the
// island, the list moved to another day, then the shop between: a page off the island). Its context goes with it (map.remove() loses it; before engine.ts read the workers' abort Error's stack, that Error held
// the last map and its context till the next), and so do its listeners (MapLibre's one page-wide visibilitychange
// listener, added with the first map, stays: none more after it).
test('the trip map in and out: no WebGL context or window listener left behind', { tag: '@chromium' }, async ({ page }) => {
  test.setTimeout(120_000);
  await watch(page);
  await mapsDrawn(page); // (the map made; the island needn't draw)
  await fixtureTiles(page);
  await page.goto(`${BASE}/shop${Q}`);
  await expect(page.locator('[data-shop]')).toBeVisible();
  const made: number[] = [];
  const round = async () => {
    await nav(page, `${BASE}/${Q}`);
    await openTrip(page);
    await mapReady(page);
    made.push((await watched(page)).map);
    await listToDay(page, 2);
    await expect(page.locator('dialog[open] [data-travel-map]')).toHaveAttribute('data-focus', '2');
    await close(page, 'x'); // (✕: Esc on a trip is ‹)
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await nav(page, `${BASE}/shop${Q}`);
    await expect(page.locator('[data-shop]')).toBeVisible();
  };
  await round();
  const first = await measure(page);
  for (let i = 0; i < 2; i++) await round();
  const after = await measure(page);
  // each round's map had its context (the probe sees them), and none outlives its sheet; the rest (at most an
  // island's, held a while by the page, as in the island's own rounds above) doesn't grow
  expect(made.map((n) => n >= 1), "the map's context seen while it is open").toEqual([true, true, true]);
  expect([first.map, after.map], 'map contexts alive after the map closed').toEqual([0, 0]);
  expect(after.gl, 'WebGL contexts alive after three').toBeLessThanOrEqual(first.gl);
  expect(after.ls, 'window and document listeners').toBeLessThanOrEqual(first.ls);
});

// The trip map made, then another page, then the sheet closed (review 2026-11-27 F1): a trip with a map made is never
// kept (Sheet's `keep`). Before, only a close on the map's own page let it go: from another, the hidden map and its WebGL
// context stayed in the closed dialog till the app was hidden. Both browsers: the map's DOM gone; Chromium (a forced
// GC) its context.
test('the trip map made (日程), 持ち物, the sheet closed: no map kept in the closed sheet', async ({ page, browserName }) => {
  await watch(page);
  await mapsDrawn(page);
  await fixtureTiles(page);
  await page.goto(`${BASE}/${Q}`);
  await openTrip(page);
  await mapReady(page);
  await tripsSheet(page).locator('[data-trip-tab="pack"]').click();
  await expect(tripsSheet(page).locator('[data-pane="pack"]')).toBeVisible();
  await close(page, 'x'); // (✕: Esc on the trip's page is ‹)
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('[data-travel-map], .maplibregl-canvas')).toHaveCount(0);
  if (browserName === 'chromium') expect((await measure(page)).map, 'map contexts alive after the close').toBe(0);
});

// The info sheets (りょこう, けっこんしき, トレイル: docs/design.md "Unified kit"), drawn, in and out three times on the
// island: NZ's pages (日程's map on the fixture tiles), Okinawa's map (Motobu's labels drawn in Zen Maru; its campsites on),
// a wedding task opened and メモ, three trails' maps (a blank topo tile). After each round no map's context, no listener,
// no font face and no DOM node more than after the first (before glmap.ts removeMap: each guide's map left its ~19 Zen Maru
// faces in document.fonts, each holding its woff2, 171 → 235 over three).
test('the info sheets in and out (the trips, Okinawa’s map and campsites, the wedding board, three trails): nothing left behind', { tag: '@chromium' }, async ({ page }) => {
  test.setTimeout(180_000);
  await watch(page);
  await mapsDrawn(page); // (the maps made; the island needn't draw: on a 2-core runner, drawn, this ran past its time)
  await fixtureTiles(page);
  await page.route(/^https:\/\/(basemap\.nationalmap\.gov|cyberjapandata\.gsi\.go\.jp)\//, (r) => r.fulfill({ contentType: 'image/png', body: TILE, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(Q);
  await loaded3d(page);
  const sheet = page.locator('dialog[open]');
  const closed = async () => (await page.keyboard.press('Escape'), await expect(sheet).toHaveCount(0));
  const trailUp = () => expect.poll(() => page.evaluate(() => (window as unknown as { __trailMap?: { state(): { mode: string } } }).__trailMap?.state().mode), { timeout: 30_000 }).toBe('ready');
  const round = async () => {
    // NZ: each page, 日程's map drawn; ‹ to the passes; Okinawa's map drawn with its campsites, a camp's card, キャンプ場, ‹
    await openTrip(page, 'nz', 'days');
    await mapReady(page);
    for (const tab of ['prep', 'pack', 'days']) {
      await tripsSheet(page).locator(`[data-trip-tab="${tab}"]`).click();
      await expect(tripsSheet(page).locator(`[data-pane="${tab}"]`)).toBeVisible();
    }
    await sheet.locator('.navbar .back').click();
    await tripsSheet(page).locator('[data-trip="okinawa"]').click();
    await mapReady(page);
    await sheet.locator('[data-map-layers]').click();
    await sheet.locator('[data-map-layer="camp"]').click();
    await tripsSheet(page).locator('[data-trip-tab="prep"]').click();
    await tripsSheet(page).locator('[data-camp]').first().click();
    await expect(page.locator('dialog[open] [data-camp-sheet]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open] [data-camp-sheet]')).toHaveCount(0);
    await tripsSheet(page).locator('[data-trip-tab="days"]').click();
    await sheet.locator('.navbar .back').first().click();
    await expect(tripsSheet(page).locator('[data-trip]').first()).toBeVisible();
    await closed();
    // the wedding board: a task opened, メモ, back to the plan
    await fromMenu(page, 'wedding');
    await sheet.locator('[data-wed-task] .head').first().click();
    await sheet.locator('[data-wed-tab="notes"]').click();
    await expect(sheet.locator('[data-wed-tab="notes"]')).toHaveAttribute('aria-current', 'page');
    await sheet.locator('[data-wed-tab="plan"]').click();
    await closed();
    // three trails, each its map drawn, ‹ between
    await fromMenu(page, 'hiking');
    for (const k of [0, 1, 2]) {
      await sheet.locator('[data-trail]').nth(k).click();
      await trailUp();
      await sheet.locator('[data-trail-view] .nav.back').click();
      await expect(sheet.locator('[data-trail-list]')).toBeVisible();
    }
    await closed();
  };
  await round();
  const first = await measure(page);
  for (let i = 0; i < 2; i++) await round();
  const after = await measure(page);
  expect([first.map, after.map], 'map contexts alive after the sheets closed').toEqual([0, 0]);
  expect(after.gl, 'WebGL contexts alive after three').toBeLessThanOrEqual(first.gl);
  expect(after.ls, 'window and document listeners').toBeLessThanOrEqual(first.ls);
  expect(after.fonts, "the maps' font faces in document.fonts").toBeLessThanOrEqual(first.fonts);
  // (a few: the island's own life between rounds)
  expect(after.nodes - first.nodes, 'DOM nodes alive, attached or not').toBeLessThan(100);
});

/** ArrayBuffer growth's note on the test (MB: the report's numbers, before → after). */
const note = (what: string, a: Probe, b: Probe) =>
  test.info().annotations.push({ type: 'memory', description: `${what}: ArrayBuffers ${a.ab} → ${b.ab} MB, JS heap ${a.heap} → ${b.heap} MB, Blink ${a.emb} → ${b.emb} MB` });

// The editor (docs/island-layout.md "The editor") with its 3D preview: four strokes painted, each a new layout the
// preview builds its ground for (layout/fields.ts: ~4 MB of rasters a layout). Undo keeps each action, never the
// layouts it went between: a layout held by the history held its fields too (before the fix ~9 MB a stroke: 27.6 →
// 116.4 MB of ArrayBuffers after ten, ~1.8 GB at the history's 200). (Four: on CI's two cores a stroke's ground takes ~3 s.)
test.describe('the editor', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('with its 3D preview, four strokes painted: no layout’s fields kept by the history', { tag: '@chromium' }, async ({ page }) => {
    await watch(page);
    await page.goto(`editor/?demo&date=${PINNED_DATE}`);
    type H = { __editor?: { tileScreen(c: number, r: number): [number, number]; layout(): { kind(c: number, r: number): string } }; __preview3d?: { frames(): number } };
    await page.waitForFunction(() => !!(window as unknown as H).__editor && ((window as unknown as H).__preview3d?.frames() ?? 0) > 0, null, { timeout: 60_000 });
    await page.getByRole('button', { name: '塗る' }).click();
    const kind = (c: number, r: number) => page.evaluate(([c, r]) => (window as unknown as H).__editor!.layout().kind(c, r), [c, r] as const);
    /** A stroke over three tiles of row `r` in `brush`, its new layout drawn by the preview. */
    const stroke = async (r: number, brush: string) => {
      await page.locator(`[data-brush="${brush}"]`).click();
      const f0 = await page.evaluate(() => (window as unknown as H).__preview3d!.frames());
      const [a, b] = await page.evaluate(([r]) => [(window as unknown as H).__editor!.tileScreen(5, r), (window as unknown as H).__editor!.tileScreen(7, r)], [r] as const);
      await page.mouse.move(a[0], a[1]);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) await page.mouse.move(a[0] + ((b[0] - a[0]) * i) / 6, a[1]);
      await page.mouse.up();
      await expect.poll(() => kind(6, r)).toBe(brush);
      await page.waitForFunction((f) => (window as unknown as H).__preview3d!.frames() > f, f0, { timeout: 30_000 });
    };
    // (rows of grass by the plaza: sand on two, then grass back on them, each stroke a change)
    const rows = [12, 13];
    expect(await Promise.all(rows.map((r) => kind(6, r)))).toEqual(rows.map(() => 'grass'));
    await stroke(11, 'sand');
    const first = await measure(page);
    for (const brush of ['sand', 'grass']) for (const r of rows) await stroke(r, brush);
    const after = await measure(page);
    note('the editor, four strokes', first, after);
    expect(after.ab - first.ab, 'ArrayBuffers grown over four strokes (MB)').toBeLessThan(2);
    expect(after.gl, 'WebGL contexts alive').toBeLessThanOrEqual(first.gl);
  });
});

// The editor on a phone (≤ 760 px: the plan full-bleed, the top bar's 3D the full-screen preview, off by default): 3D
// on (its first frame drawn) and off four times. Off, its renderer goes (no WebGL context alive), and its listeners
// (the window's keys and blur) with it.
test.describe('the editor on a phone', () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
  test('3D on and off four times: no WebGL context or listener left behind', { tag: ['@chromium', '@render'] }, async ({ page }) => {
    // five full-screen previews drawn in software GL: 21 s on a Mac under SwiftShader, past 30 s on CI's runners (red
    // every e2e-render run 11-28..11-29 on the test timeout, not a leak); 2.5 s with a GPU
    test.setTimeout(120_000);
    await watch(page);
    await page.goto(`editor/?demo&date=${PINNED_DATE}`);
    type H = { __editor?: object; __preview3d?: { frames(): number } };
    await page.waitForFunction(() => !!(window as unknown as H).__editor);
    await expect(page.locator('[data-editor]')).toHaveAttribute('data-layout', 'phone');
    const b3d = page.locator('[data-show3d]');
    const zero = await measure(page);
    expect(zero.gl, 'no WebGL till 3D is asked for').toBe(0);
    const seen: number[] = [];
    const round = async () => {
      await b3d.click();
      await expect(page.locator('[data-preview-full]')).toBeVisible();
      await page.waitForFunction(() => ((window as unknown as H).__preview3d?.frames() ?? 0) > 0, null, { timeout: 60_000 });
      seen.push((await watched(page)).gl);
      await b3d.click();
      await expect(page.locator('[data-preview-full]')).toHaveCount(0);
    };
    // (a closed preview's context may outlive it by a beat, under 500 ms, the first's as its lazy chunks settle; a held
    // one stays: polled, not read once)
    const none = (what: string) => expect.poll(async () => (await measure(page)).gl, { message: `WebGL contexts alive ${what}`, timeout: 10_000 }).toBe(0);
    await round();
    await none('after the first preview');
    const first = await measure(page);
    for (let i = 0; i < 3; i++) await round();
    await none('after four');
    const after = await measure(page);
    note('the phone editor, 3D ×4', first, after);
    expect(seen.every((n) => n >= 1), "the preview's context seen while it shows").toBe(true);
    expect(after.ls, 'window and document listeners').toBeLessThanOrEqual(first.ls);
    expect(after.ab - first.ab, 'ArrayBuffers (MB)').toBeLessThan(2);
    expect(after.nodes - first.nodes, 'DOM nodes alive, attached or not').toBeLessThan(200);
  });
});

// いえを かえる (docs/island-layout.md "Homes"): half the walls and roofs of a house and every door shown in its
// preview, the picker closed and back on the island. The preview's models and colours are the island's homes' cache
// (world3d/home.ts): the picker closed, all but the island's homes' go (before the fix every one stayed for the page's
// life: +2.0-2.4 MB of ArrayBuffers on the island after this sweep, +7.2 MB after every wall, roof and door).
test('いえを かえる’s walls, roofs and doors swept: back on the island, the previews’ models and colours let go of', { tag: '@chromium' }, async ({ page }) => {
  await watch(page);
  await page.goto(Q);
  await loaded3d(page);
  const shown = page.locator('[data-home-picker] [data-home-preview]');
  /** A swatch tapped, its house built in the preview (a token of what's on show: `has`). */
  const pick = async (sel: string, has: (tokens: string[]) => boolean) => {
    await page.locator(sel).click();
    await expect.poll(async () => has(((await shown.getAttribute('data-shown')) ?? '').split(' ')), { timeout: 20_000 }).toBe(true);
  };
  /** In うめ's house, the picker opened (its house on show, then, `all`, every other wall and roof and every door), back
   *  on the island. */
  const sweep = async (all: boolean) => {
    await nav(page, `${BASE}/tent${Q}&home=B`);
    await roomUp(page, 'tent', { frames: 1 });
    await page.locator('[data-home-look]').click();
    await page.locator('[data-home-picker] [data-model="house"]').click();
    if (all) for (const part of ['wall', 'roof'] as const) {
      const ids = await page.locator(`[data-home-picker] [data-${part}]`).evaluateAll((bs, p) => bs.map((b) => (b as HTMLElement).dataset[p]!), part);
      for (const id of ids.filter((_, i) => i % 2 === 0)) await pick(`[data-home-picker] [data-${part}="${id}"]`, (ts) => ts.some((t) => t.endsWith(id)));
    }
    const doors = !all ? [] : await page.locator('[data-home-picker] [data-door]').evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.door!));
    for (const id of doors) await pick(`[data-home-picker] [data-door="${id}"]`, (ts) => ts.some((t) => t.startsWith(`${id}.`)));
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-home-picker]')).toHaveCount(0);
    await nav(page, `${BASE}/${Q}`);
    await loaded3d(page);
  };
  // (the baseline after a visit with no sweep: the room's own packs and models as they stay)
  await sweep(false);
  const base = await measure(page);
  await sweep(true);
  const after = await measure(page);
  note('いえを かえる, half the walls and roofs, every door', base, after);
  expect(after.ab - base.ab, 'ArrayBuffers on the island after the sweep (MB)').toBeLessThan(1);
  expect(after.gl, 'WebGL contexts alive').toBeLessThanOrEqual(base.gl);
});
