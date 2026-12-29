// The friends' viewer, a `calendar` share (docs/calendar.md "The viewer", src/pub/calendar): the board on a stranger's
// phone. The first visit's 名前を選んで入力, the picker (30 names: search, its own scroll; 名前を外す), the name kept
// with no token in storage, always opening on the results (入力する / 入力を変更); 完了 (sent at once, said, back on the
// results; offline it still leaves and says so); the tap cycle and its live announcement, three quick taps one `{t,m,c}`; the
// results (three names or fewer: a line each, mark and short name; more: ◎ or the ○ count, never a name or a ✕ count; the
// 候補日 ringed, a dot toward another month's; the marks read out by their words); who has answered (the picker); the day detail;
// この月をまとめて's chips and 取り消す; offline → online, busy (once more, then もう一度), stale, bad, gone; the keepalive on hide
// and a reload sending what it kept; an English browser still Japanese; the poll stopping when idle; the layout at 320/375/393 (the whole month
// above the fold at 375×667, targets ≥ 44, text ≥ 13, the picker and the day detail too). The relay is mocked (a calendar of its own the writes apply to; any other
// host fails the test), the clock fixed on Tue 2027-01-05.
import { expect, test as base, type Page } from '@playwright/test';
import { withCells, type CalData } from '../src/lib/contract/calendar.ts';

const RELAY = 'https://island-fund-relay.island-fund-relay.workers.dev';
const TOKEN = 'Cal_def-GHIjklMNOpqrST';
const EXP = '2027-03-15T03:00:00.000Z';
const NOW = new Date('2027-01-05T12:00:00+09:00');
const NAMES = ['さくら', 'たろう', 'はなこ', 'ゆうき', 'あおい', 'そうた', 'ひなた', 'りく', 'めい', 'かいと', 'ゆい', 'はると', 'みお', 'れん', 'こはる',
  'ゆうと', 'あかり', 'そら', 'つむぎ', 'いつき', 'Sakura', 'Tom', 'Emma', 'Liam', 'Mia', 'Noah', 'Ava', 'Leo', 'Zoe', 'Kai'];
const id = (i: number) => (i + 1).toString(16).padStart(8, '0');
const calendar = (n: number, marks: CalData['marks'] = {}): CalData => ({
  id: '0123456789abcdef', title: '新年会', months: ['2027-01', '2027-02'], members: NAMES.slice(0, n).map((name, i) => ({ id: id(i), name })), marks, upd: 'u1'
});
type Answer = 'ok' | 'abort' | { status: number; body: unknown };
type Relay = { cal: CalData; read: Answer; mark: Answer; next: Answer[]; reads: number; marks: { t: string; m: string; c: [string, string][] }[] };
const reply = (body: unknown, status = 200) => ({ status, body });

/** The relay: `/share` reads `cal`, `/share/mark` applies the cells to it (or answers `next`'s first, else `mark`). */
const test = base.extend<{ relay: Relay }>({
  relay: async ({ context, page }, use) => {
    const off: string[] = [];
    await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|island-fund-relay\.island-fund-relay\.workers\.dev\/share)/, (r) => (off.push(r.request().url()), r.abort()));
    const st: Relay = { cal: calendar(3), read: 'ok', mark: 'ok', next: [], reads: 0, marks: [] };
    const answer = async (r: import('@playwright/test').Route, a: Answer, ok: () => unknown) => {
      if (a === 'abort') return r.abort('internetdisconnected');
      const [status, body] = a === 'ok' ? [200, ok()] : [a.status, a.body];
      await r.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, json: body });
    };
    await context.route(`${RELAY}/share`, async (r) => {
      st.reads++;
      await answer(r, st.read, () => ({ ok: true, kind: 'calendar', ref: st.cal.id, exp: EXP, data: { cal: st.cal } }));
    });
    await context.route(`${RELAY}/share/mark`, async (r) => {
      const b = JSON.parse(r.request().postData() ?? '{}') as Relay['marks'][number];
      st.marks.push(b);
      await answer(r, st.next.shift() ?? st.mark, () => {
        const row = withCells(st.cal.marks[b.m] ?? {}, st.cal.months, b.c as never);
        st.cal = { ...st.cal, marks: { ...st.cal.marks, [b.m]: row } };
        return { ok: true, data: st.cal };
      });
    });
    await page.clock.install({ time: NOW });
    await use(st);
    expect(off, 'requests off the preview').toEqual([]);
  }
});
test.use({ viewport: { width: 393, height: 852 } });

const open = (page: Page) => page.goto(`./#${TOKEN}`);
const board = (page: Page) => page.locator('[data-cal-board]');
const status = (page: Page) => page.locator('[data-cal-status]');
const day = (page: Page, d: string) => page.locator(`[data-day="${d}"]`);
async function pickName(page: Page, i: number) {
  await page.locator('[data-cal-pick], [data-cal-me]').tap();
  await page.locator(`[data-cal-name="${i < 0 ? '' : id(i)}"]`).tap();
}
/** The page hidden or shown again (as a switch to another app does). */
const visibility = (page: Page, v: 'hidden' | 'visible') =>
  page.evaluate((v) => (Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }), document.dispatchEvent(new Event('visibilitychange'))), v);

test('first visit: 名前を選んで入力 over the results; a pick opens the input; the name kept (never the token); always opening on the results', async ({ page, relay }) => {
  await open(page);
  await expect(page.locator('[data-cal-pick]')).toHaveText('名前を選んで入力');
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  await expect(page).toHaveTitle('新年会 · 日程調整');
  await expect(page.locator('.navbar .ttl')).toHaveText('新年会');
  // (a title the bar shows whole: not again under it)
  await expect(page.locator('[data-cal-full-title]')).toHaveCount(0);
  await expect(page.locator('[data-cal-fish], [data-day] .fish')).toHaveCount(0);
  // (always Japanese: no 日本 | EN)
  await expect(page.locator('[data-share-lang]')).toHaveCount(0);
  await pickName(page, 1);
  await expect(board(page)).toHaveAttribute('data-mode', 'input');
  await expect(page.locator('[data-cal-me] b')).toHaveText('たろう');
  await expect(page.locator('[data-cal-me] small')).toHaveText('入力中');
  const kept = await page.evaluate(() => Object.entries(localStorage));
  expect(kept).toEqual([[expect.stringMatching(/^cal:[0-9a-f]{8}$/), JSON.stringify({ me: id(1), pending: {} })]]);
  expect(JSON.stringify(kept)).not.toContain(TOKEN);
  // a remembered name without marks: the results, 入力する (green) its way in
  await page.reload();
  await expect(page.locator('[data-cal-me] b')).toHaveText('たろう');
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  await expect(page.locator('[data-cal-edit="new"]')).toHaveText('入力する');
  await expect(page.locator('[data-cal-me] small')).toHaveCount(0);
  await page.locator('[data-cal-edit]').tap();
  await expect(board(page)).toHaveAttribute('data-mode', 'input');
  // …with marks: the results too, 入力を変更 (cream)
  await day(page, '2027-01-06').tap();
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  await page.reload();
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  await expect(page.locator('[data-cal-edit="change"]')).toHaveText('入力を変更');
  await expect(page.locator('[data-cal-edit]')).toHaveClass(/paper/);
  // a remembered name no longer a member: no name
  relay.cal = { ...calendar(3), members: calendar(3).members.filter((m) => m.id !== id(1)) };
  await page.reload();
  await expect(page.locator('[data-cal-pick]')).toBeVisible();
  // 名前を外す (only with a name kept): the button back and focused, the results
  relay.cal = calendar(3);
  await page.reload();
  await pickName(page, 0);
  await pickName(page, -1);
  await expect(page.locator('[data-cal-pick]')).toBeFocused();
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  await page.locator('[data-cal-pick]').tap();
  await expect(page.locator('[data-cal-names] [data-cal-name=""]')).toHaveCount(0);
});

test('the picker with 30 names: a search (NFKC, any case) past 8, the list its own scroll; 名前を外す first with a name kept', async ({ page, relay }) => {
  relay.cal = calendar(30, { [id(3)]: { '2027-01': 'ooo' } });
  await open(page);
  await pickName(page, 0);
  await page.locator('[data-cal-me]').tap();
  const names = page.locator('[data-cal-names]');
  await expect(names.locator('button').first()).toHaveText('名前を外す');
  await expect(names.locator('[data-cal-name]')).toHaveCount(31);
  expect(await names.locator('.list').evaluate((e) => e.scrollHeight > e.clientHeight + 100)).toBe(true);
  const search = names.locator('[data-cal-search]');
  expect(await search.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  const room = () => names.locator('.list').evaluate((e) => parseFloat(getComputedStyle(e).maxHeight));
  const before = await room();
  await search.fill('ＳＡＫ');
  await expect(names.locator('.list [data-cal-name] .nm')).toHaveText(['Sakura']);
  // (searching: 名前を外す steps aside, its room the list's)
  await expect(names.locator('.view')).toBeHidden();
  expect(await room()).toBeCloseTo(before + 60, 0);
  await search.fill('さ');
  await expect(names.locator('.list [data-cal-name] .nm')).toHaveText(['さくら']);
  await search.fill('ん');
  await expect(names.locator('.list [data-cal-name] .nm')).toHaveText(['れん']);
  await names.locator('.list [data-cal-name]').tap();
  await expect(page.locator('[data-cal-me] b')).toHaveText('れん');
});

test('a tap cycles ○ → △ → ✕ → blank; three quick taps are one {t, m, c}', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  // (the hint till the first mark)
  await expect(page.locator('[data-cal-hint]')).toBeVisible();
  const cell = day(page, '2027-01-06');
  await expect(cell).toHaveAttribute('aria-label', '1月6日（水）。自分：未入力');
  await cell.tap();
  await expect(cell).toHaveAttribute('data-mine', 'o');
  await expect(page.locator('[data-cal-hint]')).toHaveCount(0);
  // (saving is never shown or said: only what's wrong is)
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saving');
  await expect(status(page)).toHaveText('');
  await cell.tap();
  await cell.tap();
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.marks).toEqual([{ t: TOKEN, m: id(0), c: [['2027-01-06', 'x']] }]);
  await expect(cell).toHaveAttribute('aria-label', '1月6日（水）。自分：参加できない');
  await cell.tap();
  await expect(cell).toHaveAttribute('data-mine', 'none');
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.marks.at(-1)?.c).toEqual([['2027-01-06', '']]);
});

test('完了: what waits goes at once, back on the results, said once, the focus kept; offline it still leaves, says so, keeps the marks', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  // (the clock held: a batch's 1.2 s never comes, only 完了 sends)
  await page.clock.pauseAt(new Date(NOW.getTime() + 60_000));
  await day(page, '2027-01-06').tap();
  await day(page, '2027-01-07').tap();
  expect(relay.marks).toEqual([]);
  await page.locator('[data-cal-done]').tap();
  await expect.poll(() => relay.marks.map((b) => b.c)).toEqual([[['2027-01-06', 'o'], ['2027-01-07', 'o']]]);
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  await expect(page.locator('[data-toast-live]')).toContainText('2日を入力しました');
  const slot = page.locator('[data-cal-edit="change"]');
  await expect(slot).toHaveText('入力を変更');
  await expect(slot).toBeFocused();
  await expect(day(page, '2027-01-06')).toHaveAttribute('data-best');
  // offline: 完了 still leaves; the marks kept, said, and sent once back online
  relay.mark = 'abort';
  await slot.tap();
  await day(page, '2027-01-08').tap();
  await page.locator('[data-cal-done]').tap();
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  await expect(page.locator('[data-toast-live]')).toContainText('オフライン：1日は、つながったら送ります');
  await expect(status(page)).toHaveText('オフライン · 未送信 1日');
  expect(await page.evaluate(() => Object.values(localStorage).join())).toContain('"pending":{"2027-01-08":"o"}');
  relay.mark = 'ok';
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.cal.marks[id(0)]['2027-01'].slice(5, 8)).toBe('ooo');
  // nothing marked: 完了 says nothing
  await page.locator('[data-cal-edit]').tap();
  await page.locator('[data-cal-bulk] [data-action="clear"]').tap();
  await expect(page.locator('[data-toast-act]')).toBeVisible();
  await page.locator('[data-cal-done]').tap();
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  await expect(page.locator('[data-toast-live]')).not.toContainText('日を入力しました');
});

test('results, three names: a line each (the mark, the short name; 未入力 a dash), tinted; 候補日 ringed, the key, a dot toward another month’s', async ({ page, relay }) => {
  relay.cal = calendar(3, { [id(0)]: { '2027-01': 'ooooooooo' }, [id(1)]: { '2027-01': 'ooooooooo' }, [id(2)]: { '2027-01': 'oooooooox', '2027-02': 'a' } });
  await open(page);
  const lines = (d: string) => day(page, d).locator('.p');
  await expect(lines('2027-01-09').locator('.pn')).toHaveText(['さく', 'たろ', 'はな']);
  expect(await lines('2027-01-09').evaluateAll((e) => e.map((x) => x.getAttribute('data-v')))).toEqual(['o', 'o', 'x']);
  expect(await lines('2027-01-10').evaluateAll((e) => e.map((x) => x.getAttribute('data-v')))).toEqual(['none', 'none', 'none']);
  await expect(lines('2027-01-09').locator('[data-mk]')).toHaveCount(3);
  await expect(day(page, '2027-01-09').locator('[data-count]')).toHaveCount(0);
  await expect(day(page, '2027-01-08')).toHaveAttribute('data-tint', '3');
  await expect(day(page, '2027-01-09')).toHaveAttribute('data-tint', '1');
  expect(Math.round((await day(page, '2027-01-09').boundingBox())!.height)).toBe(66);
  // (read out whole: every name and their mark's word)
  await expect(day(page, '2027-01-09')).toHaveAttribute('aria-label', '1月9日（土）。さくら：参加できる、たろう：参加できる、はなこ：参加できない');
  await expect(day(page, '2027-01-11')).toHaveAttribute('aria-label', '1月11日（月）成人の日。まだ誰も入力していません');
  // (候補日 from today: the 5th–8th, everyone ○; the 4th is past, the 9th has a ✕)
  expect(await page.locator('[data-best]').evaluateAll((e) => e.map((x) => x.getAttribute('data-day')))).toEqual(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
  await expect(day(page, '2027-01-08')).toHaveAttribute('aria-label', '1月8日（金）。さくら：参加できる、たろう：参加できる、はなこ：参加できる。候補日');
  await expect(page.locator('[data-cal-key]')).toHaveText('候補日');
  await expect(page.locator('[data-month-next]')).not.toHaveAttribute('data-cue');
  await page.locator('[data-month-next]').tap();
  await expect(page.locator('[data-month]')).toContainText('2027年2月');
  expect(await lines('2027-02-01').evaluateAll((e) => e.map((x) => x.getAttribute('data-v')))).toEqual(['none', 'none', 'a']);
  await expect(page.locator('[data-best]')).toHaveCount(0);
  await expect(page.locator('[data-month-prev]')).toHaveAttribute('data-cue');
  await expect(page.locator('[data-month-prev]')).toHaveAttribute('aria-label', '前の月（候補日あり）');
  // (who has answered: the picker's rows)
  await page.locator('[data-cal-pick]').tap();
  await expect(page.locator('[data-cal-names] [data-cal-answered]')).toHaveText(['入力済み', '入力済み', '入力済み']);
});

test('results, more names: ◎ when everyone can, else the ○ count, tinted; never a name or a ✕ count in the grid; 候補日 ringed, the key says the numbers', async ({ page, relay }) => {
  relay.cal = calendar(4, { [id(0)]: { '2027-01': 'ooooooooo' }, [id(1)]: { '2027-01': 'ooooooooo' }, [id(2)]: { '2027-01': 'oooooooox' }, [id(3)]: { '2027-01': 'oooooooo-', '2027-02': 'a' } });
  await open(page);
  await expect(day(page, '2027-01-08').locator('[data-count]')).toHaveText('◎');
  await expect(day(page, '2027-01-08')).toHaveAttribute('data-tint', '3');
  await expect(day(page, '2027-01-09').locator('[data-count]')).toHaveText('2');
  await expect(day(page, '2027-01-09')).toHaveAttribute('data-tint', '1');
  await expect(day(page, '2027-01-10').locator('[data-count]')).toHaveCount(0);
  expect(Math.round((await day(page, '2027-01-09').boundingBox())!.height)).toBe(58);
  await expect(day(page, '2027-01-09')).toHaveAttribute('aria-label', '1月9日（土）。参加できる2人、未定0人、参加できない1人、未入力1人');
  await expect(day(page, '2027-01-11')).toHaveAttribute('aria-label', '1月11日（月）成人の日。まだ誰も入力していません');
  for (const n of [...NAMES.slice(0, 4), '✕']) await expect(page.locator('[data-cal-grid]')).not.toContainText(n);
  // (today, said; a past day's count kept, untinted)
  await expect(day(page, '2027-01-05')).toHaveAttribute('aria-label', /^1月5日（火）（今日）。/);
  await expect(day(page, '2027-01-04').locator('[data-count]')).toHaveText('◎');
  await expect(day(page, '2027-01-04')).not.toHaveAttribute('data-tint');
  await expect(page.locator('[data-cal-holidays]')).toHaveText('祝日：1/1 元日 · 1/11 成人の日');
  expect(await page.locator('[data-best]').evaluateAll((e) => e.map((x) => x.getAttribute('data-day')))).toEqual(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
  await expect(page.locator('[data-cal-key] span')).toHaveText(['候補日', '数字は○の人数']);
  await page.locator('[data-month-next]').tap();
  await expect(page.locator('[data-month]')).toContainText('2027年2月');
  await expect(page.locator('[data-month-next]')).toHaveAttribute('aria-disabled', 'true');
});

test('who has answered, in the picker; the day detail: everyone as chips under ○ / △ / ✕ / 未入力, 前の日 / 次の日, my own mark set there', async ({ page, relay }) => {
  const marks: CalData['marks'] = {};
  for (let i = 0; i < 30; i++) if (i % 4) marks[id(i)] = { '2027-01': '----------' + 'oax'[i % 3] };
  relay.cal = calendar(30, marks);
  await open(page);
  // (who has answered: each name's row in the picker; no count on the board)
  await expect(page.locator('[data-cal-todo-open], [data-cal-progress]')).toHaveCount(0);
  await page.locator('[data-cal-pick]').tap();
  await expect(page.locator('[data-cal-names] [data-cal-answered="yes"]')).toHaveCount(22);
  await expect(page.locator(`[data-cal-name="${id(0)}"] [data-cal-answered]`)).toHaveText('未入力');
  await expect(page.locator(`[data-cal-name="${id(1)}"] [data-cal-answered]`)).toHaveText('入力済み');
  await page.locator('dialog[open] [data-nav-close]').tap();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await day(page, '2027-01-11').tap();
  const dd = page.locator('[data-cal-detail]');
  await expect(page.getByRole('dialog').locator('.ttl')).toHaveText('1月11日（月）成人の日');
  await expect(dd.locator('.chips li')).toHaveCount(30);
  await expect(dd.locator('[data-cal-group="none"] li')).toHaveCount(8);
  await expect(dd.locator('h4 small')).toHaveText(['7', '7', '8', '8']);
  await expect(dd.locator('[data-cal-group="x"] h4')).toHaveText('参加できない 8');
  await dd.locator('[data-cal-next]').tap();
  await expect(page.getByRole('dialog').locator('.ttl')).toHaveText('1月12日（火）');
  await expect(dd.locator('[data-cal-group="none"] li')).toHaveCount(30);
  await dd.locator('[data-cal-prev]').tap();
  await dd.locator('[data-cal-prev]').tap();
  await expect(page.getByRole('dialog').locator('.ttl')).toHaveText('1月10日（日）');
  await expect(page.getByRole('dialog').locator('[data-nav-back]')).toHaveCount(0);
  await expect(dd.locator('[data-cal-set]')).toHaveCount(0);
  await page.getByRole('dialog').locator('[data-nav-close]').tap();
  await pickName(page, 0);
  await page.locator('[data-cal-done]').tap();
  await day(page, '2027-01-10').tap();
  await expect(dd.locator('[data-cal-set="x"]')).toHaveAttribute('aria-label', '参加できない');
  // (自分: ○ △ ✕ one radio group, 消す a plain button)
  await expect(dd.locator('[role="radiogroup"] [role="radio"]')).toHaveCount(3);
  await expect(dd.locator('[data-cal-set="clear"]')).not.toHaveAttribute('role');
  await dd.locator('[data-cal-set="o"]').tap();
  await expect(dd.locator('[data-cal-set="o"]')).toHaveAttribute('aria-checked', 'true');
  await expect(dd.locator('[data-cal-group="o"] li.me')).toHaveText('さくら');
  await dd.locator('[data-cal-set="o"]').press('ArrowRight');
  await expect(dd.locator('[data-cal-set="a"]')).toBeFocused();
  // (○ then △ inside the batch's wait: one write, the last)
  await expect.poll(() => relay.marks.at(-1)?.c).toEqual([['2027-01-10', 'a']]);
});

test('魚のテーマ: the sea, the title on the sign between the month’s two fish, a fish a day, the colours the month’s; the board as ever; no 日本 | EN', async ({ page, relay }) => {
  relay.cal = { ...calendar(3, { [id(1)]: { '2027-01': 'ooooooo' } }), opts: { type: 'poll', theme: 'fish', to: '' } };
  await open(page);
  const fish = page.locator('[data-cal-fish]');
  await expect(fish).toHaveAttribute('data-cal-fish', '2027-01');
  await expect(page.locator('[data-cal-sign]')).toHaveText('新年会');
  await expect(page.locator('.navbar')).toHaveCount(0);
  await expect(fish.locator('.top img')).toHaveCount(2);
  expect(await fish.locator('.top img').first().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await expect(page.locator('[data-day] img.fish')).toHaveCount(31);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#3d7fd9');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  // (the board as ever: the names' lines, a pick, a tap, 完了)
  await expect(day(page, '2027-01-06').locator('.pn')).toHaveText(['さく', 'たろ', 'はな']);
  await pickName(page, 0);
  await day(page, '2027-01-06').tap();
  await expect(day(page, '2027-01-06')).toHaveAttribute('data-mine', 'o');
  await page.locator('[data-cal-done]').tap();
  await expect.poll(() => relay.marks.map((b) => b.c)).toEqual([[['2027-01-06', 'o']]]);
  // (the month stepped: the banner's fish and the colours follow it)
  await page.locator('[data-month-next]').tap();
  await expect(fish).toHaveAttribute('data-cal-fish', '2027-02');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f27aa8');
  await expect(page.locator('[data-month] h3')).toHaveText('2027年2月');
  await expect(page.locator('[data-share-lang]')).toHaveCount(0);
});

test('a title the bar cuts short: shown whole once under it', async ({ page, relay }) => {
  relay.cal = { ...calendar(3), title: '大学のサークル仲間との新年会と温泉旅行の日程' };
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await expect(page.locator('[data-cal-full-title]')).toHaveText('大学のサークル仲間との新年会と温泉旅行の日程');
});

test('a finished calendar: past days keep their counts (soft), answered with no ○ a soft 0, nobody blank; its 候補日 still', async ({ page, relay }) => {
  relay.cal = { ...calendar(4, { [id(0)]: { '2026-12': 'oox' }, [id(1)]: { '2026-12': 'o-x' } }), months: ['2026-12'] };
  await open(page);
  await expect(day(page, '2026-12-01').locator('[data-count]')).toHaveText('2');
  await expect(day(page, '2026-12-01')).not.toHaveAttribute('data-tint');
  await expect(day(page, '2026-12-02').locator('[data-count]')).toHaveText('1');
  await expect(day(page, '2026-12-03').locator('[data-count].zero')).toHaveText('0');
  await expect(day(page, '2026-12-04').locator('[data-count]')).toHaveCount(0);
  expect(await page.locator('[data-best]').evaluateAll((e) => e.map((x) => x.getAttribute('data-day')))).toEqual(['2026-12-01']);
});

test('この月をまとめて: four chips under the grid, one batch each, 取り消す takes it back; 消す brings the hint back', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  const bulk = page.locator('[data-cal-bulk]');
  await expect(bulk.locator('h3')).toHaveText('この月をまとめて');
  await expect(bulk.locator('[data-action]')).toHaveText(['未入力を○', '平日を○', '土日を○', '消す']);
  await bulk.locator('[data-action="weekdays-o"]').tap();
  await expect(day(page, '2027-01-04')).toHaveAttribute('data-mine', 'o');
  await expect(day(page, '2027-01-09')).toHaveAttribute('data-mine', 'none');
  await page.locator('[data-toast-act]').tap();
  await expect(day(page, '2027-01-04')).toHaveAttribute('data-mine', 'none');
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.cal.marks[id(0)]).toEqual({});
  await bulk.locator('[data-action="empty-o"]').tap();
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.marks.at(-1)?.c).toHaveLength(31);
  await expect(page.locator('[data-cal-hint]')).toHaveCount(0);
  await bulk.locator('[data-action="clear"]').tap();
  await expect(page.locator('[data-cal-hint]')).toBeVisible();
});

test('offline: kept and said (未送信), sent at online; busy: 送れませんでした, once more after 60 s, then もう一度', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  relay.mark = 'abort';
  await day(page, '2027-01-06').tap();
  await expect(status(page)).toHaveText('オフライン · 未送信 1日');
  relay.mark = 'ok';
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.cal.marks[id(0)]['2027-01'][5]).toBe('o');
  relay.mark = reply({ ok: false, error: 'busy' }, 503);
  await day(page, '2027-01-07').tap();
  await expect.poll(() => relay.marks.length).toBe(3);
  await expect(status(page)).toHaveText('送れませんでした · もう一度');
  relay.mark = 'ok';
  await page.clock.runFor(60_000);
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.cal.marks[id(0)]['2027-01'][6]).toBe('o');
  // busy again after its one retry: no more till もう一度
  relay.mark = reply({ ok: false, error: 'busy' }, 503);
  await day(page, '2027-01-08').tap();
  await expect.poll(() => relay.marks.length).toBe(5);
  await page.clock.runFor(60_000);
  await expect.poll(() => relay.marks.length).toBe(6);
  await page.clock.runFor(600_000);
  expect(relay.marks.length).toBe(6);
  await expect(status(page)).toHaveText('送れませんでした · もう一度');
  relay.mark = 'ok';
  await page.locator('[data-cal-retry]').tap();
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.cal.marks[id(0)]['2027-01'][7]).toBe('o');
});

test('hidden: the unsent cells go at once (keepalive); one that failed is kept and sent first by the next visit', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  // (the clock held: a batch's 1.2 s never comes, only the hide sends)
  await page.clock.pauseAt(new Date(NOW.getTime() + 60_000));
  await day(page, '2027-01-06').tap();
  await visibility(page, 'hidden');
  await expect.poll(() => relay.marks.map((b) => b.c)).toEqual([[['2027-01-06', 'o']]]);
  await visibility(page, 'visible');
  relay.mark = 'abort';
  await day(page, '2027-01-07').tap();
  await visibility(page, 'hidden');
  await expect.poll(() => relay.marks.length).toBe(2);
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).join())).toContain('"pending":{"2027-01-07":"o"}');
  // the next visit: the kept cell sent first (still offline: said), then at online
  await page.reload();
  await expect(status(page)).toHaveText('オフライン · 未送信 1日');
  expect(relay.marks.at(-1)?.c).toEqual([['2027-01-07', 'o']]);
  relay.mark = 'ok';
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect(relay.cal.marks[id(0)]['2027-01'].slice(5, 7)).toBe('oo');
});

test('stale: read again once and sent again; bad: 送れませんでした · もう一度; gone: the link’s card', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  relay.next = [reply({ ok: false, error: 'stale' })];
  await day(page, '2027-01-06').tap();
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  expect([relay.reads, relay.marks.length]).toEqual([2, 2]);
  relay.next = [reply({ ok: false, error: 'bad' }, 400)];
  await day(page, '2027-01-07').tap();
  await expect(status(page)).toHaveText('送れませんでした · もう一度');
  await expect(day(page, '2027-01-07')).toHaveAttribute('data-mine', 'none');
  await page.locator('[data-cal-retry]').tap();
  await expect(status(page)).toHaveText('');
  expect(relay.reads).toBe(3);
  relay.next = [reply({ ok: false, error: 'gone', why: 'off' })];
  relay.read = reply({ ok: false, error: 'gone', why: 'off' });
  await day(page, '2027-01-08').tap();
  await expect(page.locator('[data-pub-gone="off"]')).toBeVisible();
});

test.describe('an English browser', () => {
  test.use({ locale: 'en-US' });
  test('the page is Japanese all the same, no 日本 | EN: the hint, the days, the month, the snackbar', async ({ page, relay }) => {
    void relay;
    await open(page);
    await expect(page.locator('[data-share-lang]')).toHaveCount(0);
    await expect(page.locator('[data-cal-pick]')).toHaveText('名前を選んで入力');
    await expect(page.locator('[data-month] h3')).toHaveText('2027年1月');
    await expect(page.locator('.wk span')).toHaveText(['月', '火', '水', '木', '金', '土', '日']);
    await expect(page.locator('[data-cal-holidays]')).toHaveText('祝日：1/1 元日 · 1/11 成人の日');
    await expect(page).toHaveTitle('新年会 · 日程調整');
    await pickName(page, 0);
    await expect(page.locator('[data-cal-hint]')).toContainText('タップで');
    await day(page, '2027-01-06').tap();
    await page.locator('[data-cal-done]').tap();
    await expect(page.locator('[data-toast-live]')).toContainText('1日を入力しました');
    await expect(page.locator('[data-cal-edit]')).toHaveText('入力を変更');
  });
});

test('the poll: every 60 s while touched in the last 3 minutes, then it stops', async ({ page, relay }) => {
  await open(page);
  await expect(page.locator('[data-cal-pick]')).toBeVisible();
  await page.clock.pauseAt(new Date(NOW.getTime() + 10_000));
  for (let i = 0; i < 6; i++) await page.clock.runFor(60_000);
  await expect.poll(() => relay.reads).toBe(4);
  await page.clock.runFor(300_000);
  expect(relay.reads).toBe(4);
});

/** The buttons and fields under `root` drawn under 44 tall (an ::after hit counted), the text under 13 px (the
 *  visually hidden text aside). */
const undersized = (page: Page, root: string) => page.evaluate(async (root) => {
  const box = document.querySelector(root)!, small: string[] = [], tiny: string[] = [];
  // (measured at rest: a sheet's control read mid-transition (scaled, 43.6 px for its 44) was "small" at random: gate
  // run 48896726469's 閉じる; the endless ones never end, left out)
  await Promise.all(box.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})));
  for (const e of box.querySelectorAll('button, input')) {
    const r = e.getBoundingClientRect(), a = getComputedStyle(e, '::after');
    const hit = a.position === 'absolute' ? r.height - parseFloat(a.top) - parseFloat(a.bottom) : r.height;
    if (r.width && Math.max(r.height, hit) < 44) small.push(`${e.outerHTML.slice(0, 80)} ${Math.round(r.height)}`);
  }
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement!;
    if (!n.textContent!.trim() || el.closest('.sr-only') || !el.getClientRects().length) continue;
    if (parseFloat(getComputedStyle(el).fontSize) < 13) tiny.push(`${n.textContent} ${getComputedStyle(el).fontSize}`);
  }
  return { small, tiny };
}, root);

for (const [w, h] of [[320, 568], [375, 667], [393, 852]] as const) {
  test(`${w}×${h}: no sideways scroll, rows 58, targets ≥ 44 tall, text ≥ 13, the picker and the day detail too`, async ({ page, relay }) => {
    relay.cal = calendar(30, { [id(0)]: { '2027-01': 'oaxoaxoax' } });
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await pickName(page, 0);
    for (const go of ['', '[data-cal-done]']) {
      if (go) await page.locator(go).tap();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
      // (the who row one height, entering and leaving from the same slot)
      expect(Math.round((await page.locator('[data-cal-me]').boundingBox())!.height)).toBe(44);
      expect(Math.round((await day(page, '2027-01-06').boundingBox())!.height)).toBe(58);
      expect(await undersized(page, 'main')).toEqual({ small: [], tiny: [] });
    }
    // the status line when a send failed: inside the row (nothing cut, nothing wider than the screen), the month not moved
    const month = page.locator('[data-month] h3'), at = (await month.boundingBox())!.y;
    relay.mark = reply({ ok: false, error: 'bad' }, 400);
    await page.locator('[data-cal-edit]').tap();
    await day(page, '2027-01-07').tap();
    await expect(status(page)).toHaveAttribute('data-cal-status', 'failed');
    const sb = (await page.locator('[data-cal-status] .retry').boundingBox())!;
    expect(sb.x + sb.width).toBeLessThanOrEqual(w);
    expect(await status(page).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect((await month.boundingBox())!.y).toBe(at);
    expect(await undersized(page, 'main')).toEqual({ small: [], tiny: [] });
    relay.mark = 'ok';
    await page.locator('[data-cal-done]').tap();
    if (w === 375) {
      // the whole month above the fold: Safari's visible height at 375×667 with its bars is 553
      const g = (await page.locator('[data-cal-grid]').boundingBox())!;
      expect(g.y + g.height).toBeLessThanOrEqual(553);
      // the name gets the row's room
      expect((await page.locator('[data-cal-me]').boundingBox())!.width).toBeGreaterThan(180);
    }
    // the picker: its rows and search, a few names in sight under them
    await page.locator('[data-cal-me]').tap();
    await expect(page.locator('[data-cal-names]')).toBeVisible();
    expect(await undersized(page, 'dialog[open]')).toEqual({ small: [], tiny: [] });
    expect((await page.locator('[data-cal-names] .list').boundingBox())!.height).toBeGreaterThanOrEqual(4 * 52);
    await page.locator('dialog[open] [data-nav-close]').tap();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    // the day detail, with my own mark's switch
    await day(page, '2027-01-06').tap();
    await expect(page.locator('[data-cal-detail]')).toBeVisible();
    expect(await undersized(page, 'dialog[open]')).toEqual({ small: [], tiny: [] });
    expect(await page.locator('dialog[open]').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  });
}

for (const [w, h] of [[320, 568], [375, 667]] as const) {
  test(`${w}×${h}, three names: rows 66, every mark whole in its cell, text ≥ 13, the month above the fold`, async ({ page, relay }) => {
    relay.cal = { ...calendar(3, { [id(0)]: { '2027-01': 'oaxoaxoax' }, [id(1)]: { '2027-01': 'xxooaa' } }), members: [{ id: id(0), name: 'ウェイ' }, { id: id(1), name: 'うめ' }, { id: id(2), name: 'Sakura' }] };
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await expect(day(page, '2027-01-06').locator('.pn')).toHaveText(['ウェ', 'うめ', 'Sa']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    expect(Math.round((await day(page, '2027-01-06').boundingBox())!.height)).toBe(66);
    // (a mark never cut: each line's mark inside its cell; a name may be)
    const cut = await page.locator('[data-day]').evaluateAll((cells) => cells.flatMap((c) => {
      const r = c.getBoundingClientRect();
      return [...c.querySelectorAll('.pm')].filter((m) => { const b = m.getBoundingClientRect(); return b.left < r.left || b.right > r.right || b.bottom > r.bottom; }).map(() => c.getAttribute('data-day'));
    }));
    expect(cut).toEqual([]);
    expect(await undersized(page, 'main')).toEqual({ small: [], tiny: [] });
    if (w === 375) {
      const g = (await page.locator('[data-cal-grid]').boundingBox())!;
      expect(g.y + g.height).toBeLessThanOrEqual(553);
    }
  });
}
