// Every i18n key, sprite symbol and art file the UI uses exists, and none is left unused. Usage is read
// from the UI's sources (components, routes, the store, i18n, villagers, the art helpers): string literals, plus
// the static prefix of a dynamic key at whole dot segments (`panel.tab.${id}`). The host's lines (`host.<line>`) are
// picked by name.
import { DECOR_ART } from '#lib/world/decor.ts';
import { FIXED_ART } from '#lib/world/fixedDecor.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import jaMainCore from '#lib/i18n/ja.json';
import jaMainIsland from '#lib/i18n/island.ja.json';
const jaMain = { ...jaMainCore, ...jaMainIsland };
import enMainCore from '#lib/i18n/en.json';
import enMainIsland from '#lib/i18n/island.en.json';
const enMain = { ...enMainCore, ...enMainIsland };
import jaTab from '#lib/i18n/kenkou.ja.json';
import enTab from '#lib/i18n/kenkou.en.json';
import jaSheets from '#lib/i18n/sheets.ja.json';
import enSheets from '#lib/i18n/sheets.en.json';
import jaFood from '#lib/i18n/food.ja.json';
import enFood from '#lib/i18n/food.en.json';
import jaTravel from '#lib/i18n/travel.ja.json';
import enTravel from '#lib/i18n/travel.en.json';
import jaLink from '../pub/i18n/link.ja.json';
import enLink from '../pub/i18n/link.en.json';
import jaCalboard from '#lib/i18n/calboard.ja.json';
import enCalboard from '#lib/i18n/calboard.en.json';
import jaWed from '#lib/i18n/wedding.ja.json';
import enWed from '#lib/i18n/wedding.en.json';
import jaTodo from '#lib/i18n/todo.ja.json';
import jaShare from '#lib/i18n/share.ja.json';
import enShare from '#lib/i18n/share.en.json';
import jaCal from '#lib/i18n/calendar.ja.json';
import enCal from '#lib/i18n/calendar.en.json';
import jaMoney from '#lib/i18n/money.ja.json';
import enMoney from '#lib/i18n/money.en.json';
import enTodo from '#lib/i18n/todo.en.json';
import jaGym from '#lib/i18n/gym.ja.json';
import enGym from '#lib/i18n/gym.en.json';
import jaIts from '#lib/i18n/its.ja.json';
import enIts from '#lib/i18n/its.en.json';
import enKalori from '#lib/i18n/kalori.en.json';
import enJobs from '#lib/i18n/jobs.en.json';
import jaBots from '#lib/i18n/bots.ja.json';
import enBots from '#lib/i18n/bots.en.json';
import jaNames from '#lib/i18n/catch.ja.json';
import enNames from '#lib/i18n/catch.en.json';
import jaCatalog from '#lib/i18n/catalog.ja.json';
import enCatalog from '#lib/i18n/catalog.en.json';
import jaTent from '#lib/i18n/tent.ja.json';
import enTent from '#lib/i18n/tent.en.json';
import jaRooms from '#lib/i18n/rooms.ja.json';
import enRooms from '#lib/i18n/rooms.en.json';
import jaVisitors from '#lib/i18n/visitors.ja.json';
import enVisitors from '#lib/i18n/visitors.en.json';
import { artKeys, REACTIONS } from '#lib/art.ts';
import { RING_FRUITS } from '#lib/config/rules.ts';
import { ROSTER_IDS } from '#lib/villagers/roster.ts';
import { KIND_LIST } from '#lib/layout/catalog.ts';
import MODELS from '#lib/components/world3d/assets.json';
import { BUGS, FISH, JUNK } from '#lib/world/critters.ts';
import { critterArt } from '#lib/world/critterBits.ts';
import { POND_FISH } from '#lib/world/pondFish.ts';
import { FOSSILS, FRAGMENTS, SHELLS, findArt } from '#lib/world/beach.ts';
import { PEARL, SEA } from '#lib/world/sea.ts';
import { MUSHROOMS } from '#lib/world/mushrooms.ts';
import { EGGS } from '#lib/world/eggs.ts';
import { GOODS } from '#lib/contract/pocket.ts';
import { pocketItem } from '#lib/components/shop/pocket.ts';

const LIB = import.meta.dirname;
const SRC = join(LIB, '..');
/** Code outside the UI that hands i18n keys to it (the model's host line, labels, …). */
const EMITTER_DIRS = ['lib/model', 'lib/scoring', 'lib/config', 'lib/contract', 'lib/time'];
const UI_DIRS = ['lib/components', 'lib/calendar', 'lib/world', 'lib/gym', 'lib/its', 'lib/kalori', 'lib/jobs', 'lib/store', 'lib/sync', 'lib/ui-state', 'lib/i18n', 'lib/villagers', 'routes', 'lib/art.ts', 'lib/sound/sound.svelte.ts', 'lib/sound/player.svelte.ts', 'pub'];

function files(p: string): string[] {
  try {
    return readdirSync(p, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(p, d.name)) : [join(p, d.name)]));
  } catch {
    return [p];
  }
}
const sources = UI_DIRS.flatMap((d) => files(join(SRC, d)))
  .filter((f) => /\.(ts|svelte)$/.test(f) && !/\.test\.ts$/.test(f))
  .map((f) => ({ f: relative(SRC, f), text: readFileSync(f, 'utf8') }));
const code = sources.map((s) => s.text).join('\n');
const literals = new Set([...code.matchAll(/(['"`])([\w.:/-]+)\1/g)].map((m) => m[2]));
/** `prefix.${…}`, `'prefix.' + …`, `"prefix.{…}"` (Svelte attribute interpolation). */
const prefixes = new Set([
  ...[...code.matchAll(/`([\w.:/-]+)\$\{/g)].map((m) => m[1]),
  ...[...code.matchAll(/['"]([\w.:/-]+)['"]\s*\+/g)].map((m) => m[1]),
  ...[...code.matchAll(/"([\w.:/#-]+)\{/g)].map((m) => m[1])
]);
const hostLines = new Set([...code.matchAll(/(?:hostLine\(|===\s*)'(\w+)'/g)].map((m) => m[1]));
const DYNAMIC: readonly RegExp[] = [
  // panel/previewLabel.ts: `${zone}.${key}.${v}`, 設定's 季節 (zone 'season') over ui-state/preview.ts's choices
  /^season\.(event|season|weather|tod)\.[\w-]+$/,
  // tent/TentEdit.svelte 広さ: `tent.size.s${n}` over contract/tent.ts ROOM_SIZES
  /^tent\.size\.s\d+$/
];
/** A dynamic key's prefix covers a key at whole dot segments only (`shop.${id}` covers `shop.snack`; `sea${n}` doesn't
 *  cover `season.*`). The families built otherwise are listed in DYNAMIC, with where their ids come from. */
const covers = (p: string, key: string) => key.startsWith(p) && (p.endsWith('.') || key[p.length] === '.');
const usedBy = (key: string, prefixOk = true) => literals.has(key) || (prefixOk && ([...prefixes].some((p) => covers(p, key)) || DYNAMIC.some((re) => re.test(key))));

/** The main catalogs, けんこう's (loaded with its tab), ごはん's (with the meal log), the catchables' names (loaded with the first catch or the
 *  ずかん), the balloon catalogue's and the rooms' (tent.*), as `t()` sees them once all are in. */
// (ボット → Jobs' strings, jobs.*, and its Chain menus row's, kalori.*, are English only by design: the user's ask,
// 2026-11-24; one catalog each, i18n/jobs.ts and i18n/kalori.ts, standing in Japanese's place too)
const jaJobs = enJobs, jaKalori = enKalori;
const ja: Record<string, string> = { ...jaMain, ...jaTab, ...jaSheets, ...jaFood, ...jaNames, ...jaCatalog, ...jaTent, ...jaRooms, ...jaVisitors, ...jaTravel, ...jaLink, ...jaCalboard, ...jaWed, ...jaTodo, ...jaShare, ...jaCal, ...jaMoney, ...jaGym, ...jaIts, ...jaKalori, ...jaJobs, ...jaBots };
const en: Record<string, string> = { ...enMain, ...enTab, ...enSheets, ...enFood, ...enNames, ...enCatalog, ...enTent, ...enRooms, ...enVisitors, ...enTravel, ...enLink, ...enCalboard, ...enWed, ...enTodo, ...enShare, ...enCal, ...enMoney, ...enGym, ...enIts, ...enKalori, ...enJobs, ...enBots };
/** A lazily loaded catalog's own key prefixes. */
const NAME_KEY = /^(critter|sea|beach|art)\.name\.|^art\.real\.|^fossil\.set\./;
/** The rooms' and すがた's own (i18n/rooms.ts; the rooms' NH names, tent.item.* …, are tent.ts's), the visitors' lines (i18n/visitors.ts). */
// (but the wallet's goods, shop.snack…, the record's refusal, shop.buyRefused, and もようがえ's ↻, decor.turn: the home picker's too)
const ROOMS_KEY = /^(tent|look)\.|^shop\.(?!(snack|dinner)(\.ex)?$|buyRefused$)|^decor\.(?!turn$)/, VISITORS_KEY = /^(chat|visitor)\./;
/** The balloon catalogue's names (i18n/catalog.ts, per language). */
const CATALOG_KEY = /^(item|recipe)\.name\./;

describe('i18n catalogs', () => {
  it('keep けんこう’s strings (health.*) in its own catalog, out of the first load', () => {
    for (const c of [jaTab, enTab]) expect(Object.keys(c).filter((k) => !k.startsWith('health.'))).toEqual([]);
    // (the lazy sheets' own: i18n/sheets.ts, never in the first load's catalog)
    const SHEETS = /^(goal|museum|pair|harvest|offline|homes)\./;
    for (const c of [jaSheets, enSheets]) expect(Object.keys(c).filter((k) => !SHEETS.test(k))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => SHEETS.test(k))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => k.startsWith('health.'))).toEqual([]);
  });
  it('the lazy sheets’ strings: each module naming one imports i18n/sheets.ts (else it shows the raw key)', () => {
    const names = sources.filter((s) => /\bt\(\s*['"`](goal|museum|pair|harvest|offline|homes)\./.test(s.text));
    expect(names.length).toBeGreaterThan(8);
    expect(names.filter((s) => !/from '(#lib\/i18n\/|(\.\.\/)*i18n\/|\.\/)sheets\.ts'|import '(#lib\/i18n\/|(\.\.\/)*i18n\/|\.\/)sheets\.ts'/.test(s.text)).map((s) => s.f)).toEqual([]);
  });
  it('keep ごはん’s strings (food.*) in its own catalog, out of the first load', () => {
    for (const c of [jaFood, enFood]) expect(Object.keys(c).filter((k) => !k.startsWith('food.'))).toEqual([]);
    for (const c of [jaMain, enMain, jaTab, enTab]) expect(Object.keys(c).filter((k) => k.startsWith('food.'))).toEqual([]);
  });
  it('keep りょこう’s strings (travel.*) in its own catalog, but the menu pill’s, out of the first load', () => {
    for (const c of [jaTravel, enTravel]) expect(Object.keys(c).filter((k) => !k.startsWith('travel.'))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => k.startsWith('travel.'))).toEqual([]);
    expect(Object.keys(jaTravel).sort()).toEqual(Object.keys(enTravel).sort());
  });
  it('keep けっこんしき’s strings (wed.*) in its own catalog, but the menu pill’s, out of the first load', () => {
    for (const c of [jaWed, enWed]) expect(Object.keys(c).filter((k) => !k.startsWith('wed.'))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => k.startsWith('wed.'))).toEqual([]);
  });
  it('keep ジムボット’s strings (gym.*) in its own catalog, out of the first load', () => {
    for (const c of [jaGym, enGym]) expect(Object.keys(c).filter((k) => !k.startsWith('gym.'))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => k.startsWith('gym.'))).toEqual([]);
  });
  it('keep メニューボット’s strings (kalori.*) in its own catalog, out of the first load', () => {
    expect(Object.keys(enKalori).filter((k) => !k.startsWith('kalori.'))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => k.startsWith('kalori.'))).toEqual([]);
  });
  it('keep Jobs’ strings (jobs.*) in its own catalog, out of the first load, English only (no Japanese among them)', () => {
    expect(Object.keys(enJobs).filter((k) => !k.startsWith('jobs.'))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => k.startsWith('jobs.'))).toEqual([]);
    const kana = /[\u3040-\u30ff\u4e00-\u9fff]/;
    for (const c of [enJobs, enKalori]) expect(Object.entries(c).filter(([, v]) => kana.test(v))).toEqual([]);
  });
  it('keep 保養所ボット’s strings (its.*) in its own catalog, out of the first load', () => {
    for (const c of [jaIts, enIts]) expect(Object.keys(c).filter((k) => !k.startsWith('its.'))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => k.startsWith('its.'))).toEqual([]);
  });
  it('keep ボット’s shared strings (bots.*) in their own catalog, but the menu’s 要対応, out of the first load', () => {
    for (const c of [jaBots, enBots]) expect(Object.keys(c).filter((k) => !k.startsWith('bots.'))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => k.startsWith('bots.'))).toEqual(['bots.attention', 'bots.say']);
    expect(Object.keys(jaBots).sort()).toEqual(Object.keys(enBots).sort());
  });
  it('keep the rooms’ and すがた’s strings (tent.*, look.*, shop.*, decor.*: i18n/rooms.ts) and the visitors’ lines (chat.*, visitor.*: i18n/visitors.ts) in their own catalogs, out of the first load', () => {
    for (const c of [jaRooms, enRooms]) expect(Object.keys(c).filter((k) => !ROOMS_KEY.test(k))).toEqual([]);
    for (const c of [jaVisitors, enVisitors]) expect(Object.keys(c).filter((k) => !VISITORS_KEY.test(k))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => ROOMS_KEY.test(k) || VISITORS_KEY.test(k))).toEqual([]);
    expect(Object.keys(jaRooms).sort()).toEqual(Object.keys(enRooms).sort());
    expect(Object.keys(jaVisitors).sort()).toEqual(Object.keys(enVisitors).sort());
  });
  it('the rooms’ and the visitors’ strings: each module naming one imports its catalog (else it shows the raw key)', () => {
    for (const [re, part] of [[/['"`](tent\.(?!glb)|look\.|shop\.(?!\$|buyRefused)|decor\.(?!turn'))[\w$]/, 'rooms'], [/['"`](chat\.sp\.|visitor\.)/, 'visitors']] as const) {
      // (world/visitors.ts and island/kkSlider.ts build a line's key for visitor.svelte.ts and kk.svelte.ts, which say
      // it; i18n/tent.ts loads the rooms' NH names; portraits' look.* are storage keys, museum/engine.ts's a comment)
      const names = sources.filter((s) => re.test(s.text) && !/^lib\/i18n\/|^lib\/world\/visitors\.ts$|island\/kkSlider\.ts$|look\/portraits\.svelte\.ts$|museum\/engine\.ts$/.test(s.f));
      expect(names.length, part).toBeGreaterThan(1);
      expect(names.filter((s) => !s.text.includes(`import '#lib/i18n/${part}.ts'`)).map((s) => s.f), part).toEqual([]);
    }
  });
  it('keep the catchables’ names in their own catalog (i18n/catch.ts), out of the first load', () => {
    for (const c of [jaNames, enNames]) expect(Object.keys(c).filter((k) => !NAME_KEY.test(k))).toEqual([]);
    for (const c of [jaMain, enMain]) expect(Object.keys(c).filter((k) => NAME_KEY.test(k))).toEqual([]);
  });
  it('keep the balloon catalogue’s names (i18n/catalog.ts) in their own catalogs, out of the first load', () => {
    for (const c of [jaCatalog, enCatalog]) expect(Object.keys(c).filter((k) => !CATALOG_KEY.test(k))).toEqual([]);
    for (const c of [jaMain, enMain, jaNames, enNames]) expect(Object.keys(c).filter((k) => CATALOG_KEY.test(k))).toEqual([]);
  });
  it('have the same keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ja).sort());
  });
  it('have no unused keys', () => {
    const unused = Object.keys(ja).filter((k) =>
      k.startsWith('host.') ? !usedBy(k, false) && !hostLines.has(k.slice(5)) : !usedBy(k)
    );
    expect(unused).toEqual([]);
  });
  it('have every key the model and the rules emit', () => {
    const namespaces = new Set(Object.keys(ja).map((k) => k.split('.')[0]));
    const emitted = EMITTER_DIRS.flatMap((d) => files(join(SRC, d)))
      .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))
      .flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/'([a-z]+\.[a-z_][\w.]*)'/g)].map((m) => m[1]))
      .filter((k) => namespaces.has(k.split('.')[0]) && !/\.(ts|js|json|svelte)$/.test(k));
    expect(emitted.length).toBeGreaterThan(0);
    expect([...new Set(emitted)].filter((k) => !(k in ja) || !(k in en))).toEqual([]);
  });
  it('have every key the UI names literally', () => {
    const keys = new Set(Object.keys(ja));
    const calls = [...code.matchAll(/\bt\(\s*'([\w.-]+)'\s*[,)]/g)].map((m) => m[1]);
    expect(calls.filter((k) => !keys.has(k))).toEqual([]);
  });
});

describe('sprite symbols (Sprites.svelte)', () => {
  const sprites = readFileSync(join(LIB, 'components/ui/Sprites.svelte'), 'utf8');
  const ids = [...sprites.matchAll(/<symbol id="([\w-]+)"/g)].map((m) => m[1]);
  const rest = sources.filter((s) => !s.f.endsWith('Sprites.svelte')).map((s) => s.text).join('\n');
  const refs = [...rest.matchAll(/href="#([\w-]+)"/g)].map((m) => m[1]);
  const named = new Set([...rest.matchAll(/'((?:i|f)-[\w-]+)'/g)].map((m) => m[1]));
  /** `#f-{fruit}`: the fruit fallbacks. */
  const fruitFallback = /href="#f-\{/.test(rest);
  it('every referenced symbol exists', () => {
    expect([...refs, ...named].filter((r) => !ids.includes(r))).toEqual([]);
  });
  it('every symbol is used', () => {
    const used = (id: string) => refs.includes(id) || named.has(id) || (fruitFallback && RING_FRUITS.some((f) => id === `f-${f}`));
    expect(ids.filter((id) => !used(id))).toEqual([]);
  });
});

describe('official art (static/art/manifest.json)', () => {
  const keys = artKeys();
  /** Keys built by the helpers in lib/art.ts from a fixed list. */
  const built = new Set([
    ...RING_FRUITS.map((f) => `fruit3d/${f}`),
    ...ROSTER_IDS.flatMap((id) => [`villagers/${id}`, `villagers/${id}-icon`]),
    ...REACTIONS.map((r) => `reactions/${r}`),
    // the scene's catches (world/critterBits.ts critterArt)
    ...[...Object.keys(FISH), ...Object.keys(POND_FISH), ...Object.keys(BUGS), ...JUNK, ...Object.keys(SEA)].map((id) => critterArt(id as keyof typeof FISH)),
    // the beach finds (world/beach.ts findArt)
    ...[...SHELLS.map(([id]) => id), PEARL, ...FOSSILS, ...FRAGMENTS, 'message-bottle', 'shovel', 'rock', 'watering-can'].map(findArt),
    // mushroom season (world/mushrooms.ts)
    ...[...MUSHROOMS.map(([id]) => id), 'rare-mushroom'].map(findArt),
    // Bunny Day's eggs (world/eggs.ts)
    ...EGGS.map(findArt),
    // the pocket's goods in the shop's うる (shop/pocket.ts: wood, a weed, the fruit…)
    ...Object.keys(GOODS).flatMap((id) => pocketItem(`goods:${id}`)?.art ?? []),
    // a present's recipe card (island/finds.svelte.ts); its items' and recipes' icons are outside the manifest (catalog.test)
    'presents/diy-recipe',
    // the decorations in their four facings (world/decor.ts decorArt)
    ...DECOR_ART,
    // the fixed decor's built keys (world/fixedDecor.ts: the snowboy's melting stages, the shishi-odoshi tipped)
    ...FIXED_ART,
    // the layout's tray and palette icons (layout/catalog.ts: IslandEdit, the editor)
    ...KIND_LIST.flatMap((d) => (d.icon ? [d.icon] : []))
  ]);
  /** `bushes/<id>`, `flowers/<id>`, the oaks: named by id in the scene code. */
  const byId = (k: string) => {
    const [group, id] = k.split('/');
    if (group === 'trees') return literals.has(id.replace(/^oak-/, '')) || literals.has(id);
    if (group === 'reactions') return literals.has(id);
    return ['bushes', 'flowers', 'money'].includes(group) && literals.has(id);
  };
  /** A 3D render's other looks (scripts/models.ts): the scene asks for `<key>-winter`, `-lit`, `-trunk`, `-canopy`. */
  const LOOK = /-(winter|lit|trunk|canopy)$/;
  const used = (k: string) => literals.has(k) || built.has(k) || byId(k);
  it('every file is used', () => {
    expect(keys.filter((k) => !used(k) && !(LOOK.test(k) && used(k.replace(LOOK, ''))))).toEqual([]);
  });
  it('every key named in the code exists: as art, or as a 3D model (world3d/assets.json: what only the 3D island draws)', () => {
    const named = [...literals].filter((l) => /^(bridges|bushes|deco|flowers|fruit|host|money|reactions|season|trees|villagers)\/[\w-]+$/.test(l));
    expect(named.filter((k) => !keys.includes(k) && !(k in MODELS.keys))).toEqual([]);
  });
});

// A prop read once for a starting value says so (`untrack`, or a writable $derived that follows it), not by silencing
// Svelte's warning: the count only goes down (review 4: 47; the 3D rooms' and the island scene's are what's left).
const IGNORES_MAX = 15;
describe('svelte-ignore state_referenced_locally (a ratchet)', () => {
  it(`at most ${IGNORES_MAX}`, () => {
    const n = files(join(SRC, 'lib')).concat(files(join(SRC, 'routes'))).filter((f) => f.endsWith('.svelte'))
      .reduce((s, f) => s + (readFileSync(f, 'utf8').match(/svelte-ignore state_referenced_locally/g)?.length ?? 0), 0);
    expect(n).toBeLessThanOrEqual(IGNORES_MAX);
  });
});
