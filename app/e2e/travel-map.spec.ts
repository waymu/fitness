// The trip map at the top of 日程 (components/travel/whole: AllDaysMap, docs/travel.md "Maps"; NZ on the demo, Okinawa
// with its candidate layers and campsites), and the list under it. The logic tier (the gate): under drawOff() no map is
// made, the stub's dots are buttons and its state the hook's (window.__travelMap); the page around it is the real one:
// the map follows the list (the day at the list's top focused, the others faded; the 全体 pill the whole trip till the
// list moves on), a line tapped rings its pin, a pin tapped selects its line (scrolled into view, its details open), an
// empty map's tap or the line again lets go, as does the line scrolled out of the list; a trip with no map (Seattle) has
// no map box; the candidate layers; the locate button. Drawn (@render): MapLibre on the fixture tiles (never the
// network): the list's day fitted (its route), 全体 the whole trip, a stop tapped ringed with the zoom kept, a line's stop
// off the zoomed-in map panned into its visible part; the map kept across a page switch (one map, idle while hidden);
// offline, the route alone with a note; no tile yet, 「地図を読み込み中…」. Its context let go of on close: leaks.spec.
import { expect, test, type Page, type Route } from './fixtures.ts';
import { fixtureTiles, gotoTrip, inList, lineOf, lineTap, listDay, listScroller, listToDay, mapReady, mapSettled, mapState, mapsDrawn, pickTrip, stubGround } from './trips.ts';
import { nz } from '../src/lib/travel/trips/nz.ts';
import { okinawa } from '../src/lib/travel/trips/okinawa.ts';
import { lines } from '../src/lib/components/travel/ledger.ts';

test.use({ viewport: { width: 393, height: 852 } });
// the stub unless a test draws (drawn(page) takes it off again)
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('e2e.render', 'none')));

const map = (p: Page) => p.locator('dialog[open] [data-travel-map]');
const tab = (p: Page, id: string) => p.locator(`dialog[open] [data-trip-tab="${id}"]`);
const pin = (p: Page, id: string) => map(p).locator(`[data-pin="${id}"]`);
const all = (p: Page) => map(p).locator('[data-map-all]');
/** The days with a map (a stop with a position or a leg's line), by n. */
const mapDays = (t: typeof nz) => t.days.filter((d) => t.places.some((p) => p.kind === 'stop' && p.day === d.n) || t.legs.some((l) => l.day === d.n)).map((d) => d.n);
const stopsOf = (t: typeof nz, day: number) => t.places.filter((p) => p.kind === 'stop' && p.day === day);
/** A stop's point on the drawn map (the hook's: px from the map's top left). */
const px = (page: Page, id: string) => page.evaluate((s) => (window as unknown as { __travelMap: { px(id: string): [number, number] | null } }).__travelMap.px(s), id);
/** Tap a stop's dot on the drawn map. */
async function tapStop(page: Page, id: string) {
  const at = await px(page, id);
  const box = (await map(page).boundingBox())!;
  await page.mouse.click(box.x + at![0], box.y + at![1]);
}
/** A spot on the drawn map 32 px or more from every stop (and clear of the 全体 pill and the buttons at the top). */
async function emptySpot(page: Page, t: typeof nz) {
  const box = (await map(page).boundingBox())!;
  const pts = (await Promise.all(t.places.filter((p) => p.kind === 'stop').map((p) => px(page, p.id)))).filter((p) => !!p);
  const spot = [[12, box.height / 2], [12, box.height - 36], [box.width / 2, box.height - 36], [box.width - 60, box.height - 36], [box.width / 2, 70], [12, 70]]
    .find(([x, y]) => pts.every(([a, b]) => Math.hypot(a - x, b - y) > 32));
  expect(spot, 'a spot clear of every stop').toBeTruthy();
  return { x: box.x + spot![0], y: box.y + spot![1] };
}
/** The geolocation API answering `err` (the prompt refused: Chromium and WebKit both refuse without a grant). */
const refused = (page: Page) => page.addInitScript(() => {
  Object.defineProperty(navigator, 'geolocation', {
    value: { watchPosition: (_ok: unknown, err: (e: { code: number }) => void) => (setTimeout(() => err({ code: 1 }), 50), 1), clearWatch: () => {} }
  });
});
const selectedLines = (p: Page) => p.locator('dialog[open] [data-itinerary] li[data-line][data-selected]');

test('the stub at the top of 日程: on the day being read; the list scrolled to a day, the map on it (its pins full, the others faded); 全体 the whole trip till the list moves on', async ({ page }) => {
  await gotoTrip(page, 'nz');
  await expect(map(page)).toHaveAttribute('data-mode', 'stub');
  // a landmark of its own, named
  await expect(page.locator('dialog[open]').getByRole('region', { name: '旅の地図' })).toHaveAttribute('data-travel-map', '');
  // (no card till a candidate's dot is tapped)
  await expect(map(page).locator('[data-map-card]')).toHaveCount(0);
  // Nov 4, before the trip: the list on its first day, so the map too
  await expect(map(page)).toHaveAttribute('data-focus', String(mapDays(nz)[0]));
  await expect(all(page)).toHaveText('全体');
  await expect(all(page)).toHaveAttribute('aria-pressed', 'false');
  // day 3 read: its stops full, the others faded
  await listToDay(page, 3);
  await expect(map(page)).toHaveAttribute('data-focus', '3');
  await expect(pin(page, stopsOf(nz, 3)[1].id)).not.toHaveAttribute('data-faded');
  await expect(pin(page, stopsOf(nz, 1)[1].id)).toHaveAttribute('data-faded', '');
  // 全体: every day, none faded; again: back on the list's day
  await all(page).click();
  await expect(all(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(map(page)).toHaveAttribute('data-focus', 'all');
  await expect(map(page).locator('[data-pin][data-faded]')).toHaveCount(0);
  expect((await mapState(page)).all).toBe(true);
  await all(page).click();
  await expect(map(page)).toHaveAttribute('data-focus', '3');
  await expect(all(page)).toHaveAttribute('aria-pressed', 'false');
  // 全体 on, the list moved on to day 4: the map on day 4
  await all(page).click();
  await expect(map(page)).toHaveAttribute('data-focus', 'all');
  await listToDay(page, 4);
  await expect(map(page)).toHaveAttribute('data-focus', '4');
  await expect(all(page)).toHaveAttribute('aria-pressed', 'false');
  // the last day too: the list scrolled to its end, that day at its top (however short it is), the map on it
  const last = mapDays(nz).at(-1)!;
  await listScroller(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect.poll(() => listDay(page)).toBe(last);
  await expect(map(page)).toHaveAttribute('data-focus', String(last));
});

// (a short last day reaches the list's top all the same: Itinerary's floor under it, else the map never followed it)
test('a short last day (Zao’s 3rd: two lines) reaches the list’s top: the map on it', async ({ page }) => {
  await gotoTrip(page, 'zao');
  await expect(map(page)).toHaveAttribute('data-focus', '1');
  await listScroller(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect.poll(() => listDay(page)).toBe(3);
  await expect(map(page)).toHaveAttribute('data-focus', '3');
  // (its section's top at the list's top, the day's heading held there)
  const [s, l] = await Promise.all([page.locator('dialog[open] section[data-day="3"]').boundingBox(), listScroller(page).boundingBox()]);
  expect(Math.abs(s!.y - l!.y)).toBeLessThan(2);
});

// The core of the page (the user's ask 2026-12-28): the row picked in the list shows where on the map, and the map's pin
// picks its row.
test('a line tapped rings its pin (its day focused); a pin tapped selects its line, in the list’s view with its details; an empty map’s tap, the line again, or the line scrolled out lets go', async ({ page }) => {
  await gotoTrip(page, 'nz');
  await listToDay(page, 3);
  await expect(map(page)).toHaveAttribute('data-focus', '3');
  // a line tapped: selected, its details open; its pin ringed (the one ringed)
  await lineTap(page, 's3-2').click();
  await expect(lineOf(page, 's3-2')).toHaveAttribute('data-selected', '');
  await expect(lineTap(page, 's3-2')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('dialog[open] [data-more="s3-2"]')).toBeVisible();
  await expect(map(page)).toHaveAttribute('data-selected', 's3-2');
  await expect(pin(page, 's3-2')).toHaveAttribute('aria-pressed', 'true');
  await expect(map(page).locator('[data-pin][aria-pressed="true"]')).toHaveCount(1);
  expect((await mapState(page)).selected).toBe('s3-2');
  // a pin of another day: its line selected (the other let go) and scrolled into the list's view, its details open; the
  // map on its day
  await pin(page, 's5-4').click();
  await expect(lineOf(page, 's5-4')).toHaveAttribute('data-selected', '');
  await expect(selectedLines(page)).toHaveCount(1);
  await expect(page.locator('dialog[open] [data-more="s5-4"]')).toBeVisible();
  await inList(page, lineOf(page, 's5-4'));
  await expect(map(page)).toHaveAttribute('data-selected', 's5-4');
  await expect(map(page)).toHaveAttribute('data-focus', '5');
  await expect(pin(page, 's5-4')).toHaveAttribute('aria-pressed', 'true');
  // an empty map's tap: let go; the map back on the day the list is on
  await map(page).locator('[data-map-stub]').click({ position: await stubGround(page) });
  await expect(selectedLines(page)).toHaveCount(0);
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-focus', String(await listDay(page)));
  await expect(map(page).locator('[data-pin][aria-pressed="true"]')).toHaveCount(0);
  // a day's start (s3-0, ニューリン in the morning: no line of its own): the line its leg arrives at selected, the pin
  // tapped ringed
  await pin(page, 's3-0').click();
  await expect(lineOf(page, 's3-1')).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-selected', 's3-0');
  await inList(page, lineOf(page, 's3-1'));
  // the line tapped again: let go
  await lineTap(page, 's3-1').click();
  await expect(selectedLines(page)).toHaveCount(0);
  await expect(map(page)).toHaveAttribute('data-selected', '');
  // a line selected, then the list read on (the line scrolled out of its top): let go, the map following the list again
  await lineTap(page, 's3-2').click();
  await expect(map(page)).toHaveAttribute('data-selected', 's3-2');
  await listToDay(page, 5);
  await expect(selectedLines(page)).toHaveCount(0);
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-focus', '5');
});

// A day's start pin (the place it sets off from: last night's camp, on a leg's or a sun row's row) has no line of its
// own: it selects the line that row folds into, the pin tapped kept ringed; and a line with no place of its own rings the
// start pin it stands for.
test('Okinawa: a start pin (s2-0, day 2’s sunrise at the camp) selects the line it folds into and stays; a line with no place of its own (day 3’s テント撤収) rings its start pin', async ({ page }) => {
  await gotoTrip(page, 'okinawa');
  expect(lines(okinawa, okinawa.days[1]).find((l) => l.from.includes('s2-0'))?.id).toBe('s2-1');
  await pin(page, 's2-0').click();
  await expect(lineOf(page, 's2-1')).toHaveAttribute('data-selected', '');
  await expect(map(page)).toHaveAttribute('data-selected', 's2-0');
  await expect(pin(page, 's2-0')).toHaveAttribute('aria-pressed', 'true');
  await expect(map(page)).toHaveAttribute('data-focus', '2');
  await expect(page.locator('dialog[open] [data-more="s2-1"]')).toBeVisible();
  // its scroll landed, still selected (the pin's id is no line's: never let go as if scrolled away)
  await inList(page, lineOf(page, 's2-1'));
  await expect(selectedLines(page)).toHaveCount(1);
  await expect(map(page)).toHaveAttribute('data-selected', 's2-0');
  // a placeless line tapped: selected, its start pin ringed, its day focused
  const tent = lines(okinawa, okinawa.days[2]).find((l) => !l.place && l.from.length)!;
  expect(tent.name.ja).toBe('テント撤収');
  await lineTap(page, tent.id).click();
  await expect(lineOf(page, tent.id)).toHaveAttribute('data-selected', '');
  await expect(selectedLines(page)).toHaveCount(1);
  await expect(map(page)).toHaveAttribute('data-selected', tent.from[0]);
  await expect(pin(page, tent.from[0])).toHaveAttribute('aria-pressed', 'true');
  await expect(map(page)).toHaveAttribute('data-focus', '3');
});

test('a trip without a map (Seattle, an English guide): 日程 is the list alone, full height: no map box, no map', async ({ page }) => {
  await gotoTrip(page, 'seattle');
  await expect(tab(page, 'days')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('dialog[open] [data-trip-tab]')).toHaveText(['日程', '持ち物']);
  await expect(page.locator('dialog[open] :is([data-trip-map], [data-travel-map])')).toHaveCount(0);
  const [bar, list] = await Promise.all([page.locator('dialog[open] [data-trip-view] .navbar').boundingBox(), listScroller(page).boundingBox()]);
  expect(list!.y - (bar!.y + bar!.height)).toBeLessThan(4);
  await expect(page.locator('dialog[open] [data-itinerary="seattle"]')).toBeVisible();
});

test('Okinawa: the one layer button, its three layers off at first; the campsites on, a camp’s card (✕ back); a nature dot its name', async ({ page }) => {
  await gotoTrip(page, 'okinawa');
  await expect(map(page)).toHaveAttribute('data-mode', 'stub');
  const btn = map(page).locator('[data-map-layers]');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  expect((await mapState(page)).layers).toEqual([]);
  const box = (await btn.boundingBox())!;
  expect([box.width, box.height]).toEqual([44, 44]);
  await btn.click();
  await expect(map(page).locator('[data-map-layer]')).toHaveText(['キャンプ場', '自然', '食べる']);
  await map(page).locator('[data-map-layer="camp"]').click();
  await expect(map(page).locator('[data-map-layer="camp"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await mapState(page)).candidates.length).toBe(okinawa.places.filter((p) => p.kind === 'camp').length);
  await map(page).locator('[data-pin="katsuren-beach"]').click();
  const camp = page.locator('dialog[open] [data-camp-sheet="katsuren-beach"]');
  await expect(camp).toBeVisible();
  // (one word for "open in Google Maps" on every map's card: DECISIONS 7)
  await expect(camp.locator('[data-link]')).toHaveAttribute('target', '_blank');
  await expect(camp.locator('[data-link]')).toHaveText('Googleマップ');
  await camp.locator('xpath=ancestor::dialog[1]').locator('.bar .nav.close').click();
  await expect(camp).toHaveCount(0);
  await expect(map(page)).toHaveAttribute('data-selected', 'katsuren-beach');
  await map(page).locator('[data-map-layer="camp"]').click();
  await map(page).locator('[data-map-layer="nature"]').click();
  await expect.poll(async () => (await mapState(page)).layers).toEqual(['nature']);
  await map(page).locator('[data-pin="n-kouri-island"]').click();
  await expect(map(page)).toHaveAttribute('data-selected', 'n-kouri-island');
  await expect(map(page).locator('[data-map-card="n-kouri-island"]')).toContainText(okinawa.places.find((p) => p.id === 'n-kouri-island')!.name.ja!);
  await expect(page.locator('dialog[open] [data-camp-sheet]')).toHaveCount(0);
});

test('the locate button: asks only when tapped, the dot on with a fix', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -36.9, longitude: 174.69, accuracy: 25 });
  // each ask of the location noted, and whether the button had been tapped by then (a deterministic "never by itself")
  await page.addInitScript(() => {
    const w = window as unknown as { __asks: boolean[]; __tapped?: boolean }, g = navigator.geolocation;
    w.__asks = [];
    for (const k of ['watchPosition', 'getCurrentPosition'] as const) {
      const f = g[k].bind(g) as (...a: unknown[]) => number;
      (g as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => (w.__asks.push(!!w.__tapped), f(...a));
    }
  });
  await gotoTrip(page, 'nz');
  const locate = map(page).locator('.locate');
  await expect(locate).toHaveAttribute('data-locate', 'off');
  expect((await mapState(page)).loc).toBe('off');
  await page.evaluate(() => ((window as unknown as { __tapped: boolean }).__tapped = true));
  await locate.click();
  await expect(locate).toHaveAttribute('data-locate', 'on');
  await expect(locate).toHaveAttribute('aria-pressed', 'true');
  await expect(map(page).locator('[data-map-note]')).toHaveCount(0);
  const box = (await locate.boundingBox())!;
  expect([box.width, box.height]).toEqual([44, 44]);
  const asks = await page.evaluate(() => (window as unknown as { __asks: boolean[] }).__asks);
  expect(asks.length).toBeGreaterThan(0);
  expect(asks.filter((t) => !t)).toEqual([]);
});

test('the locate button far from the trip (Tokyo): on, and a note instead of a flight there', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 35.68, longitude: 139.77, accuracy: 25 });
  await gotoTrip(page, 'nz');
  await map(page).locator('.locate').click();
  await expect(map(page).locator('.locate')).toHaveAttribute('data-locate', 'on');
  await expect(map(page).locator('[data-map-note="far"]')).toHaveText('旅先から離れています');
});

test('the locate button refused: denied, a note says where to turn it on (two lines), the slash', async ({ page, context }) => {
  await context.clearPermissions();
  await refused(page);
  await gotoTrip(page, 'nz');
  const locate = map(page).locator('.locate');
  await locate.click();
  await expect(locate).toHaveAttribute('data-locate', 'denied');
  await expect(locate).toHaveAttribute('aria-label', '位置情報がオフです');
  const note = map(page).locator('[data-map-note="denied"]');
  await expect(note).toHaveText('位置情報がオフです\n設定の Safari › 位置情報');
  expect(await note.evaluate((el) => {
    const s = getComputedStyle(el);
    return Math.round((el.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom)) / parseFloat(s.lineHeight));
  })).toBe(2);
  await expect(locate.locator('.slash')).toHaveCount(1);
});

test('drawn: the list’s day fitted (its route), 全体 the whole trip; a stop tapped is ringed with the zoom kept, its line selected; an empty spot lets go', { tag: '@render' }, async ({ page }) => {
  await mapsDrawn(page);
  const net = await fixtureTiles(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await gotoTrip(page, 'okinawa');
  await mapReady(page);
  await mapSettled(page);
  await expect(map(page).locator('.maplibregl-canvas')).toHaveCount(1);
  await expect(map(page).locator('.maplibregl-ctrl-attrib')).toContainText('© OpenStreetMap');
  expect((await mapState(page)).stops).toBe(okinawa.places.filter((p) => p.kind === 'stop').length);
  expect((await mapState(page)).legs).toBeGreaterThan(0);
  // 全体: zoomed out past any one day's
  await all(page).click();
  await expect.poll(async () => (await mapState(page)).focus).toBeNull();
  await mapSettled(page);
  const z0 = (await mapState(page)).zoom!;
  // the list on the last day (the south's capes): the map fitted to its route
  const day = mapDays(okinawa).at(-1)!;
  await listToDay(page, day);
  await expect.poll(async () => (await mapState(page)).zoom!, { timeout: 10_000 }).toBeGreaterThan(z0 + 0.3);
  await mapSettled(page);
  expect((await mapState(page)).focus).toBe(day);
  const st = stopsOf(okinawa, day);
  const [lng, lat] = (await mapState(page)).center!;
  expect(lng).toBeGreaterThan(Math.min(...st.map((p) => p.lon)) - 0.05);
  expect(lng).toBeLessThan(Math.max(...st.map((p) => p.lon)) + 0.05);
  expect(lat).toBeGreaterThan(Math.min(...st.map((p) => p.lat)) - 0.05);
  expect(lat).toBeLessThan(Math.max(...st.map((p) => p.lat)) + 0.05);
  // a stop tapped: ringed, its line selected; the zoom exactly kept
  const before = await mapState(page);
  const s = st[Math.floor(st.length / 2)];
  await tapStop(page, s.id);
  await expect(map(page)).toHaveAttribute('data-selected', s.id);
  await expect(lineOf(page, s.id)).toHaveAttribute('data-selected', '');
  await mapSettled(page);
  const after = await mapState(page);
  expect(after.zoom).toBe(before.zoom);
  expect(after.focus).toBe(day);
  // an empty spot tapped: let go, in the list too
  const spot = await emptySpot(page, okinawa);
  await page.mouse.click(spot.x, spot.y);
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await expect(selectedLines(page)).toHaveCount(0);
  expect(net.stray).toEqual([]);
  expect(errors).toEqual([]);
});

// The selected stop is always where it can be seen (the contract: ringed and panned into the map's visible part, the zoom
// kept), and a pin's line where it can be read.
test('drawn: a line whose stop is off the zoomed-in map: ringed and panned into the map’s visible part, the zoom kept; a pin tapped: its line in the list’s view', { tag: '@render' }, async ({ page }) => {
  await mapsDrawn(page);
  await fixtureTiles(page);
  await gotoTrip(page, 'okinawa');
  await mapReady(page);
  await mapSettled(page);
  const box = (await map(page).boundingBox())!;
  /** Inside the part of the map a ringed stop is kept in (whole/engine.ts: 40 px under the top's buttons, 12 left, 40
   *  right, 32 above the bottom). */
  const seen = (p: [number, number] | null) => !!p && p[0] >= 12 && p[0] <= box.width - 40 && p[1] >= 40 && p[1] <= box.height - 32;
  // day 1 (the list's top): zoomed in on its first stop till the stop farthest from it is off the map
  const st = stopsOf(okinawa, 1), a = st[0];
  const far = st.reduce((f, p) => (Math.hypot(p.lat - a.lat, p.lon - a.lon) > Math.hypot(f.lat - a.lat, f.lon - a.lon) ? p : f));
  for (let k = 0; k < 5 && seen(await px(page, far.id)); k++) {
    const at = (await px(page, a.id))!;
    await page.mouse.dblclick(box.x + at[0], box.y + at[1]);
    await mapSettled(page);
  }
  expect(seen(await px(page, far.id)), `${far.id} off the zoomed-in map`).toBe(false);
  const z = (await mapState(page)).zoom;
  // its line tapped: ringed, brought into view; the zoom kept, the day kept
  await lineTap(page, far.id).click();
  await expect(map(page)).toHaveAttribute('data-selected', far.id);
  await expect.poll(async () => (await mapState(page)).settled && seen(await px(page, far.id)), { timeout: 10_000 }).toBe(true);
  expect((await mapState(page)).zoom).toBe(z);
  expect((await mapState(page)).focus).toBe(1);
  // let go (the line again), the list back at its top (the line under its fold), then the pin tapped: the line selected,
  // scrolled into the list's view, its details open
  await lineTap(page, far.id).click();
  await expect(map(page)).toHaveAttribute('data-selected', '');
  await listScroller(page).evaluate((el) => (el.scrollTop = 0));
  await mapSettled(page);
  await tapStop(page, far.id);
  await expect(lineOf(page, far.id)).toHaveAttribute('data-selected', '');
  await inList(page, lineOf(page, far.id));
  await expect(page.locator(`dialog[open] [data-more="${far.id}"]`)).toBeVisible();
});

test('drawn: the map kept across a page switch (one map, its canvas the same), idle while hidden', { tag: '@render' }, async ({ page }) => {
  await mapsDrawn(page);
  await fixtureTiles(page);
  await gotoTrip(page, 'okinawa');
  await mapReady(page);
  await mapSettled(page);
  await map(page).locator('.maplibregl-canvas').evaluate((c) => ((c as unknown as { __mark: number }).__mark = 1));
  for (const t of ['prep', 'pack']) {
    await tab(page, t).click();
    await expect(map(page)).toBeHidden();
    expect((await mapState(page)).active).toBe(false);
  }
  await tab(page, 'days').click();
  await expect(map(page)).toBeVisible();
  expect(await map(page).locator('.maplibregl-canvas').evaluate((c) => (c as unknown as { __mark?: number }).__mark)).toBe(1);
  const s = await mapState(page);
  expect(s.made).toBe(1);
  expect(s.active).toBe(true);
  await expect(map(page)).toHaveAttribute('data-focus', '1');
});

test('drawn, offline: the map chunk never asked for, a note; back online, drawn with no tiles: the route and a note, never "ready"', { tag: '@render' }, async ({ page, context }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort('internetdisconnected'));
  // NZ's page seen once with the stub (its guide in, no MapLibre chunk asked for), back to the list, then drawn
  await gotoTrip(page, 'nz');
  await expect(map(page)).toHaveAttribute('data-mode', 'stub');
  await page.locator('dialog[open] .navbar:not([inert] .navbar) .back').click();

  await page.evaluate(() => localStorage.setItem('e2e.render', 'map'));
  // offline before a map ever drew (no service worker here: the chunk in no cache): a note (no retry: it would fail
  // too), no locate button
  await context.setOffline(true);
  await pickTrip(page, 'nz');
  await expect(map(page)).toHaveAttribute('data-mode', 'failed');
  await expect(map(page).locator('[data-map-note="offline"]')).toHaveText('地図はオフラインです（ルートのみ表示）');
  await expect(map(page).locator('[data-map-failed]')).toHaveCount(0);
  await expect(map(page).locator('.locate')).toHaveCount(0);
  // online again: drawn by itself, but its tiles don't come: the route alone, said so
  await context.setOffline(false);
  await expect(map(page)).toHaveAttribute('data-mode', 'offline', { timeout: 20_000 });
  await expect(map(page).locator('[data-map-note="offline"]')).toHaveText('地図はオフラインです（ルートのみ表示）');
  expect((await mapState(page)).stops).toBeGreaterThan(0);
});

// The maps' one status rule (MapStatus, DECISIONS 5): no tile 2 s in, 「地図を読み込み中…」 under the map's own top
// controls (the layers and locate buttons), gone with the first tile, the map then 'ready'.
test('drawn: no tile yet, 「地図を読み込み中…」 under the top right buttons (Okinawa’s); gone with the first tile', { tag: '@render' }, async ({ page }) => {
  await mapsDrawn(page);
  await fixtureTiles(page);
  const TILES = /^https:\/\/tiles\.openfreemap\.org\/planet\/fixture\//;
  const held: Route[] = [];
  await page.route(TILES, (r) => void held.push(r));
  await gotoTrip(page, 'okinawa');
  const note = map(page).locator('[data-map-note]');
  await expect(note).toHaveAttribute('data-map-note', 'loading', { timeout: 15_000 });
  await expect(note).toHaveText('地図を読み込み中…');
  const [n, locate] = await Promise.all([note.boundingBox(), map(page).locator('.locate').boundingBox()]);
  expect(n!.y).toBeGreaterThanOrEqual(locate!.y + locate!.height);
  await page.unroute(TILES);
  await Promise.all(held.splice(0).map((r) => r.fallback()));
  await mapReady(page);
  await expect(note).toHaveCount(0);
});
