// The itinerary 日程's map reads (itinerary.ts): a day's stops in order with their places, its legs' lines; dayOnMap.
import { describe, expect, it } from 'vitest';
import { dayOnMap, itinerary, namePart } from './itinerary.ts';
import type { Day, Place, Trip } from './types.ts';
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

  it('a stop without a place: its row’s id, no position; a bullet’s place: a dot after the row stops, named for its place, no leg; English only reads in Japanese too', () => {
    const it = itinerary(seattle, 'ja');
    expect(it.days[5].stops.map((s) => s.id)).toEqual(['s6-0', 's6-1', 's6-2', 'r6-3']);
    expect(it.days[5].stops[3]).toEqual({ id: 'r6-3', name: 'Cascade Rose Alpacas' });
    const kerry = seattle.places.find((p) => p.id === 's4-3')!;
    expect(it.days[3].stops.map((s) => s.id)).toEqual(['s4-0', 's4-1', 's4-2', 's4-3', 's4-4', 's4-5']);
    expect(it.days[3].stops[3]).toEqual({ id: 's4-3', name: 'Kerry Park', lat: kerry.lat, lng: kerry.lon });
    expect(it.days[3].legs.length).toBe(2);
    // a day of bullets alone with no public place (day 3: the brother's work isn't pinned): not on the map
    expect(it.days[2]).toMatchObject({ stops: [], legs: [] });
    expect(dayOnMap(it.days[2])).toBe(false);
    const d5 = it.days[4];
    expect(d5.stops.map((s) => s.id)).toEqual(['s5-0', 's5-1', 's5-2']);
    expect(d5.stops.map((s) => s.name)).toEqual(['Home', 'Snow Lake Trailhead', 'Snow Lake']);
    expect(d5.legs.map((l) => l.mode)).toEqual(['drive', 'walk']);
    // an event's place is where the day sets off too (day 1: picked up at Sea-Tac), named for its place
    expect(it.days[0].stops.map((s) => [s.id, s.name])).toEqual([['r1-0', 'Land'], ['s1-0', 'Seattle-Tacoma Airport'], ['s1-1', 'Home'], ['s1-2', 'Marymoor Park']]);
  });

  it('every trip: a colour a day, stop ids unique; a map', () => {
    for (const t of [nz, okinawa, seattle, zao]) {
      const it = itinerary(t, 'ja');
      expect(new Set(it.days.map((d) => d.colour)).size).toBeGreaterThan(1);
      const ids = it.days.flatMap((d) => d.stops.map((s) => s.id));
      expect(new Set(ids).size, t.id).toBe(ids.length);
      expect(it.days.some(dayOnMap), t.id).toBe(true);
    }
  });

  it('dayOnMap: a stop with a position, or a leg line of 2 points or more', () => {
    expect(dayOnMap({ stops: [{ lat: 1, lng: 2 }] })).toBe(true);
    expect(dayOnMap({ stops: [{}], legs: [{ line: [[1, 2], [3, 4]] }] })).toBe(true);
    expect(dayOnMap({ stops: [{}, { lat: 1 }], legs: [{ line: [[1, 2]] }, {}] })).toBe(false);
    expect(dayOnMap({ stops: [] })).toBe(false);
  });

  it('a plan row’s place: a stop of its day after the row stops, named for its place, no leg; a day of them alone draws', () => {
    const place: Place = { id: 's3-4', kind: 'stop', name: { ja: '朝市 — 買い出し', en: 'Market' }, lat: -38.1, lon: 175.2, day: 3, i: 4 };
    const plan: Day['sections'] = [{ kind: 'bul', rows: [{ text: { ja: '朝市で買い出し' }, place: 's3-4' }, { text: { ja: 'メモ' } }] }];
    const trip: Trip = { ...nz, places: [...nz.places, place], days: nz.days.map((d) => (d.n === 3 ? { ...d, sections: plan } : d)) };
    const d3 = itinerary(trip, 'ja').days[2];
    expect(d3.stops.map((s) => s.id)).toEqual(['s3-0', 's3-1', 's3-2', 's3-3', 's3-4']);
    expect(d3.stops[4]).toEqual({ id: 's3-4', name: '朝市', lat: -38.1, lng: 175.2 });
    expect(d3.legs).toHaveLength(3);
    expect(dayOnMap({ stops: [d3.stops[4]], legs: [] })).toBe(true);
  });

  it('a name is the text before its 「 — 」', () => {
    expect(namePart('キングタコス金武町 — タコライス')).toBe('キングタコス金武町');
    expect(namePart('Harvold Berry Farm — raspberry U-pick')).toBe('Harvold Berry Farm');
    expect(namePart('タウンプラザかねひで大宮市場（名護市）— 食料の買い出し')).toBe('タウンプラザかねひで大宮市場（名護市）');
    expect(namePart('Farrel-McWhirter Park')).toBe('Farrel-McWhirter Park');
  });
});
