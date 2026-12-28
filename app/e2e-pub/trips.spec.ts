// The friends' viewer, a `trips` share (docs/sharing.md "The viewer", src/pub/trips): a stranger's phone (no key,
// nothing stored) opens `/#<token>`: the relay's `/share` read once (the token alone in a text/plain
// body, never a key); the trips list as the app groups it, a trip's guide from the bundle with every private value
// 🔒, its 持ち物 and notes from the snapshot, ‹ back; 日程's map at its top without オフライン用に保存 or the locate button (a line
// ↔ its pin as in the app); the gone states (expired with its
// date, turned off and unknown alike), busy (503 and 429) and offline with もう一度; English by the switch (日本 | EN in
// the list's title bar, none in a trip's), kept this session. The relay is mocked (hermetic: any other host fails the test); the maps' tiles by e2e/mapTiles.ts.
import { expect, test as base, type Page } from '@playwright/test';
import { serveMapTiles } from '../e2e/mapTiles.ts';

const RELAY = 'https://island-fund-relay.island-fund-relay.workers.dev';
const TOKEN = 'Abc_def-GHIjklMNOpqrST';
const EXP = '2027-11-20T03:00:00.000Z';
type Answer = Record<string, unknown> | { status: number; body: unknown } | 'abort';
/** A `trips` share's answer: NZ's note's free value and an Okinawa item whose note the relay redacted. */
const TRIPS: Answer = {
  ok: true, kind: 'trips', ref: 'all', exp: EXP,
  data: { trips: { nz: { pack: [], notes: ['集合 8:00 オークランド空港', 'Hotel 予約番号:🔒'] }, okinawa: { pack: [{ id: '_e2eitem1', kind: 'item', cat: 'ok-0', ord: 9, name: { ja: 'お土産リスト' }, note: { ja: '確認番号 🔒' } }], notes: [] } } }
};
type Seen = { body: Record<string, unknown>; type: string }[];

/** The relay's `/share`, answered by `answer` (changeable mid-test: `set`); the reads seen. Off-preview requests fail. */
const test = base.extend<{ relay: { seen: Seen; set: (a: Answer) => void } }>({
  relay: async ({ context }, use) => {
    const off: string[] = [];
    await serveMapTiles(context);
    await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|tiles\.openfreemap\.org\/|island-fund-relay\.island-fund-relay\.workers\.dev\/share)/, (r) => (off.push(r.request().url()), r.abort()));
    const seen: Seen = [];
    let answer: Answer = TRIPS;
    await context.route(`${RELAY}/share`, async (r) => {
      seen.push({ body: JSON.parse(r.request().postData() ?? '{}') as Record<string, unknown>, type: r.request().headers()['content-type'] ?? '' });
      const a = answer;
      if (a === 'abort') return r.abort('internetdisconnected');
      const status = 'status' in a && typeof a.status === 'number' ? a.status : 200;
      await r.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, json: 'status' in a && typeof a.status === 'number' ? a.body : a });
    });
    await use({ seen, set: (a) => (answer = a) });
    expect(off, 'requests off the preview').toEqual([]);
  }
});
test.use({ viewport: { width: 393, height: 659 } });

/** How far the title bar's title is off the screen's centre (px): the list's language switch takes ✕'s place. */
const offCentre = (page: Page) => page.locator('.navbar .ttl').first().evaluate((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - innerWidth / 2); });
const open = (page: Page, q = '') => page.goto(`./${q}#${TOKEN}`);

test('a stranger opens the link: the list, a trip with 🔒 for every private value, its notes and 持ち物, ‹ back; no key, nothing kept', async ({ page, relay }) => {
  const keyed: string[] = [], fonts: string[] = [];
  page.on('request', (r) => /[0-9a-f]{32}/i.test(`${r.url()} ${r.postData() ?? ''}`) && keyed.push(r.url()));
  page.on('request', (r) => r.url().endsWith('.woff2') && fonts.push(r.url().split('/').pop()!));
  await page.clock.install({ time: Date.parse('2026-11-04T03:00:00.000Z') });
  await open(page);
  const list = page.locator('[data-share-trips]');
  await expect(list.locator('[data-trip="okinawa"]')).toBeVisible();
  await expect(list.locator('[data-memories]')).toBeVisible();
  // the fonts (src/lib/styles/fonts-viewer.css): bold kana in Zen Maru Gothic, never its 700 kanji (~540 KB for a title's
  // kanji: the system's bold font draws them)
  await page.evaluate(() => document.fonts.ready);
  expect(fonts.some((f) => f.startsWith('zen-maru-gothic-700-kana'))).toBe(true);
  expect(fonts.filter((f) => /^zen-maru-gothic-700-(joyo|extra)/.test(f))).toEqual([]);
  await expect(page).toHaveTitle(/旅行 · 旅のしおり/);
  // one read: the token alone, as text/plain
  expect(relay.seen.map((s) => s.body)).toEqual([{ t: TOKEN }]);
  expect(relay.seen[0].type).toMatch(/^text\/plain/);
  expect(await offCentre(page)).toBeLessThan(1.5);
  // the switch: in the title bar, never a row of its own (the list starts right under the bar)
  await expect(page.locator('.navbar [data-share-lang]')).toHaveCount(2);
  const bar = await page.locator('.navbar').first().boundingBox();
  const sw = await page.locator('[data-share-lang="en"]').boundingBox();
  expect(sw!.y + sw!.height).toBeLessThanOrEqual(bar!.y + bar!.height);

  await list.locator('[data-trip="nz"]').tap();
  const nz = page.locator('[data-share-trip="nz"]');
  await expect(nz).toBeVisible();
  expect(await offCentre(page)).toBeLessThan(1.5);
  await expect(nz.locator('[data-trip-tab]')).toHaveText(['日程', '準備', '持ち物']);
  // the language on the list's bar only, not the trip's (the title still centred, above)
  await expect(nz.locator('[data-share-lang]')).toHaveCount(0);
  await expect(page.locator('[data-itinerary="nz"] section[data-day]')).toHaveCount(6);
  await expect(page.locator('[data-share-private]')).toHaveText('🔒 は非公開の情報です');
  await expect(page.locator('[data-share-foot]')).toContainText('Island Fund の旅のしおり · 2027/11/20まで有効');
  // 準備: the note's free values (one redacted), the guide's private values locked
  await nz.locator('[data-trip-tab="prep"]').tap();
  await expect(nz.locator('[data-share-notes]')).toContainText('集合 8:00 オークランド空港');
  await expect(nz.locator('[data-share-notes] [data-locked="redacted"]')).toHaveCount(1);
  await expect(page.locator('[data-prep] [data-locked]').first()).toHaveAttribute('aria-label', '非公開');
  await nz.getByRole('button', { name: '戻る' }).tap();
  await list.locator('[data-trip="okinawa"]').tap();
  await page.locator('[data-trip-tab="pack"]').tap();
  await expect(page.locator('[data-pack-item="_e2eitem1"]')).toContainText('お土産リスト');
  await expect(page.locator('[data-pack-item="_e2eitem1"] [data-locked="redacted"]')).toBeVisible();
  await expect(page.locator('[data-pack-item="ok-0-0"]')).toContainText('身分証明書');

  // no service worker, no key in any request, nothing kept
  await page.clock.runFor(5000);
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))).toBe(0);
  expect(keyed).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test('日程’s map at the top, without オフライン用に保存 or the locate button (for reference); a line tapped rings its pin, a pin tapped selects its line; Seattle no map box; 準備 holds the campsites', async ({ page, relay }) => {
  void relay;
  // (the trip map's stub: its pins as buttons)
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await open(page);
  await page.locator('[data-trip="nz"]').tap();
  const trip = page.locator('[data-share-trip="nz"]');
  const map = trip.locator('[data-trip-map] [data-travel-map]');
  await expect(map).toBeVisible();
  await expect(page.locator('[data-offline-save], [data-offline-maps], [data-travel-settings-open]')).toHaveCount(0);
  await expect(map.locator('[data-locate]')).toHaveCount(0);
  await expect(trip.locator('[data-on-map], [data-map-go], [data-map-day]')).toHaveCount(0);
  // a line tapped: its details, its pin ringed, its day focused
  await trip.locator('li[data-line="s3-2"] > .ln').tap();
  await expect(trip.locator('li[data-line="s3-2"]')).toHaveAttribute('data-selected', '');
  await expect(map).toHaveAttribute('data-focus', '3');
  await expect(map).toHaveAttribute('data-selected', 's3-2');
  await expect(map.locator('[data-pin="s3-2"]')).toHaveAttribute('aria-pressed', 'true');
  // a pin tapped: its line selected, its details in view
  await map.locator('[data-pin="s5-4"]').tap();
  await expect(trip.locator('li[data-line="s5-4"]')).toHaveAttribute('data-selected', '');
  await expect(map).toHaveAttribute('data-selected', 's5-4');
  await expect(page.locator('[data-more="s5-4"]')).toBeInViewport();
  await page.getByRole('button', { name: '戻る' }).tap();
  // a hike day (Seattle's Lake 22): no map box at all; its facts, never the app's トレイル button nor a link off to the
  // gone trail-map site
  await page.locator('[data-trip="seattle"]').tap();
  await expect(page.locator('[data-share-trip="seattle"]')).toBeVisible();
  await expect(page.locator('[data-trip-map], [data-travel-map]')).toHaveCount(0);
  const day2 = page.locator('section[data-day="2"]');
  await day2.locator('[data-day-head="2"]').tap();
  await expect(day2.locator('[data-day-tip="2"]')).toContainText('Granite Falls, WA');
  await expect(day2.locator('[data-trail-open], a[href*="github.io"]')).toHaveCount(0);
  await page.getByRole('button', { name: '戻る' }).tap();
  await page.locator('[data-trip="okinawa"]').tap();
  await page.locator('[data-trip-tab="prep"]').tap();
  await expect(page.locator('[data-pane="prep"] [data-camp]').first()).toBeVisible();
});

test('the trip map (日程’s top) draws MapLibre on the local tiles', async ({ page, relay }) => {
  void relay;
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'map'));
  await open(page, '?demo');
  await page.locator('[data-trip="okinawa"]').tap();
  await expect(page.locator('[data-pane="days"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __travelMap?: { state(): { mode: string } } }).__travelMap?.state().mode), { timeout: 30_000 }).toBe('ready');
});

test('gone: turned off and an unknown token alike; expired with its date; no token', async ({ page, relay }) => {
  relay.set({ ok: false, error: 'gone', why: 'off' });
  await open(page);
  await expect(page.locator('[data-pub-gone="off"]')).toContainText('このリンクは使えません');
  relay.set({ ok: false, error: 'gone', why: 'expired', exp: '2026-11-01T03:00:00.000Z' });
  await page.reload();
  await expect(page.locator('[data-pub-gone="expired"]')).toContainText('このリンクは有効期限が切れました');
  await expect(page.locator('[data-pub-gone="expired"]')).toContainText('2026/11/1まで有効でした');
  const reads = relay.seen.length;
  await page.goto('./');
  await expect(page.locator('[data-pub-gone="off"]')).toBeVisible();
  expect(relay.seen).toHaveLength(reads);
});

test('busy (the friends\' day spent: 503; a network\'s limit: 429) and offline: もう一度 reads again', async ({ page, relay }) => {
  relay.set({ status: 503, body: { ok: false, error: 'busy' } });
  await open(page);
  await expect(page.locator('[data-pub-gone="busy"]')).toContainText('混み合っています');
  relay.set({ status: 429, body: { ok: false, error: 'busy' } });
  await page.locator('[data-pub-retry] button').tap();
  await expect.poll(() => relay.seen.length).toBe(2);
  await expect(page.locator('[data-pub-gone="busy"]')).toContainText('混み合っています');
  relay.set('abort');
  await page.locator('[data-pub-retry] button').tap();
  await expect(page.locator('[data-pub-gone="offline"]')).toContainText('オフラインです');
  relay.set(TRIPS);
  await page.locator('[data-pub-retry] button').tap();
  await expect(page.locator('[data-share-trips]')).toBeVisible();
  expect(relay.seen).toHaveLength(4);
});

test('a new link pasted while the last one\'s read is on its way: the new link\'s answer stays, the late one never drawn over it', async ({ page, relay }) => {
  void relay;
  const LATE = 'Abc_def-GHIjklMNOpqrSY', GONE = 'Abc_def-GHIjklMNOpqrSX';
  let release = () => {};
  const held = new Promise<void>((ok) => (release = ok));
  // (LATE's trips held till released; GONE a link turned off; the rest the fixture's trips)
  await page.route(`${RELAY}/share`, async (r) => {
    const t = (JSON.parse(r.request().postData() ?? '{}') as { t?: string }).t;
    if (t === LATE) await held;
    if (t === GONE) return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { ok: false, error: 'gone', why: 'off' } });
    await r.fallback();
  });
  // (a trips link first: its pages' chunk in, so the late read draws the moment its answer lands)
  await open(page);
  const list = page.locator('[data-share-trips]');
  await expect(list).toBeVisible();
  const late = page.waitForResponse((r) => r.url() === `${RELAY}/share` && (r.request().postData() ?? '').includes(LATE));
  await page.evaluate((t) => (location.hash = `#${t}`), LATE);
  await expect(page.locator('[data-pub="loading"]')).toBeVisible();
  await page.evaluate((t) => (location.hash = `#${t}`), GONE);
  await expect(page.locator('[data-pub-gone="off"]')).toBeVisible();
  release();
  await (await late).finished();
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  await expect(page.locator('[data-pub-gone="off"]')).toBeVisible();
  await expect(list).toHaveCount(0);
});

test('a guide chunk that stalls gives up after 10 s: もう一度 shows the trip once it comes', async ({ page, relay }) => {
  void relay;
  // (the NZ guide's chunk, found by its text (hashed names), held till released: a stalled request on a flaky network)
  const held: (() => Promise<void>)[] = [];
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (body.includes('Taup')) held.push(() => route.fulfill({ response: res, body }));
    else await route.fulfill({ response: res, body });
  });
  await page.clock.install({ time: Date.parse('2026-11-04T03:00:00.000Z') });
  await open(page);
  await page.locator('[data-trip="nz"]').tap();
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await page.clock.fastForward(10_500);
  await expect(page.locator('[data-share-retry]')).toBeVisible();
  for (const go of held.splice(0)) await go();
  await page.locator('[data-share-retry] button').tap();
  await expect(page.locator('[data-share-trip="nz"]')).toBeVisible();
});

test('English: the switch (kept this session)', async ({ page, relay }) => {
  void relay;
  await open(page);
  await page.locator('[data-share-lang="en"]').tap();
  await expect(page.locator('[data-share-trips] .navbar .ttl')).toHaveText('Trips');
  await page.locator('[data-trip="nz"]').tap();
  await expect(page.locator('[data-share-foot]')).toContainText('An Island Fund travel guide · valid until Nov 20, 2027');
  await expect(page.locator('[data-trip-tab="days"]')).toContainText('Plan');
  await page.reload();
  await expect(page.locator('[data-share-trips]')).toBeVisible();
  await page.locator('[data-trip="nz"]').tap();
  await expect(page.locator('[data-share-foot]')).toContainText('valid until Nov 20, 2027');
});

test.describe('an English browser', () => {
  test.use({ locale: 'en-US' });
  test('starts in English', async ({ page, relay }) => {
    relay.set({ ok: false, error: 'gone', why: 'off' });
    await open(page);
    await expect(page.locator('[data-pub-gone="off"]')).toContainText("This link can't be used");
  });
});

test('a trip is a history entry: the system\'s back is ‹ (the list, still on the viewer), forward reopens it, a reload starts on the list, a new link starts over (journey 8)', async ({ page, relay }) => {
  void relay;
  await open(page);
  const list = page.locator('[data-share-trips]');
  await expect(list.locator('[data-trip="nz"]')).toBeVisible();
  const url = page.url();
  await list.locator('[data-trip="nz"]').tap();
  await expect(page.locator('[data-share-trip="nz"]')).toBeVisible();
  // no language on the trip's own bar (the list's only)
  await expect(page.locator('[data-share-trip="nz"] [data-share-lang]')).toHaveCount(0);
  expect(page.url()).toBe(url); // (the #token never rewritten)
  await page.goBack();
  await expect(list).toBeVisible();
  expect(page.url()).toBe(url);
  await expect(page.locator('[data-trip="nz"]')).toBeFocused();
  await page.goForward();
  await expect(page.locator('[data-share-trip="nz"]')).toBeVisible();
  // ‹ goes back over the trip's entry: the system's back then leaves the viewer's list for what was before it
  await page.locator('[data-share-trip="nz"] [data-nav-back]').tap();
  await expect(list).toBeVisible();
  await expect.poll(() => page.evaluate(() => (history.state as { lvl?: string } | null)?.lvl ?? null)).toBeNull();
  // a reload on a trip's entry: the list
  await list.locator('[data-trip="okinawa"]').tap();
  await expect(page.locator('[data-share-trip="okinawa"]')).toBeVisible();
  await page.reload();
  await expect(list).toBeVisible();
  // another link pasted over this one: from the start
  await list.locator('[data-trip="nz"]').tap();
  await page.evaluate(() => (location.hash = '#Abc_def-GHIjklMNOpqrSX'));
  await expect(list).toBeVisible();
});
