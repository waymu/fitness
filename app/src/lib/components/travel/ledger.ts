// 日程's lines (docs/design.md §Trips, docs/travel.md "Itinerary"): a day's rows folded by their kind (types.ts
// RowKind) into the lines the list shows, each fact once. A stop is a line (time, place); a leg has no line of its own
// (its time and words, and its note, go into the tap-open details of the stop it arrives at); a row a line stands for
// with a place of its own (a leg's or a sunrise's: where the day sets off, a map pin with no line) is that line's
// `from`; an event is a timed line under its stop (a line of its own before any stop, or after another such); sunrise
// and sunset only in the details; the night's stop says 「泊」. A day's plan (`sections`) is its rows as written, one
// with a place on the map (a free day's stops: Seattle's) selectable as a line is. The line we are heading to during
// the trip (nowMark) is the one row lit. Pure: the words are the component's.
import type { Day, DayRow, L, Place, Trip } from '#lib/travel/types.ts';
import { DASH, stopId } from '#lib/travel/itinerary.ts';
import { rowNow } from './when.ts';

/** A detail line (tap-open): a leg's time and words, a note, a sunrise. */
interface More { t?: string; text?: L; note?: L }

interface Sub { t: string; name: L; gloss?: L; note?: L; row: number }

export interface Line {
  /** ItinStop.id: the place's id, else r<day>-<row>. */
  id: string;
  kind: 'stop' | 'stay' | 'flight' | 'event';
  t: string;
  dd?: -1 | 1;
  name: L;
  gloss?: L;
  /** A stay's bed booked (false: 未予約). */
  booked?: boolean;
  /** On the map (its pin the same id). */
  place?: Place;
  /** The map ids of the places of the other rows it stands for (a leg's or a sun row's: the map's start pin, no line
   *  of its own). */
  from: string[];
  subs: Sub[];
  more: More[];
  /** The line's own row, and every row it stands for (folded legs, its subs, its sun rows). */
  row: number;
  rows: number[];
}

/** A text's name and its gloss (after 「 — 」), side by side. */
export function splitText(l: L): { name: L; gloss?: L } {
  const name: L = {}, gloss: L = {};
  for (const k of ['ja', 'en'] as const) {
    const s = l[k];
    if (s === undefined) continue;
    const [a, ...b] = s.split(DASH);
    name[k] = a.trim();
    // a side without one says so (''), so the reader's never shows the other's
    gloss[k] = b.join(' — ').trim();
  }
  return gloss.ja || gloss.en ? { name, gloss } : { name };
}

/** A day's lines. */
export function lines(trip: Pick<Trip, 'places'>, day: Day): Line[] {
  const places = new Map(trip.places.map((p) => [p.id, p]));
  const out: Line[] = [];
  /** Legs set off since the last stop, waiting for the stop they arrive at. */
  let fold: { row: DayRow; i: number }[] = [];
  /** Sun rows before any line: the next line's. */
  let sunQ: { row: DayRow; i: number }[] = [];
  const sunMore = (r: DayRow): More => ({ t: r.t, text: r.text, ...(r.note ? { note: r.note } : {}) });

  day.rows.forEach((r, i) => {
    if (r.kind === 'leg') return void fold.push({ row: r, i });
    const last = out.at(-1);
    if (r.kind === 'sun') {
      if (last) (last.more.push(sunMore(r)), last.rows.push(i));
      else sunQ.push({ row: r, i });
      return;
    }
    if (r.kind === 'event' && last && last.kind !== 'event') {
      last.subs.push({ t: r.t, ...splitText(r.text), ...(r.note ? { note: r.note } : {}), row: i });
      last.rows.push(i);
      return;
    }
    const place = r.place ? places.get(r.place) : undefined;
    const line: Line = { id: stopId(day.n, r, i), kind: r.kind as Line['kind'], t: r.t, ...(r.dd ? { dd: r.dd } : {}), ...splitText(r.text), place, from: [], subs: [], more: [], row: i, rows: [] };
    for (const s of sunQ) (line.more.push(sunMore(s.row)), line.rows.push(s.i));
    sunQ = [];
    if (r.kind === 'stop' || r.kind === 'stay') {
      if (r.kind === 'stay') line.booked = r.booked !== false;
      for (const f of fold) {
        line.more.push({ ...(f.row.t ? { t: f.row.t } : {}), text: f.row.text });
        if (f.row.note) line.more.push({ note: f.row.note });
        line.rows.push(f.i);
      }
      fold = [];
    }
    if (r.note) line.more.push({ note: r.note });
    line.rows.push(i);
    out.push(line);
  });
  for (const l of out) l.from = l.rows.filter((i) => i !== l.row && day.rows[i].place).map((i) => day.rows[i].place!);
  return out;
}

/** A plan row (a day's `sections`: a bullet, or a timed row): its name and gloss split, and on the map where it has a
 *  place (`id` the place's: its pin's, and the row's on the list). */
interface PlanItem { id?: string; place?: Place; t?: string; name: L; gloss?: L; note?: L }
export interface Plan { head?: L; rows: PlanItem[] }

/** A day's plan rows, by section. */
export function plans(trip: Pick<Trip, 'places'>, day: Day): Plan[] {
  const places = new Map(trip.places.map((p) => [p.id, p]));
  return (day.sections ?? []).map((s) => ({
    ...(s.head ? { head: s.head } : {}),
    rows: s.rows.map((r) => {
      const place = r.place ? places.get(r.place) : undefined;
      return { ...(place ? { id: place.id, place } : {}), ...(r.t ? { t: r.t } : {}), ...splitText(r.text), ...(r.note ? { note: r.note } : {}) };
    })
  }));
}

/** A day on the list: its lines, its plan. */
export interface DayView { lines: Line[]; plans: Plan[] }

/** Every day of the trip (n → its lines and plan). */
export const ledger = (trip: Pick<Trip, 'places' | 'days'>): Map<number, DayView> => new Map(trip.days.map((d) => [d.n, { lines: lines(trip, d), plans: plans(trip, d) }]));

/** The row a map id names (`id`: its data-line), and its day: a line's own, the line standing for that place's row (a
 *  start pin), or a plan row's place. */
export function lineOf(all: Map<number, DayView>, id: string): { day: number; id: string } | undefined {
  for (const [day, v] of all) {
    for (const l of v.lines) if (l.id === id || l.from.includes(id)) return { day, id: l.id };
    for (const p of v.plans) for (const r of p.rows) if (r.id === id) return { day, id };
  }
  return undefined;
}

export interface Mark {
  day: number;
  /** The line lit. */
  id: string;
  /** On the way to it (a leg folded into it is now); `next`: before the day's first row. */
  state: 'moving' | 'next' | 'here';
  /** Whether a line comes before the lit one (the rows gone by: quiet). */
  past: (day: number, id: string) => boolean;
}

/** The one line to light during the trip (the trip's clock: when.ts rowNow), or null outside it. */
export function nowMark(trip: Trip, all: Map<number, DayView>, now: number): Mark | null {
  const m = rowNow(trip, now);
  if (!m) return null;
  const ls = all.get(m.day)?.lines ?? [];
  const k = Math.max(0, ls.findIndex((l) => l.rows.includes(m.i)));
  const l = ls[k];
  if (!l) return null;
  const day = trip.days.find((d) => d.n === m.day)!;
  const state = m.next ? 'next' : m.i !== l.row && day.rows[m.i]?.kind === 'leg' && m.i < l.row ? 'moving' : 'here';
  return { day: m.day, id: l.id, state, past: (d, id) => d < m.day || (d === m.day && ls.findIndex((x) => x.id === id) < k) };
}
