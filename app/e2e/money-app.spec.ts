// お金's own app (/money/, docs/finance.md "The /money app"): bare (no island chunk, no three.js), its own manifest; the
// demo's ledger at the pinned day; the guest refused (メンバー専用); long text and the largest amounts at 320 and 393
// px; on a record of its own (e2e/record.ts, the relay's real code): a one-time code from the island pairs it, and an
// add made with the relay out of reach waits in the queue (保存中…) and goes once it's back; the pairing's refusals
// (busy, a wrong key, the guest's); a key rotated: the code screen says why and keeps what waits; in a browser tab, another person's island key replaced only when they say so; a paired launch opens on its copy, offline too; two phones recording one month's
// cost are one entry; a refused op is said (an add refused for its category opens its form again; in the island's sheet too, in お金's language while it shows, the island's
// once it closed; an island banner over お金 the island's, each read in its own `lang`); 設定's code and its 5 minutes;
// 設定 → 言語, お金's own (the island's apart, both ways). The store's rules behind these (the
// pairing's replies, paging, epochs, この端末を外す in the home-screen app): components/finance/standalone.svelte.test.ts.
// WebKit taps, Chromium clicks.
import { expect, howOf, test, type Browser, type How, type Locator, type Page } from './fixtures.ts';
import { newRecord } from './record.ts';
import { islandUp } from './island.ts';
import { fromMenu } from './hud.ts';
import { KEY_OF, RELAY_ORIGIN } from './relay.ts';
import { DESK, cell, openDesk } from './moneyDesk.ts';
import { editSaysSave, formOpensAtItsTop } from './moneyForm.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DATE = '2026-11-20T12:00';
let how: How = 'click';
const press = (l: Locator) => l[how]();
test.beforeEach(({}, info) => void (how = howOf(info.project.name)));
/** A phone on `record` as `who` (key: false: not paired yet), its page. */
async function phone(browser: Browser, record: ReturnType<typeof newRecord>, who: 'A' | 'B' | 'G', opts: { key?: boolean; width?: number } = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width ?? 393, height: 852 }, hasTouch: true });
  await record.pair(ctx, who, { key: opts.key ?? true });
  return { ctx, page: await ctx.newPage() };
}
const ready = (page: Page) => expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();

/** Every script the page asked for. */
function scripts(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => void (r.resourceType() === 'script' && urls.push(r.url())));
  return urls;
}

test("/money/ loads bare: お金's manifest, its ledger, never an island chunk nor three.js", async ({ page }) => {
  const js = scripts(page);
  await page.goto(`money/?demo&date=${DATE}`);
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめからもらう分は[¥￥][\d,]+$/);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /\/money\/manifest\.webmanifest$/);
  await expect(page).toHaveTitle('お金');
  await page.waitForLoadState('networkidle');
  expect(js.filter((u) => /three\.module|Island3D|AppShell|IslandScene|maplibre/.test(u))).toEqual([]);
  // (its first load's bytes are the build's check: scripts/load-budget.ts /money)
  expect(js.length).toBeGreaterThan(5);
});

test('支出を追加 raises the keyboard: a field holds the focus by the tap’s end (iOS raises it only for a focus in the tap), then 金額', async ({ page }) => {
  await page.goto(`money/?demo&date=${DATE}`);
  await ready(page);
  await page.evaluate(() => addEventListener('click', () => ((window as unknown as { atTap: string }).atTap = document.activeElement?.tagName ?? ''), { once: true }));
  await press(page.locator('[data-fin-add]'));
  expect(await page.evaluate(() => (window as unknown as { atTap: string }).atTap)).toBe('INPUT');
  await expect(page.locator('[data-fin-field="amt"]')).toBeFocused();
});

test('the form opens at its top, 金額 focused; 追加 in its title bar, sunk until an amount is typed; an edit’s verb is 保存', async ({ page }) => {
  await page.goto(`money/?demo&date=${DATE}`);
  await ready(page);
  await formOpensAtItsTop(page, press);
  await editSaysSave(page, press, page.locator('[data-fin-entry="edemo-2026-11-18"]'));
});

test('the shell’s first frame (before any script): the band and 支出を追加 where the app draws them; gone once the app is in', async ({ page }) => {
  const box = (sel: string) => page.locator(sel).first().evaluate((el) => (({ x, y, width, height }) => [x, y, width, height].map(Math.round))(el.getBoundingClientRect()));
  // the scripts held back: the skeleton alone
  await page.route('**/*.js', (r) => r.abort());
  await page.goto(`money/?demo&date=${DATE}`);
  await expect(page.locator('[data-money-skel]')).toBeVisible();
  const skel = { band: await box('[data-money-skel] .h'), add: await box('[data-money-skel] .add') };
  await page.unroute('**/*.js');
  await page.goto(`money/?demo&date=${DATE}`);
  await ready(page);
  await expect(page.locator('[data-money-skel]')).toHaveCount(0);
  expect(skel).toEqual({ band: await box('.app__header'), add: await box('[data-fin-add]') });
});

test('/money without its slash ends on /money/ (the manifest scope)', async ({ page }) => {
  await page.goto(`money?demo&date=${DATE}`);
  await expect(page.locator('[data-money]')).toBeVisible();
  expect(new URL(page.url()).pathname).toMatch(/\/money\/$/);
});

test('the guest is refused: メンバー専用, no rows, no ＋; who may, in お金’s palette, and the way back to the island', async ({ page }) => {
  await page.goto(`money/?demo&as=G&date=${DATE}`);
  const card = page.locator('[data-fin-members]');
  await expect(card).toContainText('メンバー専用');
  await expect(card).toContainText('お金はウェイとうめだけが使えます');
  await expect(page.locator('[data-fin-entry], [data-fin-add], [data-fin-balance]')).toHaveCount(0);
  // お金's surface (fin-palette.css --f-surface), never the island's cream card
  expect(await card.locator('.fcard').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
  const back = card.locator('[data-fin-members-back]');
  await expect(back).toHaveText('島に戻る');
  expect(new URL((await back.getAttribute('href'))!, page.url()).pathname).toMatch(/\/$/);
  expect(new URL((await back.getAttribute('href'))!, page.url()).pathname).not.toContain('money');
});

test('a one-time code pairs it; an add with the relay out of reach waits (保存中…) and goes once it is back', async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
  await record.pair(ctx, 'A', { key: false });
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-fin-pair="code"]')).toBeVisible();
  // a wrong code first, then the member's own
  await page.locator('[data-fin-pair-field]').fill('ABCD-EFGH');
  await press(page.locator('[data-fin-pair-go]'));
  await expect(page.locator('[data-fin-pair-msg]')).toHaveText('コードが違うか、期限切れです');
  await page.locator('[data-fin-pair-field]').fill(record.paircode('A').toLowerCase());
  await press(page.locator('[data-fin-pair-go]'));
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('island.me'))).toBe('"A"');
  // the relay gone: the add shows at once, saving, and waits in the queue
  record.offline(true);
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('777');
  await press(page.locator('[data-fin-cat="食費"]'));
  await press(page.locator('[data-fin-save]'));
  const saving = page.locator('[data-fin-entry][data-fin-pending]');
  await expect(saving).toHaveCount(1);
  const row = page.locator(`[data-fin-entry="${await saving.getAttribute('data-fin-entry')}"]`);
  await expect(row).toContainText(/[¥￥]777/);
  await expect(row).toContainText('保存中…');
  await expect(row.locator('[data-fin-edit]')).toHaveCount(0);
  await expect(row.locator('[data-fin-delete]')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('island.queue') ?? '[]').filter((e: { type: string }) => e.type === 'fin_e').length)).toBe(1);
  // この端末を外す now would lose it: its question says how many are still 保存中; キャンセル keeps everything
  await press(page.locator('[data-fin-settings]'));
  await press(page.locator('[data-fin-unpair]'));
  await expect(page.locator('[data-fin-confirm]')).toContainText('1件');
  await press(page.locator('[data-confirm-no]'));
  await press(page.locator('[data-fin-sheet="money.settings"] [data-nav-close]'));
  await expect(page.locator('[data-fin-settings-sheet]')).toHaveCount(0);
  // a long time without signal: its wait grown to minutes (queue.ts RETRY, up to 5 min), as ~8 minutes offline leave it
  // (set again until no try in flight overwrote it with a short one)
  await expect.poll(() => page.evaluate(() => {
    const q = JSON.parse(localStorage.getItem('island.queue') ?? '[]') as { type: string; tries: number; nextAt: number }[];
    const far = Date.now() + 240_000, op = q.find((e) => e.type === 'fin_e')!;
    if (op.nextAt > far - 30_000) return true;
    localStorage.setItem('island.queue', JSON.stringify(q.map((e) => (e === op ? { ...e, tries: 9, nextAt: far } : e))));
    return false;
  })).toBe(true);
  // back: it goes at once (the phone's online event cuts the wait short: never minutes more of 保存中…), the record
  // keeps it, the row settles
  record.offline(false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(row).not.toHaveAttribute('data-fin-pending', 'true');
  expect(record.sent.filter((s) => s.type === 'fin_e' && s.ok && s.data.amt === 777)).toHaveLength(1);
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめからもらう分は[¥￥]388$/);
  // 設定 → この端末を外す: back to the pairing, the money gone. A browser tab shares the island's storage: its key stays
  // (the island signed in as it was), the page asks for a code again, a reload too (standalone.svelte.ts unpair)
  await press(page.locator('[data-fin-settings]'));
  await press(page.locator('[data-fin-unpair]'));
  await press(page.locator('[data-confirm-yes]'));
  await expect(page.locator('[data-fin-pair]')).toBeVisible();
  const kept = () => page.evaluate(() => [localStorage.getItem('island.key'), JSON.parse(localStorage.getItem('island.queue') ?? '[]').length, localStorage.getItem('island.moneyOff')]);
  expect(await kept()).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/), 0, '1']);
  await page.reload();
  await expect(page.locator('[data-fin-pair]')).toBeVisible();
  await ctx.close();
});

test('a key rotated (the lost-phone runbook): the add is kept, the code screen says why, and a new code sends it', async ({ browser }) => {
  const record = newRecord();
  const { ctx, page } = await phone(browser, record, 'A');
  await page.goto('money/');
  await ready(page);
  // the record no longer knows this phone's key: every keyed request answered unauthorized by the record itself
  await page.route(`${RELAY_ORIGIN}/api`, (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as { key?: string };
    return route.fallback(body.key ? { postData: JSON.stringify({ ...body, key: 'f'.repeat(64) }) } : {});
  });
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('640');
  await press(page.locator('[data-fin-cat="食費"]'));
  await press(page.locator('[data-fin-save]'));
  // the code screen, saying why and that the add waits (never この端末を外す, which drops it)
  await expect(page.locator('[data-fin-pair-rekey]')).toContainText('この端末のキーが使えなくなりました');
  await expect(page.locator('[data-fin-pair-rekey]')).toContainText('1件');
  expect(record.sent.filter((s) => s.type === 'fin_e')).toEqual([expect.objectContaining({ ok: false })]);
  // the new key (a code from the other phone): the same member, so the add goes, once
  await page.unroute(`${RELAY_ORIGIN}/api`);
  await page.locator('[data-fin-pair-field]').fill(record.paircode('A'));
  await press(page.locator('[data-fin-pair-go]'));
  await ready(page);
  await expect.poll(() => record.sent.filter((s) => s.type === 'fin_e' && s.ok && s.data.amt === 640).length).toBe(1);
  const id = String(record.sent.find((s) => s.type === 'fin_e' && s.ok)!.data.id);
  await expect(page.locator('[data-fin-entry][data-fin-pending]')).toHaveCount(0);
  await expect(page.locator(`[data-fin-entry="${id}"]`)).toContainText(/[¥￥]640/);
  await ctx.close();
});

test("a browser tab holding the other member's island key: a code asks before replacing it; refused, the island's key and queue stay", async ({ browser }) => {
  const record = newRecord();
  const { ctx, page } = await phone(browser, record, 'A', { key: false });
  await page.goto('money/');
  // the island signed in as ウェイ in this browser, an island event unsent, the お金 page let go (この端末を外す)
  await page.evaluate((key) => {
    localStorage.setItem('island.key', key);
    localStorage.setItem('island.me', '"A"');
    localStorage.setItem('island.moneyOff', '1');
    localStorage.setItem('island.queue', JSON.stringify([{ id: 'i1', type: 'tally', data: { date: '2026-11-20' }, queuedAt: 1, tries: 0, nextAt: 0 }]));
  }, KEY_OF.A);
  await page.reload();
  const island = () => page.evaluate(() => [localStorage.getItem('island.key'), localStorage.getItem('island.me'), JSON.parse(localStorage.getItem('island.queue') ?? '[]').length]);
  await page.locator('[data-fin-pair-field]').fill(record.paircode('B'));
  await press(page.locator('[data-fin-pair-go]'));
  // (asked on お金's own sheet, in its words: never the browser's confirm())
  await expect(page.locator('[data-fin-confirm]')).toContainText('ウェイのキー');
  await press(page.locator('[data-confirm-no]'));
  await expect(page.locator('[data-fin-pair-msg]')).toHaveText('置き換えませんでした。このブラウザの島のキーはそのままです');
  await expect(page.locator('[data-fin-confirm]')).toHaveCount(0);
  expect(await island()).toEqual([KEY_OF.A, '"A"', 1]);
  // said yes: うめ's, the other person's unsent island event dropped with the key
  await page.locator('[data-fin-pair-field]').fill(record.paircode('B'));
  await press(page.locator('[data-fin-pair-go]'));
  await press(page.locator('[data-confirm-yes]'));
  await ready(page);
  expect(await island()).toEqual([KEY_OF.B, '"B"', 0]);
  await ctx.close();
});

test('one key for both widths: paired on the desk (on the device), narrowed it is ready; この端末を外す narrow, widened the desk asks for a code; the island’s key kept', async ({ browser }) => {
  const record = newRecord();
  // (a desktop browser's window resized: never a phone's)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  await record.pair(ctx, 'A', { key: false });
  const page = await ctx.newPage();
  await page.goto('money/');
  await page.getByRole('checkbox', { name: /This session only/ }).uncheck();
  await page.locator('[data-pair-code]').fill(record.paircode('A'));
  await page.locator('[data-desk-pair]').getByRole('button', { name: 'Connect' }).click();
  await expect(page.locator('[data-desk="ready"]')).toBeVisible();
  // (the desk in English, the phone's view back in Japanese once narrowed)
  await expect(page.locator('[data-desk] h1')).toHaveText('お金の管理 · Money');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.setViewportSize({ width: 393, height: 852 });
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('data-fin-say', /^(精算ずみ|うめ)/);
  // この端末を外す (設定, then its confirm), then wide again: the desk asks too
  await page.locator('[data-fin-settings]').click();
  await page.locator('[data-fin-unpair]').click();
  await page.locator('[data-confirm-yes]').click();
  await expect(page.locator('[data-fin-pair]')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('[data-desk-pair]')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('island.key'), localStorage.getItem('island.moneyOff')])).toEqual([KEY_OF.A, '1']);
  // このセッションだけ (the default) over the island's key of the same person: that key, so ready narrow too
  await page.locator('[data-pair-code]').fill(record.paircode('A'));
  await page.locator('[data-desk-pair]').getByRole('button', { name: 'Connect' }).click();
  await expect(page.locator('[data-desk="ready"]')).toBeVisible();
  await page.setViewportSize({ width: 393, height: 852 });
  await ready(page);
  await ctx.close();
});

test('an op the record refuses is said (保存できませんでした), not left looking saved', async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
  await record.pair(ctx, 'A');
  // (an op the record can't take, waiting in this phone's queue as the page opens: an amount of 0)
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const data = { id: 'e-refused', k: 'x', d: '2026-11-20', amt: 0, payer: 'A', ps: 5000, desc: '', cat: 'Groceries' };
    localStorage.setItem('island.queue', JSON.stringify([{ id: 'q-refused', type: 'fin_e', data, queuedAt: 1, tries: 0, nextAt: 0 }]));
  });
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await expect(page.locator('.banner[role="status"]')).toContainText('保存できませんでした。');
  expect(record.sent.filter((s) => s.type === 'fin_e' && !s.ok)).toHaveLength(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('island.queue') ?? '[]').length)).toBe(0);
  await ctx.close();
});

test('adds the record refuses for their category (Settings renamed it while the phone was offline): said, each one\'s form open again in turn on what was typed, a category to pick', async ({ browser }) => {
  const record = newRecord();
  record.event('A', 'fin_c', { id: 'cfg', cats: ['食費', '外食'], split: { A: 5000, B: 5000 }, notes: [] });
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
  await record.pair(ctx, 'A');
  // (two adds made offline under the old name, waiting in this phone's queue as the page opens)
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const data = { id: 'e-recat', k: 'x', d: '2026-11-20', amt: 1500, payer: 'A', ps: 5000, desc: 'パン', cat: '食料品' };
    const two = { ...data, id: 'e-recat2', amt: 800, desc: '牛乳' };
    localStorage.setItem('island.queue', JSON.stringify([data, two].map((d, i) => ({ id: `q-recat${i}`, type: 'fin_e', data: d, queuedAt: 1 + i, tries: 0, nextAt: 0 }))));
  });
  const page = await ctx.newPage();
  await page.goto('money/');
  const banner = page.locator('.banner[role="status"]'), save = page.locator('[data-fin-save]');
  await expect(banner).toContainText('カテゴリーが変わっていたため');
  // its 6 s banner stands over the form's bar (ui/Sheet's verb bar is a toast floor), never on 保存: a tap there saves
  // at once, it doesn't hold the banner. (Measured first, while the banner is surely up: its 6 s run from the flush, and
  // the checks after this would race them on a loaded shard)
  await expect.poll(() => save.evaluate((b) => {
    const n = document.querySelector('.banner[role="status"]')?.getBoundingClientRect();
    if (!n) return 'no banner';
    const s = b.getBoundingClientRect();
    return { clear: n.bottom <= s.top, hit: b.contains(document.elementFromPoint(s.x + s.width / 2, s.y + s.height / 2)) };
  })).toEqual({ clear: true, hit: true });
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue('1,500');
  await expect(page.locator('[data-fin-field="desc"]')).toHaveValue('パン');
  await expect(page.locator('[data-fin-cat="食料品"]')).toHaveCount(0);
  await press(page.locator('[data-fin-cat="外食"]'));
  await press(save);
  // the second, as the first's form closes
  await expect(page.locator('[data-fin-field="desc"]')).toHaveValue('牛乳');
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue('800');
  await press(page.locator('[data-fin-cat="外食"]'));
  await press(page.locator('[data-fin-save]'));
  await expect.poll(() => record.sent.filter((s) => s.type === 'fin_e' && s.ok).map((s) => [s.data.id, s.data.cat, s.data.amt]).sort()).toEqual([['e-recat', '外食', 1500], ['e-recat2', '外食', 800]]);
  await expect(page.locator('[data-fin-entry="e-recat"]')).toContainText(/[¥￥]1,500/);
  await expect(page.locator('[data-fin-entry="e-recat2"]')).toContainText(/[¥￥]800/);
  await expect(page.locator('[data-fin-entry^="e-recat"][data-fin-pending]')).toHaveCount(0);
  await ctx.close();
});

test("設定's pairing code: none while the relay is out of reach; after its 5 minutes 期限切れ, and another can be made", async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
  await record.pair(ctx, 'A');
  const page = await ctx.newPage();
  // (at the record's time: its device clock and Playwright's one clock, fixtures.ts pinnedClock)
  await page.clock.install({ time: record.now() });
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await press(page.locator('[data-fin-settings]'));
  // the relay out of reach: no code, said; back, one is made
  record.offline(true);
  await press(page.locator('[data-fin-mint]'));
  await expect(page.locator('[data-fin-mint-fail]')).toHaveText('今は発行できません。少し待ってからもう一度お試しください。');
  record.offline(false);
  await press(page.locator('[data-fin-mint]'));
  const code = page.locator('[data-fin-code]');
  await expect(code).toHaveAttribute('data-fin-code', /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  // still there just short of 5 minutes, gone at them
  await page.clock.runFor(5 * 60_000 - 5_000);
  await expect(code).toBeVisible();
  await page.clock.runFor(6_000);
  await expect(code).toHaveCount(0);
  await expect(page.locator('[data-fin-code-expired]')).toContainText('期限が切れました');
  await press(page.locator('[data-fin-mint]'));
  await expect(page.locator('[data-fin-code]')).toBeVisible();
  await expect(page.locator('[data-fin-code-expired]')).toHaveCount(0);
  await ctx.close();
});

/** お金's 言語 (localStorage island.money.locale) and the island's kept one (island.locale, as its pref). */
const langs = (page: Page) => page.evaluate(() => ({ money: localStorage.getItem('island.money.locale'), island: localStorage.getItem('island.locale') }));
/** お金's 設定 → 言語, `id`'s choice. */
const finLang = (page: Page, id: 'ja' | 'en') => page.locator(`[data-fin-sheet="money.settings"] [data-fin-lang="${id}"]`);
/** The island's 設定 → 言語 set to `l`, its sheet closed after. */
async function islandLang(page: Page, l: 'ja' | 'en') {
  await fromMenu(page, 'settings', how);
  await page.locator('dialog[open] select[data-pick="lang"]').selectOption(l);
  await expect(page.locator('html')).toHaveAttribute('lang', l);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open] [data-settings]')).toHaveCount(0);
}
/** A phone on its own record as A, the island's world unrendered (only its 設定 and お金 are read). */
async function paired(browser: Browser) {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
  await ctx.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await record.pair(ctx, 'A');
  return { record, ctx, page: await ctx.newPage() };
}
const localePrefs = (record: ReturnType<typeof newRecord>) => record.sent.filter((s) => s.type === 'pref' && s.data.key === 'locale' && s.ok).map((s) => s.data.value);

test('設定 → 言語 in the home-screen app: お金’s own, English at once and after a reload; the island’s language untouched, nothing sent', async ({ browser }) => {
  const { record, ctx, page } = await paired(browser);
  /** A screenshot (SHOTS set): the sheet settled, `show` centred in it. */
  async function shot(name: string, show?: Locator) {
    if (!process.env.SHOTS) return;
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
    await show?.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` });
  }
  await page.goto('money/');
  await ready(page);
  // the band: the balance, ↻ and ⚙ (no ＋: the page's 支出を追加 adds)
  await expect(page.locator('.app__header button')).toHaveCount(2);
  // (its first use keeps the app's language then: Japanese)
  const before = await langs(page);
  expect(before.money).toBe('"ja"');
  await press(page.locator('[data-fin-settings]'));
  const sheet = page.locator('[data-fin-sheet="money.settings"]');
  await expect(sheet.getByRole('radiogroup', { name: '言語' })).toBeVisible();
  await expect(finLang(page, 'ja').locator('input')).toBeChecked();
  await shot('settings-ja', sheet.getByRole('radiogroup', { name: '言語' }));
  await press(finLang(page, 'en'));
  await expect(sheet.locator('.navbar h2')).toHaveText('Settings');
  await expect(sheet.getByRole('radiogroup', { name: 'Language' })).toBeVisible();
  await expect(sheet.locator('[data-nav-close]')).toHaveAccessibleName('Close');
  await expect(finLang(page, 'en').locator('input')).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await shot('settings-en', sheet.getByRole('radiogroup', { name: 'Language' }));
  // this device's お金 only: the island's kept language as it was
  expect(await langs(page)).toEqual({ money: '"en"', island: before.island });
  // kept: a launch opens in English
  await page.reload();
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('[data-fin-settings]')).toHaveAccessibleName('Settings');
  await expect(page.locator('[data-fin-add]')).toHaveText('Add an expense');
  await expect(page.locator('.month-nav__label')).toHaveText(/^[A-Z][a-z]+( \d{4})?$/);
  // the island stays Japanese: its 設定 reads 日本語; no language pref was sent
  await page.goto('');
  await islandUp(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await fromMenu(page, 'settings', how);
  await expect(page.locator('dialog[open] select[data-pick="lang"]')).toHaveValue('ja');
  expect(localePrefs(record)).toEqual([]);
  expect((await langs(page)).money).toBe('"en"');
  await ctx.close();
});

test('お金’s first use keeps the app’s language then (the island’s English: お金 in English); the island’s switch after never moves it', async ({ page }) => {
  await page.addInitScript(() => localStorage.getItem('island.locale') ?? localStorage.setItem('island.locale', '"en"'));
  await page.goto(`money/?demo&date=${DATE}`);
  await ready(page);
  await expect(page.locator('[data-fin-add]')).toHaveText('Add an expense');
  expect(await langs(page)).toEqual({ money: '"en"', island: '"en"' });
  await page.evaluate(() => localStorage.setItem('island.locale', '"ja"'));
  await page.reload();
  await ready(page);
  await expect(page.locator('[data-fin-add]')).toHaveText('Add an expense');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('the island and お金 each keep their own language: neither switch moves the other, open or after a reload', async ({ browser }) => {
  const { record, ctx, page } = await paired(browser);
  const money = page.locator('dialog[open] [data-money]');
  const openMoney = async () => (await fromMenu(page, 'money', how), await expect(money).toBeVisible());
  const closeMoney = async () => (await press(page.locator('[data-fin-close]')), await expect(money).toHaveCount(0));
  await page.goto('');
  await islandUp(page);
  // お金's first use: the island's Japanese, kept
  await openMoney();
  await expect(page.locator('[data-fin-add]')).toHaveText('支出を追加');
  await closeMoney();
  expect((await langs(page)).money).toBe('"ja"');
  // the island in English: お金 stays Japanese, the ui parts in it too (its ✕), its dialog's name
  await islandLang(page, 'en');
  await openMoney();
  await expect(money).toHaveAttribute('lang', 'ja');
  await expect(page.getByRole('dialog', { name: 'お金' })).toHaveAttribute('lang', 'ja');
  await expect(page.locator('[data-fin-add]')).toHaveText('支出を追加');
  await expect(page.locator('[data-fin-close]')).toHaveAccessibleName('お金を閉じる');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  // お金 set to English in its sheet: the island stays English
  await press(page.locator('[data-fin-settings]'));
  await press(finLang(page, 'en'));
  await expect(page.locator('[data-fin-sheet="money.settings"] .navbar h2')).toHaveText('Settings');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-fin-add]')).toHaveText('Add an expense');
  await closeMoney();
  // the island back to 日本語: お金 stays English, its sheets' ui parts too; the page's language the island's
  await islandLang(page, 'ja');
  await openMoney();
  await expect(money).toHaveAttribute('lang', 'en');
  await expect(page.locator('[data-fin-add]')).toHaveText('Add an expense');
  await expect(page.locator('[data-fin-close]')).toHaveAccessibleName('Close Money');
  await expect(page.locator('.month-nav__label')).toHaveText(/^[A-Z][a-z]+( \d{4})?$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  // (its dialog named in お金's language, read as it: Sheet's `lang`)
  await expect(page.getByRole('dialog', { name: 'Money' })).toHaveAttribute('lang', 'en');
  await press(page.locator('[data-fin-settings]'));
  await expect(page.locator('[data-fin-sheet="money.settings"] [data-nav-close]')).toHaveAccessibleName('Close');
  await page.keyboard.press('Escape');
  await closeMoney();
  expect(await langs(page)).toEqual({ money: '"en"', island: '"ja"' });
  // after a reload: the island Japanese, お金 English
  await page.reload();
  await islandUp(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await fromMenu(page, 'settings', how);
  await expect(page.locator('dialog[open] select[data-pick="lang"]')).toHaveValue('ja');
  await page.keyboard.press('Escape');
  await openMoney();
  await expect(page.locator('[data-fin-add]')).toHaveText('Add an expense');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  // the record's language pref: the island's two switches only, none of お金's (polled: the last one's send may still
  // be on its way, as the page reads Japanese at once)
  await expect.poll(() => localePrefs(record)).toEqual(['en', 'ja']);
  await ctx.close();
});

test('お金 kept in English, its English not loadable (offline, none cached): Japanese throughout, strings, dates and lang alike', async ({ browser }) => {
  const { ctx, page } = await paired(browser);
  await page.addInitScript(() => localStorage.setItem('island.money.locale', '"en"'));
  // (お金's English chunk out of reach: lib/i18n/money.ts's money.en.json)
  await page.route(/\/chunks\/en-money\.[^/]+\.js$/, (r) => r.abort('internetdisconnected'));
  await page.goto('');
  await islandUp(page);
  await fromMenu(page, 'money', how);
  const money = page.locator('dialog[open] [data-money]');
  await expect(money).toBeVisible();
  await expect(page.locator('[data-fin-add]')).toHaveText('支出を追加');
  await expect(money).toHaveAttribute('lang', 'ja');
  await expect(page.getByRole('dialog', { name: 'お金' })).toHaveAttribute('lang', 'ja');
  await expect(page.locator('[data-fin-close]')).toHaveAccessibleName('お金を閉じる');
  await expect(page.locator('.month-nav__label')).toHaveText(/月/);
  expect((await langs(page)).money).toBe('"en"');
  await ctx.close();
});

/** The record refuses every op `which` picks from now on, as it would a stale or malformed one. */
const refuse = (record: ReturnType<typeof newRecord>, which: (type: string) => boolean) =>
  record.tamper((body, reply) => body.action !== 'events' || !Array.isArray(reply.results) ? reply
    : { ...reply, results: (reply.results as unknown[]).map((x, i) => which(String((body.events as { type: string }[])[i]?.type)) ? { ok: false, error: 'bad_request' } : x) });
const isFin = (type: string) => type.startsWith('fin_');
/** The relay's reply to each `events` send holding an op `which` picks, held till `release()` (`reached`: the first
 *  came); every other request as the record answers it. */
async function holdSends(page: Page, which: (type: string) => boolean) {
  let release!: () => void, came!: () => void;
  const gate = new Promise<void>((r) => (release = r)), reached = new Promise<void>((r) => (came = r));
  await page.route(`${RELAY_ORIGIN}/**`, async (route) => {
    let body: { action?: string; events?: { type: string }[] } = {};
    try {
      body = JSON.parse(route.request().postData() ?? '{}');
    } catch { /* not JSON */ }
    if (body.action === 'events' && body.events?.some((e) => which(e.type))) (came(), await gate);
    await route.fallback();
  });
  return { reached, release };
}
/** An expense of 777 added in the open お金. */
async function addExpense(page: Page) {
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('777');
  await press(page.locator('[data-fin-cat]').first());
  await press(page.locator('[data-fin-save]'));
}

test('a お金 write the record refuses, in the island’s sheet, is said in お金’s language (English), the island’s Japanese', async ({ browser }) => {
  const { record, ctx, page } = await paired(browser);
  await page.addInitScript(() => localStorage.setItem('island.money.locale', '"en"'));
  refuse(record, isFin);
  await page.goto('');
  await islandUp(page);
  await fromMenu(page, 'money', how);
  await expect(page.locator('[data-fin-add]')).toHaveText('Add an expense');
  await addExpense(page);
  const banner = page.locator('.banner[role="status"]');
  await expect(banner).toContainText('Could not save that.');
  await expect(banner).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  expect(record.sent.filter((s) => s.type === 'fin_e').map((s) => s.ok)).toEqual([false]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('island.queue') ?? '[]').length)).toBe(0);
  await ctx.close();
});

test('a お金 refusal that comes after its sheet closed is the island’s banner: the island’s Japanese words, read as ja (never お金’s English)', async ({ browser }) => {
  const { record, ctx, page } = await paired(browser);
  await page.addInitScript(() => localStorage.setItem('island.money.locale', '"en"'));
  refuse(record, isFin);
  const held = await holdSends(page, isFin);
  await page.goto('');
  await islandUp(page);
  await fromMenu(page, 'money', how);
  await expect(page.locator('[data-fin-add]')).toHaveText('Add an expense');
  await addExpense(page);
  await held.reached;
  await press(page.locator('[data-fin-close]'));
  await expect(page.locator('dialog[open] [data-money]')).toHaveCount(0);
  held.release();
  const banner = page.locator('.banner[role="status"]');
  await expect(banner).toHaveText('あとでもう一度お試しください');
  await expect(banner).toHaveAttribute('lang', 'ja');
  await expect(banner.locator('button').first()).toHaveAccessibleName('閉じる');
  await expect.poll(() => record.sent.filter((s) => s.type === 'fin_e').map((s) => s.ok)).toEqual([false]);
  await ctx.close();
});

test('an island banner over お金 in English is the island’s Japanese, read as ja; お金’s own in it English, read as en', async ({ browser }) => {
  const { record, ctx, page } = await paired(browser);
  await page.addInitScript(() => localStorage.setItem('island.money.locale', '"en"'));
  // (the island's language pref refused, its reply held till お金 shows: the island's 保存 failure comes over お金)
  const isPref = (type: string) => type === 'pref';
  refuse(record, isPref);
  const held = await holdSends(page, isPref);
  await page.goto('');
  await islandUp(page);
  await islandLang(page, 'en');
  await held.reached;
  await islandLang(page, 'ja');
  await fromMenu(page, 'money', how);
  await expect(page.getByRole('dialog', { name: 'Money' })).toHaveAttribute('lang', 'en');
  held.release();
  const banner = page.locator('dialog[open] .banner[role="status"]');
  await expect(banner).toHaveText('あとでもう一度お試しください');
  await expect(banner).toHaveAttribute('lang', 'ja');
  await expect(banner.locator('button').first()).toHaveAccessibleName('閉じる');
  // お金's own banner in it: English, read as en
  // (both switches' prefs refused and said: the queue empty)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('island.queue') ?? '[]').length)).toBe(0);
  refuse(record, () => false);
  await addExpense(page);
  await expect(banner).toHaveText('Added');
  await expect(banner).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await ctx.close();
});

test('the pairing at 320px: each quoted name on one line, in the page’s own type (not the island’s display face)', async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true });
  await record.pair(ctx, 'A', { key: false });
  const page = await ctx.newPage();
  await page.goto('money/');
  const lead = page.locator('[data-fin-pair-lead]');
  await expect(lead).toBeVisible();
  const okane = lead.locator('.nb').first(); // 「お金」, the lead's first quoted name
  expect(await okane.evaluate((el) => el.textContent)).toBe('「お金」');
  // one line box: a span broken over two lines has two client rects
  expect(await okane.evaluate((el) => el.getClientRects().length)).toBe(1);
  expect(await lead.evaluate((el) => getComputedStyle(el).fontFamily)).not.toMatch(/Zen Maru|Fredoka/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pair-320-${test.info().project.name}.png` });
  await ctx.close();
});

test('the pairing’s refusals: busy says wait; a key the record doesn’t know is wrong; the guest’s key is メンバー専用', async ({ browser }) => {
  const record = newRecord();
  const { ctx, page } = await phone(browser, record, 'A', { key: false });
  await page.goto('money/');
  const field = page.locator('[data-fin-pair-field]'), go = page.locator('[data-fin-pair-go]'), msg = page.locator('[data-fin-pair-msg]');
  // the code typed loosely (lower case, no dash): shown ABCD-EFGH; the record busy (its tries a minute spent)
  record.tamper((body, reply) => (body.action === 'pairredeem' ? { ok: false, error: 'busy' } : reply));
  await field.fill(record.paircode('A').toLowerCase().replace('-', ''));
  await expect(field).toHaveValue(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await press(go);
  await expect(msg).toHaveText('今はつなげません。少し待ってからもう一度お試しください');
  await expect(field).not.toHaveValue(''); // (kept to try again)
  record.tamper(null);
  // the relay unreachable: said so (never silence), the code kept, the button given back
  await page.route('**/api', (route) => route.abort('internetdisconnected'));
  await press(go);
  await expect(msg).toHaveText('つながりません。インターネット接続を確かめて、もう一度お試しください');
  await expect(field).not.toHaveValue('');
  await expect(go).toBeEnabled();
  await page.unroute('**/api');
  // the key instead
  await press(page.locator('[data-fin-pair-swap]'));
  await expect(page.locator('[data-fin-pair="key"]')).toBeVisible();
  await field.fill('ab'.repeat(32));
  await press(go);
  await expect(msg).toHaveText('コードが違うか、期限切れです');
  await field.fill(KEY_OF.G);
  await press(go);
  await expect(page.locator('[data-fin-members]')).toContainText('メンバー専用');
  expect(await page.evaluate(() => localStorage.getItem('island.key'))).toBeNull();
  await ctx.close();
});

test('a paired launch: nothing yet is 精算ずみ and the empty card; ↻ brings うめ’s entry (its month opened); offline, it opens on its copy', async ({ browser }) => {
  const record = newRecord();
  const { ctx, page } = await phone(browser, record, 'A');
  await page.goto('money/');
  await ready(page);
  await expect(page.locator('[data-fin-say]')).toHaveText('精算ずみ');
  await expect(page.locator('[data-fin-empty]')).toBeVisible();
  // うめ's phone logs an October expense; ↻ reads it, and the ledger opens on the newest month that has any
  expect(record.event('B', 'fin_e', { id: 'e-oct', k: 'x', d: '2026-10-12', amt: 4_000, payer: 'B', ps: 5000, desc: 'スーパー', cat: '' })).toMatchObject({ ok: true });
  await press(page.locator('[data-fin-refresh]'));
  await expect(page.locator('[data-fin-month]')).toHaveAttribute('data-fin-month', '2026-10');
  await expect(page.locator('[data-fin-entry="e-oct"]')).toContainText('スーパー');
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめに払う分は[¥￥]2,000$/);
  // the relay gone: a launch is the copy (IndexedDB), said offline
  record.offline(true);
  await page.reload();
  await ready(page);
  await expect(page.locator('[data-fin-entry="e-oct"]')).toBeVisible();
  await expect(page.locator('[data-fin-offline]')).toBeVisible();
  // a calm note, not an error: its edge never the danger colour
  expect(await page.locator('[data-fin-offline]').evaluate((el) => {
    const probe = el.appendChild(document.createElement('i'));
    probe.style.color = 'var(--danger)';
    const danger = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(el).borderLeftColor === danger;
  })).toBe(false);
  await ctx.close();
});

test('two phones recording one month’s cost are one entry (its instance id): the record keeps one, the balance moves once', async ({ browser }) => {
  const record = newRecord();
  const tpl = { id: 'tvideo', desc: '動画', cat: '食費', payer: 'B', amt: 1_490, ps: null, months: [], day: 5, from: '2026-01', to: null };
  expect(record.event('B', 'fin_t', tpl)).toMatchObject({ ok: true });
  const { ctx, page } = await phone(browser, record, 'A');
  await page.goto('money/');
  await ready(page);
  const tick = page.locator('[data-fin-record="tvideo#2026-11"]');
  await expect(tick).toBeVisible();
  // うめ's phone records it first; this one, not yet read again, taps it too
  expect(record.event('B', 'fin_e', { id: 'tvideo#2026-11', k: 'x', d: '2026-11-05', amt: 1_490, payer: 'B', ps: 5000, desc: '動画', cat: '食費' })).toMatchObject({ ok: true });
  await press(tick);
  await expect(page.locator('[data-fin-recurring] [data-fin-entry="tvideo#2026-11"]')).not.toHaveAttribute('data-fin-pending', 'true');
  expect(record.sent.filter((s) => s.data.id === 'tvideo#2026-11').map((s) => s.ok)).toEqual([true]);
  await press(page.locator('[data-fin-refresh]'));
  await expect(page.locator('[data-fin-entry="tvideo#2026-11"]')).toHaveCount(1);
  expect(record.rowsOf('fin_e').filter(([, d]) => d.id === 'tvideo#2026-11')).toHaveLength(1);
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめに払う分は[¥￥]745$/);
  await ctx.close();
});

test('a refund the desk recorded (a negative expense): the phone shows it, opens it marked 返金 at its size, and an edit keeps it negative', async ({ browser }) => {
  const record = newRecord();
  expect(record.event('A', 'fin_e', { id: 'e-buy', k: 'x', d: '2026-11-10', amt: 3_000, payer: 'A', ps: 5000, desc: 'みどり', cat: '食費' })).toMatchObject({ ok: true });
  expect(record.event('A', 'fin_e', { id: 'e-ref', k: 'x', d: '2026-11-12', amt: -1_200, payer: 'A', ps: 5000, desc: 'みどり 返品', cat: '食費' })).toMatchObject({ ok: true });
  const { ctx, page } = await phone(browser, record, 'A');
  await page.goto('money/');
  await ready(page);
  const row = page.locator('[data-fin-entry="e-ref"]');
  await expect(row).toContainText(/-[¥￥]1,200/);
  // half of ¥3,000 less half of the ¥1,200 refund
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめからもらう分は[¥￥]900$/);
  await press(row.locator('[data-fin-edit]'));
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue('1,200');
  await expect(page.locator('[data-fin-refund]')).toHaveText('返金');
  await page.locator('[data-fin-field="amt"]').fill('1,000');
  await press(page.locator('[data-fin-save]'));
  await expect(row).toContainText(/-[¥￥]1,000/);
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめからもらう分は[¥￥]1,000$/);
  await expect.poll(() => record.rowsOf('fin_e').find(([, d]) => d.id === 'e-ref')?.[1].amt).toBe(-1000);
  await ctx.close();
});

test('long text and the largest amounts fit at 320 and 393 px: nothing runs off the screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`money/?demo&date=${DATE}`);
  await ready(page);
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('100,000,000');
  await page.locator('[data-fin-field="desc"]').fill('とても長いメモ：'.repeat(25));
  await press(page.locator('[data-fin-save]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
  const row = page.locator('[data-fin-day="2026-11-20"] [data-fin-entry]:not([data-fin-entry^="edemo"])');
  await expect(row).toContainText('100,000,000');
  for (const width of [320, 393]) {
    await page.setViewportSize({ width, height: 640 });
    const off = await page.evaluate(() => {
      const w = document.documentElement.clientWidth, out: string[] = [];
      if (document.documentElement.scrollWidth > w) out.push(`page ${document.documentElement.scrollWidth} > ${w}`);
      for (const sel of ['[data-fin-say]', '[data-fin-spend]', '[data-fin-entry] .entry__amount', '[data-fin-entry] .entry__action', '[data-fin-person] .summary__person-amount'])
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (r.right > w + 0.5 || r.left < -0.5) out.push(`${sel} ${Math.round(r.left)}…${Math.round(r.right)}`);
        }
      // the note: clamped at two lines (the rest cut: its whole text, the clamp lifted, is taller), inside its row
      // (not its scrollHeight: WebKit's standard line-clamp, 627.1.12 on, lays nothing out past the clamp to scroll to)
      const desc = document.querySelector<HTMLElement>('[data-fin-day="2026-11-20"] [data-fin-entry]:not([data-fin-entry^="edemo"]) .entry__desc')!;
      const h = desc.getBoundingClientRect().height, line = parseFloat(getComputedStyle(desc).lineHeight);
      desc.style.setProperty('line-clamp', 'none');
      desc.style.setProperty('-webkit-line-clamp', 'none');
      const whole = desc.getBoundingClientRect().height;
      desc.style.removeProperty('line-clamp');
      desc.style.removeProperty('-webkit-line-clamp');
      if (h > 2 * line + 1 || whole <= h + 1) out.push(`note ${Math.round(h)}px of ${line}px lines, ${Math.round(whole)}px whole`);
      return out;
    });
    expect(off, `at ${width}px`).toEqual([]);
  }
  // the form at 320 too, opened on that entry
  await page.setViewportSize({ width: 320, height: 640 });
  await press(row.locator('[data-fin-edit]'));
  const form = page.locator('[data-fin-form]');
  expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test.describe('the desk', () => {
  test.use(DESK);
  test("opens in English when English's catalog doesn't load (routes/money: the locale pinned, no load error)", async ({ page, context }) => {
    await context.route(/\/_app\/immutable\/chunks\/en(-money)?\.[\w-]+\.js/, (route) => route.abort());
    await openDesk(page, context);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(cell(page, 'e2e-settle', 'desc').locator('[data-desk-settle-tag]')).toHaveText('Settlement');
  });
});

test('a wide touch screen (an iPad, a big iPhone sideways) gets the phone’s view, never the desk', async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true });
  await record.pair(ctx, 'A');
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await expect(page.locator('[data-desk]')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await ctx.close();
});
