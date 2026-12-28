// Folder boundaries: each top-level folder of src/lib may import only the folders on its allow-list,
// so the direction contract/time → config/scoring/model → sync → store → ui-state → components holds, and nothing
// under lib imports a route. A new edge has to be added here on purpose. The relay (relay/) imports only contract/.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const LIB = import.meta.dirname;
const DOMAIN = ['types', 'contract', 'time', 'config', 'scoring', 'model'];
/** Leaves that import nothing but the pure contract (their own allow-list empty or ['contract']): any folder may import them. */
const FREE = ['math', 'quiet', 'once', 'idb', 'keyed', 'staticUrl', 'packPlan', 'packStore', 'packedKeys', 'surface', 'pass', 'touch', 'strip', 'standalone', 'emitter', 'photo', 'held', 'onReturn'];

const ALLOW: Record<string, string[]> = {
  types: [],
  random: [],
  // the leaves (FREE): math.ts (clamp, smoothstep, the easing curves), quiet.ts (a swallowed failure counted in
  // IslandLog, the log plugging its counter in) and staticUrl.ts (a static file's URL: $app/paths only); packPlan.ts and
  // packStore.ts (files in packs: planned, read on the phone: the players' parts)
  math: [],
  quiet: [],
  // once.ts: a load done once, a failure let go of (the lazy chunks and tables that don't reload the page)
  once: [],
  // idb.ts: one IndexedDB connection kept, let go on close, a dead one opened again (the page's caches)
  idb: ['quiet'],
  // keyed.ts: the one HTTP client for the relay's and the bots' routes (the key's header or none, one failure vocabulary;
  // its rid contract/hex.ts's)
  keyed: ['contract'],
  // units.ts: km or miles, this phone's (the guides, the trails, 保存した場所)
  units: ['sync'],
  // strip.ts: the bots' status strip, its slots placed (保養所's minutes, ジム's checks), on Tokyo's clock (contract/tokyo.ts)
  strip: ['contract'],
  staticUrl: [],
  // photo.ts: a photo made on the phone (decoded, drawn, encoded to fit, its id: contract/hex.ts): マイ食品's and a trail's
  photo: ['contract'],
  // emitter.ts: a fan-out (listeners told of each value)
  emitter: [],
  // held.ts: an act held in memory for its undo banner, done as the page hides (onReturn.ts onHidden)
  held: ['onReturn'],
  // onReturn.ts: the page shown again, back online, focused; hidden or left (onHidden)
  onReturn: [],
  // standalone.ts: whether the app runs from the Home Screen
  standalone: [],
  packPlan: [],
  packStore: ['onReturn'],
  // packedKeys.ts: tables shipped by a key list the app holds (vite.config.ts packed-keys)
  packedKeys: [],
  // surface.ts: NH's table tops' rules, the rooms' and the island's (pass.ts: their arches' ways through); touch.ts:
  // the slops, the tap and the scroll physics
  surface: [],
  pass: [],
  touch: [],
  // (random.ts imports nothing: the shop's stock is seeded by it, the relay bundling it along)
  contract: ['types', 'random'],
  time: ['types', 'contract'],
  config: ['types'],
  scoring: ['types', 'time', 'config'],
  model: DOMAIN,
  // the couple's money (/money): pure figures over the contract's ops (contract/finance.ts)
  finance: ['types', 'contract'],
  // the island's layout (docs/island-layout.md): pure, over the contract's ops
  layout: ['types', 'contract', 'random'],
  // the meal log's food catalog (lib/food/index.ts): pure but for its loader, over the contract's snapshot
  food: ['contract'],
  // ごはん's barcode scan (lib/scan: the code's keys, the camera, the decoder, Open Food Facts' answer as a food item,
  // its name cleaned as the record's: contract/text.ts; a code's lookup, each outcome a usage counter: sync/log.ts)
  scan: ['food', 'contract', 'sync'],
  // けっこんしき (docs/wedding.md): the board's pure rules (lib/wedding: progress, its settings' defaults, the note's
  // markdown and its links; the board's zone and the days between two days: time/zone.ts, time/dates.ts)
  wedding: ['contract', 'time'],
  i18n: ['time'],
  sync: [...DOMAIN, 'random'],
  store: [...DOMAIN, 'layout', 'sync', 'i18n', 'ui-state', 'random'],
  // store → ui-state (toasts), never back: ui-state importing store would close a cycle (the island's look, the
  // record's, is bound in by the root layout: ui-state/preview.svelte.ts bindLook)
  'ui-state': [...DOMAIN, 'i18n', 'sync'],
  art: ['types', 'ui-state'],
  // artPack/: the ずかん's packed icons (scripts/art-packs.ts), read on the phone over art.ts's keys
  artPack: ['art'],
  villagers: ['art'],
  // (contract: the music stages' records and their rule, sound/stage.svelte.ts)
  sound: ['types', 'contract', 'time', 'sync', 'i18n', 'random'],
  // りょこう (docs/travel.md): the guides' data and its tokens, pure; the packing seed is the relay contract's type
  // (contract/pack.ts PackSeed)
  travel: ['contract', 'i18n'],
  // トレイル (docs/hiking.md): the trails' data and their tracks, pure; a text pair is the guides' (travel), a locale i18n's, a registered hike the contract's
  hiking: ['types', 'contract', 'travel', 'i18n', 'random'],
  // 日程調整カレンダー (docs/calendar.md): the board's grid, holidays, tallies and saving, pure but for its state; the
  // contract's model, Tokyo's days (time), the dates' words (i18n), the phone's storage for its CalStore (sync), the
  // page's return (onReturn.ts, a leaf)
  calendar: ['contract', 'time', 'i18n', 'sync'],
  // 保存した場所 (docs/places.md): the list's search, hours and store, pure but for the copy and the fetch; the food
  // search's key (food/text.ts), the payload's contract, a locale's type, the phone's key and the relay's URL (sync)
  places: ['contract', 'food', 'i18n', 'sync'],
  // the offline map areas (plan, save, the saved list): a name's text pair (contract/pack.ts L), the phone's storage and log
  offline: ['contract', 'sync'],
  // ボット's ジム (docs/bots.md): the gym bot's /status, read and worded for its page, and its
  // /gym/config with the member key (the guards: contract/guards.ts)
  gym: ['i18n', 'sync', 'contract', 'config', 'bots'],
  // ボット's 保養所 (docs/bots.md): the its-bot Worker's client (the member key, the log) and the page's view
  its: ['i18n', 'sync', 'contract', 'config', 'bots', 'push'],
  // the phone's one Web Push subscription, shared by 保養所's 通知 and やること's reminders (push/phone.ts: its switches'
  // prefs and the log)
  push: ['sync'],
  // the Kalori scraper's status.json, read and worded for 定期処理's メニューの更新 row (docs/bots.md)
  kalori: ['i18n', 'contract', 'bots'],
  // ボット's 定期処理 (docs/bots.md): the relay's /jobs (the member key: sync's relayUrl), read and worded for its page
  jobs: ['i18n', 'contract', 'bots', 'sync', 'kalori'],
  // ボット's one shape (docs/bots.md): the driver's types, the tones' order, the public status read (the log)
  bots: ['sync'],
  // the island's game model (world.ts, the walk, the critters, the sea, the day's weather and seeds, the farm's batch
  // writes…): pure, never a component nor the DOM (below), so the DOM island, the 3D renderer and the sheets (ずかん, the museum, the shop)
  // all read it, never each other's folders for it. The day's own records (storage: sceneDay, birthday, say, …)
  world: [...DOMAIN, 'layout', 'random', 'art', 'ui-state', 'sync'],
  // English Study (docs/english.md): its content, pure rules and the sheet's own components (the kit's ui/, the
  // store's model and send, the storage's keys), and sound's videoFocus (a lesson pauses the island's audio and sets
  // iOS's session to 'playback', so a clip plays on the silent switch), and random's seeded draws and hash
  english: [...DOMAIN, 'sync', 'store', 'ui-state', 'i18n', 'components', 'sound', 'sugoroku', 'random'],
  // 英語すごろく (docs/sugoroku.md): the game's pure rules and its sheet; the
  // speaking step's mic and words (speech)
  // the speech test (docs/speech-test.md): the mic, the relay's /stt, the log
  // and /grade's (contract/grade.ts: one sanitiser with the relay)
  speech: ['sync', 'contract', 'i18n'],
  sugoroku: [...DOMAIN, 'sync', 'store', 'ui-state', 'i18n', 'components', 'random', 'sound', 'world', 'speech'],
  // (styles: the trip map's font faces are the app's own font files, map/fonts.ts)
  components: [...DOMAIN, 'layout', 'food', 'scan', 'wedding', 'finance', 'sync', 'store', 'ui-state', 'i18n', 'art', 'artPack', 'villagers', 'sound', 'random', 'travel', 'hiking', 'calendar', 'places', 'offline', 'gym', 'its', 'push', 'kalori', 'jobs', 'bots', 'world', 'english', 'styles', 'units']
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|svelte)$/.test(f) && !/\.test\.ts$/.test(f) ? [p] : [];
  });
}

/** `components/ui/Sheet.svelte` → `components`; `art.ts` → `art`; outside lib → `../<path>`. */
function folderOf(path: string): string {
  const r = relative(LIB, path);
  if (r.startsWith('..')) return r;
  return r.includes('/') ? r.split('/')[0] : r.replace(/\.(ts|svelte)$/, '');
}

/** A specifier's file: as written, or with `.ts` / `/index.ts` added. */
const fileOf = (p: string): string => [p, `${p}.ts`, join(p, 'index.ts')].find((c) => existsSync(c) && statSync(c).isFile()) ?? p;

const edges: { from: string; to: string; file: string }[] = [];
/** File → the files it imports (within the repo), for the transitive checks. */
const graph = new Map<string, string[]>();
/** Aliased specifiers this scan doesn't understand: each must be added here on purpose. */
const unknown: string[] = [];
/** lib/world read from outside by a relative path (the house style is the alias, as for layout/, store/, sync/). */
const relativeWorld: string[] = [];
for (const f of files(LIB)) {
  const out: string[] = [];
  for (const [, spec] of readFileSync(f, 'utf8').matchAll(/(?<![\w'".-])(?:from|import)\s*\(?\s*['"]([^'"\s,]+)['"]/g)) {
    let target: string;
    if (spec.startsWith('#lib/')) target = join(LIB, spec.slice(5));
    else if (spec.startsWith('$lib/')) target = join(LIB, spec.slice(5));
    else if (spec.startsWith('.')) target = resolve(dirname(f), spec);
    else if (/^\$app\/|^\$service-worker$/.test(spec) || /^(@[\w.-]+\/)?[\w.-]+(\/[\w./-]+)?(\?(worker&)?url)?$|^node:/.test(spec)) continue; // packages (a file of one as a URL: `?url`, `?worker&url`), Kit's modules
    else { unknown.push(`${relative(LIB, f)}: ${spec}`); continue; }
    out.push(fileOf(target));
    const from = folderOf(f);
    const to = folderOf(target);
    if (from !== to) edges.push({ from, to, file: relative(LIB, f) });
    if (from !== to && to === 'world' && !spec.startsWith('#lib/world/')) relativeWorld.push(`${relative(LIB, f)}: ${spec}`);
  }
  graph.set(f, out);
}

/** Every file reachable from `start` through imports. */
function reachable(start: string): Set<string> {
  const seen = new Set<string>();
  const todo = [start];
  while (todo.length) {
    const f = todo.pop()!;
    for (const g of graph.get(f) ?? []) if (!seen.has(g)) (seen.add(g), todo.push(g));
  }
  return seen;
}

describe('src/lib folder boundaries', () => {
  it('every folder is on the allow-list', () => {
    expect(edges.length).toBeGreaterThan(100); // the scan found the imports
    expect(new Set(edges.map((e) => e.from)).difference(new Set(Object.keys(ALLOW)))).toEqual(new Set());
  });

  it('imports only what its folder allows', () => {
    // art.ts and sound/manifest.ts bundle static/art/manifest.json and static/audio/manifest.json (outside src/lib),
    // sound/kk.ts imports static/audio/kk.json (its own chunk), the saved map areas the worker's names and tile keys
    // for them (SAVE_HEADER, tileKey), マイ食品's pictures its photo cache's name (customPics.svelte.ts), and 保養所ボット's demo the ITS contract's example (its/contract-example.json): the only
    // allowed reaches outside; storage.use the worker's file stores (sync/cacheSizes.ts → service-worker/blobCache.ts).
    const outside = (e: { from: string; to: string; file: string }) =>
      (e.from === 'art' && e.to.endsWith('static/art/manifest.json')) || (e.from === 'sound' && /static\/audio\/(manifest|kk)\.json$/.test(e.to)) ||
      ((e.from === 'offline' || (e.from === 'components' && (e.file.endsWith('food/customPics.svelte.ts') || e.file.endsWith('hiking/photos.svelte.ts')))) && e.to.endsWith('service-worker/paths.ts')) || (e.from === 'its' && e.to.endsWith('its/contract-example.json')) || (e.file.endsWith('sync/cacheSizes.ts') && e.to.endsWith('service-worker/blobCache.ts'));
    const bad = edges
      .filter((e) => !(ALLOW[e.from] ?? []).includes(e.to) && !FREE.includes(e.to) && !outside(e))
      .map((e) => `${e.file} → ${e.to}`);
    expect(bad).toEqual([]);
  });

  it('each folder an allow-list names is still imported (a DOMAIN spread aside): a gone edge leaves the list', () => {
    const spread = (list: string[]) => DOMAIN.every((d) => list.includes(d));
    const stale = Object.entries(ALLOW).flatMap(([a, list]) =>
      list.filter((b) => !(spread(list) && DOMAIN.includes(b)) && !edges.some((e) => e.from === a && e.to === b)).map((b) => `${a} → ${b}`));
    expect(stale).toEqual([]);
  });

  it("Tokyo's calendar one way: a folder that may import time/ takes contract/tokyo.ts's names from time/dates.ts", () => {
    const tokyo = join(LIB, 'contract', 'tokyo.ts');
    const bad = [...graph].filter(([f, to]) => to.includes(tokyo) && folderOf(f) !== 'time' && (ALLOW[folderOf(f)] ?? []).includes('time')).map(([f]) => relative(LIB, f));
    expect(bad).toEqual([]);
  });

  it('no folder loop: no folder reaches back to itself through others (but the loops listed, on their way out)', () => {
    const next = new Map<string, Set<string>>();
    for (const e of edges) if (!e.to.startsWith('..') && !LOOPS.some(([a, b]) => e.from === a && e.to === b)) next.set(e.from, (next.get(e.from) ?? new Set()).add(e.to));
    const reaches = (a: string) => {
      const seen = new Set<string>(), todo = [a];
      while (todo.length) for (const b of next.get(todo.pop()!) ?? []) if (!seen.has(b)) (seen.add(b), todo.push(b));
      return seen;
    };
    expect([...next.keys()].filter((a) => reaches(a).has(a)).sort()).toEqual([]);
    for (const [a, b] of LOOPS) expect(edges.some((e) => e.from === a && e.to === b), `${a} → ${b} (gone: off the list)`).toBe(true);
  });
});

/** Folder edges that close a loop, each on its way out. English Study and すごろく sit on components/' kit (ui/,
 *  characters/); back the other way: the HUD opening English Study (island/Hud, HudMenu, sheetChunks →
 *  english/open.svelte.ts: the kit as a folder of its own ends that one, once ui/ and characters/ stop reaching into
 *  motion/ and look/). */
const LOOPS: [string, string][] = [['components', 'english']];

// Inside components/: the 3D renderers and rooms draw, the sheets are the UI over them. A renderer never imports a
// sheet (what both need is world/'s, or a kit's), and a sheet another sheet only by an edge named here.
const RENDERERS = ['world3d', 'villager3d', 'player3d', 'person3d', 'rooms', 'homes', 'tent', 'museum', 'shop'];
const SHEETS = ['panel', 'health', 'food', 'wallet', 'board', 'kiroku', 'bots', 'travel', 'hiking', 'wedding', 'look', 'sheets', 'editor'];
/** The one renderer → sheet edge: the villagers' portraits (すがた's), the cards' faces on the island and in the rooms. */
const RENDERER_READS = ['look/portraits.svelte.ts'];
/** Sheet → sheet, on purpose: ごはん on けんこう's goals and session (whose; their charts are components/chart's) and
 *  けんこう hosting ごはん, 登山 on 旅行's guide kit (and its packing) and 旅行's day opening a trail, the panel's own
 *  pages (すがた, the wallet), the harvest overlay's fill (the wallet's), anyone's きろく formatters. */
const SHEET_EDGES: Record<string, string[]> = {
  food: ['health'], health: ['food'], hiking: ['travel'], travel: ['hiking'],
  panel: ['look', 'wallet', 'kiroku'], sheets: ['wallet']
};
/** The charts 健康 and ごはん share (components/chart/) read of the sheets only けんこう's goals (a card's goal line, its
 *  label and editor, a value's words) and ごはん's pictures for protein's and carbs' icons. */
const CHART_READS = ['health/goals.ts', 'health/GoalEdit.svelte', 'food/pics/egg.webp', 'food/pics/rice.webp'];
const subOf = (f: string) => relative(join(LIB, 'components'), f).split('/');
const componentEdges = [...graph].flatMap(([f, to]) => {
  const [a, ...rest] = subOf(f);
  return a.startsWith('..') || !rest.length ? [] : to.map((t) => ({ file: relative(LIB, f), a, b: subOf(t)[0], to: subOf(t).join('/') })).filter((e) => !e.b.startsWith('..') && e.b !== e.a);
});

describe('inside components/', () => {
  it('a renderer never imports a sheet (but the portraits)', () => {
    expect(componentEdges.length).toBeGreaterThan(100);
    const bad = componentEdges.filter((e) => RENDERERS.includes(e.a) && SHEETS.includes(e.b) && !RENDERER_READS.includes(e.to));
    expect(bad.map((e) => `${e.file} → ${e.to}`)).toEqual([]);
  });

  it('a sheet imports another sheet only by an edge on the list (anyone may read きろく’s formatters)', () => {
    const bad = componentEdges.filter((e) => SHEETS.includes(e.a) && SHEETS.includes(e.b) && e.b !== 'kiroku' && !(SHEET_EDGES[e.a] ?? []).includes(e.b));
    expect(bad.map((e) => `${e.file} → ${e.to}`)).toEqual([]);
    // (each edge listed still there: a gone one leaves the list)
    for (const [a, bs] of Object.entries(SHEET_EDGES)) for (const b of bs) expect(componentEdges.some((e) => e.a === a && e.b === b), `${a} → ${b}`).toBe(true);
  });

  it('the charts import of the sheets only けんこう’s goals and two of ごはん’s pictures', () => {
    const reads = componentEdges.filter((e) => e.a === 'chart' && SHEETS.includes(e.b));
    expect(reads.filter((e) => !CHART_READS.includes(e.to)).map((e) => `${e.file} → ${e.to}`)).toEqual([]);
    // (each listed still read: a gone one leaves the list)
    for (const to of CHART_READS) expect(reads.some((e) => e.to === to), to).toBe(true);
  });
});

describe('English Study’s banks', () => {
  it('the app never bundles clips/ (each bank a file of its own: lib/english/data.ts), only its index, `clips/index.ts?english-index`', () => {
    const CLIPS = join(LIB, 'english/clips/');
    const app = [...graph.keys()].filter((f) => !f.endsWith('.test.ts') && !f.startsWith(CLIPS));
    const bad = app.filter((f) => [...reachable(f)].some((g) => g.startsWith(CLIPS) && !g.includes('?')));
    expect(bad.map((f) => relative(LIB, f))).toEqual([]);
    expect(graph.get(join(LIB, 'english/data.ts'))).toContain(join(CLIPS, 'index.ts?english-index'));
  });
});

describe('the relay boundary', () => {
  it('relay/src (the Worker) imports from the app only contract/; its tools (scripts, tests) contract/, the money\'s stage (lib/finance/) and the names (config/people.ts); contract/ reaches only itself, types.ts and random.ts', () => {
    const RELAY = resolve(LIB, '../../../relay');
    const APP = resolve(LIB, '../..');
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : walk(p)) : /\.ts$/.test(f) ? [p] : [];
    });
    const seen: string[] = [];
    const bad: string[] = [];
    const contract = (f: string) => f.startsWith(join(LIB, 'contract/')) || f === join(LIB, 'types.ts') || f === join(LIB, 'random.ts');
    const tool = (f: string) => contract(f) || f.startsWith(join(LIB, 'finance/')) || f === join(LIB, 'config/people.ts');
    for (const dir of ['src', 'test', 'scripts'])
      for (const f of walk(join(RELAY, dir)))
        for (const [, spec] of readFileSync(f, 'utf8').matchAll(/(?<![\w'".-])(?:from|import)\s*\(?\s*['"]([^'"\s,]+)['"]/g)) {
          if (!spec.startsWith('.')) continue;
          const target = fileOf(resolve(dirname(f), spec));
          if (!target.startsWith(`${APP}/`)) continue;
          seen.push(target);
          const ok = dir === 'src' ? contract : tool;
          // (what it reaches in turn too: the Worker the contract alone, the tools the stage)
          for (const r of [target, ...reachable(target)]) if (!ok(r)) bad.push(`${relative(RELAY, f)} → ${relative(APP, r)}`);
        }
    expect(seen.length).toBeGreaterThan(10); // the scan found the relay's imports
    expect([...new Set(bad)]).toEqual([]);
    const fromContract = [...graph.keys()].filter((f) => f.startsWith(join(LIB, 'contract/')) && !/\.test\.ts$/.test(f)).flatMap((f) => [...reachable(f)]);
    expect([...new Set(fromContract)].filter((f) => !contract(f)).map((f) => relative(APP, f))).toEqual([]);
  });
});

describe('import specifiers', () => {
  it('are all understood by this scan (relative, #lib/, $lib/, a package or Kit)', () => {
    expect(unknown).toEqual([]);
  });
});

describe('lib/world is the game model', () => {
  it('is imported from outside as #lib/world/…, never by a relative path', () => {
    expect(relativeWorld).toEqual([]);
  });

  it('touches no element, style or animation: the DOM glue (placement, hit boxes, clouds, echoes) is components/island’s', () => {
    const DOM = /\b(?:document|window)\.|\bHTMLElement\b|\.getAnimations\(|\bmatchMedia\(|\.getBoundingClientRect\(|\.querySelector(?:All)?\(/g;
    // (sceneDay.ts tells the page a plot was watered: one event on document)
    const ALLOWED = ['sceneDay.ts: document.'];
    const world = join(LIB, 'world');
    const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const found = new Set(files(world).flatMap((f) => [...code(f).matchAll(DOM)].map((m) => `${relative(world, f)}: ${m[0]}`)));
    expect(found.size).toBeGreaterThan(0); // the scan sees sceneDay's
    expect([...found].filter((h) => !ALLOWED.includes(h))).toEqual([]);
  });
});

describe('weight is never rewarded', () => {
  it('model/bells.ts and scoring/* never import model/weight.ts, even indirectly', () => {
    const weight = join(LIB, 'model/weight.ts');
    expect(existsSync(weight)).toBe(true);
    const roots = [join(LIB, 'model/bells.ts'), ...readdirSync(join(LIB, 'scoring')).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f)).map((f) => join(LIB, 'scoring', f))];
    expect(roots.length).toBeGreaterThanOrEqual(2); // model/bells.ts + scoring/bells.ts
    expect(roots.filter((r) => reachable(r).has(weight)).map((r) => relative(LIB, r))).toEqual([]);
    // the check can see an import of weight.ts (けんこう reaches it)
    expect(reachable(join(LIB, 'components/health/Health.svelte')).has(weight)).toBe(true);
  });
});

describe('world3d\'s modules and the island (R3 M7, R9a-M30)', () => {
  it('reach into island/ and tent/ only where accepted: the e2e probe\'s types, the seats, the play and K.K.\'s stool, the layout sync, the room packs', () => {
    // (Island3D.svelte is the island's 3D view and reads the island's state by design; the scene's sizes and season
    // tables live in lib/world/scene.ts, so no module needs island/ for them)
    const ACCEPTED: Record<string, string[]> = {
      'outdoorModels.ts': ['tent/roomPacks.ts'],
      'pick3d.ts': ['island/probe.ts'],
      'objects.ts': ['island/kkSlider.ts'],
      'villagers.ts': ['tent/playPose.ts', 'island/islandPlay.ts', 'island/site.svelte.ts', 'island/sitting.ts'],
      'villagerFrame.ts': ['island/probe.ts']
    };
    const W3 = join(LIB, 'components/world3d');
    const got: Record<string, string[]> = {};
    for (const f of readdirSync(W3).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))) {
      const hits = [...readFileSync(join(W3, f), 'utf8').matchAll(/from '\.\.\/((?:island|tent)\/[^']+)'/g)].map((m) => m[1]);
      if (hits.length) got[f] = [...new Set(hits)].sort();
    }
    expect(got).toEqual(Object.fromEntries(Object.entries(ACCEPTED).map(([k, v]) => [k, [...v].sort()])));
  });
});

describe('world.ts\'s live bindings (R3 M1, R9a-M30b)', () => {
  it('are never copied at a module\'s top level (a copy keeps the fixed island\'s value after setWorld)', () => {
    const lets = [...readFileSync(join(LIB, 'world/world.ts'), 'utf8').matchAll(/^export let ([A-Z_0-9]+)/gm)].map((m) => m[1]);
    expect(lets.length).toBeGreaterThan(20);
    const bad: string[] = [];
    for (const f of files(LIB)) {
      if (f.endsWith('world/world.ts') || f.endsWith('.test.ts')) continue;
      const src = readFileSync(f, 'utf8');
      const names = new Set<string>();
      for (const [, list] of src.matchAll(/import \{([^}]*)\} from '(?:#lib\/world\/world\.ts|\.\/world\.ts|(?:\.\.\/)+world\/world\.ts)'/g))
        for (const part of list.split(',')) {
          const [orig, as] = part.replace(/\btype\s+/, '').trim().split(/\s+as\s+/);
          if (lets.includes(orig)) names.add(as ?? orig);
        }
      if (!names.size) continue;
      // a top-level const or let (a .svelte file's script at two spaces) whose value reads one outside a function or a getter
      const top = f.endsWith('.svelte') ? /^ {2}(?:export )?(?:const|let) [\w$]+(?::[^=]+)? = (.*)$/ : /^(?:export )?(?:const|let) [\w$]+(?::[^=]+)? = (.*)$/;
      src.split('\n').forEach((line, i) => {
        const rhs = top.exec(line)?.[1];
        if (!rhs || /^\$derived/.test(rhs)) return;
        for (const n of names) {
          const at = new RegExp(`(?<![\\w.$])${n}(?![\\w$])`).exec(rhs)?.index;
          if (at !== undefined && !/=>|\bfunction\b|\bget\s+\w+\(/.test(rhs.slice(0, at))) bad.push(`${relative(LIB, f)}:${i + 1}: ${n}`);
        }
      });
    }
    expect(bad).toEqual([]);
  });
});

describe('scenery is never rewarded', () => {
  it('model/bells.ts and scoring/* never import model/finds.ts (the ずかん) or the island scenery, even indirectly', () => {
    const finds = join(LIB, 'model/finds.ts');
    expect(existsSync(finds)).toBe(true);
    const roots = [join(LIB, 'model/bells.ts'), ...readdirSync(join(LIB, 'scoring')).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f)).map((f) => join(LIB, 'scoring', f))];
    const bad = (r: string) => [...reachable(r)].some((f) => f === finds || f.includes('/components/island/') || relative(LIB, f).startsWith('world/'));
    expect(roots.filter(bad).map((r) => relative(LIB, r))).toEqual([]);
  });
});

describe('かいがら never mix with ベル', () => {
  it('the economy (model/bells.ts, scoring/*) never imports the shop’s fold, and the shop never the economy or its prices', () => {
    const shop = [join(LIB, 'model/shop.ts'), join(LIB, 'contract/shop.ts')];
    for (const f of shop) expect(existsSync(f)).toBe(true);
    const economy = [join(LIB, 'model/bells.ts'), ...readdirSync(join(LIB, 'scoring')).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f)).map((f) => join(LIB, 'scoring', f))];
    // (the model's State reads the shop's rows as it reads a tally's: model/state.ts → contract/shop.ts, its shapes only)
    expect(economy.filter((r) => reachable(r).has(shop[0])).map((r) => relative(LIB, r))).toEqual([]);
    const bells = [...economy, join(LIB, 'config/rules.ts'), join(LIB, 'contract/rules.ts')];
    expect(shop.filter((r) => bells.some((f) => reachable(r).has(f))).map((r) => relative(LIB, r))).toEqual([]);
  });
});

describe('the buy prices stay off the first load', () => {
  it('only the relay imports contract/shopCheck.ts, and the model never reaches the buy price list', () => {
    const check = join(LIB, 'contract/shopCheck.ts'), prices = join(LIB, 'contract/buyPrices.ts');
    for (const f of [check, prices]) expect(existsSync(f)).toBe(true);
    expect([...graph].filter(([, to]) => to.includes(check)).map(([f]) => relative(LIB, f))).toEqual([]);
    // (the model's State takes the record's rules, contract/record.ts, and the shop's shapes, contract/shop.ts)
    expect(reachable(join(LIB, 'model/state.ts')).has(prices)).toBe(false);
    // the check can see it: the shop's room reaches the list
    expect(reachable(join(LIB, 'components/shop/ShopRoom.svelte')).has(prices)).toBe(true);
  });
});

describe('the money’s rules and the relay’s log events stay off the first load', () => {
  it('the record’s rules and the phones’ log never reach contract/finance.ts nor contract/logRelay.ts', () => {
    const fin = join(LIB, 'contract/finance.ts'), relayLog = join(LIB, 'contract/logRelay.ts');
    for (const f of [fin, relayLog]) expect(existsSync(f)).toBe(true);
    // (the model's State and compaction take contract/record.ts; sync/log.ts the phones' registry, contract/log.ts)
    for (const r of ['model/state.ts', 'model/compact.ts', 'sync/log.ts']) expect([fin, relayLog].filter((f) => reachable(join(LIB, r)).has(f)).map((f) => relative(LIB, f)), r).toEqual([]);
    // the check can see them: お金's source reaches the money's rules, the record's whole check both
    expect(reachable(join(LIB, 'components/finance/source.ts')).has(fin)).toBe(true);
    expect(reachable(join(LIB, 'contract/shopCheck.ts')).has(fin)).toBe(true);
  });
});

describe('the statement readers stay with the desk', () => {
  it('only the desk and the readers themselves import contract/table.ts, bankMemo.ts and sources/; no phone ever reaches them', () => {
    const readers = [join(LIB, 'contract/table.ts'), join(LIB, 'contract/bankMemo.ts'), ...readdirSync(join(LIB, 'contract/sources')).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f)).map((f) => join(LIB, 'contract/sources', f))];
    for (const f of readers) expect(existsSync(f), f).toBe(true);
    const own = (f: string) => readers.includes(f) || relative(LIB, f).startsWith('components/finance/desk/') || relative(LIB, f).startsWith('finance/import/') || f === join(LIB, 'contract/statement.ts') || f === join(LIB, 'contract/bankKey.ts'); // (bankKey: the formats' ids, a type)
    expect([...graph].filter(([f, to]) => !own(f) && to.some((t) => readers.includes(t))).map(([f]) => relative(LIB, f))).toEqual([]);
    // (every import followed, the lazy ones too: /money's phone page and the island's お金 sheet; the desk is the route's own chunk)
    for (const r of ['components/finance/MoneyApp.svelte', 'components/finance/MoneySheet.svelte']) expect(readers.filter((f) => reachable(join(LIB, r)).has(f)).map((f) => relative(LIB, f)), r).toEqual([]);
    // the check can see them: the desk's import reaches the adapters
    expect(reachable(join(LIB, 'components/finance/desk/BankImport.svelte')).has(join(LIB, 'contract/sources/sony-futsu.ts'))).toBe(true);
  });
});

describe('the desk\'s code stays off the phones\' and the island\'s loads', () => {
  it('the rules (contract/finRules.ts), the record\'s check (shopCheck.ts), the desk (components/finance/desk/) and the import\'s stage (lib/finance/import/): never reached from the island, the お金 sheet or the /money phone app, lazy imports too (but the desk\'s own chunk)', () => {
    const banned = (f: string) => {
      const r = relative(LIB, f);
      // (the desk's words and batch kinds the phones' History shares: labels.ts, batchKind.ts, exportRows.ts' Cell)
      return r === 'contract/finRules.ts' || r === 'contract/shopCheck.ts' || r.startsWith('finance/import/') || (r.startsWith('components/finance/desk/') && !/desk\/(labels|batchKind|exportRows)\.ts$/.test(r));
    };
    for (const f of ['contract/finRules.ts', 'contract/shopCheck.ts', 'finance/import/prepare.ts', 'components/finance/desk/DeskApp.svelte']) expect(existsSync(join(LIB, f)), f).toBe(true);
    // (the /money app opens the desk by a lazy import of DeskApp: its own chunk, load-budget.ts keeps it off the first load)
    const phone = (start: string) => {
      const seen = new Set<string>(), todo = [start];
      while (todo.length) for (const g of graph.get(todo.pop()!) ?? []) if (!seen.has(g) && !g.endsWith('desk/DeskApp.svelte')) (seen.add(g), todo.push(g));
      return seen;
    };
    for (const r of ['components/finance/MoneyApp.svelte', 'components/finance/MoneySheet.svelte', 'components/finance/MoneyView.svelte', 'model/state.ts'])
      expect([...phone(join(LIB, r))].filter(banned).map((f) => relative(LIB, f)), r).toEqual([]);
    // the check can see them: the desk reaches the stage
    expect(reachable(join(LIB, 'components/finance/desk/DeskApp.svelte')).has(join(LIB, 'finance/import/prepare.ts'))).toBe(true);
  });
});

describe('お金 has no island in it', () => {
  /** What a file can load (its imports, lazy ones too, but not a type's: `import type`, `typeof import()` load nothing). */
  function loads(start: string): Set<string> {
    const seen = new Set<string>(), todo = [start];
    while (todo.length) {
      const f = todo.pop()!;
      if (!/\.(ts|svelte)$/.test(f) || !existsSync(f)) continue;
      const src = readFileSync(f, 'utf8').replace(/import\s+type\s[^;]*?from\s*['"][^'"]+['"]|typeof\s+import\s*\(\s*['"][^'"]+['"]\s*\)/g, '');
      for (const [, spec] of src.matchAll(/(?<![\w'".-])(?:from|import)\s*\(?\s*['"]([^'"\s,]+)['"]/g)) {
        const to = /^[#$]lib\//.test(spec) ? join(LIB, spec.slice(5)) : spec.startsWith('.') ? resolve(dirname(f), spec) : null;
        const g = to && fileOf(to);
        if (g && !seen.has(g)) (seen.add(g), todo.push(g));
      }
    }
    return seen;
  }
  it('its screens (the /money app, its desk, the island\'s お金 sheet) never load the island\'s figures, art, looks, world or fonts, lazy imports too', () => {
    const island = (f: string) => {
      const r = relative(LIB, f);
      return /^(components\/(characters|island|world3d|rooms)\/|artPack\/|villagers\/|world\/)/.test(r)
        || ['art.ts', 'components/ui/islandKitParts.ts', 'components/ui/NookScreen.svelte', 'components/ui/Sprites.svelte', 'styles/fonts.css', 'styles/fredoka.css'].includes(r);
    };
    // (the check can see them: the toasts' figures do load them)
    expect([...loads(join(LIB, 'components/ui/islandKitParts.ts'))].some(island)).toBe(true);
    for (const r of ['components/finance/MoneyApp.svelte', 'components/finance/MoneySheet.svelte', 'components/finance/desk/DeskApp.svelte'])
      expect([...loads(join(LIB, r))].filter(island).map((f) => relative(LIB, f)), r).toEqual([]);
  });
});

describe('meals are never rewarded', () => {
  it('model/bells.ts and scoring/* never import the food catalog (lib/food/) or the model’s meal log, even indirectly', () => {
    const roots = [join(LIB, 'model/bells.ts'), ...readdirSync(join(LIB, 'scoring')).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f)).map((f) => join(LIB, 'scoring', f))];
    const food = (f: string) => relative(LIB, f).startsWith('food/') || f === join(LIB, 'model/food.ts');
    expect(roots.filter((r) => [...reachable(r)].some(food)).map((r) => relative(LIB, r))).toEqual([]);
  });
});
