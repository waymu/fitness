// 共有 (docs/sharing.md; trips' docs/travel.md "Sharing"): a link a member makes so a friend without a key sees a part
// of ours read-only, until it expires or is turned off. A share is a kind and its ref: `trips` (the whole trips page)
// or `trails` (every trail: the guide's and every registered hike, anyone's, with all their photos), nothing picked
// (ref SHARE_REF); `calendar` (one カレンダー, ref its id: contract/calendar.ts; friends mark a 日程調整 one). Shared by
// the relay (relay/src/share.ts: the tables, the API, `POST /share`, `GET /share/p/…`) and the app (the 共有 page, the
// friends' viewer at https://umeway.github.io/#<token>, shareUrl). A kind is a registry entry (SHARE_KINDS: the record
// tables its snapshot may read, its fields, its size at most) served by the relay per visit (`POST /share`, visits
// counted); a `trails` share's photos by `GET /share/p/…` (sharePicPath). Pure.
import { isRec } from './guards.ts';
import { b64url, getRandom, isHex, isImgId, randomHex, type Rand } from './hex.ts';
import type { CalData } from './calendar.ts';
import { isLocalDate } from './api.ts';
import { HIKE_AREA, HIKE_DIFF, HIKE_NAME, HIKE_STATUS, isClimb, isHikeTime, isKm, trackFileOf, type HikeDiff, type HikeStatus } from './hike.ts';
import { HPIC_MAX } from './hikePic.ts';
import { HIKE_SLUG, isHm } from './hikeStart.ts';
import type { TrackFile } from './hikeTrack.ts';
import { packList, packOpOf, PackBook, tripNoteOf, PACK_NAME, type L, type PackCat, type PackSeed } from './pack.ts';
import { cleanLine } from './text.ts';
import { DAY_MS } from './tokyo.ts';
import { idLikeRuns, LOCK, redactPrivate } from './private.ts';

/** The trips the trips page shows (travel/types.ts TripId: trips.test pins them equal). */
export const SHARE_TRIP_REFS = ['okinawa', 'seattle', 'nz', 'zao'] as const;
export type ShareTripRef = (typeof SHARE_TRIP_REFS)[number];
/** The one ref of `trips` and `trails`: all of it (they pick nothing). @public (relay/src/share.ts) */
export const SHARE_REF = 'all';

/** The friends' viewer: a share's link is its page with the token in the fragment (never sent to a server, never in a
 *  Referer). */
const SHARE_VIEWER = 'https://umeway.github.io/';
/** A share's link. @public (the 共有 page) */
export const shareUrl = (token: string): string => `${SHARE_VIEWER}#${token}`;

/** The trip note's keys the guides name as `{p:key}` (trips.test pins them equal): private values, never shared (each
 *  stays 🔒 on the page). The note's other keys are free text, shared redacted (redactPrivate). */
export const SHARE_PRIVATE_NOTE_KEYS: Record<ShareTripRef, readonly string[]> = {
  okinawa: ['flightRef', 'ticket', 'carRef', 'onboardingUrl', 'traveller1'],
  seattle: [],
  nz: ['flightRef', 'expediaRef', 'traveller1', 'traveller2'],
  zao: []
};
/** A note key that names something private whatever the guides say (a booking, a ticket, a name, a link…): never
 *  shared either. */
const PRIVATE_KEY = /ref|ticket|pass|travel|name|url|link|mail|phone|tel|conf|pnr|book|itin|card|member|addr|birth|code|pin|id$/i;

/** What a kind's snapshot may read of the record, through a narrowed reader (the relay's queries, by slot or by these
 *  event types only), never an SQL handle: a trip's packing rows and its note (`pack`, `trip_note`); the registered
 *  hikes, their tracks, the trails' photos, covers and start times (`hike`, `hike_trk`, `hike_pic`, `hike_cover`,
 *  `hike_start`); a calendar and its marks (the side tables `cal`, `cal_mark`). */
type ShareRead = 'pack' | 'trip_note' | 'hike' | 'hike_trk' | 'hike_pic' | 'hike_cover' | 'hike_start' | 'cal' | 'cal_mark';
export interface ShareSource {
  /** A trip's packing rows and note as the record holds them (each slot's latest). */
  pack(trip: string): PackBook;
  /** Every registered hike standing (its `hike` row's op), anyone's, the guest's too; in any order. */
  hikes(): ShareHikeIn[];
  /** A registered hike's track (`hike_trk`), or null. */
  track(id: string): TrackFile | null;
  /** Every photo standing on a trail (anyone's), oldest first. */
  trailPics(slug: string): SharePicIn[];
  /** A trail's chosen cover (`hike_cover`'s `pic`: a `hike_pic` id), or null (the default). */
  cover(slug: string): string | null;
  /** A trail's start time (`hike_start`'s `hm`), or null (the plan's own). */
  start(slug: string): string | null;
  /** A calendar's data (1 + its members' rows, by primary key; not cached), or null when there is none. */
  calendar(id: string): CalData | null;
}
/** A trail photo as the source hands it: its `hike_pic` id, trail, full picture, thumb and size. @public (relay/src/share.ts) */
export interface SharePicIn { id: string; slug: string; img: string; th: string; w: number; h: number }
/** A registered hike as the source hands it (contract/hike.ts HikeOp's set: the builder takes what it may). */
interface ShareHikeIn { id: string; name: string; area: string; [k: string]: unknown }

/** A kind's rules: what of the record its snapshot may read, the snapshot's fields (anything else is dropped), its
 *  size at most (its JSON's characters: past it none is served, fail closed), the builder (of the link's ref). */
interface ShareKindDef {
  reads: readonly ShareRead[];
  fields: readonly string[];
  max: number;
  snapshot: (src: ShareSource, ref: string) => Record<string, unknown>;
}

/** The kinds. `trips` (the whole trips page): every trip's guide from the bundle, and from the record its
 *  packing list and its note's free values, redacted (sharedTrips). `trails`: every trail, the guide's
 *  and every registered hike, with all their photos (sharedTrailsBuild; its max leaves room for the hikes' tracks,
 *  each at most HIKE_TRK_CHARS). `calendar`: one calendar, its ref the calendar's id (CalData; null:
 *  none, the relay answers gone). */
export const SHARE_KINDS = {
  trips: { reads: ['pack', 'trip_note'], fields: ['trips'], max: 200_000, snapshot: (src: ShareSource) => ({ trips: sharedTrips(src) }) },
  trails: { reads: ['hike', 'hike_trk', 'hike_pic', 'hike_cover', 'hike_start'], fields: ['trails'], max: 4_000_000, snapshot: (src: ShareSource) => ({ trails: sharedTrailsBuild(src).trails }) },
  calendar: { reads: ['cal', 'cal_mark'], fields: ['cal'], max: 40_000, snapshot: (src: ShareSource, ref: string) => ({ cal: src.calendar(ref) }) }
} as const satisfies Record<string, ShareKindDef>;
export type ShareKind = keyof typeof SHARE_KINDS;

/** @public (relay/src/share.ts) */
export const isShareKind = (v: unknown): v is ShareKind => typeof v === 'string' && Object.hasOwn(SHARE_KINDS, v);

/** Whether a ref has its kind's shape (`trips`, `trails`: SHARE_REF; `calendar`: a calendar id, newShareId's). Shape
 *  only: whether the calendar is there is the relay's. @public (relay/src/share.ts) */
export const shareRefOk = (kind: ShareKind, ref: unknown): ref is string => (kind === 'calendar' ? isShareId(ref) : ref === SHARE_REF);

/** A kind's snapshot of a link's ref: the builder's, its whitelisted fields only; null when past the kind's `max`
 *  (never served). */
export function shareSnapshot(kind: ShareKind, src: ShareSource, ref: string): Record<string, unknown> | null {
  const def: ShareKindDef = SHARE_KINDS[kind];
  const raw = def.snapshot(src, ref);
  const out: Record<string, unknown> = {};
  for (const f of def.fields) if (Object.hasOwn(raw, f)) out[f] = raw[f];
  return JSON.stringify(out).length <= def.max ? out : null;
}

// ---------------------------------------------------------------- the `trips` kind's data

/** A packing op as a stranger gets it: an id's state (no `by`, no time, no ticks) or its removal. */
type SharedPackOp =
  | { id: string; rm: true }
  | { id: string; kind: 'cat'; ord: number; name: L; icon: string }
  | { id: string; kind: 'item'; cat: string; ord: number; name: L; note?: L };
/** A trip as the snapshot has it: the record's packing ops over the bundle's seed, and its note's free values. */
export interface SharedTrip { pack: SharedPackOp[]; notes: string[] }
export type SharedTrips = Partial<Record<ShareTripRef, SharedTrip>>;

const PACK_NOTE_MAX = 120;
const NOTE_MAX = 500;
/** A text redacted and cut to `max` after; null (withheld: fail closed) when not a string, or when an ID-like run is
 *  still in it. */
function redacted(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const x = cleanLine(redactPrivate(v), max);
  return idLikeRuns(x).length ? null : x;
}
/** A text pair redacted (each side), null when a side is withheld or nothing is left. */
function redactL(l: L, max: number): L | null {
  const out: L = {};
  for (const k of ['ja', 'en'] as const) {
    if (l[k] === undefined) continue;
    const v = redacted(l[k], max);
    if (v === null) return null;
    if (v) out[k] = v;
  }
  return out.ja || out.en ? out : null;
}
/** A category's icon as shared: a guide icon's name only (an emoji is someone's pick, and none is needed). */
const ICON_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const isNewPackId = (id: string): boolean => id.startsWith('_');
/** The time a shared op is read back with (it has none: any valid one; the ops' slots never meet). */
const SHARED_AT = 1e12;

/** Every trip's shared data, field by field from the record's rows (never an op's data spread): everyone's packing
 *  ops (no `by`, time or ticks), names and notes redacted; the note's
 *  values whose keys aren't private (SHARE_PRIVATE_NOTE_KEYS, PRIVATE_KEY), redacted, in their keys' order. */
export function sharedTrips(src: ShareSource): SharedTrips {
  const out: SharedTrips = {};
  for (const trip of SHARE_TRIP_REFS) {
    const book = src.pack(trip);
    const pack: SharedPackOp[] = [];
    for (const r of book.rows.values()) {
      if (r.type !== 'pack' || r.op.trip !== trip) continue;
      const op = r.op;
      if (op.rm) {
        pack.push({ id: op.id, rm: true });
        continue;
      }
      const name = redactL(op.name, PACK_NAME);
      if (!name) continue;
      if (op.kind === 'cat') pack.push({ id: op.id, kind: 'cat', ord: op.ord, name, icon: op.icon && ICON_NAME.test(op.icon) ? op.icon : 'shopping-bag' });
      else if (op.cat) {
        const note = op.note ? redactL(op.note, PACK_NOTE_MAX) : null;
        pack.push({ id: op.id, kind: 'item', cat: op.cat, ord: op.ord, name, ...(note ? { note } : {}) });
      }
    }
    const note = tripNoteOf(trip, book) ?? {};
    const notes: string[] = [];
    for (const k of Object.keys(note).sort()) {
      if (SHARE_PRIVATE_NOTE_KEYS[trip].includes(k) || PRIVATE_KEY.test(k)) continue;
      const x = redacted(note[k], NOTE_MAX);
      if (x?.replaceAll(LOCK, '').trim()) notes.push(x);
    }
    if (pack.length || notes.length) out[trip] = { pack, notes };
  }
  return out;
}

/** A `trips` snapshot as the page reads it: each trip's ops checked as the record would (packOpOf), its notes strings;
 *  anything else dropped. */
export function sharedTripsOf(data: unknown): SharedTrips {
  const out: SharedTrips = {};
  const trips = isRec(data) && isRec(data.trips) ? data.trips : {};
  for (const trip of SHARE_TRIP_REFS) {
    const t = trips[trip];
    if (!isRec(t)) continue;
    const pack: SharedPackOp[] = [];
    for (const o of Array.isArray(t.pack) ? t.pack : []) {
      if (!isRec(o) || typeof o.id !== 'string' || 'by' in o || 'at' in o || 'trip' in o) continue;
      const op = packOpOf('pack', { ...o, trip, at: SHARED_AT, ...(isNewPackId(o.id) && o.rm === undefined ? { by: 'A' } : {}) });
      if (!op) continue;
      if (op.rm) pack.push({ id: op.id, rm: true });
      else if (op.kind === 'cat') pack.push({ id: op.id, kind: 'cat', ord: op.ord, name: op.name, icon: op.icon ?? 'shopping-bag' });
      else if (op.cat) pack.push({ id: op.id, kind: 'item', cat: op.cat, ord: op.ord, name: op.name, ...(op.note ? { note: op.note } : {}) });
    }
    const notes = (Array.isArray(t.notes) ? t.notes : []).filter((x): x is string => typeof x === 'string' && x.length <= NOTE_MAX * 2);
    out[trip] = { pack, notes };
  }
  return out;
}

/** A shared trip's packing list: the bundle's seed with the shared ops over it (contract/pack.ts packList; no ticks). */
export function sharedPackList(trip: ShareTripRef, seed: PackSeed | null | undefined, shared: SharedTrip | undefined): PackCat[] {
  const book = new PackBook();
  for (const o of shared?.pack ?? []) {
    const d = { ...o, trip, at: SHARED_AT, ...('rm' in o || !isNewPackId(o.id) ? {} : { by: 'A' }) };
    const op = packOpOf('pack', d);
    if (op) book.put({ type: 'pack', who: 'A', op });
  }
  return packList(trip, seed, book);
}

// ---------------------------------------------------------------- the `trails` kind

/** The guide's trails (lib/hiking/slugs.ts TRAIL_SLUGS: share.test pins them equal), in its order. */
export const SHARE_GUIDE_SLUGS = ['lake-22', 'snow-lake', 'lake-valhalla', 'talapus-lake', 'mount-pilchuck', 'bridal-veil', 'skyline-loop', 'enchantments', 'fuji-yoshida', 'kinpu-odarumi', 'utsukushigahara', 'akagi-kurobi', 'akigawa-shiroyama', 'ono-yama'] as const;
type ShareGuideSlug = (typeof SHARE_GUIDE_SLUGS)[number];
const isGuideSlug = (v: unknown): v is ShareGuideSlug => (SHARE_GUIDE_SLUGS as readonly unknown[]).includes(v);
/** A trail's photos at most: every person's standing at most (HPIC_MAX each, the three of us), so no photo is ever
 *  left out; a photo's `n` is under it. */
const TRAIL_PICS_MAX = 3 * HPIC_MAX;

/** A guide trail's fields the viewer shows from the build (lib/hiking/types.ts Trail): everything we see, its plan and
 *  walk too. A plan's `url`, `party` and `by` are `{p:key}` tokens in the build (their values are the relay's trip
 *  note, never in a snapshot): the viewer shows them 🔒 or not at all. The shipped thumbs and bands are shown as on the
 *  app (AllTrails users' photos on the public app already: the user's call); `photo` (a Wikimedia Commons
 *  one's credit) with its picture. @public (the viewer) */
export const SHARE_GUIDE_FIELDS = ['slug', 'name', 'area', 'lengthKm', 'gainM', 'diff', 'route', 'time', 'season', 'dogs', 'permit', 'center', 'summary', 'description', 'tips', 'tiles', 'plan', 'walked', 'photo'] as const;

/** A trail's photo as shared: its place among the trail's photos (`n`, from 0: its picture is
 *  `GET <relay>/share/p/<token>/<trail key>/<n>?s=th|full`, sharePicPath; never the `hike_pic` id, which carries its time,
 *  nor the picture's) and the full picture's size. @public (the viewer) */
export interface SharedTrailPic { n: number; w: number; h: number }
/** A registered hike as shared: everything the trail's page shows (its section from `status` and `date`: hiking/list.ts
 *  statusOf), its track or null; never its notes, YAMAP `ref`, source, id or who wrote it. @public (the viewer) */
export interface SharedHike {
  name: string; area: string; km?: number; gainM?: number; downM?: number; time?: string; diff?: HikeDiff;
  status: HikeStatus; date?: string; track: TrackFile | null;
}
/** A trail as shared: `key` (a guide trail's slug, or `u1`, `u2`… a registered hike's place among the hikes by their
 *  creation: never its id, which carries its time), the guide's slug (its fields the build's: SHARE_GUIDE_FIELDS) or
 *  the hike's own, its photos, the cover (one's `n`; null: the default, the guide's shipped photo, else the first) and
 *  its start time (`hike_start`, 'HH:MM'; none: the plan's own). @public (the viewer) */
export type SharedTrail =
  | { key: string; guide: ShareGuideSlug; pics: SharedTrailPic[]; cover: number | null; start?: string }
  | { key: string; hike: SharedHike; pics: SharedTrailPic[]; cover: number | null; start?: string };

const isDim = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 10_000;
/** A hike's shared fields, field by field (the builder's and the reader's; its figures as the record keeps them:
 *  contract/hike.ts), or null. */
function hikeOf(h: Record<string, unknown>, track: TrackFile | null): SharedHike | null {
  if (typeof h.name !== 'string' || typeof h.area !== 'string' || !(HIKE_STATUS as readonly unknown[]).includes(h.status)) return null;
  const out: SharedHike = { name: cleanLine(h.name, HIKE_NAME), area: cleanLine(h.area, HIKE_AREA), status: h.status as HikeStatus, track };
  if (isKm(h.km)) out.km = h.km;
  for (const k of ['gainM', 'downM'] as const) if (isClimb(h[k])) out[k] = h[k];
  if (isHikeTime(h.time)) out.time = h.time;
  if (typeof h.diff === 'string' && (HIKE_DIFF as readonly string[]).includes(h.diff)) out.diff = h.diff as HikeDiff;
  if (isLocalDate(h.date)) out.date = h.date;
  return out.name ? out : null;
}

/** A shared photo's pictures on the relay (hike_img's ids: the full one and its thumb), by trail key, by `n`: what
 *  `GET /share/p/…` serves (relay/src/share.ts), never in a reply. @public (relay/src/share.ts) */
export type SharedTrailFiles = Map<string, { img: string; th: string }[]>;

/** The `trails` snapshot from the record and its photos' pictures: every guide trail (its order), then every
 *  registered hike standing (by its id: by creation), field by field (never an op spread); each with every photo
 *  standing on it, oldest first; the cover the trail's chosen one when it is among them, else none; its start time.
 *  @public (relay/src/share.ts) */
export function sharedTrailsBuild(src: ShareSource): { trails: SharedTrail[]; files: SharedTrailFiles } {
  const trails: SharedTrail[] = [], files: SharedTrailFiles = new Map();
  const add = (key: string, slug: string, t: { guide: ShareGuideSlug } | { hike: SharedHike }) => {
    const pics: SharedTrailPic[] = [], got: { img: string; th: string }[] = [], nOf = new Map<string, number>();
    for (const p of src.trailPics(slug)) {
      if (pics.length >= TRAIL_PICS_MAX) break;
      if (p.slug !== slug || !isImgId(p.img) || !isImgId(p.th) || !isDim(p.w) || !isDim(p.h)) continue;
      nOf.set(p.id, pics.length);
      pics.push({ n: pics.length, w: p.w, h: p.h });
      got.push({ img: p.img, th: p.th });
    }
    const chosen = src.cover(slug), start = src.start(slug);
    trails.push({ key, ...t, pics, cover: (chosen ? nOf.get(chosen) : undefined) ?? null, ...(isHm(start) ? { start: start.padStart(5, '0') } : {}) } as SharedTrail);
    files.set(key, got);
  };
  for (const slug of SHARE_GUIDE_SLUGS) add(slug, slug, { guide: slug });
  let u = 0;
  for (const h of [...src.hikes()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const hike = hikeOf(h, trackFileOf(src.track(h.id)));
    if (hike) add(`u${++u}`, `u-${h.id}`, { hike });
  }
  return { trails, files };
}

const isPicN = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < TRAIL_PICS_MAX;

/** A `trails` snapshot as the viewer reads it: each trail checked field by field, anything else dropped (a trail that
 *  isn't one, a photo that isn't one, an unknown field). @public (the viewer) */
export function sharedTrailsOf(data: unknown): SharedTrail[] {
  const out: SharedTrail[] = [];
  for (const t of isRec(data) && Array.isArray(data.trails) ? (data.trails as unknown[]) : []) {
    if (!isRec(t) || typeof t.key !== 'string' || !HIKE_SLUG.test(t.key)) continue;
    const pics = (Array.isArray(t.pics) ? (t.pics as unknown[]) : [])
      .filter((p): p is SharedTrailPic => isRec(p) && isPicN(p.n) && isDim(p.w) && isDim(p.h))
      .map((p) => ({ n: p.n, w: p.w, h: p.h }));
    const cover = isPicN(t.cover) && pics.some((p) => p.n === t.cover) ? t.cover : null;
    const rest = { pics, cover, ...(isHm(t.start) ? { start: t.start.padStart(5, '0') } : {}) };
    if (isGuideSlug(t.guide) && t.key === t.guide) {
      out.push({ key: t.key, guide: t.guide, ...rest });
      continue;
    }
    const hike = isRec(t.hike) && /^u/.test(t.key) ? hikeOf(t.hike, trackFileOf(t.hike.track)) : null;
    if (hike) out.push({ key: t.key, hike, ...rest });
  }
  return out;
}

/** A shared photo's size: `th` the thumb (the list), `full` the full picture (a tap). */
export type SharePicSize = 'th' | 'full';
/** A shared photo's path on the relay (its origin before it): `/share/p/<token>/<trail key>/<n>?s=th|full`. Served
 *  only while the share is live and the photo is in its snapshot; `private, max-age=86400`. @public (the viewer) */
export const sharePicPath = (token: string, key: string, n: number, s: SharePicSize): string => `/share/p/${token}/${key}/${n}?s=${s}`;
/** A `/share/p/…` request as the relay reads it (its path and `s`), or null when it isn't one. @public (relay/src/share.ts) */
export function sharePicOf(path: string, s: string | null): { t: string; key: string; n: number; s: SharePicSize } | null {
  const m = /^\/share\/p\/([A-Za-z0-9_-]{22})\/([a-z0-9-]{1,48})\/(0|[1-9][0-9]{0,2})$/.exec(path);
  if (!m || !HIKE_SLUG.test(m[2]) || (s !== 'th' && s !== 'full')) return null;
  const n = Number(m[3]);
  return isPicN(n) ? { t: m[1], key: m[2], n, s } : null;
}

// ---------------------------------------------------------------- the token and the id

/** The link's token: 16 random bytes as base64url (22 characters, 128 bits), made on the relay. */
const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
export const isShareToken = (v: unknown): v is string => typeof v === 'string' && SHARE_TOKEN_RE.test(v);
/** The link's management id (the app's list, the log never): 8 random bytes as hex. @public (relay/src/share.ts) */
export const isShareId = isHex(8);

/** A new token (`rand`: crypto.getRandomValues; the tests' own). */
export function newShareToken(rand: Rand = getRandom): string {
  return b64url(rand(new Uint8Array(16)));
}

/** A new management id (a calendar's id too). */
export const newShareId = (rand?: Rand): string => randomHex(8, rand);

/** The token in a page's fragment (`#<token>`), or null. */
export const tokenFromHash = (hash: string): string | null => {
  const t = hash.replace(/^#/, '');
  return isShareToken(t) ? t : null;
};

// ---------------------------------------------------------------- the lifecycle

/** The expiry presets in days (1週間 · 1か月 · 3か月 · 1年); no 無期限: a renewal is one tap. */
export const SHARE_PRESETS = [7, 30, 90, 365] as const;
export type SharePreset = (typeof SHARE_PRESETS)[number];
export const SHARE_DEFAULT_DAYS: SharePreset = 365;
/** @public (relay/src/share.ts) */
export const isSharePreset = (v: unknown): v is SharePreset => (SHARE_PRESETS as readonly unknown[]).includes(v);
/** A link's expiry `days` from `now` (a preset: at most a year from now, whenever it is set). */
export const shareExp = (now: number, days: SharePreset): string => new Date(now + days * DAY_MS).toISOString();

/** Live links at most a kind and ref (a calendar's: its id); a label's characters at most. @public (relay/src/share.ts) */
export const SHARE_LINKS_MAX: Record<ShareKind, number> = { trips: 20, trails: 20, calendar: 2 };
/** @public (relay/src/share.ts) */
export const SHARE_LABEL_MAX = 40;
/** A link's visits kept (the oldest dropped; its counters untouched), and shown. @public (relay/src/share.ts) */
export const SHARE_VISITS_KEPT = 500;
/** @public (relay/src/share.ts) */
export const SHARE_VISITS_SHOWN = 50;
/** An ended link (off or expired) is deleted with its visits this long after it ended (the 03:00 sweep). @public (relay/src/share.ts) */
export const SHARE_ENDED_KEEP_MS = 90 * DAY_MS;
/** A repeat open by the same visitor within this isn't a visit (a reload). @public (relay/src/share.ts) */
export const SHARE_REPEAT_MS = 30 * 60_000;

/** A label as kept: one clean line (cleanLine) of at most SHARE_LABEL_MAX characters ('' none). */
export const shareLabel = (v: unknown): string => cleanLine(v, SHARE_LABEL_MAX);

/** Where a link is: `live`, `expired` (past its `exp`) or `off` (turned off). */
export type ShareState = 'live' | 'expired' | 'off';
export const shareState = (r: { exp: string; off: string | null }, now: number): ShareState => (r.off ? 'off' : Date.parse(r.exp) <= now ? 'expired' : 'live');

// ---------------------------------------------------------------- the visitor

/** A visitor's device class (from the User-Agent, nothing finer; an iPad on desktop Safari says Mac). */
export type ShareDev = 'iphone' | 'ipad' | 'android' | 'mac' | 'windows' | 'other';
export function devOf(ua: string): ShareDev {
  if (/iPhone|iPod/.test(ua)) return 'iphone';
  if (/iPad/.test(ua)) return 'ipad';
  if (/Android/.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
  if (/Windows/.test(ua)) return 'windows';
  return 'other';
}

/** The link previewers and crawlers (never counted: a preview fetches the viewer's page only, and one that runs it says so). */
const BOT_UA = /bot|crawl|spider|preview|facebookexternalhit|Slackbot|Twitterbot|Discordbot|WhatsApp|TelegramBot|LinkedInBot|Applebot|Line\//i;
export const isBotUa = (ua: string): boolean => !ua || BOT_UA.test(ua);

// ---------------------------------------------------------------- the API's shapes

/** The share actions (`/api`, anyone's key). */
const SHARE_ACTIONS = ['share_list', 'share_make', 'share_set', 'share_visits', 'share_del', 'share_clear'] as const;
/** @public (relay/src/share.ts) */
export type ShareAction = (typeof SHARE_ACTIONS)[number];
/** @public (relay/src/share.ts) */
export const isShareAction = (v: unknown): v is ShareAction => (SHARE_ACTIONS as readonly unknown[]).includes(v);

/** The share actions' bodies: `share_list {}` (every share of every kind, the 共有 page's), `share_make {kind, ref?,
 *  days, label?}` (`ref` a calendar's id), `share_set {id, days?, label?, off?}`, `share_visits {id}`, `share_del {id}`
 *  (an ended link: a live one `live`), `share_clear {ids}` (those still ended). Each answers `{ok, rows, today}` (ShareToday)
 *  / `{ok, row}` (share_visits `{ok, row, visits}`; share_del `{ok}`, share_clear `{ok, n}`). */
/** A link as its owners see it (`share_list`, `share_make`, `share_set`). `ref`: SHARE_REF, or a calendar's id; `by`:
 *  who made it (A, B or G); `first`, `last`: its first and last visit; `name` (`share_list`'s, a calendar's): its
 *  calendar's title, null when the calendar is gone. @public (relay/src/share.ts) */
export interface ShareRow {
  id: string;
  token: string;
  kind: ShareKind;
  ref: string;
  label: string;
  by: string;
  at: string;
  exp: string;
  off: string | null;
  views: number;
  uniq: number;
  first: string | null;
  last: string | null;
  name?: string | null;
}
/** `share_list`'s `today`: the friends' reads this Tokyo day (`POST /share` and `GET /share/p/…` together) and the
 *  day's budget (SHARE_DAY_MAX; past it every share answers `busy` until the day turns). @public (relay/src/share.ts) */
export interface ShareToday { n: number; max: number }
/** The friends' reads a Tokyo day at most, every share's together, and one share's. @public (relay/src/share.ts) */
export const SHARE_DAY_MAX = 5_000;
/** @public (relay/src/share.ts) */
export const SHARE_LINK_DAY_MAX = 1_000;
/** A trails share's photos a Tokyo day (thumbs and full pictures, `GET /share/p/…`), their own count: still inside the
 *  day's SHARE_DAY_MAX, never its page's SHARE_LINK_DAY_MAX. @public (relay/src/share.ts) */
export const SHARE_LINK_PIC_DAY_MAX = 3_000;
/** A visit as its owners see it: when, the device class, the country (Cloudflare's, '' unknown), the day's first for
 *  this visitor. @public (relay/src/share.ts) */
export interface ShareVisit { at: string; dev: ShareDev; cc: string; fresh: boolean }

/** The friends' read, `POST /share` (contract/calendar.ts CAL_MARK_PATH their write). @public (relay/src/index.ts, the viewer) */
export const SHARE_READ_PATH = '/share';
/** `POST /share`'s body (text/plain JSON): the token, and `self` when the phone opening it is paired (ours: not a visit). @public (relay/src/share.ts) */
export const SHARE_READ_MAX = 256;
/** Its answer (200): the link's kind, ref, expiry and snapshot (`trips`: `{trips: SharedTrips}`; `trails`: `{trails:
 *  SharedTrail[]}`, sharedTrailsOf; `calendar`: `{cal: CalData}`, calDataOf); or `gone` (`off` for a turned-off link and an unknown token alike: no oracle;
 *  `expired` with its date), or `busy` (429 a visitor's minute, 503 the gate or the day's budget: SHARE_DAY_MAX, one
 *  link's SHARE_LINK_DAY_MAX). */
export type ShareReadReply =
  | { ok: true; kind: ShareKind; ref: string; exp: string; data: Record<string, unknown> }
  | { ok: false; error: 'gone'; why: 'expired' | 'off'; exp?: string }
  | { ok: false; error: 'busy' };

/** A reply of `POST /share` as the page reads it (anything else: null). */
export function readReplyOf(x: unknown): ShareReadReply | null {
  if (!isRec(x)) return null;
  if (x.ok === true) {
    if (!isShareKind(x.kind) || !shareRefOk(x.kind, x.ref) || typeof x.exp !== 'string' || !isRec(x.data)) return null;
    return { ok: true, kind: x.kind, ref: x.ref, exp: x.exp, data: x.data };
  }
  if (x.error === 'busy') return { ok: false, error: 'busy' };
  if (x.error === 'gone' && (x.why === 'expired' || x.why === 'off')) return { ok: false, error: 'gone', why: x.why, ...(typeof x.exp === 'string' ? { exp: x.exp } : {}) };
  return null;
}
