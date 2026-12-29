// The trip map's MapLibre side (the pane over 日程): the lazy chunk AllDaysMap.svelte imports the first time 日程 shows
// (never on first load, never under mapStub()). map/gl.ts makes the map (the shared options, the CSP-safe worker, the
// tiles through the page: the service worker keeps them). A focus (a day, or the whole trip) fits its box, eased; the
// focus follows the list as it scrolls, so a run of them costs one fit a frame at most (fitBox's ease interrupts the one
// before: never stacked) and none for the box already fitted with the camera still there. A stop selected is ringed
// with its name over it, the zoom kept, the map only panned if the stop sits off its visible part. Over the trip: the
// candidate dots (Okinawa's layers), the saved places near the shown days (map/places/layer.ts: the app's, never the
// friends' viewer's) and the location dot. Hidden (another tab), it does no work: a focus waits for 日程 to show again.
// destroy() lets go of it all (its WebGL context, its font faces: map/gl.ts removeMap).
import { relabel as relabelBase } from '../../map/basemap.ts';
import { FONT, fontFaces } from '../../map/fonts.ts';
import { fitBox, fromUser, locDot, makeMap, removeMap, revealAbove, setData, settledOf, styleLife, tapRouter, watchMode, type EngineMode } from '../../map/gl.ts';
import { placesLayer, tagOf, type MapPlace, type SavedState } from '../../map/places/layer.ts';
import type { Fix } from '../../map/types.ts';
import { boundsOf, candidatesData, findStop, inView, legsData, nameOf, stopsData, tagAnchor, type TagAnchor } from './logic.ts';
import { CAND_LAYER, OVER_LABELS, STOP_LAYER, TAG_LAYER, WSRC, wholeStyle } from './style.ts';
import type { Locale } from '#lib/i18n/index.ts';
import type { Place } from '#lib/travel/types.ts';
import type { MapDay } from './types.ts';

export interface WholeInput {
  days: readonly MapDay[];
  focus: number | null;
  selected: string | null;
  locale: Locale;
  /** The candidates shown (their layers on), the chosen one. */
  cands: readonly Place[];
  cand: string | null;
  /** The saved places near the shown days (none on the friends' viewer), shown or hidden, the one chosen. */
  saved?: { pts: readonly MapPlace[]; shown: boolean; sel: MapPlace | null };
}

/** A fit's edges kept clear (px) in the short pane over 日程 (~393 × 200–360): the 全体 pill top left and the locate
 *  and layers discs top right (their 44 px hits from 4 px in: the top's 48, the right's 48 for the discs' column), the
 *  attribution line along the bottom (a ringed stop never on it). */
export const PAD = { top: 48, bottom: 40, left: 20, right: 48 };
/** The visible part a ringed stop is panned into when outside it: PAD less a margin, so a fitted day's stops never
 *  move when ringed. */
const SEEN = { top: PAD.top - 8, bottom: PAD.bottom - 8, left: PAD.left - 8, right: PAD.right - 8 };
/** Zoomed in no further for a day (or one stop): a town's few km across the pane. */
const MAX_ZOOM = 13;
/** The saved places' squares from this zoom (map/places/layer.ts: z10 elsewhere): NZ's day 1 fits at z9.97 here. */
const SQUARES_Z = 9;
/** A focus's ease, a ring's pan (ms). */
const FIT_MS = 500;
const PAN_MS = 400;

export interface WholeEngine {
  update(i: WholeInput): void;
  /** 日程 shown (true: its size taken again, a waiting fit done) or hidden (any camera move stopped). */
  activate(on: boolean): void;
  /** The location dot (null: none; `stale`: grey); `fly` brings the map to it. Kept till the style is in. */
  setFix(fix: Fix | null, fly: boolean, stale?: boolean): void;
  /** The chosen square kept clear of its card over the map's bottom `cover` px. */
  reveal(p: MapPlace, cover: number): void;
  /** Back to the focus's box (even if already there). */
  fit(): void;
  zoom(): number;
  center(): [number, number];
  /** A stop's or a candidate's point in the map (px from its top left; the specs' taps), or null. */
  px(id: string): [number, number] | null;
  drawn(): { stops: number; legs: number };
  places(): SavedState;
  settled(): boolean;
  destroy(): void;
}

type On = { stop(id: string): void; cand(id: string): void; place(id: string): void; miss(): void; mode(m: EngineMode): void; tile(): void };

export function createWholeEngine(el: HTMLElement, input: WholeInput, on: On): WholeEngine {
  let cur = input;
  let active = true;
  let loaded = false;
  /** A fit asked for while hidden or before the style was in: done once both hold. */
  let pendingFit = false;
  /** The box last fitted ('w,s,e,n'), while the camera is still where that fit put it (null once a finger, a pan or a
   *  flight moved it): the same box again is no fit. */
  let fitted: string | null = null;
  /** A fit waiting for the next frame (the focus's changes in one frame: one fit), and when an eased fit ends (0: none
   *  on its way, or a finger or a flight took the camera). */
  let frame = 0, fitEnds = 0;
  let labelled = input.locale;
  let fix: Fix | null = null, stale = false, flyOnLoad = false;
  const box = boundsOf(input.days, input.focus);
  const map = makeMap(el, {
    style: wholeStyle(input.locale, fontFaces()), via: true,
    view: box ? { bounds: box, padding: PAD, maxZoom: MAX_ZOOM } : { center: [0, 0], zoom: 4 }
  });
  const loadedNow = watchMode(map, WSRC.base, 'trip', on.mode, on.tile);
  const drawLoc = locDot(map, WSRC.loc);
  let counts = { stops: 0, legs: 0 };

  /** What changed since `was` set again (null: everything, as the style comes in). */
  function data(i: WholeInput, was: WholeInput | null): void {
    const day = !was || i.days !== was.days || i.focus !== was.focus;
    if (day) {
      const legs = legsData(i.days, i.focus);
      setData(map, WSRC.legs, legs);
      counts = { ...counts, legs: legs.features.length };
    }
    if (day || i.selected !== was.selected || i.locale !== was.locale) {
      const stops = stopsData(i.days, i.focus, i.selected, (s) => tagOf(nameOf(s.name, i.locale)));
      setData(map, WSRC.stops, stops);
      counts = { ...counts, stops: stops.features.length };
      placeTag();
    }
    if (!was || i.cands !== was.cands || i.cand !== was.cand) setData(map, WSRC.cands, candidatesData(i.cands, i.cand));
  }
  function fit(animate: boolean): void {
    if (!loaded || !active) return void (pendingFit = true);
    pendingFit = false;
    const b = boundsOf(cur.days, cur.focus), key = b?.join() ?? null;
    if (!b || key === fitted) return;
    fitted = key;
    fitEnds = animate ? performance.now() + FIT_MS : 0;
    fitBox(map, b, { pad: PAD, maxZoom: MAX_ZOOM, duration: animate ? FIT_MS : 0 });
  }
  const fitSoon = () => void (frame ||= requestAnimationFrame(() => ((frame = 0), fit(true))));
  /** The selected stop brought into the visible part, its zoom kept (left alone if it is in view, or a fit is on its
   *  way: it lands on the stop's day, the stop inside it). */
  function reveal(id: string): void {
    const s = findStop(cur.days, id);
    if (!s || !loaded || !active || frame || performance.now() < fitEnds) return;
    const c = map.getContainer(), ll: [number, number] = [s.stop.lng, s.stop.lat];
    if (inView(map.project(ll), c.clientWidth, c.clientHeight, SEEN)) return;
    fitted = null;
    map.panTo(ll, { duration: PAN_MS, offset: [(PAD.left - PAD.right) / 2, (PAD.top - PAD.bottom) / 2] });
  }
  function relabel(i: WholeInput): void {
    if (i.locale === labelled || !loaded) return;
    labelled = i.locale;
    relabelBase(map, WSRC.base, i.locale);
  }
  function showFix(fly: boolean): void {
    drawLoc(fix, stale);
    if (fix && fly) ((fitted = null), (fitEnds = 0), map.easeTo({ center: [fix.lon, fix.lat], zoom: Math.max(map.getZoom(), 14), duration: 600 }));
  }

  /** The ringed stop's tag kept inside the map's width (logic.ts tagAnchor): set as the ring changes and after each move. */
  let anchored: TagAnchor | null = null;
  function placeTag(): void {
    const s = loaded && cur.selected ? findStop(cur.days, cur.selected) : null;
    if (!s) return;
    const a = tagAnchor(map.project([s.stop.lng, s.stop.lat]).x, map.getContainer().clientWidth, tagOf(nameOf(s.stop.name, cur.locale)));
    if (a !== anchored) ((anchored = a), map.setLayoutProperty(TAG_LAYER, 'text-anchor', a));
  }

  // drawn as the style comes in (and again after iOS takes the WebGL context back and restores it: the view kept)
  styleLife(map, (first) => {
    loaded = true;
    anchored = null;
    relabel(cur);
    data(cur, null);
    if (first || pendingFit) fit(false);
    if (fix) showFix(first && flyOnLoad);
    loadedNow();
  }, () => (loaded = false));
  const router = tapRouter(map);
  router.add([STOP_LAYER], (f) => typeof f.properties?.id === 'string' && on.stop(f.properties.id));
  router.add([CAND_LAYER], (f) => typeof f.properties?.id === 'string' && on.cand(f.properties.id));
  router.miss(on.miss);
  // (a finger moved the camera: the next focus fits even if its box is the one last fitted; a new size while still at a
  // fit (the pane laid out again): fitted again to it)
  map.on('movestart', (e) => void (fromUser(e) && ((fitted = null), (fitEnds = 0))));
  map.on('resize', () => {
    if (fitted && loaded && active) ((fitted = null), fit(false));
  });
  map.on('moveend', placeTag);
  // (the chosen one's name in the basemap's font; the squares from z9: the short pane fits a day's ~13 km just under z10)
  const saved = placesLayer(map, { before: OVER_LABELS, font: [FONT], minzoom: SQUARES_Z, onplace: on.place });
  let savedAt: WholeInput['saved'] | null = null;
  function places(i: WholeInput): void {
    if (i.saved === savedAt) return;
    const was = savedAt;
    savedAt = i.saved;
    const p = i.saved ?? { pts: [], shown: false, sel: null };
    if (!was || p.pts !== was.pts || p.shown !== was.shown) saved.set(p.pts, p.shown, false);
    if (!was || p.sel !== was.sel) saved.select(p.sel);
  }
  places(input);

  return {
    update(i) {
      const prev = cur;
      cur = i;
      places(i);
      if (!loaded) return void (i.focus !== prev.focus && (pendingFit = true));
      relabel(i);
      data(i, prev);
      // (new days, the same trip: redrawn where the camera is; a focus fits)
      if (i.focus !== prev.focus) fitSoon();
      else if (i.selected && i.selected !== prev.selected) reveal(i.selected);
    },
    activate(v) {
      if (v === active) return;
      active = v;
      if (!v) return void map.stop();
      map.resize();
      if (pendingFit) fit(false);
    },
    setFix(f, fly, old = false) {
      ((fix = f), (stale = old));
      if (loaded) showFix(fly);
      else flyOnLoad ||= fly;
    },
    reveal: (p, cover) => ((fitted = null), revealAbove(map, [p.lng, p.lat], cover)),
    fit: () => ((fitted = null), fit(true)),
    zoom: () => map.getZoom(),
    center() {
      const c = map.getCenter();
      return [c.lng, c.lat];
    },
    px(id) {
      const s = findStop(cur.days, id)?.stop, c = cur.cands.find((p) => p.id === id);
      const ll: [number, number] | null = s ? [s.lng, s.lat] : c ? [c.lon, c.lat] : null;
      if (!ll) return null;
      const p = map.project(ll);
      return [p.x, p.y];
    },
    drawn: () => counts,
    places: () => saved.state(),
    settled: () => settledOf(map, loaded),
    destroy() {
      cancelAnimationFrame(frame);
      saved.destroy();
      removeMap(map);
    }
  };
}
