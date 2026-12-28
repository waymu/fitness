// りょこう in the specs: the trips' sheet (the menu's りょこう pill, on the demo), a trip's page in it (日程: the trip map at
// its top, the list scrolling under it; 準備; 持ち物), and the trip map (components/travel/whole, docs/travel.md "Maps"):
// the list's day it follows (listToDay), its hook (window.__travelMap) and OpenFreeMap answered from fixtures
// (e2e/fixtures/travel/: a trimmed TileJSON and the tiles round Motobu, z6-12), so no spec ever reaches the network. Any
// other tile is an empty 204; any other request to that origin fails the spec.
//
// To refresh the fixtures (a schema change at OpenFreeMap), from e2e/fixtures/travel/:
//   curl -s https://tiles.openfreemap.org/planet > /tmp/planet.json      # the live TileJSON; its tiles[0] is versioned
//   T=$(node -p "require('/tmp/planet.json').tiles[0]")
//   for f in tiles/*/*/*.pbf; do IFS=/ read -r _ z x y <<< "${f%.pbf}"; curl -s "$(echo $T | sed "s/{z}/$z/;s/{x}/$x/;s/{y}/$y/")" -o $f; done
//   then copy /tmp/planet.json's fields into tilejson.json, keeping its tiles as …/planet/fixture/{z}/{x}/{y}.pbf.
import { PINNED_DATE, expect, type Locator, type Page } from './fixtures.ts';
import { openFreeMap } from './mapTiles.ts';
import TILEJSON from './fixtures/travel/tilejson.json' with { type: 'json' };
import type { MapState } from '../src/lib/components/travel/whole/types.ts';
import { BASE } from './island.ts';
import { fromMenu, hudMenu } from './hud.ts';

export const mapState = (page: Page) => page.evaluate(() => (window as unknown as { __travelMap: { state(): unknown } }).__travelMap.state()) as Promise<MapState>;

type TripTab = 'days' | 'prep' | 'pack';
/** The trips' sheet. */
export const tripsSheet = (page: Page) => page.locator('dialog[open] [data-travel]');
/** From the island already up: the menu's りょこう pill: the list (or the trip on now). */
export async function openTrips(page: Page) {
  // the island's first models in first: drawn (software GL on CI) their load starved the menu's spring, and
  // its unfold timed out. (A boolean, not island.ts is3d's wait: the JSHandle a waitForFunction returns to the island's
  // hooks object kept every island alive, which leaks.spec counts.)
  await page.waitForFunction(() => {
    const w = window as unknown as { __world?: unknown; __world3d?: { loaded(): boolean; fxWarmed(): boolean; stats(): { drawn: boolean } } };
    // (drawn, the flourishes' warm-up over too: island.ts loaded3d)
    return !!w.__world && (!document.querySelector('.if-scene[data-3d]') || (!!w.__world3d?.loaded() && (!w.__world3d.stats().drawn || w.__world3d.fxWarmed())));
  }, null, { timeout: 30_000 });
  await expect(hudMenu(page)).toBeVisible();
  await fromMenu(page, 'travel');
  // the list, or (during a trip) that trip
  await expect(tripsSheet(page).locator('[data-trip], [data-trip-view]').first()).toBeVisible();
}
/** From the passes: `trip`'s, its page `tab` (日程, its map at the top, first). */
export async function pickTrip(page: Page, trip: string, tab: TripTab = 'days') {
  const sheet = tripsSheet(page);
  await sheet.locator(`[data-trip="${trip}"]`).click();
  await expect(sheet.locator(`[data-trip-view="${trip}"]`)).toBeVisible();
  if (tab !== 'days') await sheet.locator(`[data-trip-tab="${tab}"]`).click();
  await expect(sheet.locator(`[data-pane="${tab}"]`)).toBeVisible();
}
/** From the island already up: the menu's りょこう pill, `trip`'s pass, its page `tab`. */
export async function openTrip(page: Page, trip = 'nz', tab: TripTab = 'days') {
  await openTrips(page);
  await pickTrip(page, trip, tab);
}
/** The demo on `date` (Nov 4 by default: before NZ, its days open, its map on day 1), the list; `q` more of the query (`as=B`). */
export async function gotoTrips(page: Page, date = PINNED_DATE, q = '') {
  await page.goto(`${BASE}/?demo&date=${date}${q ? `&${q}` : ''}`);
  await openTrips(page);
}
/** The demo (Nov 4: before NZ), then `trip`'s page `tab`; `q` more of the query. */
export async function gotoTrip(page: Page, trip = 'nz', tab: TripTab = 'days', q = '') {
  await gotoTrips(page, undefined, q);
  await pickTrip(page, trip, tab);
}

/** Where a trip's page is looked for: a page's trips' sheet, or the locator given. */
const within = (root: Page | Locator) => ('goto' in root ? tripsSheet(root) : root);
/** 日程's scrolling box (TripView's, under the map pane: the day headings stick to its top). */
export const listScroller = (root: Page | Locator) => within(root).locator('[data-trip-view] .scroll').first();
/** A line of 日程 by its id (ItinStop's: a place's id, else r<day>-<row>) and its tap target (a button when it has
 *  something to show: every stop on the map has). */
export const lineOf = (root: Page | Locator, id: string) => within(root).locator(`li[data-line="${id}"]`);
export const lineTap = (root: Page | Locator, id: string) => lineOf(root, id).locator(':scope > .ln');
/** 日程 scrolled so day `n`'s section starts at the list's top (`by` px further down): the day the list is on, which the
 *  map follows (its focus, the saved places near it) while no line is selected. */
export async function listToDay(root: Page | Locator, n: number, by = 0) {
  await listScroller(root).evaluate((el, [n, by]) => {
    const s = el.querySelector<HTMLElement>(`section[data-day="${n}"]`)!;
    el.scrollTop += s.getBoundingClientRect().top - el.getBoundingClientRect().top + by;
  }, [n, by] as const);
}
/** The day the list is on: the last day whose section starts within a day heading's height of the list's top (as
 *  Itinerary tracks it: the next day's once its heading reaches the top). */
export const listDay = (root: Page | Locator) => listScroller(root).evaluate((el) => {
  const top = el.getBoundingClientRect().top + (el.querySelector('section[data-day] > .dh')?.getBoundingClientRect().height ?? 44);
  let n = Number(el.querySelector<HTMLElement>('section[data-day]')?.dataset.day ?? 1);
  for (const s of el.querySelectorAll<HTMLElement>('section[data-day]')) {
    if (s.getBoundingClientRect().top <= top) n = Number(s.dataset.day);
    else break;
  }
  return n;
});
/** `el` wholly inside the list's visible part (under the map pane, above the tab bar), once its scroll has landed. */
export const inList = (root: Page | Locator, el: Locator) => expect.poll(async () => {
  const [r, s] = await Promise.all([el.boundingBox(), listScroller(root).boundingBox()]);
  return !!r && !!s && r.y >= s.y - 1 && r.y + r.height <= s.y + s.height + 1;
}, { message: 'wholly in the list\'s view' }).toBe(true);
/** A spot on the trip map's stub (the logic tier's map) with nothing over it (no pin, square, card or control): the
 *  position for an empty map's tap, from the stub's top left. (20 px in from its edges: a tap on a scroller's edge is
 *  on its scroll bar in WebKit, never a click.) */
export const stubGround = (root: Page | Locator) => within(root).locator('[data-travel-map] [data-map-stub]').evaluate((stub) => {
  const r = stub.getBoundingClientRect();
  for (let y = r.height - 20; y > 20; y -= 8)
    for (let x = r.width - 20; x > 20; x -= 8) if (document.elementFromPoint(r.left + x, r.top + y) === stub) return { x, y };
  throw new Error('no empty spot on the map stub');
});

/** OpenFreeMap from the fixtures (e2e/mapTiles.ts, every context's already), counted: the fixture tiles asked for, and
 *  the requests to it that weren't the fixture's (expected: none). */
export async function fixtureTiles(page: Page): Promise<{ tiles: string[]; stray: string[] }> {
  const tiles: string[] = [], stray: string[] = [];
  await page.route('https://tiles.openfreemap.org/**', (route) => {
    const m = /^\/planet\/fixture\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(new URL(route.request().url()).pathname);
    if (m) tiles.push(m.slice(1).join('/'));
    const done = openFreeMap(route);
    if (done) return done;
    stray.push(route.request().url());
    return route.abort();
  });
  return { tiles, stray };
}

/** OpenFreeMap's TileJSON bounded to the fixture's corner of Okinawa (after fixtureTiles: page.route asks the latest
 *  first): a map anywhere else asks for no tile at all, its load never waiting on one (leaks-sheets' 保存した場所). */
export const tilesOnlyOkinawa = (page: Page) =>
  page.route('https://tiles.openfreemap.org/planet', (r) => r.fulfill({ json: { ...TILEJSON, bounds: [127.8, 26.6, 128.0, 26.8] }, headers: { 'access-control-allow-origin': '*' } }));

/** Only the maps draw (`e2e.render: map`, ui-state/testMode.ts mapStub): the map made, the 3D island still in logic
 *  mode. Drawn under CI's software GL the island held the page's main thread: past a 60 s test (csp.spec's trip map),
 *  and in the drawn smoke 17 s to the island's warm-up and 6 s a click, the trip map's settle past its 30 s
 *  (travel-map.spec, e2e-logic-full's e2e-render red on 12-16 and both runs of 12-17): every drawn map test draws only
 *  its map. */
export const mapsDrawn = (page: Page) => page.addInitScript(() => localStorage.setItem('e2e.render', 'map'));

/** The trip map at rest (MapState.settled: no camera move under way, its tiles in). */
export const mapSettled = (page: Page) => expect.poll(async () => (await mapState(page)).settled, { timeout: 10_000 }).toBe(true);

export const mapReady = (page: Page) =>
  expect.poll(() => page.evaluate(() => (window as unknown as { __travelMap?: { state(): { mode: string } } }).__travelMap?.state().mode), { timeout: 30_000 }).toBe('ready');
