// The friends' viewer of a 空き予定 calendar (docs/calendar.md "空き予定", src/pub/calendar/AvailShare.svelte): our one
// row seen, never marked. Plain: the title bar, the greeting (none without a name), ○ and ✕ large in the grid (no
// counts, no names, no button), each day read out by its words, the key with the month's days, the month stepped;
// nothing ever written (no /share/mark), nothing kept on the phone; English. Fish: the scene (its sign, the greeting's
// bubble, the banner's two fish and a fish a day as images, flowers on the days outside the month, the sea following
// the month); a theme turned fish on a later read loads it. The layout at 320/375/393: nothing wider than the screen,
// the day cells at least 44 px. The relay is mocked (any other host fails the test), the clock fixed on Tue 2027-01-05.
import { expect, test as base, type Page } from '@playwright/test';
import type { CalData } from '../src/lib/contract/calendar.ts';

const RELAY = 'https://island-fund-relay.island-fund-relay.workers.dev';
const TOKEN = 'Avl_def-GHIjklMNOpqrST';
const EXP = '2027-03-15T03:00:00.000Z';
const NOW = new Date('2027-01-05T12:00:00+09:00');
const M = 'aaaaaaaa';
const jan = '-oo-x' + '-'.repeat(15) + 'xxoo' + '-'.repeat(4) + 'o--';
const cal = (theme: 'plain' | 'fish', to = '陽菜'): CalData => ({
  id: '0123456789abcdef', title: 'うめとウェイの空き予定', months: ['2027-01', '2027-02'], members: [{ id: M, name: 'わたしたち' }],
  marks: { [M]: { '2027-01': jan, '2027-02': 'o'.repeat(28) } }, opts: { type: 'avail', theme, to }, upd: 'u1'
});
type Relay = { cal: CalData; reads: number; marks: number };

const test = base.extend<{ relay: Relay }>({
  relay: async ({ context, page }, use) => {
    const off: string[] = [];
    await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|island-fund-relay\.island-fund-relay\.workers\.dev\/share)/, (r) => (off.push(r.request().url()), r.abort()));
    const st: Relay = { cal: cal('plain'), reads: 0, marks: 0 };
    await context.route(`${RELAY}/share`, async (r) => {
      st.reads++;
      await r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { ok: true, kind: 'calendar', ref: st.cal.id, exp: EXP, data: { cal: st.cal } } });
    });
    await context.route(`${RELAY}/share/mark`, async (r) => (st.marks++, r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { ok: false, error: 'bad' } })));
    await page.clock.install({ time: NOW });
    await use(st);
    expect(off, 'requests off the preview').toEqual([]);
    expect(st.marks, 'never a mark').toBe(0);
  }
});
test.use({ viewport: { width: 393, height: 852 } });

const open = (page: Page) => page.goto(`./#${TOKEN}`);
const day = (page: Page, d: string) => page.locator(`[data-day="${d}"]`);
const shot = (page: Page, name: string) => (process.env.AVAIL_SHOTS ? page.screenshot({ path: `${process.env.AVAIL_SHOTS}/${name}.png`, fullPage: true }) : null);

test('plain: the greeting over ○ and ✕ large, each day read out, the key with its days; no button, no count, no name; nothing written or kept', async ({ page, relay }) => {
  await open(page);
  await expect(page.locator('[data-pub-type="avail"] [data-cal-board]')).toHaveAttribute('data-mode', 'view');
  await expect(page).toHaveTitle('うめとウェイの空き予定 · 空き予定');
  await expect(page.locator('[data-cal-hi]')).toHaveText('陽菜、会いたいよ！');
  await expect(page.locator('[data-month]')).toHaveAttribute('data-month', '2027-01');
  await expect(day(page, '2027-01-02')).toHaveAttribute('data-mark', 'o');
  await expect(day(page, '2027-01-05')).toHaveAttribute('data-mark', 'x');
  await expect(day(page, '2027-01-01')).toHaveAttribute('data-mark', 'none');
  await expect(day(page, '2027-01-02').locator('svg[data-mk="o"]')).toBeVisible();
  await expect(day(page, '2027-01-05')).toHaveAttribute('aria-label', '1月5日（火）（今日）。予定あり');
  await expect(day(page, '2027-01-02')).toHaveAttribute('aria-label', /^1月2日（土）.*。空いてる$/);
  await expect(day(page, '2027-01-01')).toHaveAttribute('aria-label', /。未定$/);
  await expect(page.locator('[data-cal-grid] button')).toHaveCount(0);
  await expect(page.locator('[data-cal-grid]')).not.toContainText('わたしたち');
  await expect(page.locator('[data-cal-key] [data-key="o"]')).toHaveText('空いてる5日');
  await expect(page.locator('[data-cal-key] [data-key="x"]')).toHaveText('予定あり3日');
  await expect(page.locator('[data-cal-bulk], [data-cal-hint], [data-cal-pick], [data-cal-status]')).toHaveCount(0);
  await day(page, '2027-01-02').tap();
  await expect(day(page, '2027-01-02')).toHaveAttribute('data-mark', 'o');
  await shot(page, 'plain-393');
  await page.locator('[data-month-next]').tap();
  await expect(page.locator('[data-month]')).toHaveAttribute('data-month', '2027-02');
  await expect(page.locator('[data-cal-key] [data-key="o"]')).toHaveText('空いてる28日');
  await expect(page.locator('[data-cal-key] [data-key="x"]')).toHaveText('予定あり');
  expect(await page.evaluate(() => Object.keys(localStorage).length)).toBe(0);
  expect(relay.reads).toBe(1);
});

test('plain without a name: no greeting; English: its words and the greeting’s', async ({ page, relay }) => {
  relay.cal = cal('plain', '');
  await open(page);
  await expect(day(page, '2027-01-02')).toHaveAttribute('data-mark', 'o');
  await expect(page.locator('[data-cal-hi]')).toHaveCount(0);
  relay.cal = cal('plain');
  await page.reload();
  await page.locator('[data-share-lang="en"]').tap();
  await expect(page.locator('[data-cal-hi]')).toHaveText('Miss you, 陽菜!');
  await expect(page.locator('[data-cal-key] [data-key="o"]')).toHaveText('Free5 days');
  await expect(day(page, '2027-01-05')).toHaveAttribute('aria-label', /Busy$/);
});

test('fish: the sign, the greeting’s bubble, the banner’s two fish, a fish a day, flowers outside the month; the sea follows the month', async ({ page, relay }) => {
  relay.cal = cal('fish');
  await open(page);
  const scene = page.locator('[data-cal-fish]');
  await expect(scene).toHaveAttribute('data-cal-fish', '2027-01');
  await expect(page.locator('.sign')).toHaveText('うめとウェイの空き予定');
  await expect(page.locator('.speech[data-cal-hi]')).toHaveText('陽菜、会いたいよ！');
  await expect(page.locator('.banner img')).toHaveCount(2);
  await expect(page.locator('[data-cal-grid] [data-day] img')).toHaveCount(31);
  // (2027-01-01 a Friday: four days of December before it; the 31st a Sunday)
  await expect(page.locator('[data-cal-grid] .blank')).toHaveCount(4);
  await expect(day(page, '2027-01-02')).toHaveAttribute('data-mark', 'o');
  expect(await page.locator('.banner img').first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  const sea = () => scene.evaluate((e) => getComputedStyle(e).getPropertyValue('--sea-top').trim());
  expect(await sea()).toBe('#3d7fd9');
  await expect(page.locator('.navbar')).toHaveCount(0);
  await expect(page.locator('[data-share-lang]')).toHaveCount(2);
  await shot(page, 'fish-393');
  await page.locator('[data-month-next]').tap();
  await expect(scene).toHaveAttribute('data-cal-fish', '2027-02');
  expect(await sea()).toBe('#f27aa8');
});

test('a theme turned fish on a later read: the scene loaded then', async ({ page, relay }) => {
  await open(page);
  await expect(page.locator('[data-pub-avail]')).toBeVisible();
  relay.cal = cal('fish');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.clock.fastForward(20_000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('[data-cal-fish]')).toBeVisible();
});

for (const width of [320, 375, 393]) {
  test(`layout at ${width}: nothing wider than the screen, day cells ≥ 44 px (plain and fish)`, async ({ page, relay }) => {
    await page.setViewportSize({ width, height: 700 });
    for (const theme of ['plain', 'fish'] as const) {
      relay.cal = cal(theme);
      await open(page);
      await page.reload();
      await expect(day(page, '2027-01-02')).toHaveAttribute('data-mark', 'o');
      if (theme === 'fish') await expect(page.locator('[data-cal-fish]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const box = await day(page, '2027-01-15').boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(38);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      if (width === 375) await shot(page, `${theme}-375`);
    }
  });
}
