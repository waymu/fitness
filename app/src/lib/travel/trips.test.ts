// The trip guides' data (docs/travel.md "Content"): its own rules (days, links, coordinates, legs, tokens, private keys,
// photos, the packing seed's ids).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Day, L, Trip, TripId } from './types.ts';
import { parseTokens, privateKeys } from './tokens.ts';
import { okinawa } from './trips/okinawa.ts';
import { seattle } from './trips/seattle.ts';
import { nz } from './trips/nz.ts';
import { zao } from './trips/zao.ts';
import { loadTrip } from './trips/index.ts';
import { TRIP_META } from './trips/meta.ts';
import { isIcon } from '../components/ui/Icon.svelte';
import { catIcon } from '../components/travel/packView.ts';
import { ledger, lineOf, lines } from '../components/travel/ledger.ts';
import { itinerary } from './itinerary.ts';
import { SHARE_PRIVATE_NOTE_KEYS, SHARE_TRIP_REFS } from '../contract/share.ts';
import { idLikeRuns } from '../contract/private.ts';
import { TRAIL_SLUGS } from '../hiking/slugs.ts';

const TRIPS: Record<TripId, Trip> = { okinawa, seattle, nz, zao };
const TRIP_IDS = Object.keys(TRIPS) as TripId[];
/** A day's plan rows' places (types.ts PlanRow), in order. */
const planPlaces = (d: Day): string[] => (d.sections ?? []).flatMap((s) => s.rows.flatMap((r) => (r.place ? [r.place] : [])));
const STATIC = join(import.meta.dirname, '..', '..', '..', 'static');

/** The private values each trip note carries (the keys only: the values live on the relay): a 共有リンク never shares
 *  them (contract/share.ts SHARE_PRIVATE_NOTE_KEYS). */
const NOTE_KEYS = SHARE_PRIVATE_NOTE_KEYS;

/** The runs of a guide's text that look like a private value (contract/private.ts idLikeRuns), the known public ones
 *  aside (a shop's name, the dive shop's desk). */
const NAMES = new Set(['CAHAYA', 'info@divenuts.jp']);
const idLike = (s: string): string[] => idLikeRuns(s).filter((r) => !NAMES.has(r));

/** Every L in a value, with where it is. */
function texts(v: unknown, path = '', out: [string, L][] = []): [string, L][] {
  if (Array.isArray(v)) v.forEach((x, i) => texts(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length && keys.every((k) => k === 'ja' || k === 'en')) out.push([path, v as L]);
    else for (const [k, x] of Object.entries(v)) texts(x, `${path}.${k}`, out);
  }
  return out;
}
const strs = (l: L) => [l.ja, l.en].filter((s): s is string => s !== undefined);
const hrefs = (t: Trip) => [
  ...t.days.flatMap((d) => (d.links ?? []).map((l) => l.href)),
  ...t.logistics.flatMap((c) => (c.links ?? []).map((l) => l.href)),
  ...(t.camps ?? []).map((c) => c.maps),
  ...t.places.flatMap((p) => (p.link ? [p.link] : []))
];
const photos = (t: Trip) => [t.cover, ...t.days.flatMap((d) => (d.photo ? [d.photo] : [])), ...t.logistics.flatMap((c) => (c.photo ? [c.photo] : [])), ...(t.camps ?? []).flatMap((c) => (c.photo ? [c.photo] : []))];

describe('the trips', () => {
  it('numbered and dated from the start to the end', () => {
    for (const t of Object.values(TRIPS)) {
      t.days.forEach((d, i) => {
        expect(d.n).toBe(i + 1);
        expect(d.date).toBe(new Date(Date.parse(`${t.start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
      });
      expect(t.days.at(-1)?.date).toBe(t.end);
    }
  });
  it('a hike: its stats, its photo and its trail in トレイル', () => {
    for (const d of Object.values(TRIPS).flatMap((t) => t.days.filter((d) => d.hike))) {
      expect(d.hike?.km).toBeGreaterThan(0);
      expect(d.hike?.gainM).toBeGreaterThan(0);
      expect(TRAIL_SLUGS).toContain(d.hike?.trail);
      expect(d.photo?.src).toBeTruthy();
    }
  });
  it.each(TRIP_IDS)('%s: the map stops numbered per day from 0, on the trip’s days', (id) => {
    const t = TRIPS[id];
    for (const d of t.days) {
      const stops = t.places.filter((p) => p.kind === 'stop' && p.day === d.n);
      expect(stops.map((p) => p.id)).toEqual(stops.map((_, i) => `s${d.n}-${i}`));
    }
    expect(t.places.filter((p) => p.kind === 'stop').every((p) => t.days.some((d) => d.n === p.day))).toBe(true);
  });
  it.each(TRIP_IDS)('%s: the packing seed’s categories and items, with stable ids', (id) => {
    const prefix = { okinawa: 'ok', seattle: 'se', nz: 'nz', zao: 'za' }[id];
    TRIPS[id].packing.cats.forEach((c, ci) => {
      expect(c.id).toBe(`${prefix}-${ci}`);
      c.items.forEach((it, ii) => expect(it.id).toBe(`${prefix}-${ci}-${ii}`));
    });
  });
  it('the campsites: a drivable one a camp pin and its photo, a ferry-only one neither; the filter flags as the source chips them', () => {
    const drivable = (okinawa.camps ?? []).filter((c) => c.fromMin !== undefined);
    for (const c of okinawa.camps ?? []) {
      const road = c.fromMin !== undefined;
      expect(c.fromKm !== undefined, c.id).toBe(road);
      expect(okinawa.places.find((p) => p.id === c.id)?.kind, c.id).toBe(road ? 'camp' : undefined);
      expect(c.photo?.src, c.id).toBe(road ? `travel/okinawa/camps/${c.id}.webp` : undefined);
      for (const f of ['beach', 'toilet', 'shower'] as const) if (c[f]) expect(c.chips.some((ch) => ch.text.en?.toLowerCase() === f)).toBe(true);
    }
    expect(drivable.length).toBe(26);
    expect(okinawa.camps?.length).toBe(35);
    expect(okinawa.places.filter((p) => p.kind === 'camp').length).toBe(drivable.length);
    expect((okinawa.camps ?? []).flatMap((c) => c.chips.filter((ch) => ch.pick).map((ch) => ch.text.en))).toEqual(expect.arrayContaining(['Night 1', 'Night 2']));
  });
  it('a guide\'s icons are the kit\'s (a logistics card\'s; a packing category\'s its NH item or ours: never the fallback)', () => {
    for (const t of Object.values(TRIPS)) {
      expect(t.logistics.map((c) => c.icon).filter((n) => !isIcon(n)), t.id).toEqual([]);
      const fallback = (n: string) => n !== 'shopping-bag' && JSON.stringify(catIcon(n)) === '{"icon":"shopping-bag"}';
      expect(t.packing.cats.map((c) => c.icon).filter(fallback), t.id).toEqual([]);
    }
  });
  it.each(TRIP_IDS)('%s: a row’s own zone is a real one, never the trip’s', (id) => {
    for (const r of TRIPS[id].days.flatMap((d) => d.rows)) {
      if (!r.tz) continue;
      expect(r.tz).not.toBe(TRIPS[id].tz);
      expect(() => new Intl.DateTimeFormat('en', { timeZone: r.tz })).not.toThrow();
    }
  });
});

describe('the trip data', () => {
  it.each(TRIP_IDS)('%s: every link is https (a private one a {p:} token)', (id) => {
    for (const h of hrefs(TRIPS[id])) {
      if (/^\{p:\w+\}$/.test(h)) continue;
      expect(new URL(h).protocol, h).toBe('https:');
    }
  });
  it.each(TRIP_IDS)('%s: every place is inside the trip’s box', (id) => {
    const [w, s, e, n] = TRIPS[id].bbox;
    for (const p of TRIPS[id].places) {
      expect(p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n, p.id).toBe(true);
    }
  });
  it.each(TRIP_IDS)('%s: the legs join the day’s stops in order, their lines inside the box', (id) => {
    const t = TRIPS[id];
    const [w, s, e, n] = t.bbox;
    const ids = new Set(t.places.map((p) => p.id));
    for (const l of t.legs) {
      expect(ids.has(l.from) && ids.has(l.to), `${l.from} → ${l.to}`).toBe(true);
      expect(l.line.length).toBeGreaterThanOrEqual(2);
      for (const [lon, lat] of l.line) expect(lon >= w && lon <= e && lat >= s && lat <= n).toBe(true);
      if (l.mode === 'drive' || l.mode === 'bus') expect(l.min! > 0 && l.km! > 0).toBe(true);
    }
    // the legs into a stop chain up to it (Okinawa's day 2 into Ufuya: the boat back to the shop, then the drive)
    const groups = Map.groupBy(t.legs, (l) => `${l.day}-${l.i}`);
    for (const [k, ls] of groups) {
      expect(ls.at(-1)!.to).toBe(`s${k}`);
      expect(ls[0].from).toBe(`s${ls[0].day}-${ls[0].i - 1}`);
      for (let j = 1; j < ls.length; j++) expect(ls[j].from).toBe(ls[j - 1].to);
    }
    // a leg into every row stop but each day's first, plus that one (a plan row's place has none: its own guard)
    const planned = new Set(t.days.flatMap(planPlaces));
    const into = t.places.filter((p) => p.kind === 'stop' && p.i! > 0 && !planned.has(p.id)).length;
    expect(t.legs.length).toBe(into + (id === 'okinawa' ? 1 : 0));
  });
  it.each(TRIP_IDS)('%s: a day row’s or plan row’s place is one of that day’s stops', (id) => {
    const t = TRIPS[id];
    for (const d of t.days)
      for (const pid of [...d.rows.flatMap((r) => (r.place ? [r.place] : [])), ...planPlaces(d)])
        expect(t.places.find((p) => p.id === pid && p.kind === 'stop')?.day, pid).toBe(d.n);
  });
  it.each(TRIP_IDS)('%s: a plan row’s place: numbered on after the day’s row places, in order, once in the day, no leg into or out of it', (id) => {
    const t = TRIPS[id];
    const at = (pid: string) => t.places.find((p) => p.id === pid)?.i ?? -1;
    for (const d of t.days) {
      const rows = d.rows.flatMap((r) => (r.place ? [r.place] : [])), plan = planPlaces(d);
      expect(plan.filter((x, k) => rows.includes(x) || plan.indexOf(x) !== k), `day ${d.n}`).toEqual([]);
      const is = plan.map(at);
      expect(is, `day ${d.n}`).toEqual(is.map((_, k) => Math.max(-1, ...rows.map(at)) + 1 + k));
      for (const pid of plan) expect(t.legs.some((l) => l.from === pid || l.to === pid), pid).toBe(false);
    }
  });
  it.each(TRIP_IDS)('%s: no text is empty, and none has a broken character or markup left', (id) => {
    for (const [path, l] of texts(TRIPS[id])) {
      expect(strs(l).length, path).toBeGreaterThan(0);
      for (const s of strs(l)) {
        expect(s.trim(), path).toBe(s);
        expect(s.length, path).toBeGreaterThan(0);
        expect(/[\uFFFD<>]|&[a-z]+;|\s{2}/.test(s.replace(/<21:00/, '')), `${path}: ${s}`).toBe(false);
      }
    }
  });
  it.each(TRIP_IDS)('%s: the bilingual guides have both sides of their prose; Seattle is English', (id) => {
    const all = texts(TRIPS[id]).map(([, l]) => l);
    if (id === 'seattle') expect(all.every((l) => l.en && !l.ja)).toBe(true);
    else expect(all.filter((l) => l.ja && l.en).length / all.length).toBeGreaterThan(0.9);
  });
  it.each(TRIP_IDS)('%s: every brace is a token, and the tokens parse', (id) => {
    const all = [...texts(TRIPS[id]).flatMap(([, l]) => strs(l)), ...hrefs(TRIPS[id])];
    for (const s of all) {
      const parts = parseTokens(s);
      expect(parts.map((p) => (p.t === 'text' ? p.s : '')).join(''), s).not.toMatch(/[{}]/);
      for (const p of parts) if (p.t === 'km' || p.t === 'm' || p.t === 'c') expect(Number.isFinite(p.n) && p.n > 0).toBe(true);
    }
  });
  it.each(TRIP_IDS)('%s: every {p:} key is one the trip note carries, and each is used', (id) => {
    const used = new Set([...texts(TRIPS[id]).flatMap(([, l]) => strs(l)), ...hrefs(TRIPS[id])].flatMap(privateKeys));
    expect([...used].sort()).toEqual([...NOTE_KEYS[id]].sort());
  });
  it('no booking reference, ticket or itinerary number is left in the data', () => {
    for (const t of Object.values(TRIPS)) {
      const body = JSON.stringify(t);
      expect(body).not.toMatch(/(?:ticket|航空券番号|itinerary|旅程番号|confirmation|予約番号|\bref|[Bb]ooking) #?[A-Z0-9]{5,}/);
      expect(body).not.toMatch(/evertrail-onboarding/);
    }
  });
  it.each(TRIP_IDS)('%s: no ID-like run outside {p:} (a 共有リンク shows the guide to anyone: a private value goes in the trip note)', (id) => {
    expect(idLike(JSON.stringify(TRIPS[id]))).toEqual([]);
  });
  it('the ID-like guard catches a booking reference, a ticket number, a passport number, an e-mail; not a name or a {p:}', () => {
    for (const s of ['予約 XK7Q2P', 'e-ticket 2051234567890', 'passport TR1234567', 'mail me at a.b@example.com', 'PNR QWERTY']) expect(idLike(s)).not.toEqual([]);
    for (const s of ['{p:flightRef}', 'cafe CAHAYA BULAN', 'DIVENUTS 瀬底', 'NH 123', '2027-02-11', 'https://example.com/ABC123XYZ']) expect(idLike(s)).toEqual([]);
  });
  it.each(TRIP_IDS)('%s: every photo is in static/, ≤ 720 px wide', (id) => {
    for (const p of photos(TRIPS[id])) {
      expect(p.src).toMatch(new RegExp(`^travel/${id}/[\\w/-]+\\.webp$`));
      expect(existsSync(join(STATIC, p.src)), p.src).toBe(true);
      expect(p.w).toBeLessThanOrEqual(720);
      const b = readFileSync(join(STATIC, p.src));
      expect(b.subarray(8, 12).toString()).toBe('WEBP');
    }
  });
  it('a 共有リンク names exactly these trips (contract/share.ts SHARE_TRIP_REFS)', () => {
    expect([...SHARE_TRIP_REFS].sort()).toEqual([...TRIP_IDS].sort());
  });
  it('loadTrip gives each module', async () => {
    for (const id of TRIP_IDS) expect((await loadTrip(id)).id).toBe(id);
  });
});

/** A note that says a leg's time or distance (日程 shows none: no 「車 2時間31分」): '16分 · コーヒー',
 *  '{km:193} · 渋滞なしで2時間31分', '8 min on foot', 'ショップから24分'. Not a time of day, nor a margin ('20–40分の余裕'). */
const LEG_ECHO = /(?:^|[\s·、])(?:徒歩|\S+(?:から|まで))?\d+分(?:$|[\s·、])|\d+時間\d+分|渋滞なし|free-flow|\{km:|(?<![–\d])\d+ min\b|\(\S* ?h drive\)/;

describe('the rows (types.ts RowKind: what 日程’s list and map are built from)', () => {
  it.each(TRIP_IDS)('%s: 日程’s lines: each id once in the trip (the open line, the scroll target, the keyed list), every row on exactly one', (id) => {
    const t = TRIPS[id];
    const ids = t.days.flatMap((d) => lines(t, d).map((l) => l.id));
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
    for (const d of t.days) expect([...lines(t, d).flatMap((l) => l.rows)].sort((a, b) => a - b), `day ${d.n}`).toEqual(d.rows.map((_, i) => i));
  });
  it.each(TRIP_IDS)('%s: every pin on the map names a line of its day (a tapped pin selects one: the list never lets it go at once)', (id) => {
    const t = TRIPS[id], all = ledger(t);
    for (const d of itinerary(t, 'ja').days)
      for (const s of d.stops) if (s.lat !== undefined) expect(lineOf(all, s.id)?.day, `${s.id}`).toBe(d.i);
  });
  it.each(TRIP_IDS)('%s: a colour a day, the next day’s never the same', (id) => {
    const t = TRIPS[id];
    expect(t.dayColors.length).toBe(t.days.length);
    for (const c of t.dayColors) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
    t.dayColors.forEach((c, i) => i && expect(c, `day ${i + 1}`).not.toBe(t.dayColors[i - 1]));
  });
  it.each(TRIP_IDS)('%s: at most one stay a day, booked or not said on it alone; only stops and events after it', (id) => {
    for (const d of TRIPS[id].days) {
      const stays = d.rows.flatMap((r, i) => (r.kind === 'stay' ? [i] : []));
      expect(stays.length, `day ${d.n}`).toBeLessThanOrEqual(1);
      for (const r of d.rows) expect(typeof r.booked === 'boolean', `day ${d.n} ${r.t}`).toBe(r.kind === 'stay');
      if (stays.length) expect(d.rows.slice(stays[0] + 1).every((r) => r.kind === 'event' || r.kind === 'sun' || r.kind === 'flight'), `day ${d.n}`).toBe(true);
      // 未予約 is the stay's to say, never the day's note
      expect(strs(d.note ?? {}).some((x) => /予約していません|未予約|not booked/i.test(x)), `day ${d.n}`).toBe(false);
    }
  });
  it.each(TRIP_IDS)('%s: a way and minutes only on a leg; a flight and a sunrise at no stop of the map’s', (id) => {
    for (const d of TRIPS[id].days)
      for (const r of d.rows) {
        if (r.go) expect(r.kind, `day ${d.n} ${r.t}`).toBe('leg');
        if (r.kind === 'flight') expect(r.place, `day ${d.n} ${r.t}`).toBeUndefined();
      }
  });
  it.each(TRIP_IDS)('%s: a stop with a place reached by a leg into it (but where the day sets off)', (id) => {
    const t = TRIPS[id];
    for (const d of t.days) {
      const first = d.rows.findIndex((r) => r.place);
      d.rows.forEach((r, i) => {
        if (!r.place || i === first || (r.kind !== 'stop' && r.kind !== 'stay')) return;
        const p = t.places.find((x) => x.id === r.place)!;
        expect(t.legs.some((l) => l.day === d.n && l.to === p.id && l.i === p.i), `${r.place}`).toBe(true);
      });
    }
  });
  it.each(TRIP_IDS)('%s: no note says the minutes or km of the leg into its stop (日程 shows no drive times or distances)', (id) => {
    const t = TRIPS[id];
    for (const d of t.days)
      for (const l of lines(t, d)) {
        // (a leg routed into it with its minutes or km, or a leg row's own minutes: a walk's guide time is the hike's)
        const leg = l.place && t.legs.find((g) => g.day === d.n && g.to === l.place!.id && g.i === l.place!.i);
        const timed = !!(leg && (leg.min || leg.km)) || l.rows.some((i) => !!d.rows[i].go?.min);
        if (timed) for (const m of l.more) for (const x of strs(m.note ?? {})) expect(LEG_ECHO.test(x), `day ${d.n} ${l.id}: ${x}`).toBe(false);
      }
    for (const d of t.days) for (const r of d.rows) for (const x of strs(r.text)) expect(/\(\S* ?h drive\)/.test(x), x).toBe(false);
  });
  it('the leg-echo guard catches what the notes said before, and lets real facts through', () => {
    for (const x of ['16分 · コーヒー', '{km:193} · 渋滞なしで2時間31分 · ツアーは事前予約', '徒歩8分', 'ショップから24分 · 昼は15:30まで', '8 min on foot', '{km:20} · 22分 · レンタカー返却', '空港から{km:20}、渋滞なしで22分'])
      expect(LEG_ECHO.test(x), x).toBe(true);
    for (const x of ['土曜 08:00–12:00', '干潮14:53 · 崖を下る', '島を縦断 · 07:00–23:00 · 三連休の日曜、20–40分の余裕を', '昼は15:30まで、L.O. 15:00', '1人¥1,330', 'Lunch to 15:30, last order 15:00'])
      expect(LEG_ECHO.test(x), x).toBe(false);
  });
});

describe('tokens', () => {
  it('splits text and tokens in order', () => {
    expect(parseTokens('約{km:6}・標高差{m:600} · {c:29} · 予約番号 {p:flightRef}')).toEqual([
      { t: 'text', s: '約' }, { t: 'km', n: 6 }, { t: 'text', s: '・標高差' }, { t: 'm', n: 600 }, { t: 'text', s: ' · ' }, { t: 'c', n: 29 },
      { t: 'text', s: ' · 予約番号 ' }, { t: 'p', key: 'flightRef' }
    ]);
    expect(parseTokens('{x:1} {km:} plain')).toEqual([{ t: 'text', s: '{x:1} {km:} plain' }]);
    expect(privateKeys('{p:a} and {p:b}')).toEqual(['a', 'b']);
  });
});

describe('the list\'s meta (trips/meta.ts)', () => {
  it('is each guide\'s own: title, area, dates, zone, cover, and the rows on another date', () => {
    expect(TRIP_META.map((m) => m.id).sort()).toEqual([...TRIP_IDS].sort());
    for (const m of TRIP_META) {
      const t = TRIPS[m.id];
      expect({ title: m.title, eyebrow: m.eyebrow, start: m.start, end: m.end, tz: m.tz, cover: m.cover }, m.id).toEqual({ title: t.title, eyebrow: t.eyebrow, start: t.start, end: t.end, tz: t.tz, cover: t.cover });
      const edge = (days: Trip['days']) => days.flatMap((d) => d.rows.filter((r) => r.dd).map((r) => ({ n: d.n, date: d.date, t: r.t, dd: r.dd, tz: r.tz })));
      expect(edge(m.days), m.id).toEqual(edge(t.days));
    }
  });
});
