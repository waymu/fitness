// 日程's lines (ledger.ts): a day's rows folded by their kind, each fact once; the one line lit during the trip.
import { describe, expect, it } from 'vitest';
import { instantIn } from '#lib/time/zone.ts';
import { ledger, lineOf, lines, nowMark, plans, splitText, type Line } from './ledger.ts';
import { nz } from '#lib/travel/trips/nz.ts';
import { okinawa } from '#lib/travel/trips/okinawa.ts';
import { seattle } from '#lib/travel/trips/seattle.ts';
import { zao } from '#lib/travel/trips/zao.ts';
import type { Trip } from '#lib/travel/types.ts';

const day = (t: Trip, n: number) => lines(t, t.days[n - 1]);
const ja = (l: Line) => l.name.ja ?? l.name.en;
const at = (t: Trip, date: string, hhmm: string) => instantIn(t.tz, date, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));

describe('lines', () => {
  it('NZ day 3: a line a stop; each leg’s time and words in the details of the stop it arrives at; the event under its stop; the stay', () => {
    const ls = day(nz, 3);
    expect(ls.map((l) => [l.id, l.kind, l.t, ja(l)])).toEqual([
      ['s3-1', 'stop', '08:00', 'パーネル・ファーマーズマーケット'],
      ['s3-2', 'stop', '11:55', 'ワイトモ鍾乳洞'],
      ['s3-3', 'stay', '16:10', 'ニュープリマス']
    ]);
    expect(ls[1].subs.map((s) => [s.t, s.name.ja])).toEqual([['12:15', '洞窟ツアー']]);
    expect(ls[2].booked).toBe(false);
    // the day's first leg too (no 「発」 line of its own any more), then the stop's note; the sunset under the night's stop
    expect(ls[0].more[0]).toEqual({ t: '07:35', text: { ja: 'ニューリンを出発', en: 'Leave New Lynn' } });
    expect(ls[1].more).toEqual([{ t: '09:15', text: { ja: 'パーネルを出発', en: 'Leave Parnell' } }, { note: { ja: 'ツアーは事前予約', en: 'Book the tour ahead' } }]);
    expect(ls[2].more.at(-1)).toMatchObject({ t: '20:28', text: { ja: '日没' } });
  });

  it('every row of every trip is in one line, once', () => {
    for (const t of [nz, okinawa, seattle, zao])
      for (const d of t.days) expect(lines(t, d).flatMap((l) => l.rows).sort((a, b) => a - b), `${t.id} day ${d.n}`).toEqual(d.rows.map((_, i) => i));
  });

  it('a flight a line of its own, 前日 kept, the airline in its details; a walk’s start in the next stop’s', () => {
    const ls = day(nz, 1);
    expect(ls[0]).toMatchObject({ id: 'r1-0', kind: 'flight', dd: -1, name: { ja: '成田 → オークランド' }, gloss: { ja: 'NZ 98' } });
    expect(ls[0].more[0].note?.ja).toMatch(/^ニュージーランド航空/);
    const d4 = day(nz, 4);
    expect(d4.map((l) => l.id)).toEqual(['s4-1', 's4-2', 's4-3', 's4-4', 's4-5']);
    expect(d4[1].more[0]).toMatchObject({ t: '03:45', text: { ja: '登山開始' } });
  });

  it('the place a day sets off from (a leg’s or a sunrise’s: the map’s start pin) names the line that row folds into', () => {
    const all = ledger(nz);
    expect(day(nz, 3)[0].from).toEqual(['s3-0']);
    // Okinawa's camp mornings: the start pin on the sunrise row, not a leg
    expect(lineOf(ledger(okinawa), 's2-0')).toEqual({ day: 2, id: 's2-1' });
    expect(lineOf(all, 's3-0')).toEqual({ day: 3, id: 's3-1' });
    expect(lineOf(all, 's3-2')).toEqual({ day: 3, id: 's3-2' });
    expect(lineOf(all, 'r1-0')).toEqual({ day: 1, id: 'r1-0' });
    expect(lineOf(all, 'nowhere')).toBeUndefined();
  });

  it('the morning’s sunrise before any line is the first stop’s detail; a bus’s words with its time', () => {
    expect(day(okinawa, 1).find((l) => l.id === 's1-1')?.more[0]).toEqual({ t: '09:40', text: { ja: '空港から路線バス111番／117番', en: 'Airport bus 111 or 117' } });
    expect(day(okinawa, 1).find((l) => l.id === 's1-7')).toMatchObject({ kind: 'stay', booked: true });
    expect(day(okinawa, 2)[0].more[0]).toMatchObject({ t: '06:25' });
  });

  it('an event before any stop is a line of its own; an event under a stop has its gloss split off; a gloss only in its own language', () => {
    const d3 = day(okinawa, 3);
    expect(d3[0]).toMatchObject({ kind: 'event', t: '07:45', name: { ja: 'テント撤収' } });
    expect(day(zao, 3).map((l) => l.kind)).toEqual(['event', 'event', 'event', 'stop']);
    expect(day(zao, 1)[2].subs[0]).toMatchObject({ t: '17:00', name: { ja: '夕食' }, gloss: { ja: 'ホテルの近く' }, note: { ja: 'お店は未定' } });
    expect(splitText({ ja: '瀬底島のDIVENUTSに集合', en: 'Dive Nuts, Sesoko — meet' })).toEqual({ name: { ja: '瀬底島のDIVENUTSに集合', en: 'Dive Nuts, Sesoko' }, gloss: { ja: '', en: 'meet' } });
    expect(splitText({ en: 'Lunch' })).toEqual({ name: { en: 'Lunch' } });
  });

  it('Seattle: a leg’s hour and words in the details, its place the line’s start pin; an event’s place its line’s too; a free day has no lines', () => {
    expect(day(seattle, 7)[0]).toMatchObject({ id: 's7-1', more: [{ t: '6:00', text: { en: 'Depart' } }], from: ['s7-0'] });
    expect(day(seattle, 7)[0].place?.id).toBe('s7-1');
    // day 1: picked up at Sea-Tac (an event under the flight's line)
    expect(day(seattle, 1)[0]).toMatchObject({ id: 'r1-0', kind: 'flight', from: ['s1-0'] });
    expect(day(seattle, 1)[0].place).toBeUndefined();
    expect(day(seattle, 3)).toEqual([]);
  });
});

describe('plans', () => {
  // (a free day's plan with its stops on the map, as Seattle's bullet-only days)
  const trip = {
    places: [{ id: 's8-0', kind: 'stop' as const, name: { en: 'Snoqualmie Falls' }, lat: 47.54, lon: -121.84, day: 8, i: 0 }],
    days: [{ n: 8, date: '2026-07-09', title: { en: 'Snoqualmie Falls' }, rows: [], sections: [{ kind: 'bul' as const, head: { en: 'Day' }, rows: [{ text: { en: 'Snoqualmie Falls — with Mom & Dad' }, place: 's8-0' }, { text: { en: 'Souvenir shopping' }, note: { en: 'afternoon' } }] }] }]
  };
  it('a plan row: its name and gloss split; on the map by its place (its id the place’s), the others not', () => {
    expect(plans(trip, trip.days[0])).toEqual([
      { head: { en: 'Day' }, rows: [{ id: 's8-0', place: trip.places[0], name: { en: 'Snoqualmie Falls' }, gloss: { en: 'with Mom & Dad' } }, { name: { en: 'Souvenir shopping' }, note: { en: 'afternoon' } }] }
    ]);
  });
  it('a plan row’s place names that row (its pin selects it); a day of plan rows has no lines', () => {
    const all = ledger(trip);
    expect(all.get(8)?.lines).toEqual([]);
    expect(lineOf(all, 's8-0')).toEqual({ day: 8, id: 's8-0' });
  });
});

describe('nowMark', () => {
  const all = ledger(nz);
  it('on the road: the stop we are heading to; the lines before it gone by', () => {
    const m = nowMark(nz, all, at(nz, '2027-02-13', '14:30'))!;
    expect(m).toMatchObject({ day: 3, id: 's3-3', state: 'moving' });
    expect([m.past(3, 's3-2'), m.past(2, 's2-6'), m.past(3, 's3-3'), m.past(4, 's4-1')]).toEqual([true, true, false, false]);
  });
  it('at a stop (its event now): the stop', () => {
    expect(nowMark(nz, all, at(nz, '2027-02-13', '12:40'))).toMatchObject({ id: 's3-2', state: 'here' });
  });
  it('before the day’s first row: next, the first stop', () => {
    expect(nowMark(nz, all, at(nz, '2027-02-14', '00:30'))).toMatchObject({ day: 4, id: 's4-1', state: 'next' });
  });
  it('the eve’s flight out (Tokyo’s clock): lit on day 1; nothing outside the trip', () => {
    expect(nowMark(nz, all, instantIn('Asia/Tokyo', '2027-02-10', 19 * 60))).toMatchObject({ day: 1, id: 'r1-0', state: 'here' });
    expect(nowMark(nz, all, at(nz, '2026-11-04', '12:00'))).toBeNull();
  });
});
