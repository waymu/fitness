// The launch's wait for the week (AppShell's `!week.view`: the phone's cache, ~250 ms on the phones) is the bare sea,
// no しずえ: ui/NookScreen's busy screen draws its figure and line only after BUSY_AFTER_MS (1.5 s), a real wait's
// (review 11-24 T8: her flash before the island). Held here by the demo's backend chunk, till the test has seen it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';

/** The demo backend's chunk in this build (the client manifest), its answer held till the returned release. (Never a
 *  set time after a goto's `load`: WebKit holds a page's load event for a dynamic import in flight, so on a slow runner,
 *  where the shell asks for this chunk before the page's own load is done, the goto came back only once the hold was
 *  over and the busy screen gone: the WebKit tier's toBeAttached failures, 12-18 on. Hence goto's `commit` too.) */
async function holdWeek(page: Page): Promise<() => void> {
  const m = JSON.parse(readFileSync(join(import.meta.dirname, '..', '.svelte-kit', 'output', 'client', '.vite', 'manifest.json'), 'utf8')) as Record<string, { file: string }>;
  const file = m['src/lib/store/demo/backend.ts'].file;
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(`**/${file}`, async (r) => {
    await held;
    await r.continue();
  });
  return release;
}

const busy = (page: Page) => page.locator('.nook-screen[aria-busy]');

test('a short wait: the sea, then the island, no しずえ', async ({ page }) => {
  const release = await holdWeek(page);
  await page.goto('?demo', { waitUntil: 'commit' });
  await expect(busy(page)).toBeAttached();
  await expect(busy(page).locator('img, p')).toHaveCount(0);
  release();
  await islandUp(page);
  await expect(busy(page)).toHaveCount(0);
});

test('a long wait: しずえ and the line after 1.5 s', async ({ page }) => {
  const release = await holdWeek(page);
  await page.goto('?demo', { waitUntil: 'commit' });
  await expect(busy(page)).toBeAttached();
  await expect(busy(page).locator('p')).toHaveCount(0);
  await expect(busy(page).locator('p')).toBeVisible({ timeout: 3000 });
  release();
  await islandUp(page);
});
