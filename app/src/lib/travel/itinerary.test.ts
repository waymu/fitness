// The itinerary 日程's map reads (itinerary.ts): a day's stops in order with their places, its legs' lines; dayOnMap.
import { describe, expect, it } from 'vitest';
import { dayOnMap, itinerary, namePart } from './itinerary.ts';
import { nz } from './trips/nz.ts';
import { okinawa } from './trips/okinawa.ts';
import { seattle } from './trips/seattle.ts';
import { zao } from './trips/zao.ts';

describe('itinerary', () => {
  it('a day each, its colour; its stops: where it sets off, the stops, the stay; places with their positions, the rest without', () => {
    const it = itinerary(nz, 'ja');
    expect(it.days.map((d) => d.i)).toEqual([1, 2, 3, 4, 5, 6]);
    const d3 = it.days[2];
    expect(d3.colour).toBe(nz.dayColors[2]);
    expect(d3.stops.map((s) => s.id)).toEqual(['s3-0', 's3-1', 's3-2', 's3-3']);
    const p = nz.places.find((x) => x.id === 's3-2')!;
    expect(d3.stops[2]).toEqual({ id: 's3-2', name: 'ワイトモ鍾乳洞', lat: p.lat, lng: p.lon });
    // the start is named for its place, not its row ('ニューリンを出発')
    expect(d3.stops[0].name).toBe('ニューリン');
    // a flight: a stop with no position
    expect(it.days[0].stops[0]).toEqual({ id: 'r1-0', name: '成田 → オークランド' });
  });

  it('the legs as routed: the way and the line', () => {
    const d3 = itinerary(nz, 'ja').days[2];
    expect(d3.legs.map((l) => l.mode)).toEqual(['drive', 'drive', 'drive']);
    expect(d3.legs[1].line?.length).toBeGreaterThan(2);
  });

  it('a trip without a map: stops with ids of their rows, no positions, no legs; English only reads in Japanese too', () => {
    const d5 = itinerary(seattle, 'ja').days[4];
    expect(d5.stops.map((s) => s.id)).toEqual(['r5-1', 'r5-2']);
    expect(d5.stops.every((s) => s.lat === undefined)).toBe(true);
    expect(d5.legs).toEqual([]);
    expect(d5.stops[1].name).toBe('Reach Snow Lake');
  });

  it('every trip: a colour a day, stop ids unique; a map but for Seattle', () => {
    for (const t of [nz, okinawa, seattle, zao]) {
      const it = itinerary(t, 'ja');
      expect(new Set(it.days.map((d) => d.colour)).size).toBeGreaterThan(1);
      const ids = it.days.flatMap((d) => d.stops.map((s) => s.id));
      expect(new Set(ids).size, t.id).toBe(ids.length);
      expect(it.days.some(dayOnMap), t.id).toBe(t.id !== 'seattle');
    }
  });

  it('dayOnMap: a stop with a position, or a leg line of 2 points or more', () => {
    expect(dayOnMap({ stops: [{ lat: 1, lng: 2 }] })).toBe(true);
    expect(dayOnMap({ stops: [{}], legs: [{ line: [[1, 2], [3, 4]] }] })).toBe(true);
    expect(dayOnMap({ stops: [{}, { lat: 1 }], legs: [{ line: [[1, 2]] }, {}] })).toBe(false);
    expect(dayOnMap({ stops: [] })).toBe(false);
  });

  it('a name is the text before its 「 — 」', () => {
    expect(namePart('キングタコス金武町 — タコライス')).toBe('キングタコス金武町');
    expect(namePart('Harvold Berry Farm — raspberry U-pick')).toBe('Harvold Berry Farm');
    expect(namePart('タウンプラザかねひで大宮市場（名護市）— 食料の買い出し')).toBe('タウンプラザかねひで大宮市場（名護市）');
    expect(namePart('Farrel-McWhirter Park')).toBe('Farrel-McWhirter Park');
  });
});
