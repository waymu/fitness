// The trip map's pure side (the pane over 日程): the days it draws, what it focuses (the list's day, the selected line's),
// the box each focus fits, the faded days, the ring and its tag, whether a point is in the visible part; and its style
// is a valid one.
import { describe, expect, it } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { FONT, fontFaces } from '../../map/fonts.ts';
import { labelField } from '../../map/basemap.ts';
import { okinawa } from '#lib/travel/trips/okinawa.ts';
import { nz } from '#lib/travel/trips/nz.ts';
import { seattle } from '#lib/travel/trips/seattle.ts';
import type { Trip } from '#lib/travel/types.ts';
import { boundsOf, candidatesData, candidatesOf, fade, farFrom, findStop, focusOf, inView, legsData, mapDays, nameOf, pathOf, stopsData, tagAnchor } from './logic.ts';
import { NOOK } from '../../map/theme.ts';
import { CAND_LAYER, OVER_LABELS, STOP_LAYER, TAG_LAYER, WSRC, wholeStyle } from './style.ts';
import { itinerary } from '#lib/travel/itinerary.ts';
import type { MapDay } from './types.ts';

/** A trip's days in the itinerary's shape (as the list's model hands them over). */
const daysOf = (t: Trip): MapDay[] =>
  t.days.map((d) => ({
    i: d.n, colour: t.dayColors[d.n - 1] ?? '#2F86BD',
    stops: t.places.filter((p) => p.kind === 'stop' && p.day === d.n).map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lon })),
    legs: t.legs.filter((l) => l.day === d.n).map((l) => ({ line: l.line, mode: l.mode }))
  }));

const days: MapDay[] = [
  { i: 1, colour: '#111111', stops: [{ id: 'a', name: 'A', lat: 0, lng: 0 }, { id: 'b', name: { ja: 'ビー', en: 'B' }, lat: 1, lng: 2 }], legs: [{ line: [[0, 0], [2, 1]], mode: 'drive' }] },
  { i: 2, colour: '#222222', stops: [{ id: 'c', name: 'C', lat: -1, lng: 5 }, { id: 'flight', name: 'Flight' }], legs: [{ line: [[2, 1], [5, -1]], mode: 'walk' }, { line: [[5, -1]] }] },
  { i: 3, colour: '#333333', stops: [{ id: 'free', name: 'Free day' }], legs: [] }
];

describe('the days the map draws', () => {
  it('a stop with a position or a leg with a line; a day of neither (a free day) is left out', () => {
    expect(mapDays(days).map((d) => d.i)).toEqual([1, 2]);
    expect(mapDays(daysOf(nz)).length).toBe(nz.days.filter((d) => nz.places.some((p) => p.day === d.n)).length);
  });
  it('Seattle: every day drawn but day 3 (nothing public to pin), a day of bullets alone too (its places, no legs), and focused as itself', () => {
    const drawn = seattle.days.map((d) => d.n).filter((n) => n !== 3);
    expect(mapDays(daysOf(seattle)).map((d) => d.i)).toEqual(drawn);
    expect(mapDays(itinerary(seattle, 'ja').days).map((d) => d.i)).toEqual(drawn);
    expect(focusOf(itinerary(seattle, 'ja').days, 16, null)).toBe(16);
    expect(focusOf(itinerary(seattle, 'ja').days, 3, null)).toBeNull();
    expect(daysOf(seattle)[15].legs).toEqual([]);
  });
});

describe('what the map focuses: the selected line’s day, else the list’s', () => {
  it('no line selected: the list’s day if drawn, else the whole trip (none, a day with nothing drawn, no such day)', () => {
    expect(focusOf(days, 2, null)).toBe(2);
    expect(focusOf(days, null, null)).toBeNull();
    expect(focusOf(days, 3, null)).toBeNull();
    expect(focusOf(days, 9, null)).toBeNull();
  });
  it('a line selected: its day, whatever day the list is on', () => {
    expect(focusOf(days, 2, 'a')).toBe(1);
    expect(focusOf(days, null, 'c')).toBe(2);
  });
  it('a line off the map: still its day’s (a flight on a drawn day), or the list’s day if no day has it', () => {
    expect(focusOf(days, 1, 'flight')).toBe(2);
    expect(focusOf(days, 1, 'free')).toBeNull();
    expect(focusOf(days, 1, 'r9-9')).toBe(1);
  });
  it("NZ's itinerary as the list hands it over: a place's line focuses its day", () => {
    const d = itinerary(nz, 'ja').days, s = d[3].stops.find((x) => x.lat != null)!;
    expect(focusOf(d, 1, s.id)).toBe(d[3].i);
    expect(findStop(d, s.id)?.day.i).toBe(d[3].i);
  });
});

describe('a focus’s box', () => {
  it('全体: every stop and line', () => expect(boundsOf(days, null)).toEqual([[0, -1], [5, 1]]));
  it('a day: its own stops and lines only', () => {
    expect(boundsOf(days, 1)).toEqual([[0, 0], [2, 1]]);
    expect(boundsOf(days, 2)).toEqual([[2, -1], [5, 1]]);
  });
  it('a day with nothing: null (the camera stays)', () => expect(boundsOf(days, 3)).toBeNull());
  it("NZ: each day's box inside the whole trip's", () => {
    const d = daysOf(nz), all = boundsOf(d, null)!;
    for (const x of mapDays(d)) {
      const b = boundsOf(d, x.i)!;
      expect(b[0][0]).toBeGreaterThanOrEqual(all[0][0]);
      expect(b[0][1]).toBeGreaterThanOrEqual(all[0][1]);
      expect(b[1][0]).toBeLessThanOrEqual(all[1][0]);
      expect(b[1][1]).toBeLessThanOrEqual(all[1][1]);
    }
  });
});

describe('what a focus draws', () => {
  it('every day’s legs in its colour; walks dashed; a one-point line left out', () => {
    const l = legsData(days, null).features;
    expect(l.map((f) => [f.properties.c, f.properties.dash, f.properties.f])).toEqual([['#111111', false, false], ['#222222', true, false]]);
  });
  it('a day focused: the others faded, the focused drawn last (over them)', () => {
    const l = legsData(days, 1).features;
    expect(l.map((f) => [f.properties.c, f.properties.f])).toEqual([[fade('#222222'), true], ['#111111', false]]);
    const s = stopsData(days, 1, null).features;
    expect(s.map((f) => [f.properties.id, f.properties.c, f.properties.f])).toEqual([['c', fade('#222222'), true], ['a', '#111111', false], ['b', '#111111', false]]);
  });
  it('faded: opaque, a quarter of the colour in the land’s (so days sharing a road never stack up into a strong line)', () => {
    expect(fade('#000000', '#ffffff')).toBe('#bfbfbf');
    expect(fade('#1f6fe0')).toBe('#adcfbf');
    expect(fade(NOOK.land)).toBe(NOOK.land.toLowerCase());
    expect(fade('red')).toBe('red');
  });
  it('stops without a position aren’t dots', () => {
    expect(stopsData(days, null, null).features.map((f) => f.properties.id)).toEqual(['a', 'b', 'c']);
  });
  it('the selected stop ringed and drawn last; its day kept faded if another is focused (the focus is the pane’s)', () => {
    const s = stopsData(days, 1, 'c').features;
    expect(s.at(-1)!.properties).toMatchObject({ id: 'c', sel: true, f: true });
    expect(s.filter((f) => f.properties.sel)).toHaveLength(1);
  });
  it('the ringed stop alone carries its tag (the name over the ring), in the namer’s words', () => {
    const s = stopsData(days, 1, 'b', (x) => nameOf(x.name, 'ja')).features;
    expect(s.at(-1)!.properties).toMatchObject({ id: 'b', sel: true, name: 'ビー' });
    expect(s.filter((f) => 'name' in f.properties).map((f) => f.properties.id)).toEqual(['b']);
    expect(stopsData(days, 1, 'b').features.some((f) => 'name' in f.properties)).toBe(false);
  });
  it('[lng, lat] as GeoJSON wants', () => {
    expect(stopsData(days, null, null).features[1].geometry.coordinates).toEqual([2, 1]);
  });
});

describe('the ringed stop', () => {
  it('finds the stop and its day; a stop with no position or an unknown id: none (no ring)', () => {
    expect(findStop(days, 'c')?.day.i).toBe(2);
    expect(findStop(days, 'flight')).toBeNull();
    expect(findStop(days, 'nope')).toBeNull();
    expect(findStop(days, null)).toBeNull();
  });
  it('names in the reader’s language, else the other', () => {
    expect(nameOf({ ja: 'ビー', en: 'B' }, 'en')).toBe('B');
    expect(nameOf({ en: 'B' }, 'ja')).toBe('B');
    expect(nameOf('A', 'en')).toBe('A');
  });
});

describe('the ringed stop’s tag kept inside the map', () => {
  it('centred over a stop clear of the edges', () => expect(tagAnchor(200, 393, 'Kerry Park')).toBe('bottom'));
  it('by an edge: anchored at its inner end (Seattle’s Kerry Park fitted 20 px in)', () => {
    expect(tagAnchor(20, 393, 'Kerry Park')).toBe('bottom-left');
    expect(tagAnchor(380, 393, 'Kerry Park')).toBe('bottom-right');
  });
  it('a short name stays centred nearer the edge; Japanese counts an em a character, wrapped at 12', () => {
    expect(tagAnchor(30, 393, 'AKL')).toBe('bottom');
    expect(tagAnchor(30, 393, 'ニューリン')).toBe('bottom-left');
    expect(tagAnchor(85, 393, 'ワイトモ鍾乳洞とその周辺の散策コースなど')).toBe('bottom');
    expect(tagAnchor(75, 393, 'ワイトモ鍾乳洞とその周辺の散策コースなど')).toBe('bottom-left');
  });
});

describe('in the visible part (a ringed stop panned only if not)', () => {
  // (the pane over 日程 on an iPhone 15: 393 × 300, the pill and the discs over its top, the discs down its right)
  const inset = { top: 40, bottom: 20, left: 12, right: 40 };
  it('inside the inset: in view', () => expect(inView({ x: 100, y: 100 }, 393, 300, inset)).toBe(true));
  it('under the controls, over the attribution, or off an edge: not', () => {
    expect(inView({ x: 100, y: 30 }, 393, 300, inset)).toBe(false);
    expect(inView({ x: 100, y: 290 }, 393, 300, inset)).toBe(false);
    expect(inView({ x: 5, y: 100 }, 393, 300, inset)).toBe(false);
    expect(inView({ x: 360, y: 100 }, 393, 300, inset)).toBe(false);
  });
});

describe('the style', () => {
  const s = wholeStyle('ja', fontFaces('https://example.test/fitness/'));
  it('is valid', () => expect(validateStyleMin(s).map((e) => e.message)).toEqual([]));
  it('the legs under the basemap’s labels, the dots (and the ring) over them', () => {
    const ids = s.layers.map((l) => l.id);
    const firstLabel = s.layers.findIndex((l) => l.type === 'symbol');
    expect(ids.indexOf('w-legs')).toBeLessThan(firstLabel);
    expect(ids.indexOf(STOP_LAYER)).toBeGreaterThan(firstLabel);
    expect(ids.indexOf('w-stops-ring')).toBeLessThan(ids.indexOf(STOP_LAYER));
    // the ringed stop's tag over the dots, in the app's font (no glyphs URL: the style's font faces)
    expect(ids.indexOf(TAG_LAYER)).toBeGreaterThan(ids.indexOf(STOP_LAYER));
    expect((s.layers.find((l) => l.id === TAG_LAYER) as { layout: Record<string, unknown> }).layout['text-font']).toEqual([FONT]);
    expect(s.glyphs).toBeUndefined();
    expect(Object.keys(s.sources).sort()).toEqual(Object.values(WSRC).sort());
    // the saved places' squares go in under the candidates, the candidates under the stops, the location dot on top
    expect(ids.indexOf(OVER_LABELS)).toBeGreaterThan(firstLabel);
    expect(ids.indexOf(CAND_LAYER)).toBeLessThan(ids.indexOf(STOP_LAYER));
    expect(ids.at(-1)).toMatch(/^loc-/);
  });
  it("labels in the reader's locale, in the app's font: Japanese wrapped at 12 ems (エメラルドビーチ whole), Latin at 9", () => {
    for (const locale of ['ja', 'en'] as const) {
      const st = wholeStyle(locale, fontFaces('https://example.test/fitness/'));
      const labels = st.layers.filter((l) => l.type === 'symbol' && 'source' in l && l.source === WSRC.base);
      expect(labels.length).toBeGreaterThan(8);
      for (const l of labels) {
        const layout = (l as { layout: Record<string, unknown> }).layout;
        expect(layout['text-field'], l.id).toEqual(labelField(locale));
        expect(layout['text-max-width'], l.id).toBe(locale === 'ja' ? 12 : 9);
        expect(layout['text-font'], l.id).toEqual([FONT]);
      }
    }
    expect(labelField('en')).toEqual(['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]);
  });
});

describe('the saved places’ path, the far fix, the candidates', () => {
  it('the path: the focused day’s lines and stops, every day’s for the whole trip; none for a day with nothing', () => {
    // (each line and each stop a piece of its own, a break between: TR-L2)
    expect(pathOf(days, 1)).toEqual([[0, 0], [2, 1], [NaN, NaN], [0, 0], [NaN, NaN], [2, 1]]);
    expect(pathOf(days, null)!.length).toBe(pathOf(days, 1)!.length + 1 + pathOf(days, 2)!.length);
    expect(pathOf(days, 3)).toBeNull();
  });
  it('a fix over 50 km from every stop is far (home before the trip); one by a stop is not', () => {
    const d = daysOf(nz);
    expect(farFrom(d, { lat: 35.68, lon: 139.77, acc: 25 })).toBe(true);
    expect(farFrom(d, { lat: -36.9, lon: 174.69, acc: 25 })).toBe(false);
  });
  it('Okinawa’s candidates: only the layers on, the chosen one marked', () => {
    expect(candidatesOf(okinawa.places, {})).toEqual([]);
    const camps = candidatesOf(okinawa.places, { camp: true });
    expect(camps.length).toBeGreaterThan(0);
    expect(camps.every((p) => p.kind === 'camp')).toBe(true);
    const f = candidatesData(camps, camps[0].id).features;
    expect(f.filter((x) => x.properties.sel).map((x) => x.properties.id)).toEqual([camps[0].id]);
  });
});
