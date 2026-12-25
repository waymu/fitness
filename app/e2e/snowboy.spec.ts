// Snowboys (docs/design.md "Snowballs"): a push of one snowball into the other stacks them, the smaller on top, where the
// larger stood; both balls are his for the day. Two large balls, the head a little smaller: perfect (a sparkle, his
// 「ぼく、 かんぺき！」) and a large snowflake into my pocket. The days after a perfect one, talking to him gives one more a
// day; he melts a stage a day and is gone on the fourth. A perfect one gives his builder NH's next Frozen piece in
// もようがえ (tent/frozen.ts). Pinned to a winter day (seeded spawns), the demo's.
import { expect, seedDemo, test, type DemoSeed, type Page } from './fixtures.ts';
import { camTo, islandUp, loaded3d, quiet, tapAt, tapWorld, w3 } from './island.ts';
import { shot } from './shots.ts';
import { openRoom, tentStill } from './rooms.ts';

test.use({ viewport: { width: 390, height: 844 } });

const DAY = '2027-01-10';
type Ball = { id: string; x: number; z: number; s: number; gone: boolean; rolling: boolean };
type W = { put(x: number, z: number): void; share(i: object): boolean };
const balls = (page: Page): Promise<Ball[]> => w3(page, (w) => w.snowballs());
const boys = (page: Page) => w3(page, (w) => w.snowboys());
const hook = <T,>(page: Page, fn: (w: W, a: unknown) => T, a?: unknown) =>
  page.evaluate(([f, a]) => new Function('w', 'a', `return (${f})(w, a)`)((window as unknown as { __world: W }).__world, a), [fn.toString(), a] as const) as Promise<T>;
const r = (s: number) => 4 + 14 * s;
/** The demo's record on `day` (its events reset each day). */
const seed = (page: Page, day: string, events: DemoSeed[]) => seedDemo(page, day, events);
const sent = (page: Page, type: string) => page.evaluate((type) => (JSON.parse(localStorage.getItem('island-demo.events') ?? '{"events":[]}').events as { id: string; type: string; data: Record<string, unknown> }[])
  .filter((e) => e.type === type && !e.id.startsWith('seed-')).map((e) => e.data), type);
const PERFECT = (d: string, at: [number, number]) => ({ id: `sb-${d}`, d, at, b: 100, h: 90, perfect: true });

async function open(page: Page, date = `${DAY}T12:00`) {
  await page.goto(`?demo&date=${date}`);
  await islandUp(page);
  // (its programs compiled too: under software GL their first uses held the page ~2-5 s just after it came up, a
  // partner tab's poll spent inside that stall on a loaded machine)
  await loaded3d(page);
  await quiet(page);
}

/** A way from `x, z` over snowy grass for `len` u (a lane either side), free ground at its end; its unit heading. */
async function snowyWay(page: Page, x: number, z: number, len: number): Promise<[number, number]> {
  const u = await page.evaluate(([x, z, len]) => {
    const w = (window as unknown as { __world: { ground(x: number, z: number): { surface: string }; free(x: number, z: number, away: number): boolean } }).__world;
    for (const i of [0, 1, 15, 2, 14, 3, 13, 4, 12, 5, 11, 6, 10, 7, 9, 8]) {
      const a = (i / 16) * Math.PI * 2, ux = Math.sin(a), uz = Math.cos(a);
      let ok = w.free(Math.round(x + ux * len), Math.round(z + uz * len), 10);
      for (let d = 0; ok && d <= len + 20; d += 8) for (const o of [-14, 0, 14]) if (w.ground(x + ux * d - uz * o, z + uz * d + ux * o).surface !== 'grass') ok = false;
      if (ok) return [ux, uz] as [number, number];
    }
    return null;
  }, [x, z, len] as const);
  if (!u) throw new Error(`no snowy way from ${x}, ${z}`);
  return u;
}

/** Ball 1 (by the snowboy's spot, on the open lawn) as the body (size `body`), ball 2 (size `head`) laid 70 u off it on
 *  the snow, my villager behind ball 2, and a tap past ball 1: ball 2 is pushed into it. */
async function stack(page: Page, body: number, head: number) {
  const b1 = (await balls(page)).find((b) => b.id === 'sb1')!;
  // (ball 2 beyond ball 1 first: pushed toward the camera, the tap on open ground in front of ball 1)
  const [ux, uz] = await snowyWay(page, b1.x, b1.z, 110);
  const at2: [number, number] = [Math.round(b1.x + ux * 70), Math.round(b1.z + uz * 70)];
  const roll = (id: string, at: [number, number], s: number) => hook(page, (w, a) => w.share({ kind: 'roll', ...(a as object), end: 'ok' }), { id, at, s });
  expect(await roll('sb1', [b1.x, b1.z], body)).toBe(true);
  expect(await roll('sb2', at2, head)).toBe(true);
  await expect.poll(async () => ((b) => b && [b.x, b.z])((await balls(page)).find((b) => b.id === 'sb2'))).toEqual(at2);
  await camTo(page, Math.min(b1.z, at2[1]) - 170, false);
  await hook(page, (w, a) => w.put(...(a as [number, number])), [Math.round(at2[0] + ux * (r(head / 100) + 12)), Math.round(at2[1] + uz * (r(head / 100) + 12))]);
  await tapWorld(page, Math.round(b1.x - ux * 30), Math.round(b1.z - uz * 30));
  return { at: [b1.x, b1.z] as [number, number] };
}

const tapBoy = (page: Page, d: string) =>
  tapAt(page, (w, d) => ((r) => (r ? [r.left + r.width / 2, r.top + r.height * 0.6] as const : null))(w.__world3d.box('snowboy', d)), d, { clear: null, message: `snowboy ${d}` });
const balloon = (page: Page) => page.locator('[data-fx="talk"].placed').last();

test('a push of one ball into the other: a perfect snowboy where the larger stood, both balls gone, a large snowflake for me', async ({ page }) => {
  await open(page);
  await expect.poll(() => boys(page)).toEqual([]);
  const { at } = await stack(page, 100, 85);
  // his line, watched from the push on, beside the checks: a talk balloon turns its page in 6 s and closes after a read
  // (Talk.svelte), and after the checks on the loaded macOS VM it had moved on (the flake hunt, 12-19, 12-21)
  await Promise.all([
    (async () => {
      await expect(balloon(page)).toBeVisible();
      // and NH's Frozen series' first piece (tent/frozen.ts), named in his line
      await expect(balloon(page)).toContainText('こおりのアーチ');
    })(),
    (async () => {
      await expect.poll(() => boys(page).then((b) => b.length), { message: 'the snowboy built' }).toBe(1);
      const [boy] = await boys(page);
      expect(boy).toMatchObject({ d: DAY, at, b: 100, stage: 0, perfect: true });
      expect(boy.h).toBeGreaterThanOrEqual(85);
      expect(await balls(page)).toEqual([]);
      // on the record, one a day; his line and the snowflake
      await expect.poll(() => sent(page, 'snowboy')).toEqual([{ id: `sb-${DAY}`, d: DAY, at, b: 100, h: boy.h, perfect: true }]);
      expect((await boys(page))[0].said).toEqual({ line: 'world.snowboy.piece', talks: 0, flakes: 1, piece: 'f3499' });
    })()
  ]);
  await shot(page, 'snowboy-built');
  // in my pocket: the shop's うる (NH's 2,500 Bells ÷ 20)
  await page.goto(`shop?demo&date=${DAY}T12:00`);
  await page.waitForFunction(() => !!(window as unknown as { __shop?: object }).__shop);
  await page.evaluate(() => (window as unknown as { __shop: { talk(): void } }).__shop.talk());
  await page.locator('[data-shop-tab="sell"]').click();
  await expect(page.locator('[data-shop-catch="goods:large-snowflake"]')).toHaveAttribute('data-n', '1');
});

test('small balls make a plain snowboy (his own line); my second one gives no snowflake', async ({ page }) => {
  // (my first was yesterday: a first one always gives one)
  await seed(page, DAY, [['snowboy', { id: 'sb-2027-01-09', d: '2027-01-09', at: [60, 900], b: 40, h: 30, perfect: false }, 'A']]);
  await open(page);
  await stack(page, 40, 30);
  await expect.poll(() => boys(page).then((b) => b.find((x) => x.d === DAY)?.perfect), { message: 'the snowboy built' }).toBe(false);
  await expect.poll(() => sent(page, 'snowboy').then((s) => s.length)).toBe(1);
  const mine = async () => (await boys(page)).find((x) => x.d === DAY)!.said;
  expect((await mine()).flakes).toBe(0);
  await tapBoy(page, DAY);
  await expect(balloon(page)).toBeVisible();
  await expect.poll(mine).toEqual({ line: expect.stringMatching(/^world\.snowboy\.[012]$/), talks: 1, flakes: 0, piece: null });
});

test('the next day a perfect snowboy gives a large snowflake for a talk, once; he melts and is gone on day 4', async ({ page }) => {
  const at: [number, number] = [252, 336];
  await seed(page, '2027-01-11', [['snowboy', PERFECT(DAY, at), 'B']]);
  await open(page, '2027-01-11T12:00');
  await expect.poll(() => boys(page)).toEqual([expect.objectContaining({ d: DAY, at, b: 100, h: 90, perfect: true, stage: 1 })]);
  // the day's balls are new ones, clear of him
  expect((await balls(page)).every((b) => Math.hypot(b.x - at[0], b.z - at[1]) >= 60)).toBe(true);
  await camTo(page, at[1] - 170, false);
  await shot(page, 'snowboy-day1');
  await tapBoy(page, DAY);
  const said = async () => (await boys(page))[0].said;
  await expect.poll(said).toEqual({ line: 'world.snowboy.gift', talks: 1, flakes: 1, piece: null });
  await expect(balloon(page)).toBeVisible();
  // again: his line, no second snowflake today
  await tapBoy(page, DAY);
  await expect.poll(said).toEqual({ line: expect.stringMatching(/^world\.snowboy\.[012]$/), talks: 2, flakes: 1, piece: null });
  await page.goto(`shop?demo&date=2027-01-11T12:00`);
  await page.waitForFunction(() => !!(window as unknown as { __shop?: object }).__shop);
  await page.evaluate(() => (window as unknown as { __shop: { talk(): void } }).__shop.talk());
  await page.locator('[data-shop-tab="sell"]').click();
  await expect(page.locator('[data-shop-catch="goods:large-snowflake"]')).toHaveAttribute('data-n', '1');
});

test('he melts a stage a day: stage 3 on the third day after', async ({ page }) => {
  await seed(page, '2027-01-13', [['snowboy', PERFECT(DAY, [252, 336]), 'A']]);
  await open(page, '2027-01-13T12:00');
  await expect.poll(() => boys(page).then((b) => b.map((x) => x.stage))).toEqual([3]);
});

test('gone on the fourth day after: the day\'s two balls instead', async ({ page }) => {
  await seed(page, '2027-01-14', [['snowboy', PERFECT(DAY, [252, 336]), 'A']]);
  await open(page, '2027-01-14T12:00');
  await expect.poll(() => balls(page).then((b) => b.length)).toBe(2);
  await expect.poll(() => boys(page)).toEqual([]);
});

test.describe('his Frozen piece in もようがえ', () => {
  test.use({ hasTouch: true, isMobile: true });

  // (from SHARED_FROM the pieces are the island's: each perfect snowboy, whoever built it, gives the island's next Frozen piece)
  test('perfect snowboys give the island the next Frozen pieces: every tray has them, in 新着 with NEW, and they place', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('island-demo.tent'));
    await seed(page, DAY, [['snowboy', PERFECT('2027-01-08', [252, 336]), 'G'], ['snowboy', PERFECT('2027-01-09', [252, 336]), 'A']]);
    const tray = async (as: 'A' | 'B' | 'G') => {
      await openRoom(page, as, 'A', `${DAY}T12:00`);
      await page.locator('[data-tent-edit-open]').tap();
      await expect(page.locator('[data-tent-items]')).toBeVisible();
    };
    const shown = () => page.locator('[data-tent-items] [data-tent-item]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tent-item')!));
    // the guest's (01-08) the first, A's (01-09) the next: the partner, who built none, has both
    await tray('B');
    await page.locator('[data-tab="furniture"]').tap();
    await expect.poll(shown).toEqual(expect.arrayContaining(['f3499', 'f3502']));
    await tray('G');
    await page.locator('[data-tab="fresh"]').tap();
    await expect.poll(shown).toEqual(expect.arrayContaining(['f3499', 'f3502']));
    await tray('A');
    await page.locator('[data-tab="fresh"]').tap();
    await expect.poll(shown).toContain('f3499');
    await expect(page.locator('[data-tent-item="f3499"] [data-new]')).toBeVisible();
    await page.locator('[data-tent-item="f3499"]').tap();
    await page.locator('[data-act="place"]').tap();
    const pieces = () => page.evaluate(() => (window as unknown as { __tent: { pieces(): { item: string }[] } }).__tent.pieces().map((p) => p.item));
    await expect.poll(pieces).toEqual(['f3499']);
    await page.locator('[data-tent-done]').tap();
    if (process.env.SHOTS) {
      await tentStill(page);
      await page.evaluate(() => (window as unknown as { __tent: { zoom(f: number): void } }).__tent.zoom(2));
      await tentStill(page);
      await shot(page, `frozen-arch-${test.info().project.name}`);
    }
  });
});
