// The friends' page of a 空き予定 calendar (docs/calendar.md "The friends' page", src/pub/calendar/AvailPage.svelte):
// umeway/ume's page, read-only, always Japanese. 梅田のスケジュール on the sign and the greeting's bubble (none without a
// name); ‹ 2027年1月 › within the calendar's months, the legend, ○ and ✕ in the grid (no button, no name), each day read
// out as ume's (「1月1日（金） 元日：未回答」), ○ n日・× n日, 今日, the month's holidays; no 日本 | EN, an English browser
// too; nothing written or kept. Fish: the sea, the banner's two fish, a fish a day, flowers outside the month, the sea
// and the browser's theme-color following the month; a theme turned off on a later read (on: at the next opening). The layout at 320/375/393:
// nothing wider than the screen, the day cells at least 44 px tall. The relay is mocked (any other host fails the test),
// the clock fixed on Tue 2027-01-05.
import { expect, test as base, type Page } from '@playwright/test';
import type { CalData } from '../src/lib/contract/calendar.ts';
import { seaOf } from '../src/lib/calendar/avail.ts';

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

test('plain: 梅田のスケジュール and the greeting; the month, the legend, ○ and ✕ read out as ume’s; ○ n日・× n日 and 今日; the holidays; no 日本 | EN; nothing written or kept', async ({ page, relay }) => {
  await open(page);
  const board = page.locator('[data-pub-type="avail"] [data-cal-board]');
  await expect(board).toHaveAttribute('data-mode', 'view');
  await expect(page).toHaveTitle('梅田のスケジュール');
  await expect(page.locator('.sign')).toHaveText('梅田のスケジュール');
  await expect(page.locator('[data-cal-hi]')).toHaveText('陽菜、会いたいよ！');
  await expect(page.locator('[data-cal-fish], .banner img, .day-fish')).toHaveCount(0);
  await expect(page.locator('[data-month]')).toHaveText('2027年1月');
  await expect(page.locator('[data-month-prev]')).toBeDisabled();
  await expect(page.locator('[data-cal-key]')).toHaveText('：参加できる ：参加できない ：未回答');
  await expect(day(page, '2027-01-02')).toHaveAttribute('data-mark', 'o');
  await expect(day(page, '2027-01-05')).toHaveAttribute('data-mark', 'x');
  await expect(day(page, '2027-01-05')).toHaveAttribute('aria-label', '1月5日（火）：参加できない');
  await expect(day(page, '2027-01-05')).toHaveAttribute('aria-current', 'date');
  await expect(day(page, '2027-01-02')).toHaveAttribute('aria-label', '1月2日（土）：参加できる');
  await expect(day(page, '2027-01-01')).toHaveAttribute('aria-label', '1月1日（金） 元日：未回答');
  await expect(page.locator('[data-cal-grid] button')).toHaveCount(0);
  await expect(page.locator('[data-cal-grid]')).not.toContainText('わたしたち');
  await expect(page.locator('[data-cal-sum]')).toHaveText('○ 5日・× 3日');
  await expect(page.locator('[data-cal-holidays]')).toHaveText('祝日：1日 元日・11日 成人の日');
  await expect(page.locator('[data-cal-today]')).toHaveCount(0);
  await expect(page.locator('[data-share-lang], .navbar')).toHaveCount(0);
  await shot(page, 'plain-393');
  await page.locator('[data-month-next]').tap();
  await expect(page.locator('[data-month]')).toHaveText('2027年2月');
  await expect(page.locator('[data-month-next]')).toBeDisabled();
  await expect(page.locator('[data-cal-sum]')).toHaveText('○ 28日・× 0日');
  await expect(page.locator('[data-cal-holidays]')).toHaveText('祝日：11日 建国記念の日・23日 天皇誕生日');
  await page.locator('[data-cal-today]').tap();
  await expect(page.locator('[data-month]')).toHaveText('2027年1月');
  expect(await page.evaluate(() => Object.keys(localStorage).length)).toBe(0);
  expect(relay.reads).toBe(1);
});

test('without a name, no bubble; a month with nothing marked says so', async ({ page, relay }) => {
  relay.cal = { ...cal('plain', ''), marks: {} };
  await open(page);
  await expect(page.locator('.sign')).toHaveText('梅田のスケジュール');
  await expect(page.locator('[data-cal-hi]')).toHaveCount(0);
  await expect(page.locator('[data-cal-sum]')).toHaveText('今月はまだ未回答です');
});

test.describe('an English browser', () => {
  test.use({ locale: 'en-US' });
  test('the page is Japanese all the same', async ({ page, relay }) => {
    void relay;
    await open(page);
    await expect(page.locator('[data-cal-hi]')).toHaveText('陽菜、会いたいよ！');
    await expect(page.locator('[data-cal-key]')).toContainText('参加できる');
    await expect(day(page, '2027-01-05')).toHaveAttribute('aria-label', '1月5日（火）：参加できない');
    await expect(page.locator('[data-month-prev]')).toHaveAttribute('aria-label', '前の月');
  });
});

test('fish: the sea, the banner’s two fish either side of the sign, a fish a day, flowers outside the month; the colours follow the month', async ({ page, relay }) => {
  relay.cal = cal('fish');
  await open(page);
  const board = page.locator('[data-cal-fish]');
  await expect(board).toHaveAttribute('data-cal-fish', '2027-01');
  await expect(page.locator('.sign')).toHaveText('梅田のスケジュール');
  await expect(page.locator('.speech[data-cal-hi]')).toHaveText('陽菜、会いたいよ！');
  await expect(page.locator('.banner img')).toHaveCount(2);
  await expect(page.locator('[data-cal-grid] [data-day] img')).toHaveCount(31);
  // (2027-01-01 a Friday: four days of December before it, each a flower; the 31st a Sunday)
  await expect(page.locator('[data-cal-grid] .day-blank svg')).toHaveCount(4);
  await expect(day(page, '2027-01-02')).toHaveAttribute('data-mark', 'o');
  expect(await page.locator('.banner img').first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  const sea = () => board.evaluate((e) => getComputedStyle(e).getPropertyValue('--sea-top').trim());
  const themeColor = () => page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content);
  expect(await sea()).toBe(seaOf('2027-01')[0]);
  expect(await themeColor()).toBe(seaOf('2027-01')[0]);
  await shot(page, 'fish-393');
  await page.locator('[data-month-next]').tap();
  await expect(board).toHaveAttribute('data-cal-fish', '2027-02');
  expect(await sea()).toBe(seaOf('2027-02')[0]);
  expect(await themeColor()).toBe(seaOf('2027-02')[0]);
});

test('a theme turned fish on a later read: the fish at the next opening; turned off, plain at once', async ({ page, relay }) => {
  await open(page);
  await expect(page.locator('[data-cal-board]')).toBeVisible();
  const reread = async (n: number) => {
    await page.clock.fastForward(20_000);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => relay.reads).toBe(n);
  };
  relay.cal = cal('fish');
  await reread(2);
  await expect(page.locator('[data-cal-fish]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.day-fish')).toHaveCount(31);
  relay.cal = cal('plain');
  await reread(4);
  await expect(page.locator('[data-cal-fish], .day-fish')).toHaveCount(0);
});

for (const width of [320, 375, 393]) {
  test(`layout at ${width}: nothing wider than the screen, day cells ≥ 44 px tall (plain and fish)`, async ({ page, relay }) => {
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
