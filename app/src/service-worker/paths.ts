// The worker's URL classifiers and cache names: what each path is, where it's kept, whether it's precached (the page
// side imports these alone: lib/offline, hiking, food pictures).
export const SHELL = 'island-shell-';

/** お金's own app's worker (service-worker/money.ts, its own registration under /money/): its shell's cache,
 *  `island-money-<version>`. Never the island worker's to delete (one Safari origin holds both). */
export const MONEY_PREFIX = 'island-money-';
export const isMoneyCache = (name: string): boolean => name.startsWith(MONEY_PREFIX);
/** The mark, there while /money/ shows the desk (routes/money: a wide window), that its worker answers a navigation
 *  online from the network (a reload is the deployed build), not its cached shell first (the phone's launch). */
export const MONEY_DESK = `${MONEY_PREFIX}desk`;
/** The page's own fetch of a tile to save (lib/offline/save.ts): the worker answers it from the network (USGS's and
 *  GSI's from the seen copy if there is one), never storing it among the seen tiles, and drops this header (a
 *  cross-origin request with it would need a preflight the tile hosts refuse). */
export const SAVE_HEADER = 'x-island-save';

/** The audio runtime cache (docs/design.md#engine-lifecycle). Every audio URL carries its file's content hash (`?v=`,
 *  lib/sound/manifest.ts), so a hit is never stale and is served without asking the network; a re-cut file is a new
 *  URL, and the old one ages out of its class's LRU. Three classes, each keeping its most recently used few: the music
 *  (the hours, the event music, the rooms: 0.1–1.1 MB each), K.K.'s songs (a song or two heard: they never push the
 *  hours out) and the rest (the effects and beds: small). */
export const AUDIO_CACHE = 'island-audio-v1';
export const isAudio = (path: string): boolean => path.includes('/audio/');
export const isMusic = (path: string): boolean => path.includes('/audio/music/') || path.includes('/audio/places/');
export const isFont = (path: string): boolean => /\.(woff2?|ttf)$/.test(path);
export const isVillagerArt = (path: string): boolean => path.includes('/art/villagers/');
/** The island's scenery art: the catches (fish, bugs, junk), the beach finds (shells, fossils, fragments, the bottle),
 *  the balloon presents and the visitors' extras (shown only when one is about or in the ずかん), NH's ground
 *  textures (terrain/nh/: the layout's terrain): cached on first use, not at install. */
export const isCritterArt = (path: string): boolean =>
  path.includes('/art/critters/') || path.includes('/art/finds/') || path.includes('/art/presents/') || path.includes('/terrain/');
/** The layout's pieces' 2D art (trees, bushes, flowers, the deco and decor, the bridges, the birthday hats) and the
 *  world's winter and night looks: the 3D island draws their models (none of it drawn there: scripts/unused-probe.ts;
 *  the hats too), so it is もようがえ's trays' pictures, cached on first use, not at install (~400 KB). */
export const isDecorArt = (path: string): boolean =>
  /\/art\/.+-(winter|lit)\.webp$/.test(path) || /\/art\/(trees|bushes|flowers|deco|decor|bridges)\//.test(path);
/** The tent's room (docs/design.md "The tent"): its models, wallpapers, floors and icons, fetched as the tent shows
 *  them and kept on first use in a store of their own that outlives builds (blobCache.ts `room`: a re-converted model
 *  has a new `?v=`); the players' parts' packs too (static/room/player/<home>.<hash>.pak: player3d/parts.ts, fetched
 *  whole). */
export const isRoomAsset = (path: string): boolean => path.includes('/room/');
/** The meal log's food data (static/food/, lib/food/load.ts): ~14 MB (3 MB of the core, the
 *  lazy products' 4 and chain menus' 7), fetched when the food sheet first opens and kept in
 *  a cache of its own that outlives builds; a barcode shard (jan/, ~5 KB gzipped) only once a scan asks for it, a chain
 *  menu's id shard (kal/, ~11 KB, made at the build) once a day or さいきん shows one of its foods, each kept while the
 *  index names its version (`jan`; kalori.json's). Each file carries its own version (`?v=`: index.json's `files`), so a refresh
 *  of one (Kalori's, weekly) refetches that one; index.json, which names them, doesn't. v2 since schema 2 (every file by
 *  column): the activate's sweep deletes v1, so this build never meets a file of the old layout. */
export const FOOD_CACHE = 'island-food-v2';
export const isFoodData = (path: string): boolean => /\/food\/((jan|kal)\/)?[\w-]+\.json$/.test(path);
/** English Study's banks (`english/c/<id>.<v>.json`, written by the build: lib/english/data.ts, catalog.ts bankPath):
 *  ~12 KB on the wire, ~35 KB as stored (the Cache API keeps the decoded body), fetched when a lesson opens or home prefetches it, never precached; served cache first in a cache of
 *  their own that outlives builds (the name carries the clip's version, so a copy is never stale). フレーズ's deck files
 *  (`english/p/<n>.<v>.json`, catalog.ts shardPath, ~28 KB gzipped each) the same way. */
export const ENGLISH_CACHE = 'island-english-v1';
export const ENGLISH_BANK = /\/english\/c\/([\w-]+)\.[0-9a-z]+\.json$/;
export const ENGLISH_SHARD = /\/english\/p\/(\d+)\.[0-9a-z]+\.json$/;
export const isEnglishData = (path: string): boolean => ENGLISH_BANK.test(path) || ENGLISH_SHARD.test(path);
/** ごはん's pictures (static/food-img/, lib/food/images.ts): content-hashed sprite sheets (and the products' part of the
 *  index, off.json, under its version), kept on first use in a store
 *  of their own that outlives builds (blobCache.ts `foodImg`); index.json, which names them, from the network first (its
 *  last copy offline). Once a new index is in, the sheets it no longer names go (foodImgStale). */
export const isFoodImg = (path: string): boolean => path.includes('/food-img/');
/** 保存した場所's photos (contract picUrl: Google's lh3 links, the card's <img crossorigin>): cached on view in a store
 *  of their own (blobCache `placePic`), bounded on their own (placePicEvict), so a few cards browsed never push out
 *  ごはん's pictures or the guides' photos. */
export const isPlacePic = (url: URL): boolean => url.origin === 'https://lh3.googleusercontent.com' && url.pathname.startsWith('/grass-cs/');
/** The guides' photos the SW caches on first view: the trips' (static/travel/, docs/travel.md "Offline") and トレイル's
 *  (static/hiking/, its Japan reference trails too: lib/hiking/net.ts) but each trip's precached cover and the tracks
 *  (~80 KB), and けっこんしき's banner (static/wedding/hero.webp; offline before, its plain fallback: ui/photoFallback.ts). */
export const isGuidePhoto = (path: string): boolean =>
  ((path.includes('/travel/') || path.includes('/hiking/')) && !/\/travel\/[\w-]+\/cover\.webp$|\/hiking\/tracks\/[\w-]+\.json$/.test(path)) || /^(\/[\w-]+)?\/wedding\/[\w-]+\.webp$/.test(path);

/** The maps' MapLibre: its chunk (`maplibre.*.js`, named so by vite.config.ts, with the maps' engines), its worker and
 *  its CSS (~1.8 MB raw, ~480 KB on the wire): not at install, but kept in the shell the first time a map draws, and
 *  carried by each install after that (copied when unchanged, fetched when changed: index.ts). */
export const isMapLibre = (path: string): boolean => /\/_app\/immutable\/(chunks\/maplibre\.|workers\/maplibre-gl-worker-|assets\/maplibre\.)/.test(path);
/** What a phone may never open (vite.config.ts feature-names): the English catalogs' chunks (`en`, `en-<part>`: only
 *  with English on), the wedding board's (`wedding`), ごはん's barcode decoder (`scan`, its wasm beside it, ~400 KB
 *  on the wire), 英語すごろく (`sg`: its word lists, ~150 KB, and its code and the speech test's, ~300 KB: played a few
 *  times a month), 保存した場所 (`places`, its search data `places-kinds`, `places-gazetteer`: lib/places/facets.ts, ~13
 *  and ~17 KB; one phone's), 日程調整カレンダー (`cal`), the museum's inside (`museum`,
 *  ~85 KB: drawn with its models, the room cache's on first use) and the island's editor (`editor`, ~45 KB), with their
 *  components' stylesheets (`assets/<name>.<hash>.css`: the desk's, the editor's, the wedding sheet's). Not precached (the English ones change with every string): kept once used, and carried by each install after that. */
const isFeatureChunk = (path: string): boolean => /\/_app\/immutable\/((?:chunks\/(en(-[\w-]+)?|wedding|scan|sg|fin|museum|editor|places|cal)\.[\w-]+\.js)|(?:assets\/(en(-[\w-]+)?|wedding|scan|sg|fin|museum|editor|places|cal)\.[\w-]+\.css)|assets\/zxing_reader\.[\w-]+\.wasm|assets\/places-(kinds|gazetteer)\.[\w-]+\.json)$/.test(path);
/** A carried chunk's name (`en-<part>`; `wedding`, `sg`, `fin`, `museum`, `editor`: one name for all the feature's chunks
 *  and stylesheets; `scan`, its wasm's too) in its path or URL, else null. */
export const carriedNameOf = (path: string): string | null =>
  /(?:^|\/)_app\/immutable\/assets\/zxing_reader\.[\w-]+\.wasm$/.test(path) ? 'scan'
  : (/(?:^|\/)_app\/immutable\/assets\/(places-(?:kinds|gazetteer))\.[\w-]+\.json$/.exec(path)?.[1] ??
    /(?:^|\/)_app\/immutable\/(?:chunks|assets)\/(en(?:-[\w-]+)?|wedding|scan|sg|fin|museum|editor|places|cal)\.[\w-]+\.(?:js|css)$/.exec(path)?.[1] ?? null);
/** The build files kept in the shell on first use and carried by each install (MapLibre and the features above): listed in the worker's manifest though not precached (vite.config.ts swPrecacheOnly). */
export const carried = (path: string): boolean => {
  const p = path.startsWith('/') ? path : `/${path}`;
  return isMapLibre(p) || isFeatureChunk(p);
};

/** The fonts precached: Zen Maru Gothic's three subsets a weight (src/lib/styles/fonts.css, scripts/font-subsets.ts:
 *  kana, 常用, the app's other kanji; 1.27 MB, the same files deploy after deploy) and Fredoka's Latin. The trip map's
 *  @fontsource slices (its rare kanji) are cached on first use (FONTS). */
export const PRECACHED_FONTS = /\/(zen-maru-gothic-[57]00-(kana|joyo|extra)|fredoka-latin-[67]00-normal)\.[\w-]+\.woff2$/;
/** The two default villagers' art is precached (lib/villagers/look.ts DEFAULT_VILLAGER); the rest is cached on use. */
export const PRECACHED_VILLAGERS = /\/art\/villagers\/(goldie|anchovy)(-icon)?\.webp$/;

/** Whether a build file goes into the install-time precache. Paths come from `$app/manifest` relative to the base
 *  (`art/…`, `audio/…`), so they are matched with a leading slash. Not precached: the fonts but the app's own
 *  (PRECACHED_FONTS; the map's slices cached on first use),
 *  the bundled art and audio manifests, every villager but the defaults, every critter, find and present (all cached
 *  on first use), all audio (AUDIO_CACHE, on first play), the tent's room (on first use), the food data (FOOD_CACHE, on first use), the food pictures (on first use), English Study's banks (ENGLISH_CACHE, on first use), the guides' photos but the trips' covers and the trails' tracks, and the wedding's banner (on first view), the maps' MapLibre and the features a phone may never open (carried: kept once used), the app icons, お金's own static files (its worker's) and macOS
 *  litter. */
export function precachable(path: string): boolean {
  const p = path.startsWith('/') ? path : `/${path}`;
  if ((isFont(p) && !PRECACHED_FONTS.test(p)) || isAudio(p) || isCritterArt(p) || isDecorArt(p) || isRoomAsset(p) || isFoodData(p) || isEnglishData(p) || isFoodImg(p) || isGuidePhoto(p) || isMapLibre(p) || isFeatureChunk(p) || p.includes('/icons/') || /(^|\/)money\//.test(p) || p.endsWith('/art/manifest.json') || p.endsWith('.DS_Store')) return false;
  return !isVillagerArt(p) || PRECACHED_VILLAGERS.test(p);
}

/** マイ食品's own pictures (the relay's `/img/<id>`, lib/food/customPics.svelte.ts): an id is its bytes' hash, so a
 *  hit is never stale. Kept once seen, at most OWN_PHOTO_MAX (the least recently used out); one taken on this phone and
 *  not uploaded yet waits in OWN_PHOTO_PENDING (never bounded: lib/food/photoUpload.ts moves it here once the relay
 *  has it). */
export const OWN_PHOTO_CACHE = 'island-food-photo-v1';
export const OWN_PHOTO_PENDING = 'island-food-photo-pending-v1';
/** トレイル's photos made on this phone and not on the relay yet (components/hiking/photos.svelte.ts: the page reads and
 *  empties it; the worker only keeps it across builds). A few entries, each gone once uploaded. */
export const HIKE_PHOTO_PENDING = 'island-hike-photo-pending-v1';
/** A relay's `/img/<id>` (another origin's: the page's own never). */
export const isOwnPhotoUrl = (url: URL, self: string): boolean => url.origin !== self && /^\/img\/[0-9a-f]{32}$/.test(url.pathname);
/** OpenFreeMap's TileJSON (it names the week's tile URLs): its own small cache, never evicted. */
export const MAP_META_CACHE = 'island-map-meta-v1';
export const OPENFREEMAP = 'tiles.openfreemap.org';
const TILE_HOSTS = new Set([OPENFREEMAP, 'basemap.nationalmap.gov', 'cyberjapandata.gsi.go.jp']);
/** OpenFreeMap's TileJSON (style.ts BASEMAP's url). */
export const isTileJson = (u: URL): boolean => u.hostname === OPENFREEMAP && /^\/[\w-]+\/?$/.test(u.pathname);
/**
 * A map tile's key among the seen tiles (and the saved areas), or null for any other URL. OpenFreeMap's tile URLs carry the week's build
 * (`/planet/20261101_080013_pt/12/3629/1612.pbf`): keyed without it, so a tile seen under last week's build still
 * answers offline under this week's TileJSON (and is refetched under the new one when due).
 */
export function tileKey(u: URL): string | null {
  if (!TILE_HOSTS.has(u.hostname) || isTileJson(u)) return null;
  if (u.hostname !== OPENFREEMAP) return u.href;
  const m = /^\/([\w-]+)\/[\w.-]+\/(\d+\/\d+\/\d+\.pbf)$/.exec(u.pathname);
  return m ? `${u.origin}/${m[1]}/_/${m[2]}` : null;
}
