// The ずかん (docs/design.md "Zukan"): the HUD menu's ずかん sheet, every fish, bug, fossil and shell; the found ones with their icon, name
// and first find (shared between us), silhouettes and ？？？ for the rest.
import { PINNED_DATE, expect, test, type Locator } from './fixtures.ts';
import { CATCH_LINES } from '../src/lib/world/catchLines.ts';
import { BUGS, FISH } from '../src/lib/world/critters.ts';
import { POND_FISH } from '../src/lib/world/pondFish.ts';
import { FOSSILS, FOSSIL_SETS, SHELLS, digSpots } from '../src/lib/world/beach.ts';
import { SEA } from '../src/lib/world/sea.ts';
import { CAST } from '../src/lib/world/visitorRoles.ts';
import { addDays } from '../src/lib/time/dates.ts';
import { readFileSync } from 'node:fs';
import { fossilOnScreen, islandUp } from './island.ts';
import { fromMenu } from './hud.ts';
/** The catalogue's rows (island/catalog.json; its module needs Vite's JSON import). */
const { items: ITEMS, recipes: RECIPES } = JSON.parse(readFileSync(new URL('../src/lib/components/island/catalog.json', import.meta.url), 'utf8')) as { items: string[]; recipes: string[] };

test.use({ viewport: { width: 390, height: 844 } });

test('a netted butterfly appears in the ずかん with who found it and when; the rest are silhouettes', async ({ page }) => {
  await page.goto('?demo&date=2026-07-04T12:00&critter=common-butterfly');
  await islandUp(page);
  await page.waitForTimeout(2200);
  // a tap where its 3D model is drawn (taps go by the model's spot since b6c72707, not the sprite's box)
  const at = () => page.evaluate(() => {
    type W3 = { where(id: string): { x: number; y: number; z: number; hidden?: boolean } | null; modelAt(id: string, lift?: number): [number, number] | null };
    const w = (window as unknown as { __world3d: W3 }).__world3d;
    for (let n = 0; n < 60; n++) {
      const at = w.modelAt(`bug-${n}`);
      if (at) return at;
    }
    return null;
  });
  await expect.poll(at).not.toBeNull();
  const [bx, by] = (await at())!;
  await page.mouse.click(bx, by);
  await expect(page.locator('[data-fx="catch"]')).toBeAttached();
  await fromMenu(page, 'zukan');
  const row = page.locator('[data-zukan="bug"]');
  await expect(row).toContainText(`1 / ${Object.keys(BUGS).length}`);
  await expect(page.locator('[data-zukan="fish"]')).toContainText(`0 / ${Object.keys(FISH).length + Object.keys(POND_FISH).length}`);
  await expect(page.locator('[data-zukan="fossil"]')).toContainText(`0 / ${FOSSILS.length}`);
  await expect(page.locator('[data-zukan="sea"]')).toContainText(`0 / ${Object.keys(SEA).length}`);
  await expect(page.locator('[data-zukan="shell"]')).toContainText(`0 / ${SHELLS.length + 1}`); // (the beach's shells, then the pearl)
  await row.click();
  await expect(page.locator('.tile.unknown')).toHaveCount(Object.keys(BUGS).length - 1);
  await page.locator('button.tile[data-entry="common-butterfly"]').click();
  const detail = page.locator('[data-zukan-detail="common-butterfly"]');
  await expect(detail).toContainText('モンシロチョウ');
  await expect(detail).toContainText('7/4 ウェイが見つけた');
  await expect(detail.locator('.line')).toHaveText(CATCH_LINES['common-butterfly'][0].replace(/\s+/g, ' '));
  // the silhouettes' icons load lazily
  expect(await page.locator('.tile.unknown img').first().getAttribute('loading')).toBe('lazy');
});

test('the fossils: a dug-up piece shows under its dinosaur with the set’s count (「Tレックス 1 / 3」)', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: a wait sized for the game at full speed (an animation, a spawn, a sync within its seconds); software GL slows the game itself' } }, async ({ page }) => {
  // a day whose dig spots are all pieces of a dinosaur (seeded by the date: both phones see the same)
  const piece = (id: string) => Object.entries(FOSSIL_SETS).find(([, ids]) => (ids as readonly string[]).includes(id));
  let date = '2026-07-01';
  while (!digSpots(date, new Set()).every((s) => piece(s.fossil))) date = addDays(date, 1);
  await page.goto(`?demo&date=${date}T12:00`);
  await islandUp(page);
  // the one on screen (on the layout they lie all over the island: the camera to it)
  const p = await fossilOnScreen(page);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('[data-fx="catch"]')).toContainText('かせきを ほりだした！');
  const id = await page.evaluate(() => (JSON.parse(localStorage.getItem('island-demo.events') ?? '{}').events ?? []).find((e: { type: string }) => e.type === 'find')?.data.id as string);
  const [set, ids] = piece(id)!;
  await fromMenu(page, 'zukan');
  await expect(page.locator('[data-zukan="fossil"]')).toContainText('1 / 73');
  await page.locator('[data-zukan="fossil"]').click();
  await expect(page.locator('h4.set')).toHaveCount(Object.keys(FOSSIL_SETS).length);
  await expect(page.locator(`h4.set[data-set="${set}"]`)).toContainText(`1 / ${ids.length}`);
  await expect(page.locator('h4.set[data-set="diplo"]')).toContainText(set === 'diplo' ? '1 / 6' : '0 / 6');
  await page.locator(`h4.set[data-set="${set}"]`).scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zukan-fossils-390.png` });
  await page.locator(`button.tile[data-entry="${id}"]`).click();
  await expect(page.locator(`[data-zukan-detail="${id}"]`)).toContainText('の ');
});

// The page's head is pinned (as the むらびと picker's): the picked entry's details stay in view while the grid scrolls
// in its own scroller under them, and picking another updates them without moving the grid.
for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`the picked fish stays pinned over the scrolling grid, another pick keeps the grid's scroll (${vp.width}x${vp.height})`, async ({ page }) => {
    await page.setViewportSize(vp);
    // three fish A found today (the demo's own events, as a catch writes them)
    await page.addInitScript(() => {
      if (localStorage.getItem('island-demo.events')) return;
      const at = Date.parse('2026-07-04T11:00:00+09:00');
      const events = ['bitterling', 'sea-bass', 'coelacanth'].map((id, i) => ({
        id: `seed-${i}`, type: 'find', data: { kind: 'fish', id }, queuedAt: at + i, tries: 0, nextAt: 0, ackedAt: at + i
      }));
      localStorage.setItem('island-demo.events', JSON.stringify({ day: '2026-07-04', events }));
    });
    await page.goto('?demo&date=2026-07-04T12:00');
    await islandUp(page);
    await fromMenu(page, 'zukan');
    await page.locator('[data-zukan="fish"]').click();
    const head = page.locator('[data-zukan-head]');
    const grid = page.locator('[data-zukan-grid]');
    // nothing picked: the head shows the page's count
    await expect(head).toContainText(`3 / ${Object.keys(FISH).length + Object.keys(POND_FISH).length}`);
    // the grid keeps most of the screen (polled: the sheet may still be growing open, 37 px of it on a loaded runner)
    await expect.poll(async () => (await grid.boundingBox())?.height ?? 0).toBeGreaterThan(vp.height * 0.5);

    const first = page.locator('button.tile[data-entry="bitterling"]');
    const firstName = (await first.getAttribute('aria-label'))!;
    await first.click();
    await expect(head.locator('[data-zukan-detail="bitterling"]')).toContainText(firstName);
    await expect(head.locator('.line')).toBeVisible();
    const headBox = (await head.boundingBox())!;

    // scrolled to the bottom: the head hasn't moved and still names the bitterling; the panel body itself never scrolled
    await grid.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
    expect(await page.locator('dialog[open] [data-zukan-sheet]').evaluate((el) => el.scrollTop)).toBe(0);
    await expect(head).toBeInViewport({ ratio: 1 });
    await expect(head).toContainText(firstName);
    expect(Math.abs((await head.boundingBox())!.y - headBox.y)).toBeLessThan(1);
    // the head sits above the grid, never over it; the last row clears the bottom of the screen
    expect(headBox.y + headBox.height).toBeLessThanOrEqual((await grid.boundingBox())!.y + 1);
    const last = (await page.locator('[data-entry="coelacanth"]').boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(vp.height);

    // another pick from down there: the head updates, the grid stays where it was
    // (where its scroll came to rest: the same over two frames, not the first read of a scroll still settling)
    const top = await grid.evaluate((el) => new Promise<number>((ok) => {
      let last = -1;
      const f = () => (el.scrollTop === last ? ok(last) : ((last = el.scrollTop), requestAnimationFrame(() => requestAnimationFrame(f))));
      f();
    }));
    const other = page.locator('button.tile[data-entry="coelacanth"]');
    const otherName = (await other.getAttribute('aria-label'))!;
    await other.click();
    await expect(head.locator('[data-zukan-detail="coelacanth"]')).toContainText(otherName);
    await expect(head).not.toContainText(firstName);
    await expect(head.locator('.line')).toBeVisible(); // its catch line
    await page.waitForTimeout(300);
    expect(Math.abs((await grid.evaluate((el) => el.scrollTop)) - top)).toBeLessThan(2);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fish-${vp.width}.png` });
  });
}

// A catch line past its two lines (the ヒラメ's four) shows two and NH's ▼, a tap opens the rest and another closes it;
// a two-line one (the イカ's) has no ▼. (WebKit's standard line-clamp, 627.1.12 on, lays nothing out past the clamp, so
// the line measured by its scrollHeight never got its ▼; and WebKit's legacy clamp never took on the ▼'s <button>: the
// whole line under it.)
test('a long catch line: two lines and ▼, a tap opens the rest and another closes it; a two-line one has none', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('island-demo.events')) return;
    const at = Date.parse('2026-07-04T11:00:00+09:00');
    const events = ['olive-flounder', 'squid'].map((id, i) => ({
      id: `seed-${i}`, type: 'find', data: { kind: 'fish', id }, queuedAt: at + i, tries: 0, nextAt: 0, ackedAt: at + i
    }));
    localStorage.setItem('island-demo.events', JSON.stringify({ day: '2026-07-04', events }));
  });
  await page.goto('?demo&date=2026-07-04T12:00');
  await islandUp(page);
  await fromMenu(page, 'zukan');
  await page.locator('[data-zukan="fish"]').click();
  const head = page.locator('[data-zukan-head]');
  const lines = (l: Locator) => l.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
  await page.locator('button.tile[data-entry="olive-flounder"]').click();
  const more = head.locator('[data-zukan-detail="olive-flounder"] button.line');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(await lines(more)).toBe(2);
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  expect(await lines(more)).toBe(4);
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(await lines(more)).toBe(2);
  await page.locator('button.tile[data-entry="squid"]').click();
  const short = head.locator('[data-zukan-detail="squid"] .line');
  await expect(short).toBeVisible();
  expect(await lines(short)).toBe(2);
  await expect(head.locator('[data-zukan-detail="squid"] button')).toHaveCount(0);
});


// カタログ and レシピ (a balloon's presents): the same page, by NH's categories and the recipes' seasons, built a slice per
// frame; every found tile shows how many we've had (the day tallies), the head too, for each of us.
test('the catalogue and the recipes: found entries with their counts, in all and per person (390x844)', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('island-demo.events')) return;
    const at = Date.parse('2026-07-04T11:00:00+09:00');
    const ev = (i: number, type: string, data: object, person: 'A' | 'B') => ({ id: `seed-${i}`, type, data, queuedAt: at + i, tries: 0, nextAt: 0, ackedAt: at + i, person });
    const events = [
      ev(0, 'find', { kind: 'item', id: 'froggy-chair' }, 'A'),
      ev(1, 'tally', { date: '2026-07-03', counts: { 'item:froggy-chair': 2 } }, 'A'),
      ev(2, 'tally', { date: '2026-07-04', counts: { 'item:froggy-chair': 1 } }, 'A'),
      ev(3, 'find', { kind: 'recipe', id: 'mush-lamp' }, 'B'),
      ev(4, 'tally', { date: '2026-07-04', counts: { 'item:froggy-chair': 1 } }, 'B'),
      // a later tally of the same day replaces the earlier one
      ev(5, 'tally', { date: '2026-07-04', counts: { 'item:froggy-chair': 2, 'recipe:mush-lamp': 1 } }, 'B'),
      ev(6, 'find', { kind: 'item', id: 'aran-knit-sweater' }, 'A')
    ];
    localStorage.setItem('island-demo.events', JSON.stringify({ day: '2026-07-04', events }));
  });
  // (the clothing's, recipes' and artworks' icons are packed, lib/artPack: a pack fetched as its tiles near the view)
  const paks: string[] = [];
  page.on('request', (r) => /\/art\/finds\/pack\/.+\.pak$/.test(r.url()) && paks.push(r.url().slice(r.url().lastIndexOf('/') + 1)));
  await page.goto('?demo&date=2026-07-04T12:00');
  await islandUp(page);
  await fromMenu(page, 'zukan');
  await expect(page.locator('[data-zukan="item"]')).toContainText(`2 / ${ITEMS.length.toLocaleString('en')}`);
  await expect(page.locator('[data-zukan="recipe"]')).toContainText(`1 / ${RECIPES.length.toLocaleString('en')}`);

  await page.locator('[data-zukan="item"]').click();
  const head = page.locator('[data-zukan-head]');
  await expect(head).toContainText('カタログ');
  await expect(head).toContainText(`2 / ${ITEMS.length}`);
  // by NH's categories, every tile built in the end (a slice per frame)
  await expect(page.locator('h4.set')).toHaveCount(12);
  await expect(page.locator('[data-zukan-grid] [data-entry]')).toHaveCount(ITEMS.length, { timeout: 10_000 });
  const chair = page.locator('button.tile[data-entry="froggy-chair"]');
  await expect(chair).toHaveAttribute('aria-label', 'カエルのチェア');
  await expect(chair.locator('[data-times]')).toHaveText('×5');
  await expect(page.locator('.tile.unknown')).toHaveCount(ITEMS.length - 2);
  // the furniture first, each its own file: no pack yet; the sweater (トップス) once it's near the view, its pack's icons
  await expect.poll(() => chair.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(96);
  expect(await chair.locator('img').getAttribute('src')).toMatch(/\/art\/finds\/items\/froggy-chair\.webp$/);
  expect(paks).toEqual([]);
  const sweater = page.locator('button.tile[data-entry="aran-knit-sweater"]');
  await sweater.scrollIntoViewIfNeeded();
  await expect.poll(() => sweater.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(96);
  expect(await sweater.locator('img').getAttribute('src')).toMatch(/^blob:/);
  expect(paks).toContainEqual(expect.stringMatching(/^tops\.[0-9a-f]{8}\.pak$/)); // (its own pack: the closet icons first)
  expect(paks.every((p) => /^(housewares|misc|wall|ceiling|tops|bottoms)/.test(p)) && new Set(paks).size === paks.length, paks.join(' ')).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/catalog-tops-390.png` });
  await chair.scrollIntoViewIfNeeded();
  await chair.click();
  const detail = head.locator('[data-zukan-detail="froggy-chair"]');
  await expect(detail).toContainText('カエルのチェア');
  await expect(detail.locator('[data-zukan-times]')).toHaveText('×5');
  await expect(detail.locator('[data-zukan-person="A"]')).toContainText('×3');
  await expect(detail.locator('[data-zukan-person="B"]')).toContainText('×2');
  await expect(detail).toContainText('7/4');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/catalog-390.png` });

  await page.locator('dialog[open] button.nav.back').click();
  await page.locator('[data-zukan="recipe"]').click();
  await expect(page.locator('h4.set')).toHaveCount(11);
  const lamp = page.locator('button.tile[data-entry="mush-lamp"]');
  await expect(lamp.locator('[data-times]')).toHaveText('×1');
  await lamp.scrollIntoViewIfNeeded();
  await expect.poll(() => lamp.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(96);
  expect(await lamp.locator('img').getAttribute('src')).toMatch(/^blob:/);
  expect(paks).toContainEqual(expect.stringMatching(/^recipes(-2)?\.[0-9a-f]{8}\.pak$/));
  expect(new Set(paks).size).toBe(paks.length); // (each pack once)
  await lamp.click();
  await expect(head.locator('[data-zukan-detail="mush-lamp"]')).toContainText('キノコのランプ');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/recipes-390.png` });
});

test('the catalogue names failing to load (offline before their chunk was kept): 読み込めませんでした and もう一度, then the names', async ({ page }) => {
  const fail = (r: import('@playwright/test').Route) => r.abort();
  await page.addInitScript(() => {
    const at = Date.parse('2026-07-04T11:00:00+09:00');
    const events = [{ id: 'seed-0', type: 'find', data: { kind: 'item', id: 'froggy-chair' }, queuedAt: at, tries: 0, nextAt: 0, ackedAt: at, person: 'A' }];
    localStorage.setItem('island-demo.events', JSON.stringify({ day: '2026-07-04', events }));
  });
  await page.goto('?demo&date=2026-07-04T12:00');
  await islandUp(page);
  await fromMenu(page, 'zukan');
  // (the sheet's own code is in by now: what fails is the names' chunk, the one the catalogue still needs)
  await page.route('**/_app/immutable/**/*.js', fail);
  await page.locator('[data-zukan="item"]').click();
  const failed = page.locator('[data-zukan-names-failed]');
  await expect(failed).toBeVisible();
  await expect(page.locator('button.tile[data-entry="froggy-chair"]')).toHaveAttribute('aria-label', '');
  await page.unroute('**/_app/immutable/**/*.js', fail);
  await failed.getByRole('button').click();
  await expect(failed).toHaveCount(0);
  await expect(page.locator('button.tile[data-entry="froggy-chair"]')).toHaveAttribute('aria-label', 'カエルのチェア');
});

// 設定's 図鑑 row pushes ずかん's kinds as a level of 設定: ‹ goes back to 設定 (where it was scrolled, the row focused); a kind's ‹
// back to the rows; ✕ to the island.
test('ずかん from 設定: ‹ back to 設定 where it was, ✕ to the island', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 500 }); // short enough that 設定 scrolls to its 図鑑 row
  await page.goto('?demo');
  await islandUp(page);
  await fromMenu(page, 'zukan');
  const settings = page.locator('dialog[open] [data-settings]');
  const back = page.locator('dialog[open] .navbar button.nav.back');
  await expect(back).toHaveCount(1);
  await back.click();
  await expect(settings).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(page.locator('[data-settings-zukan]')).toBeFocused();
  await expect.poll(() => settings.evaluate((el) => el.scrollTop)).toBeGreaterThan(0); // at the row, not the top
  await expect(back).toHaveCount(0); // 設定's top level: no ‹

  // a kind's ‹ is the rows', then ✕ closes to the island
  await page.locator('[data-settings-zukan]').click();
  await page.locator('[data-zukan="fish"]').click();
  await back.click();
  await expect(page.locator('[data-zukan="fish"]')).toBeVisible();
  await page.locator('dialog[open] .navbar button.nav.close').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('なかま: NH’s special characters by where we meet them, the ones with no role on our island in here only', async ({ page }) => {
  await page.goto(`?demo&date=${PINNED_DATE}`);
  await islandUp(page);
  await fromMenu(page, 'zukan');
  await page.locator('[data-zukan="cast"]').click();
  const cast = page.locator('[data-cast]');
  await expect(cast.locator('[data-cast-role]')).toHaveText(['タヌキ商店で働く', '博物館の館長', 'とたけけのステージで歌う', '島を訪れる', '島のリセットのときに', 'ペアリングの入口で', '住民に選べる', '島には来ない']);
  await expect(cast.locator('[data-cast-id="timmy"]')).toContainText('まめきち');
  await expect(cast.locator('[data-cast-id="katrina"]')).toContainText('ハッケミィ');
  await expect(cast.locator('[data-cast-id="porter"]')).toContainText('えきいんさん');
  // every one of the cast (its ids: it grows with the visitors)
  await expect.poll(() => cast.locator('[data-cast-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-cast-id')!).sort())).toEqual(CAST.map(([id]) => id).sort());
});
