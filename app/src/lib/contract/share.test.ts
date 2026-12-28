// 共有リンク's contract (contract/share.ts): the token's shape and its randomness's source, the link, the presets and the
// year's ceiling, the registry (three kinds, a ref each: its shape; a whitelisted, capped snapshot; the live links' caps),
// the device classes, the bot list, the states and the page's reading of `POST /share`'s replies; the `trails` kind
// (every trail, every hike, all their photos: its whitelisted snapshot, its photos' pictures and its reader), a photo's
// path, the guide fields; the `calendar` kind (one calendar by its id).
import { describe, expect, it, vi } from 'vitest';
import {
  devOf, isBotUa, isShareKind, isShareToken, newShareId, newShareToken, readReplyOf, SHARE_DEFAULT_DAYS, SHARE_KINDS, SHARE_PRESETS,
  SHARE_TRIP_REFS, shareExp, shareLabel, shareSnapshot, shareState, shareUrl, tokenFromHash, sharedPackList, sharedTrips, sharedTripsOf,
  SHARE_PRIVATE_NOTE_KEYS, type ShareSource, SHARE_GUIDE_SLUGS, sharedTrailsBuild, sharedTrailsOf, SHARE_GUIDE_FIELDS, sharePicOf, sharePicPath,
  SHARE_LINKS_MAX, shareRefOk, type SharedTrail
} from './share.ts';
import type { CalData } from './calendar.ts';
import { HPIC_MAX } from './hikePic.ts';
import { TRAIL_SLUGS } from '../hiking/slugs.ts';
import { PackBook, packRowOf } from './pack.ts';
import type { Who } from '../types.ts';

const NOW = Date.parse('2026-11-20T03:00:00.000Z');
/** A source's trail reads that find nothing. */
const NO_HIKES = { hikes: () => [], track: () => null, trailPics: () => [], cover: () => null, start: () => null, calendar: () => null };

describe('the token and the id', () => {
  it('16 bytes of crypto.getRandomValues as base64url: 22 characters of the URL-safe alphabet', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const t = newShareToken();
      expect(t).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(isShareToken(t)).toBe(true);
      seen.add(t);
    }
    expect(seen.size).toBe(200);
    expect(spy).toHaveBeenCalled();
    expect((spy.mock.calls[0][0] as Uint8Array).length).toBe(16);
    spy.mockRestore();
  });
  it('the bytes are the token (no derivation): all ones is ____…, all zeros AAAA…', () => {
    expect(newShareToken((b) => b.fill(255))).toBe('_'.repeat(21) + 'w');
    expect(newShareToken((b) => b.fill(0))).toBe('A'.repeat(22));
    expect(newShareToken((b) => b.fill(0xfb))).toMatch(/-/);
  });
  it('the id is 8 random bytes as hex', () => {
    expect(newShareId()).toMatch(/^[0-9a-f]{16}$/);
    expect(newShareId((b) => b.fill(1))).toBe('01'.repeat(8));
  });
  it('a token is exactly 22 of the alphabet; the fragment carries one or nothing', () => {
    for (const bad of ['', 'a'.repeat(21), 'a'.repeat(23), `${'a'.repeat(21)}=`, `${'a'.repeat(21)}+`, 42, null]) expect(isShareToken(bad)).toBe(false);
    const t = newShareToken();
    expect(tokenFromHash(`#${t}`)).toBe(t);
    expect(tokenFromHash('#key=abc')).toBeNull();
    expect(tokenFromHash('')).toBeNull();
  });
  it('a link is the friends’ viewer with the token in its fragment', () => {
    expect(shareUrl('A'.repeat(22))).toBe(`https://umeway.github.io/#${'A'.repeat(22)}`);
    expect(tokenFromHash(new URL(shareUrl('A'.repeat(22))).hash)).toBe('A'.repeat(22));
  });
});

describe('the lifecycle', () => {
  it('presets 1週間 · 1か月 · 3か月 · 1年, a year the default and the most', () => {
    expect(SHARE_PRESETS).toEqual([7, 30, 90, 365]);
    expect(SHARE_DEFAULT_DAYS).toBe(365);
    expect(shareExp(NOW, 7)).toBe('2026-11-27T03:00:00.000Z');
    expect(shareExp(NOW, 365)).toBe('2027-11-20T03:00:00.000Z');
    expect(Math.max(...SHARE_PRESETS.map((d) => Date.parse(shareExp(NOW, d)) - NOW))).toBe(365 * 86_400_000);
  });
  it('states: off over expired over live', () => {
    const exp = shareExp(NOW, 7);
    expect(shareState({ exp, off: null }, NOW)).toBe('live');
    expect(shareState({ exp, off: null }, Date.parse(exp))).toBe('expired');
    expect(shareState({ exp, off: '2026-11-21T00:00:00.000Z' }, NOW)).toBe('off');
  });
  it('a label: one clean line (cleanLine), ≤ 40 characters (by code point)', () => {
    expect(shareLabel('  両親へ ')).toBe('両親へ');
    expect(shareLabel('a\u0000b‮c\nd  e')).toBe('abc d e');
    expect([...shareLabel('🌺'.repeat(50))].length).toBe(40);
    expect(shareLabel(3)).toBe('');
  });
});

describe('the registry', () => {
  it('three kinds: the trips page and every trail, nothing picked; one calendar (the v1 `trip` gone)', () => {
    expect(Object.keys(SHARE_KINDS)).toEqual(['trips', 'trails', 'calendar']);
    expect(isShareKind('trip')).toBe(false);
    expect(isShareKind('toString')).toBe(false);
  });
  it('a snapshot keeps only its fields, and none past the size cap', () => {
    const def = SHARE_KINDS.trips as unknown as { fields: string[]; snapshot: () => Record<string, unknown> };
    const was = { fields: def.fields, snapshot: def.snapshot };
    const none = { ...NO_HIKES, pack: () => new PackBook() };
    try {
      Object.assign(def, { fields: ['title'], snapshot: () => ({ title: 'x', note: 'secret' }) });
      expect(shareSnapshot('trips', none, 'all')).toEqual({ title: 'x' });
      Object.assign(def, { snapshot: () => ({ title: 'x'.repeat(SHARE_KINDS.trips.max) }) });
      expect(shareSnapshot('trips', none, 'all')).toBeNull();
    } finally {
      Object.assign(def, was);
    }
  });
});

describe('the trips kind (the whole trips page)', () => {
  /** A record's packing rows: [type, who, data] each, by trip. */
  const T = 1.79e12;
  const bookOf = (rows: [string, Who, Record<string, unknown>][]) => {
    const b = new PackBook();
    for (const [type, who, d] of rows) {
      const r = packRowOf(type, d, who);
      if (!r) throw new Error(`bad row ${JSON.stringify(d)}`);
      b.put(r);
    }
    return b;
  };
  const NZ: [string, Who, Record<string, unknown>][] = [
    ['pack', 'A', { trip: 'nz', id: '_cat1abc', at: T + 1, kind: 'cat', ord: 9, name: { ja: '買うもの' }, icon: 'cart', by: 'A' }],
    ['pack', 'B', { trip: 'nz', id: '_itm1abc', at: T + 2, kind: 'item', cat: '_cat1abc', ord: 0, name: { ja: '日焼け止め' }, note: { ja: 'SPF50' }, by: 'B' }],
    ['pack', 'A', { trip: 'nz', id: '_itm2abc', at: T + 3, kind: 'item', cat: '_cat1abc', ord: 1, name: { en: 'Print ticket 2051234567890' }, by: 'A' }],
    ['pack', 'A', { trip: 'nz', id: 'docs-passport', at: T + 4, rm: true }],
    // the guest's own item, and the guest's item a member renamed: shared as anyone's
    ['pack', 'G', { trip: 'nz', id: '_gst1abc', at: T + 5, kind: 'item', cat: '_cat1abc', ord: 2, name: { ja: 'ゲストの物' }, by: 'G' }],
    ['pack', 'A', { trip: 'nz', id: '_gst2abc', at: T + 6, kind: 'item', cat: '_cat1abc', ord: 3, name: { ja: 'ゲストの物2' }, by: 'G' }],
    ['pack_chk', 'A', { trip: 'nz', id: '_itm1abc', at: T + 7, v: 1 }],
    ['pack_chk', 'G', { trip: 'nz', id: '_itm1abc', at: T + 8, v: 1 }],
    ['pack_reset', 'B', { trip: 'nz', at: T + 9 }],
    ['trip_note', 'A', {
      trip: 'nz', at: T + 10, v: {
        flightRef: 'XK7Q2P', expediaRef: '7312345678901', traveller1: 'HUANG/WAYLON MR', traveller2: 'Ume Example',
        meet: '集合 8:00 オークランド空港', memo: 'Hotel 予約番号：4F7K9Z, call +64 9 123 4567', contactEmail: 'a@example.com', homeUrl: 'https://x.example',
        later: 'mail me at a.b@example.com', plain: 'Taupō は天気次第'
      }
    }]
  ];
  const src = (books: Partial<Record<string, PackBook>>, seen: string[] = []): ShareSource => ({
    ...NO_HIKES,
    pack: (trip) => {
      seen.push(trip);
      return books[trip] ?? new PackBook();
    }
  });

  it('reads only the packing rows and notes, every trip’s, and keeps only `trips`', () => {
    expect(SHARE_KINDS.trips.reads).toEqual(['pack', 'trip_note']);
    expect(SHARE_KINDS.trips.fields).toEqual(['trips']);
    const seen: string[] = [];
    expect(Object.keys(shareSnapshot('trips', src({}, seen), 'all')!)).toEqual(['trips']);
    expect(seen).toEqual([...SHARE_TRIP_REFS]);
  });
  it('packing: everyone’s ops field by field, names and notes redacted; ticks, resets, `by` and times never', () => {
    const out = sharedTrips(src({ nz: bookOf(NZ) }));
    expect(Object.keys(out)).toEqual(['nz']);
    expect(out.nz!.pack).toEqual([
      { id: '_cat1abc', kind: 'cat', ord: 9, name: { ja: '買うもの' }, icon: 'cart' },
      { id: '_itm1abc', kind: 'item', cat: '_cat1abc', ord: 0, name: { ja: '日焼け止め' }, note: { ja: 'SPF50' } },
      { id: '_itm2abc', kind: 'item', cat: '_cat1abc', ord: 1, name: { en: 'Print ticket 🔒' } },
      { id: 'docs-passport', rm: true },
      { id: '_gst1abc', kind: 'item', cat: '_cat1abc', ord: 2, name: { ja: 'ゲストの物' } },
      { id: '_gst2abc', kind: 'item', cat: '_cat1abc', ord: 3, name: { ja: 'ゲストの物2' } }
    ]);
    const json = JSON.stringify(out);
    for (const s of ['"by"', '"at"', 'ticks', '2051234567890', 'pack_chk', 'pack_reset']) expect(json).not.toContain(s);
  });
  it('notes: the guides’ private keys never, a private-sounding key never, the rest redacted (booking refs, phone, e-mail → 🔒), plain text kept', () => {
    expect(SHARE_PRIVATE_NOTE_KEYS.nz).toEqual(['flightRef', 'expediaRef', 'traveller1', 'traveller2']);
    const notes = sharedTrips(src({ nz: bookOf(NZ) })).nz!.notes;
    expect(notes).toEqual(['mail me at 🔒', '集合 8:00 オークランド空港', 'Hotel 予約番号:🔒, call 🔒', 'Taupō は天気次第']);
    const json = JSON.stringify(notes);
    for (const s of ['XK7Q2P', '7312345678901', 'HUANG', 'Ume Example', '4F7K9Z', '123 4567', 'example.com', 'x.example']) expect(json).not.toContain(s);
  });
  it('fails closed: a text still ID-like after the redaction is withheld, a note of only locks dropped', () => {
    const b = bookOf([['trip_note', 'A', { trip: 'zao', at: T + 1, v: { memo: 'XK7Q2P', other: 'ok' } }]]);
    expect(sharedTrips(src({ zao: b })).zao!.notes).toEqual(['ok']);
  });
  it('the page reads it back checked (junk dropped) and lays the ops over the bundle’s seed', () => {
    const data = JSON.parse(JSON.stringify({ trips: sharedTrips(src({ nz: bookOf(NZ) })) })) as Record<string, unknown>;
    (data.trips as Record<string, unknown>).hawaii = { pack: [], notes: ['x'] };
    ((data.trips as Record<string, { pack: unknown[] }>).nz.pack).push({ id: 'BAD ID', kind: 'cat' }, { id: '_x1abcde', kind: 'item', cat: '_cat1abc', ord: 0, name: { ja: 'x' }, by: 'G', at: T + 5 });
    const back = sharedTripsOf(data);
    expect(Object.keys(back)).toEqual(['nz']);
    expect(back.nz!.pack).toHaveLength(6);
    const seed = { cats: [{ id: 'docs', name: { ja: '書類' }, icon: 'file', items: [{ id: 'docs-passport', text: { ja: 'パスポート' } }, { id: 'docs-esim', text: { ja: 'eSIM' } }] }] };
    const list = sharedPackList('nz', seed, back.nz);
    expect(list.map((c) => [c.id, c.items.map((i) => i.id)])).toEqual([['docs', ['docs-esim']], ['_cat1abc', ['_itm1abc', '_itm2abc', '_gst1abc', '_gst2abc']]]);
    expect(list.flatMap((c) => c.items).every((i) => i.ticks.length === 0)).toBe(true);
    expect(sharedTripsOf(null)).toEqual({});
  });
});

describe('the visitor', () => {
  it('a device class from the User-Agent', () => {
    expect(devOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15')).toBe('iphone');
    expect(devOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('ipad');
    expect(devOf('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120')).toBe('android');
    expect(devOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605')).toBe('mac');
    expect(devOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120')).toBe('windows');
    expect(devOf('curl/8')).toBe('other');
  });
  it('bots: the previewers and crawlers, and no User-Agent at all', () => {
    for (const ua of ['facebookexternalhit/1.1', 'Slackbot-LinkExpanding 1.0', 'Twitterbot/1.0', 'Discordbot/2.0', 'WhatsApp/2.23', 'TelegramBot (like TwitterBot)', 'LinkedInBot/1.0', 'Applebot/0.1', 'Mozilla/5.0 Line/13.0', 'Googlebot/2.1', 'bingpreview', '']) expect(isBotUa(ua)).toBe(true);
    expect(isBotUa('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe(false);
  });
});

describe('POST /share replies', () => {
  it('ok with a known kind and its ref (all); gone off / expired; busy; anything else null', () => {
    expect(readReplyOf({ ok: true, kind: 'trips', ref: 'all', exp: 'e', data: {} })).toEqual({ ok: true, kind: 'trips', ref: 'all', exp: 'e', data: {} });
    expect(readReplyOf({ ok: true, kind: 'trips', ref: 'nz', exp: 'e', data: {} })).toBeNull();
    expect(readReplyOf({ ok: true, kind: 'trip', ref: 'nz', exp: 'e', data: {} })).toBeNull();
    expect(readReplyOf({ ok: true, kind: 'board', ref: 'all', exp: 'e', data: {} })).toBeNull();
    expect(readReplyOf({ ok: false, error: 'gone', why: 'off' })).toEqual({ ok: false, error: 'gone', why: 'off' });
    expect(readReplyOf({ ok: false, error: 'gone', why: 'expired', exp: 'e' })).toEqual({ ok: false, error: 'gone', why: 'expired', exp: 'e' });
    expect(readReplyOf({ ok: false, error: 'busy' })).toEqual({ ok: false, error: 'busy' });
    expect(readReplyOf({ ok: false, error: 'gone', why: 'unknown' })).toBeNull();
    expect(readReplyOf('nope')).toBeNull();
  });
});

describe('the trails kind', () => {
  const IMG = (c: string) => c.repeat(32);
  const TRACK = { v: 1 as const, len: 5000, pts: [[139.1, 35.6, 400], [139.2, 35.7, 900]] as [number, number, number][], wpts: [{ lon: 139.2, lat: 35.7, name: '大岳山' }] };
  const HIKE = { id: 'hmiqx0001ab', at: NOW, name: '御岳山', area: '奥多摩', status: 'done', date: '2026-11-01', src: 'yamap', ref: 'a12345', km: 9.5, gainM: 800, downM: 790, time: '5:30', diff: 'moderate' as const, notes: 'with ume, parked at 7:10' };
  /** The guest's (anyone's hikes are shared, the guest's too). */
  const GUEST = { id: 'hmiqx0002cd', at: NOW, name: '高尾山', area: '八王子', status: 'planned', src: 'manual', notes: 'GUESTNOTE' };
  const PICS: Record<string, { slug: string; img: string; th: string; w: number; h: number; [k: string]: unknown }> = {
    pa000001: { slug: 'u-hmiqx0001ab', img: IMG('a'), th: IMG('1'), w: 1600, h: 1200, who: 'A', at: NOW },
    pa000002: { slug: 'u-hmiqx0001ab', img: IMG('b'), th: IMG('2'), w: 1200, h: 1600 },
    pa000003: { slug: 'ono-yama', img: IMG('c'), th: IMG('3'), w: 1600, h: 900 },
    pa000004: { slug: 'ono-yama', img: IMG('d'), th: IMG('4'), w: 1600, h: 900 },
    pa000005: { slug: 'u-hmiqx0002cd', img: IMG('e'), th: IMG('5'), w: 900, h: 1600, who: 'G' }
  };
  const src = (o: Partial<ShareSource> = {}): ShareSource => ({
    pack: () => new PackBook(),
    calendar: () => null,
    // (in any order: the build orders them by id)
    hikes: () => [GUEST, HIKE],
    track: (id) => (id === HIKE.id ? TRACK : null),
    trailPics: (slug) => Object.entries(PICS).filter(([, p]) => p.slug === slug).map(([id, p]) => ({ ...p, id })),
    cover: (slug) => (slug === 'ono-yama' ? 'pa000004' : null),
    start: (slug) => ({ 'ono-yama': '7:30', 'u-hmiqx0002cd': '06:05', 'lake-22': 'nope' } as Record<string, string>)[slug] ?? null,
    ...o
  });
  const byKey = (t: SharedTrail[]) => new Map(t.map((x) => [x.key, x]));

  it('its one field and its reads; the guide slugs are the trails’', () => {
    expect(SHARE_KINDS.trails.reads).toEqual(['hike', 'hike_trk', 'hike_pic', 'hike_cover', 'hike_start']);
    expect(SHARE_KINDS.trails.fields).toEqual(['trails']);
    expect([...SHARE_GUIDE_SLUGS]).toEqual([...TRAIL_SLUGS]);
  });

  it('every trail: the guide’s in its order, then every hike by its id (u1, u2…); a hike’s shown fields and track, never notes, ref, source, who, ids or times', () => {
    const snap = shareSnapshot('trails', src(), 'all')!;
    const trails = snap.trails as SharedTrail[];
    expect(trails.map((t) => t.key)).toEqual([...SHARE_GUIDE_SLUGS, 'u1', 'u2']);
    const got = byKey(trails);
    expect(got.get('lake-22')).toEqual({ key: 'lake-22', guide: 'lake-22', pics: [], cover: null });
    // (the trail's chosen cover; its start 'HH:MM')
    expect(got.get('ono-yama')).toEqual({ key: 'ono-yama', guide: 'ono-yama', pics: [{ n: 0, w: 1600, h: 900 }, { n: 1, w: 1600, h: 900 }], cover: 1, start: '07:30' });
    expect(got.get('u1')).toEqual({ key: 'u1', hike: { name: '御岳山', area: '奥多摩', km: 9.5, gainM: 800, downM: 790, time: '5:30', diff: 'moderate', status: 'done', date: '2026-11-01', track: TRACK }, pics: [{ n: 0, w: 1600, h: 1200 }, { n: 1, w: 1200, h: 1600 }], cover: null });
    expect(got.get('u2')).toEqual({ key: 'u2', hike: { name: '高尾山', area: '八王子', status: 'planned', track: null }, pics: [{ n: 0, w: 900, h: 1600 }], cover: null, start: '06:05' });
    const json = JSON.stringify(snap);
    for (const never of ['ume', 'GUESTNOTE', 'a12345', 'yamap', 'manual', HIKE.id, GUEST.id, 'pa00000', '"who"', '"at"', '"notes"', '"src"', '7:10', IMG('a'), IMG('1')]) expect(json, never).not.toContain(never);
    expect(sharedTrailsOf(snap)).toEqual(snap.trails);
  });

  it('the photos’ pictures by trail key and n (the relay’s, never in the snapshot): the full one and its thumb', () => {
    const b = sharedTrailsBuild(src());
    expect(b.files.get('u1')).toEqual([{ img: IMG('a'), th: IMG('1') }, { img: IMG('b'), th: IMG('2') }]);
    expect(b.files.get('ono-yama')).toEqual([{ img: IMG('c'), th: IMG('3') }, { img: IMG('d'), th: IMG('4') }]);
    expect(b.files.get('u2')).toEqual([{ img: IMG('e'), th: IMG('5') }]);
    expect(b.files.get('lake-22')).toEqual([]);
    // (a photo without a thumb of the picture's shape, or of another trail: left out)
    const bad = src({ trailPics: (slug) => (slug === 'ono-yama' ? [{ id: 'pa000009', slug, img: IMG('e'), th: 'x', w: 1, h: 1 }, { ...PICS.pa000001, id: 'pa000001' }] : []) });
    expect(byKey(sharedTrailsBuild(bad).trails).get('ono-yama')!.pics).toEqual([]);
  });

  it('only what still stands: a hike that isn’t one left out; the chosen cover only among the photos; a track that isn’t one none', () => {
    const s = src({ hikes: () => [HIKE, { id: 'hmiqx0003ef', name: 'x', area: '', status: 'gone' }], trailPics: () => [] });
    const t = sharedTrailsBuild(s).trails;
    expect(t.map((x) => x.key).slice(-2)).toEqual(['ono-yama', 'u1']);
    expect(byKey(t).get('ono-yama')).toMatchObject({ pics: [], cover: null });
    const bad = sharedTrailsBuild(src({ track: () => ({ ...TRACK, pts: [[1, 2]] }) as unknown as typeof TRACK })).trails;
    expect(byKey(bad).get('u1')).toMatchObject({ hike: { track: null } });
  });

  it('every photo standing on a trail, anyone’s: no cap of its own past the record’s (each person’s HPIC_MAX)', () => {
    const many = (slug: string) => Array.from({ length: 3 * HPIC_MAX + 1 }, (_, i) => ({ id: `p${String(i).padStart(7, '0')}`, slug, img: IMG(String(i % 10)), th: IMG('f'), w: 10, h: 10 }));
    const t = byKey(sharedTrailsBuild(src({ trailPics: many })).trails);
    expect(t.get('ono-yama')!.pics).toHaveLength(3 * HPIC_MAX);
    expect(t.get('u2')!.pics.at(-1)!.n).toBe(3 * HPIC_MAX - 1);
  });

  it('fails closed past its max; never built without a source', () => {
    const long = { ...TRACK, pts: Array.from({ length: 50_000 }, (_, i) => [139 + i / 1e5, 35, 100] as [number, number, number]) };
    const hikes = Array.from({ length: 10 }, (_, i) => ({ ...HIKE, id: `hmiqx00${String(i).padStart(4, '0')}` }));
    expect(shareSnapshot('trails', src({ hikes: () => hikes, track: () => long }), 'all')).toBeNull();
    expect(() => shareSnapshot('trails', undefined as unknown as ShareSource, 'all')).toThrow();
  });

  it('the reader drops what isn’t a trail or a photo, and any other field', () => {
    expect(sharedTrailsOf({
      trails: [
        { key: 'ono-yama', guide: 'ono-yama', pics: [{ n: -1, w: 1, h: 1 }, { n: 1.5, w: 1, h: 1 }, { n: 900, w: 1, h: 1 }, { img: IMG('e'), w: 10, h: 10 }, { n: 2, w: 10, h: 10, who: 'A', img: IMG('e') }], cover: 5, plan: {}, start: '25:00' },
        { key: 'u1', hike: { name: 'x', area: '', status: 'want', date: '2026-13-01', notes: 'secret', km: 'far' }, pics: [], cover: null, start: '6:00' },
        { key: 'lake-22', guide: 'ono-yama', pics: [] }, { key: 'u2', hike: { area: 'x', status: 'done' } }, { key: 'u3', hike: { name: 'x', area: '' } }, 'nope'
      ]
    })).toEqual([
      { key: 'ono-yama', guide: 'ono-yama', pics: [{ n: 2, w: 10, h: 10 }], cover: null },
      { key: 'u1', hike: { name: 'x', area: '', status: 'want', track: null }, pics: [], cover: null, start: '06:00' }
    ]);
    // (a hike's track as the record keeps one, contract/hike.ts trackFileOf: anything else none, the hike still shown)
    const wpts = Array.from({ length: 31 }, () => ({ lon: 1, lat: 1, name: '' }));
    const hike = { name: 'x', area: '', status: 'want', track: { v: 1, len: 10, pts: [[1, 1, 0], [1, 1, -1001]], wpts: [] } };
    for (const track of [hike.track, { ...hike.track, pts: [[1, 1, 0], [1, 1, 0]], wpts }]) {
      expect(sharedTrailsOf({ trails: [{ key: 'u1', hike: { ...hike, track }, pics: [], cover: null }] })).toEqual([{ key: 'u1', hike: { ...hike, track: null }, pics: [], cover: null }]);
    }
    expect(sharedTrailsOf(null)).toEqual([]);
  });

  it('a `POST /share` reply of a trails share is read like any other', () => {
    expect(readReplyOf({ ok: true, kind: 'trails', ref: 'all', exp: 'e', data: { trails: [] } })).toEqual({ ok: true, kind: 'trails', ref: 'all', exp: 'e', data: { trails: [] } });
  });

  it('a photo’s path: /share/p/<token>/<key>/<n>?s=th|full, read back by the relay; anything else none', () => {
    const t = newShareToken();
    expect(sharePicPath(t, 'u1', 3, 'th')).toBe(`/share/p/${t}/u1/3?s=th`);
    expect(sharePicOf(`/share/p/${t}/ono-yama/899`, 'full')).toEqual({ t, key: 'ono-yama', n: 899, s: 'full' });
    for (const [p, q] of [[`/share/p/${t}/u1/900`, 'th'], [`/share/p/${t}/u1/01`, 'th'], [`/share/p/${t}/u1/1`, 'big'], [`/share/p/${t}/u1/1`, null], [`/share/p/${t}x/u1/1`, 'th'], [`/share/p/${t}/U1/1`, 'th'], [`/share/p/${t}/u1`, 'th'], [`/share/p/${t}/-x/1`, 'th']] as const) {
      expect(sharePicOf(p, q), `${p} ${q}`).toBeNull();
    }
  });

  it('a guide trail’s fields the viewer shows: everything we see, its plan and walk too (their {p:} values stay tokens)', () => {
    for (const f of ['description', 'plan', 'walked', 'photo']) expect(SHARE_GUIDE_FIELDS).toContain(f);
  });
});

describe('the calendar kind (one calendar, ref its id)', () => {
  const ID = '0123456789abcdef';
  const CAL: CalData = { id: ID, title: '春の旅行', months: ['2027-01'], members: [{ id: '0000000a', name: 'さくら' }], marks: { '0000000a': { '2027-01': 'o'.repeat(31) } }, opts: { type: 'poll', theme: 'plain', to: '' }, upd: 'u' };

  it('its one field and its reads; the snapshot is the source’s calendar of the link’s ref (none: null, the relay’s gone)', () => {
    expect(SHARE_KINDS.calendar.reads).toEqual(['cal', 'cal_mark']);
    expect(SHARE_KINDS.calendar.fields).toEqual(['cal']);
    expect(SHARE_KINDS.calendar.max).toBe(40_000);
    const asked: string[] = [];
    const src: ShareSource = { ...NO_HIKES, pack: () => new PackBook(), calendar: (id) => (asked.push(id), id === ID ? CAL : null) };
    expect(shareSnapshot('calendar', src, ID)).toEqual({ cal: CAL });
    expect(shareSnapshot('calendar', src, 'fedcba9876543210')).toEqual({ cal: null });
    expect(asked).toEqual([ID, 'fedcba9876543210']);
  });

  it('a ref’s shape by its kind: trips and trails `all`, a calendar a calendar id (16 hex)', () => {
    for (const k of ['trips', 'trails'] as const) {
      expect(shareRefOk(k, 'all')).toBe(true);
      for (const bad of [ID, 'nz', '', null, undefined]) expect(shareRefOk(k, bad)).toBe(false);
    }
    expect(shareRefOk('calendar', ID)).toBe(true);
    for (const bad of ['all', ID.toUpperCase(), ID.slice(1), `${ID}0`, 42, null]) expect(shareRefOk('calendar', bad)).toBe(false);
  });

  it('live links at most: 20 for trips and trails, a calendar 2', () => {
    expect(SHARE_LINKS_MAX).toEqual({ trips: 20, trails: 20, calendar: 2 });
  });

  it('a `POST /share` reply of a calendar share carries its id; any other ref is none', () => {
    expect(readReplyOf({ ok: true, kind: 'calendar', ref: ID, exp: 'e', data: { cal: CAL } })).toEqual({ ok: true, kind: 'calendar', ref: ID, exp: 'e', data: { cal: CAL } });
    expect(readReplyOf({ ok: true, kind: 'calendar', ref: 'all', exp: 'e', data: {} })).toBeNull();
    expect(readReplyOf({ ok: true, kind: 'trips', ref: ID, exp: 'e', data: {} })).toBeNull();
  });
});
