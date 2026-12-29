// The trip map's pure side (the pane over 日程): which days have a map, what it focuses (the list's day, or the selected
// line's), the box a focus fits, what each focus draws (the days' legs and stop dots, the other days faded, the ringed
// stop's tag), whether a point is in the visible part. No MapLibre: the pane and the tests use it without the map's chunk.
import type { Locale } from '#lib/i18n/index.ts';
import { pick } from '#lib/i18n/pair.ts';
import type { Place } from '#lib/travel/types.ts';
import { distM, type LL } from '#lib/contract/geo.ts';
import { TRACK_BREAK } from '#lib/places/geo.ts';
import { bboxOf, fc, ln, pt, type Collection, type LineFeature, type PointFeature } from '../../map/geojson.ts';
import type { Fix } from '../../map/types.ts';
import { NOOK } from '../../map/theme.ts';
import { dayOnMap } from '#lib/travel/itinerary.ts';
import type { Layer, Layers, MapDay, MapStop } from './types.ts';

export type Box = [[number, number], [number, number]];

/** The other days' share of their colour while one is focused: drawn opaque in it mixed into the land, never
 *  see-through (several days' routes on one road stacked up into a strong line of no day's colour: NZ's road out of
 *  New Lynn, days 2, 3, 5 and 6 seven times over, read as day 1's own). */
const FADED = 0.25;
const HEX = /^#([0-9a-f]{6})$/i;
/** `hex` (#rrggbb) faded: FADED of it in `into` (the basemap's land). Not a hex: as it is. */
export function fade(hex: string, into: string = NOOK.land): string {
  const a = HEX.exec(hex)?.[1], b = HEX.exec(into)?.[1];
  if (!a || !b) return hex;
  const ch = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16);
  return `#${[0, 2, 4].map((i) => Math.round(ch(a, i) * FADED + ch(b, i) * (1 - FADED)).toString(16).padStart(2, '0')).join('')}`;
}

type Located = MapStop & { lat: number; lng: number };
const located = (s: MapStop): s is Located => Number.isFinite(s.lat) && Number.isFinite(s.lng);
const lines = (d: MapDay) => (d.legs ?? []).filter((l) => (l.line?.length ?? 0) > 1);

/** The days the map draws (itinerary.ts dayOnMap, TripView's rule for a map at all: a stop with a position or a leg
 *  with a line). */
export const mapDays = (days: readonly MapDay[]): MapDay[] => days.filter(dayOnMap);

/** What the map focuses (null: the whole trip): the selected line's day if a line is selected (`stop`: any line's id,
 *  on the map or not), else the list's `day`; a day the map draws nothing of: the whole trip. (The 全体 pill over it is
 *  the pane's.) */
export function focusOf(days: readonly MapDay[], day: number | null, stop: string | null): number | null {
  const want = (stop ? days.find((d) => d.stops.some((s) => s.id === stop))?.i : undefined) ?? day;
  return want != null && mapDays(days).some((d) => d.i === want) ? want : null;
}

/** [[west, south], [east, north]] round the focused day (null: every day), or null if it has nothing. */
export function boundsOf(days: readonly MapDay[], focus: number | null): Box | null {
  const shown = days.filter((d) => focus == null || d.i === focus);
  return bboxOf(shown.flatMap((d) => [...d.stops.filter(located).map((s) => [s.lng, s.lat]), ...lines(d).flatMap((l) => l.line!.map((p) => [p[0], p[1]]))]));
}

const faded = (d: MapDay, focus: number | null) => focus != null && d.i !== focus;
/** A day's colour as drawn (faded while another day is focused). */
const colourOf = (d: MapDay, focus: number | null) => (faded(d, focus) ? fade(d.colour) : d.colour);
/** The focused day drawn last (over the faded ones). */
const order = (days: readonly MapDay[], focus: number | null) => [...days.filter((d) => d.i !== focus), ...days.filter((d) => d.i === focus)];

export type LegProps = { c: string; f: boolean; dash: boolean };
export const legsData = (days: readonly MapDay[], focus: number | null): Collection<LineFeature<LegProps>> =>
  fc(order(days, focus).flatMap((d) => lines(d).map((l) => ln<LegProps>(l.line!.map((p) => [p[0], p[1]] as LL), { c: colourOf(d, focus), f: faded(d, focus), dash: l.mode === 'walk' || l.mode === 'boat' }))));

export type StopProps = { id: string; day: number; c: string; f: boolean; sel: boolean; name?: string };
/** The stop dots; the selected one last (ringed, over the rest), its `name` the tag beside its ring (`tag`: the engine's,
 *  map/places/layer.ts tagOf in the reader's language). */
export function stopsData(days: readonly MapDay[], focus: number | null, selected: string | null, tag?: (s: MapStop) => string): Collection<PointFeature<StopProps>> {
  const fs = order(days, focus).flatMap((d) => d.stops.filter(located).map((s) => {
    const sel = s.id === selected;
    return pt<StopProps>(s.lng, s.lat, { id: s.id, day: d.i, c: colourOf(d, focus), f: faded(d, focus), sel, ...(sel && tag ? { name: tag(s) } : {}) });
  }));
  return fc([...fs.filter((f) => !f.properties.sel), ...fs.filter((f) => f.properties.sel)]);
}

/** A stop by id, and its day. */
export function findStop(days: readonly MapDay[], id: string | null | undefined): { day: MapDay; stop: Located } | null {
  if (!id) return null;
  for (const day of days) {
    const stop = day.stops.find((s) => s.id === id);
    if (stop && located(stop)) return { day, stop };
  }
  return null;
}

/** A name for the reader (a plain string, or a pair in the reader's language, else the other). */
export const nameOf = (n: MapStop['name'] | undefined, locale: Locale): string =>
  typeof n === 'string' ? n : pick(n, locale);

/** The ringed stop's tag (`name`, 13 px, wrapped at 12 ems) over a stop `x` px into a map `w` wide: centred over it,
 *  or anchored at its inner end when half its width (a CJK character an em, others ~0.6) would cross the map's edge
 *  (Seattle's Kerry Park fitted 20 px in: 「erry Park」). */
export type TagAnchor = 'bottom' | 'bottom-left' | 'bottom-right';
export function tagAnchor(x: number, w: number, name: string): TagAnchor {
  const ems = Array.from(name).reduce((n, ch) => n + ((ch.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : 0.6), 0);
  const half = (Math.min(12, ems) * 13) / 2 + 4;
  return x < half ? 'bottom-left' : x > w - half ? 'bottom-right' : 'bottom';
}

export type Inset = { top: number; bottom: number; left: number; right: number };
/** Whether the point sits inside the map's visible part: its `w`×`h` px less `inset` (the controls and the attribution). */
export const inView = (p: { x: number; y: number }, w: number, h: number, inset: Inset): boolean =>
  p.x >= inset.left && p.x <= w - inset.right && p.y >= inset.top && p.y <= h - inset.bottom;

/** The path the saved places are near (places/geo.ts nearTrack): the focused day's (every day's for the whole trip) lines and
 *  stops, [lng, lat], each line and each stop a piece of its own (TRACK_BREAK between: never a chord across a day);
 *  null for none. */
export function pathOf(days: readonly MapDay[], focus: number | null): [number, number][] | null {
  const pieces = days.filter((d) => focus == null || d.i === focus).flatMap((d) => [
    ...lines(d).map((l) => l.line!.map((p): [number, number] => [p[0], p[1]])),
    ...d.stops.filter(located).map((s): [number, number][] => [[s.lng, s.lat]])
  ]).filter((p) => p.length);
  return pieces.length ? pieces.flatMap((p, i) => (i ? [[...TRACK_BREAK] as [number, number], ...p] : p)) : null;
}

/** A fix this far from every stop (home, before the trip) is somewhere else: the dot shown, the map kept on the trip. */
const FAR_M = 50_000;
export const farFrom = (days: readonly MapDay[], fix: Fix): boolean =>
  days.every((d) => d.stops.filter(located).every((s) => distM([s.lng, s.lat], [fix.lon, fix.lat]) > FAR_M));

/** The candidates whose layer is on (Okinawa's campsites, nature, food). */
export const candidatesOf = (places: readonly Place[], layers: Layers): Place[] => places.filter((p) => p.kind !== 'stop' && !!layers[p.kind]);

export type CandProps = { id: string; kind: Layer; sel: boolean };
export const candidatesData = (cands: readonly Place[], sel: string | null): Collection<PointFeature<CandProps>> =>
  fc(cands.map((p) => pt<CandProps>(p.lon, p.lat, { id: p.id, kind: p.kind as Layer, sel: p.id === sel })));
