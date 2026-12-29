// A trip's days as 日程's map reads them (docs/travel.md "Itinerary"): each day's stops in order (with where they are,
// when the map has them) and its legs' lines. Derived from the trip's rows (types.ts RowKind), never guessed from their
// text. Pure: the map's chunk and the tests import it without the list. The list (Itinerary.svelte) reads the rows
// itself (ledger.ts); the two meet in MapTabProps, by the stop's id. A day of it: `Itinerary['days'][number]`.
import type { DayRow, L, Leg, Trip } from './types.ts';
import { pick } from '#lib/i18n/pair.ts';

/** The reader's language (i18n's Locale: a text pair's sides). */
type Locale = keyof L;

interface ItinStop {
  /** The place's id (Place.id, `s3-2`) when it is on the map, else `r<day>-<row>`: the list's line and the map's pin
   *  by the same id. */
  id: string;
  /** In the guide's language: its place's name (the map's label: 「Lake 22 Trailhead」, not the row's 「Start hike」),
   *  else the part of the row's text before its 「 — 」. */
  name: string;
  /** None: in the list, not on the map (a flight, a stop without a place). */
  lat?: number;
  lng?: number;
}

interface ItinDay {
  /** The day's n (1-based). */
  i: number;
  /** The day's colour (its dots on the list and the map, its route). */
  colour: string;
  stops: ItinStop[];
  /** [lon, lat]: the route drawn (none for a leg without a map). */
  legs: { mode: Leg['mode']; line?: [number, number][] }[];
}

export interface Itinerary {
  days: ItinDay[];
}

/** What TripView hands the whole-trip map (AllDaysMap.svelte, over 日程's list): the map follows the list (the
 *  selected stop's day focused, else `day`; the stop ringed); a pin tapped selects its line, the empty map deselects. */
export interface MapTabProps {
  trip: Trip;
  itinerary: Itinerary;
  /** The day the list is on (ItinDay.i: its heading at the top), or null for the whole trip. */
  day: number | null;
  /** The selected line's stop (ItinStop.id), or null. */
  stop: string | null;
  /** A pin tapped (its id: the list selects its line) or the empty map tapped (null: the list deselects). */
  onstop: (stop: string | null) => void;
}

/** The map draws something of the day: a stop with a position, or a leg's line (2 points or more). The map's days
 *  (whole/logic mapDays); none in the trip: no map (TripView: 日程 the list alone). */
export const dayOnMap = (d: { stops: readonly { lat?: number; lng?: number }[]; legs?: readonly { line?: readonly unknown[] }[] }): boolean =>
  d.stops.some((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng)) || (d.legs ?? []).some((l) => (l.line?.length ?? 0) > 1);

const DAY_FALLBACK = '#2F86BD';
/** Day d's colour (types.ts Trip.dayColors: one per day). */
export const colourOf = (trip: Pick<Trip, 'dayColors'>, d: number): string => trip.dayColors[d - 1] ?? DAY_FALLBACK;

/** The dash between a text's name and its gloss (no space needed after a bracket: 「市場（名護市）— 買い出し」). */
export const DASH = /\s*[—–]\s*/;
/** A text's name part: before 「 — 」 (the gloss after it, 「キングタコス金武町 — タコライス」). Tokens left as written. */
export const namePart = (s: string): string => s.split(DASH)[0].trim();

/** The language a guide reads in: the reader's, unless the guide has none of it (Seattle's is English only). */
export const guideLocale = (trip: Pick<Trip, 'days'>, locale: Locale): Locale => (trip.days.some((d) => d.title[locale]) ? locale : locale === 'ja' ? 'en' : 'ja');

/** A row's map id: its place, else r<day>-<row>. */
export const stopId = (day: number, row: DayRow, i: number): string => row.place ?? `r${day}-${i}`;

/** The trip's itinerary in the guide's language (guideLocale: the reader's, where it has it). A day's stops: its
 *  `stop`, `stay` and `flight` rows, and another row with a place (where the day sets off: a leg's or a sun row's, no
 *  line of its own); then its plan rows' places (types.ts PlanRow: no leg). A stop with a place is named for it. */
export function itinerary(trip: Trip, reader: Locale): Itinerary {
  const locale = guideLocale(trip, reader);
  const places = new Map(trip.places.map((p) => [p.id, p]));
  return {
    days: trip.days.map((d) => {
      const stops: ItinStop[] = [];
      d.rows.forEach((r, i) => {
        const start = r.kind !== 'stop' && r.kind !== 'stay' && r.kind !== 'flight';
        if (start && !r.place) return;
        const p = r.place ? places.get(r.place) : undefined;
        stops.push({ id: stopId(d.n, r, i), name: namePart(pick(p ? p.name : r.text, locale)), ...(p ? { lat: p.lat, lng: p.lon } : {}) });
      });
      for (const r of (d.sections ?? []).flatMap((s) => s.rows)) {
        const p = r.place ? places.get(r.place) : undefined;
        if (p) stops.push({ id: p.id, name: namePart(pick(p.name, locale)), lat: p.lat, lng: p.lon });
      }
      const legs = trip.legs.filter((l) => l.day === d.n).map((l) => ({ mode: l.mode, line: l.line }));
      return { i: d.n, colour: colourOf(trip, d.n), stops, legs };
    })
  };
}
