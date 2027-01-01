// The e2e's `test` and `expect` (docs/ops/testing.md "Hermetic"): every spec and helper imports Playwright from here,
// never '@playwright/test' (src/lib/e2e-lint.test.ts checks), so each test runs in a sealed world:
// - the clock: the scene clock starts at PINNED_DATE (`localStorage['e2e.date']`; src/lib/time/clock.ts reads it as a
//   `?date=` for a load that has none), so no test reads the real day, hour, season or the seeded day's sky (the seeded
//   rain of 2026-11-06's morning turned demo.spec's music red for hours). An init script on every context sets it, a
//   second phone's (browser.newContext / newPage) too.
//   A `?date=` in the URL still wins, and a page that sets its device clock to a time (`page.clock.install({ time })`,
//   `setFixedTime`, `setSystemTime`, before it opens) owns its clock: the pin is lifted for that page.
//   `test.use({ ownClock: true })` lifts it for a whole test or file;
// - the weather: with the clock pinned the island never takes a relay's or a cached timeline (clockMoved), so its sky is
//   the pinned day's seeded one (clear at noon) or a `?wx=` / `?weather=` fixture;
// - the network: nothing leaves the local preview. Chromium resolves no other host (playwright.config.ts), and any
//   request or socket to one fails the test loudly at its end, naming it (`test.use({ network: 'any' })`: the real
//   relay's harness only, RELAY_E2E=1). Every map tile host (OpenFreeMap, USGS, GSI) is answered on every context
//   (e2e/mapTiles.ts), so a drawn map is local whichever spec makes it;
// - storage: each test's own context (Playwright's), service workers blocked; two phones in one context share it. A
//   phone's own (browser.newContext / newPage) closes with its test, never running on behind the next ones.
// - test mode: allowed (`localStorage['e2e.testMode'] = '1'`, src/lib/ui-state/testMode.ts), so `?demo` gives the
//   made-up data and the hooks in this production build, as nowhere else but the dev server; `test.use({ testMode:
//   false })` is a real visitor's phone (boot.spec);
// - ambient life: off (`localStorage['e2e.ambient'] = 'off'`, read with the hooks on, `?demo`: world/devHooks.ts),
//   as if the URL said `?critter=none&visitor=events&balloon=none&idle=none&stars=none&swim=still` (devHooks.ts AMBIENT): no
//   critter visits, no day's visitor (an event's host still comes), no balloon, no idle beats of the villagers or しずえ
//   (they stand where they are), no ordinary night's shooting stars. Nothing wanders into a tap. A URL's own param wins (`?critter=fish`, `?visitor=jack`);
//   `test.use({ ambient: 'on' })` brings it all back for a test or file.
import { test as base, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { serveMapTiles } from './mapTiles.ts';
import { GYM_ORIGIN, ITS_ORIGIN, RELAY_ORIGIN } from '../src/lib/config/origins.ts';

export * from '@playwright/test';

/** How a spec presses a control: a touch tap in WebKit (an iPhone 15, hasTouch), a click in Chromium. */
export type How = 'tap' | 'click';
export const howOf = (project: string): How => (project.startsWith('webkit') ? 'tap' : 'click');
/** `l` pressed as `project` (a project name or a browserName) presses: a tap or a click. */
export const press = (l: Locator, project: string) => l[howOf(project)]();

/** Every test's scene clock unless its URL has a `?date=` (Tokyo time): a Wednesday, clear all day, no event. */
export const PINNED_DATE = '2026-11-04T12:00';

/** An event of the demo's record as the writes keep it (a find, a catch, a buy…): its type, data and who, at `at` ms
 *  (else 09:00 on the seeded day, a ms apart). */
export type DemoSeed = readonly [type: string, data: object, who: 'A' | 'B' | 'G', at?: number];
/** The demo's record of `day` seeded before the page loads, once (a reload keeps what the page wrote since);
 *  `emptyRoom`: the tent's room emptied at every load. */
export const seedDemo = (page: Page, day: string, events: readonly DemoSeed[], { emptyRoom = false } = {}) =>
  page.addInitScript(([day, list, emptyRoom]) => {
    if (emptyRoom) localStorage.removeItem('island-demo.tent');
    if (localStorage.getItem('island-demo.events')) return;
    const at = Date.parse(`${day}T09:00:00+09:00`);
    const rows = list.map(([type, data, person, t], i) => ({ id: `seed-${i}`, type, data, queuedAt: t ?? at + i, tries: 0, nextAt: 0, ackedAt: t ?? at + i, person }));
    localStorage.setItem('island-demo.events', JSON.stringify({ day, events: rows }));
  }, [day, events, emptyRoom] as const);

/** The clock of the tests' own stand-in relay (liveRoom.ts, record.ts) and of the phones on it: from PINNED_DATE
 *  (Tokyo) on as the time goes. A phone and its relay agree on the time (its day, its tickets, the room's replay of the
 *  day), so a phone on it (`device(context)`) has its device clock there too (Date shifted, the scene clock on it with
 *  no pin of its own): a room on the real clock replayed another day than the pinned phones' (live-sync's catches). */
export function pinnedClock(): { now: () => number; device(c: BrowserContext): Promise<void> } {
  const off = Date.parse(`${PINNED_DATE}:00+09:00`) - Date.now();
  return {
    now: () => Date.now() + off,
    device: async (c) => {
      await c.addInitScript((off) => {
        const Real = Date;
        const now = () => Real.now() + off;
        const Shifted = function (this: unknown, ...a: unknown[]) {
          if (!new.target) return new Real(now()).toString();
          return a.length ? new (Real as unknown as new (...b: unknown[]) => Date)(...a) : new Real(now());
        } as unknown as DateConstructor;
        Object.setPrototypeOf(Shifted, Real);
        Object.defineProperty(Shifted, 'prototype', { value: Real.prototype });
        // (not enumerable: a page's Playwright clock, installed after this, copies the old Date's own enumerable statics
        // onto its fake: an own `now` here was its Date.now, real time under its fake timers; install it at the
        // record's time instead, `page.clock.install({ time: rec.now() })`)
        Object.defineProperty(Shifted, 'now', { value: now, writable: true, configurable: true, enumerable: false });
        globalThis.Date = Shifted;
        try {
          localStorage.removeItem('e2e.date');
        } catch {
          /* about:blank */
        }
      }, off);
    }
  };
}

const LOCAL = /^(https?|wss?):\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/;
const INERT = /^(data|blob|about|chrome|chrome-error|chrome-extension):/;
/** Whether a URL leaves the local preview. */
const external = (url: string): boolean => !LOCAL.test(url) && !INERT.test(url);

type Options = {
  /** The test sets the device clock itself (page.clock): no pinned scene clock. */
  ownClock: boolean;
  /** 'local' (every test but the real relay's harness): any request off 127.0.0.1 fails the test. */
  network: 'local' | 'any';
  /** The island's ambient life ('off': none, world/devHooks.ts AMBIENT; 'on': as on a phone). */
  ambient: 'off' | 'on';
  /** Test mode allowed (`?demo`: ui-state/testMode.ts); false: a real visitor's phone. */
  testMode: boolean;
};

export const test = base.extend<Options & { hermetic: void }>({
  ownClock: [false, { option: true }],
  network: ['local', { option: true }],
  ambient: ['off', { option: true }],
  testMode: [true, { option: true }],
  hermetic: [
    async ({ context, browser, ownClock, network, ambient, testMode }, use, testInfo) => {
      const seen: string[] = [];
      // a page's web process dying under the test (Playwright's page 'crash'), noted on this run with the time for
      // scripts/e2e-verdict.ts: the engine's, not the test's, though its words can't say so (WebKit's pending call
      // fails "Target page, context or browser has been closed", as under a page closed any other way;
      // docs/ops/testing.md "Flakes")
      const crashed = (p: Page) => p.on('crash', () => testInfo.annotations.push({ type: 'page-crash', description: new Date().toISOString() }));
      const watch = async (c: BrowserContext) => {
        c.pages().forEach(crashed);
        c.on('page', crashed);
        // (before any page script, every load: a fresh context's storage, or one the test changed)
        await c.addInitScript(([d, a, t]) => {
          try {
            if (d) localStorage.setItem('e2e.date', d);
            else localStorage.removeItem('e2e.date');
            if (a === 'off') localStorage.setItem('e2e.ambient', a);
            else localStorage.removeItem('e2e.ambient');
            if (t) localStorage.setItem('e2e.testMode', '1');
            else localStorage.removeItem('e2e.testMode');
          } catch {
            /* about:blank: no storage */
          }
        }, [ownClock ? null : PINNED_DATE, ambient, testMode] as const);
        // nothing ever sounds from a test (the user: no audio out of these Macs): whatever reaches a context's output
        // goes through a silent gain first (the graph, its timing and its state as ever; the media elements are routed
        // through it too: the engine's decks are MediaElementSources)
        await c.addInitScript(() => {
          if (typeof AudioNode === 'undefined') return;
          const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
          const hush = new WeakMap<AudioDestinationNode, GainNode>();
          AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
            const to = a[0];
            if (!(to instanceof AudioDestinationNode)) return connect.apply(this, a);
            let g = hush.get(to);
            if (!g) {
              g = to.context.createGain();
              g.gain.value = 0;
              connect.call(g, to);
              hush.set(to, g);
            }
            return connect.call(this, g, ...a.slice(1));
          } as typeof AudioNode.prototype.connect;
        });
        // a page that sets its device clock to a time (page.clock.install({ time }), setFixedTime, setSystemTime) owns
        // its clock: the pin is lifted for its loads (a page init script runs after the context's)
        const own = (p: Page) => {
          for (const k of ['install', 'setFixedTime', 'setSystemTime'] as const) {
            const f = p.clock[k] as (...a: unknown[]) => Promise<void>;
            (p.clock[k] as unknown) = async (...a: unknown[]) => {
              const timed = k !== 'install' || (a[0] as { time?: unknown } | undefined)?.time !== undefined;
              if (timed)
                await p.addInitScript(() => {
                  try {
                    localStorage.removeItem('e2e.date');
                  } catch {
                    /* about:blank */
                  }
                });
              return f.apply(p.clock, a);
            };
          }
        };
        c.pages().forEach(own);
        c.on('page', own);
        if (network === 'any') return;
        await serveMapTiles(c);
        // ボット's dots read the ITS and gym Workers' status (the menu unfolding, the sheet opening): refused unless a
        // spec answers them (its.spec's and gymbot.spec's page.route come first), so a dot just stays off
        await c.route(`${ITS_ORIGIN}/**`, (r) => r.abort());
        await c.route(`${GYM_ORIGIN}/**`, (r) => r.abort());
        // マイ食品's own pictures (the relay's /img/<id>: lib/food/customPics.svelte.ts): refused unless a spec answers them
        // (food-photo.spec), so a custom food keeps its tile
        await c.route(`${RELAY_ORIGIN}/img/**`, (r) => r.abort());
        // (and the Kalori scraper's status.json, raw from GitHub: bots.spec answers it)
        await c.route('https://raw.githubusercontent.com/**', (r) => r.abort());
        // the chain menus' pictures, hotlinked from Kalori (lib/food/images.ts kaloriImg): refused unless a spec answers
        // them (food-kalori's serveChains comes after), so a chain's row keeps its category's tile
        await c.route('https://assets.kalori.jp/**', (r) => r.abort());
        // English Study's thumbnails, hotlinked from YouTube (english/components/Thumb.svelte): refused unless a spec
        // answers them (youtube.ts fakeYoutube), so a row keeps its placeholder tile
        await c.route('https://i.ytimg.com/**', (r) => r.abort());
        // 英語すごろく's 絵, Google's Noto Emoji hotlinked (lib/sugoroku/pictures.ts): refused, so a picture stone shows its
        // Japanese and an empty frame
        await c.route('https://fonts.gstatic.com/**', (r) => r.abort());
        // 保存した場所's photos, Google's lh3 links (contract picUrl): refused unless a spec answers them (places.ts
        // routePlaces' pics), so a card shows its placeholders
        await c.route('https://lh3.googleusercontent.com/**', (r) => r.abort());
        // what went out: one Chromium refused to resolve, or one a server answered (WebKit has no such block); a request
        // the test routes and fulfils or aborts itself (a mocked relay: board.spec, record.ts) never left
        const blocked = (e: string | undefined) => /NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED/.test(e ?? '');
        c.on('requestfailed', (r) => void (external(r.url()) && blocked(r.failure()?.errorText) && seen.push(`${r.method()} ${r.url()}`)));
        c.on('requestfinished', (r) => {
          if (external(r.url()))
            void r
              .response()
              .then(async (res) => (res && (await res.serverAddr()) ? seen.push(`${r.method()} ${r.url()}`) : 0))
              .catch(() => 0); // (the page gone meanwhile)
        });
        const ws = (p: Page) => p.on('websocket', (w) => void (external(w.url()) && w.on('socketerror', (e) => void (blocked(e) && seen.push(`WS ${w.url()}`)))));
        c.pages().forEach(ws);
        c.on('page', ws);
      };
      await watch(context);
      // a second phone's context (browser.newContext / newPage) is watched too, and set as playwright.config.ts's `use`
      // sets the first (a context of its own inherits none of it): Tokyo's Japanese, the network build (no service
      // worker) unless it says otherwise, and the tier's logic mode (E2E_RENDER=none). It closes with its test, as the
      // `context` fixture's does: Playwright closes only that one, and a phone a test left open ran on behind every
      // later test of the worker till a failure restarted it, its island's frames and the trace's screencast of it
      // (the flake hunt: camp.spec timed out 2 of 2 every night behind calendar.spec's 4 phones, run 51419406669; 4 of
      // them took 4.9 s of WebKit's CPU in 10 s with nothing else running, here, traced as the hunt traces)
      const newContext = browser.newContext;
      const opened: BrowserContext[] = [];
      browser.newContext = async function (this: typeof browser, options: Parameters<typeof newContext>[0] = {}) {
        const c = await newContext.call(this, { locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block', ...options });
        opened.push(c);
        if (process.env.E2E_RENDER === 'none') await c.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
        await watch(c);
        return c;
      };
      try {
        await use();
      } finally {
        browser.newContext = newContext;
        // (one the test closed itself returns at once; a crashed browser's can't close: the test's own error stands)
        await Promise.all(opened.map((c) => c.close({ reason: 'Test ended.' }).catch(() => {})));
      }
      if (seen.length) throw new Error(`The test reached the network outside the local preview (docs/ops/testing.md "Hermetic"):\n${[...new Set(seen)].slice(0, 10).join('\n')}`);
    },
    { auto: true }
  ]
});
