<script lang="ts">
  // The trip map (docs/travel.md "Maps"; lib/travel/itinerary.ts MapTabProps): the pane at the top of 日程, over the
  // list, the app's one trip map (the friends' viewer's too). Every day's route in its colour and its stops as small
  // dots (whole/style.ts). It follows the list: it focuses (fits, eased; the other days faded) the selected line's day
  // if a line is selected (`stop`), else the day at the top of the list (`day`); the selected stop is ringed with its
  // name over it and panned into view if outside the visible part, the zoom kept. The 全体 pill top left shows the whole
  // trip till `day` or `stop` next changes (or it is tapped again). A dot tapped: onstop(id) (the list selects its line);
  // an empty map tapped: the map's cards closed and onstop(null). Top right: the locate button (the dot; far from the
  // trip a note, not a flight; none on the viewer's, `readOnly`) and under it the layers button (a trip with candidates:
  // Okinawa's campsites, nature, food, off at first; in the app the saved places near the shown days, `places`, first
  // and on: never the friends' viewer's). A campsite's dot opens its card (CampSheet), another candidate's its name; a
  // saved place's square its floating card (PlaceFloat); neither touches the list's selection. The maps' status
  // (MapStatus): loading, offline (the route alone), 「保存した範囲のみ」 offline with the trip's area saved
  // (lib/offline), the location's notes. A trip with nothing to draw has no pane (TripView mounts it only for a trip
  // with a day on the map: itinerary.ts dayOnMap). A region for VoiceOver (skipped as one).
  // Its life: mount it once per trip page and keep it mounted while another tab shows (`active` false: hidden, idle,
  // the location paused); the map is made the first time 日程 shows (MapLibre a lazy chunk, engine.ts) and let go of
  // (its WebGL context) when this unmounts. Its box is its host's (absolute, inset 0). Under mapStub() (the e2e's logic
  // tier) no map: its dots and squares as buttons. `window.__travelMap` (hooks on) is the specs' view.
  import { onMount, untrack } from 'svelte';
  import type { Locale } from '#lib/i18n/index.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import '#lib/i18n/sheets.ts';
  import type { MapTabProps } from '#lib/travel/itinerary.ts';
  import type { Camp } from '#lib/travel/types.ts';
  import { lazy } from '#lib/ui-state/reload.ts';
  import { online } from '#lib/ui-state/online.svelte.ts';
  import { areas } from '#lib/offline/areas.svelte.ts';
  import { S as PS } from '#lib/places/strings.ts';
  import NavButton from '../../ui/NavButton.svelte';
  import MapStatus from '../../map/MapStatus.svelte';
  import MapLayers from '../../map/MapLayers.svelte';
  import LocateDisc from '../../map/LocateDisc.svelte';
  import PlaceFloat from '../../places/PlaceFloat.svelte';
  import CampSheet from '../CampSheet.svelte';
  import { MapHost } from '../../map/host.svelte.ts';
  import { useLocate } from '../../map/locate.svelte.ts';
  import { MS } from '../../map/strings.ts';
  import type { PlacesLayer } from '../../map/places/layer.svelte.ts';
  import { pick, type Pair } from '#lib/i18n/pair.ts';
  import { candidatesOf, farFrom, findStop, focusOf, mapDays, nameOf, pathOf } from './logic.ts';
  import { KIND_COLOR, LAYERS, type Layer, type Layers, type MapDay, type MapState } from './types.ts';

  type Props = MapTabProps & {
    /** 日程 is showing. False: hidden and idle, the map kept. */
    active?: boolean;
    /** The labels' language (default: the reader's). */
    locale?: Locale;
    /** The trip note's private values (a campsite's card). */
    note?: Record<string, string> | null;
    /** The saved places' layer, made for the shown days' path (TripView's: the app's alone, never the friends' viewer's). */
    places?: (path: () => [number, number][] | null) => PlacesLayer;
    /** The friends' viewer's: the trip for reference, no locate button (as its trail maps). */
    readOnly?: boolean;
  };
  let { trip, itinerary, day, stop, onstop, active = true, locale = i18n.locale, note = null, places, readOnly = false }: Props = $props();

  const S = { all: { ja: '全体', en: 'All' }, region: { ja: '旅の地図', en: 'Trip map' } } as const satisfies Record<string, Pair>;

  const days = $derived<readonly MapDay[]>(itinerary.days);
  const shown = $derived(mapDays(days));
  /** The 全体 pill on: the whole trip, till `day` or `stop` next changes. */
  let all = $state(false);
  const focus = $derived(all ? null : focusOf(days, day, stop));
  /** The ringed stop (the list's selected line, if it is on the map); the chosen candidate (a saved place's square is
   *  the layer's own). */
  const selected = $derived(findStop(days, stop) ? stop : null);
  let cand = $state<string | null>(null);
  const candPlace = $derived(cand ? (trip.places.find((p) => p.id === cand) ?? null) : null);

  // the candidate layers (off at first) and the saved places near the shown days (on by default)
  const kinds = $derived(LAYERS.filter((l) => trip.places.some((p) => p.kind === l)));
  let layers = $state<Layers>({});
  let layersOpen = $state(false);
  const cands = $derived(candidatesOf(trip.places, layers));
  const layer = untrack(() => places?.(() => pathOf(days, focus)) ?? null);
  const rows = $derived([
    ...(layer?.near.length ? [{ id: 'places', label: pick(PS.layer, locale), on: layer.on, swatch: 'square', def: true }] : []),
    ...kinds.map((k) => ({ id: k, label: t(`travel.map.layer.${k}`), on: !!layers[k], swatch: KIND_COLOR[k] }))
  ]);
  const saved = $derived(layer ? { pts: layer.pts, shown: layer.on, sel: layer.selected } : undefined);
  let camp = $state<Camp | null>(null);
  let campOpen = $state(false);

  let host: HTMLDivElement | undefined = $state();
  let gl: HTMLDivElement | undefined = $state();
  let made = 0;
  let mapH = $state(0);
  let floatH = $state(0);
  /** A floating card's foot over the map's bottom (px). */
  const FLOAT_AT = 8;
  const input = () => ({ days, focus, selected, locale, cands, cand, saved });

  // the location (paused while 日程 is hidden or the page is); far from every stop: the dot, a note, no flight
  let flyNext = false;
  const here = useLocate<'far'>({
    el: () => host,
    shown: () => active,
    onchange(w, first) {
      const fly = first || flyNext;
      flyNext = false;
      const far = !!w.fix && farFrom(days, w.fix);
      if (far && fly) here.tell('far');
      map.engine?.setFix(w.fix, fly && !far, w.stale);
    }
  });
  function locate() {
    if (here.state === 'on' && here.fix) {
      if (farFrom(days, here.fix)) return (here.tell('far'), map.engine?.fit());
      return map.engine?.setFix(here.fix, true, here.stale);
    }
    flyNext = true;
    here.start();
  }

  const map = new MapHost(lazy(() => import('./engine.ts')), ({ createWholeEngine }, on) => {
    made++;
    const e = createWholeEngine(gl!, input(), { stop: pickStop, cand: pickCand, place: pickPlace, miss, ...on });
    if (here.fix) e.setFix(here.fix, false, here.stale);
    e.activate(active);
    return e;
  });

  const snapshot = (): MapState => {
    const s = map.engine?.places() ?? { squares: [], tag: '' };
    return {
      mode: map.mode, focus, all, selected, active, zoom: map.engine?.zoom() ?? null, center: map.engine?.center() ?? null, settled: map.engine?.settled() ?? false,
      ...(map.engine?.drawn() ?? { stops: 0, legs: 0 }), made, loc: here.state, layers: LAYERS.filter((l) => !!layers[l]), candidates: cands.map((p) => p.id),
      places: s.squares.length, ...s
    };
  };

  // the list's day or line changed: the 全体 pill off (the map follows the list again)
  $effect(() => {
    void day;
    void stop;
    untrack(() => (all = false));
  });
  // the map gone to another day, or a line ringed: the map's own cards closed (they were about what it showed)
  $effect(() => {
    void focus;
    void selected;
    untrack(close);
  });
  // the map made the first time 日程 shows
  $effect(() => {
    if (active) untrack(() => map.start('__travelMap', { state: snapshot, px: (id: string) => map.engine?.px(id) ?? null }));
  });
  $effect(() => map.engine?.activate(active));
  $effect(() => {
    const i = input();
    map.engine?.update(i);
  });
  // a square chosen: the map eased only if it would sit under its card
  $effect(() => {
    const p = layer?.selected, h = floatH;
    if (p && h) untrack(() => map.engine?.reveal(p, FLOAT_AT + h));
  });

  onMount(() => () => map.destroy());

  /** A stop's dot: the list selects its line (the ring comes back as `stop`). */
  function pickStop(id: string) {
    close();
    onstop(id);
  }
  /** A candidate's dot: a campsite's card, another's name. */
  function pickCand(id: string) {
    ((cand = id), layer?.select(null));
    const c = trip.camps?.find((x) => x.id === id);
    if (c) ((camp = c), (campOpen = true));
  }
  function pickPlace(id: string) {
    ((cand = null), layer?.select(id));
  }
  /** The map's own cards and the layers' panel closed (the list's selection is the list's). */
  function close() {
    ((cand = null), layer?.select(null), (layersOpen = false));
  }
  /** An empty map's tap: the cards closed, the list's line too. */
  function miss() {
    close();
    if (stop != null) onstop(null);
  }
  const toggle = (id: string) => (id === 'places' ? layer?.toggle() : (layers = { ...layers, [id]: !layers[id as Layer] }));
  /** Esc: an open card or the layers panel closes (true); else the sheet's own Esc. */
  export function escape(): boolean {
    if (!cand && !layer?.selected && !layersOpen) return false;
    close();
    return true;
  }

  /** Offline with the trip's area saved (旅行 › 設定: OfflineMaps): 「保存した範囲のみ」 over whatever it drew. */
  const areaSaved = $derived(['saved', 'partial', 'saving'].includes(areas.state(`trip-${trip.id}`).k));
  const status = $derived(map.mode === 'failed' ? null : areaSaved && !online.current ? 'saved' : map.mode === 'offline' ? 'offline' : here.note);
  const noteText = $derived(here.note === 'denied' ? pick(MS.refused, locale) : here.note === 'again' ? pick(MS.again, locale) : here.note === 'far' ? t('travel.map.note.far') : undefined);
  const locatable = $derived(!readOnly && map.mode !== 'failed');
  /** The top controls' column (each disc a 44 hit, 4 apart, from 4 in): the note under it (the pill's row at least). */
  const ctlH = $derived(4 + 48 * ((rows.length ? 1 : 0) + (locatable ? 1 : 0)));
  const squares = $derived(saved?.shown ? saved.pts : []);
</script>

<div class="whole map-attrib" class:off={!active} inert={!active || undefined} aria-hidden={!active || undefined} bind:this={host} bind:clientHeight={mapH}
  role="region" aria-label={pick(S.region, locale)} data-travel-map data-mode={map.mode} data-focus={focus ?? 'all'} data-selected={selected ?? cand ?? ''} data-places={squares.length}>
  {#if map.mode === 'stub'}
    <!-- (a tap on the stub's ground: an empty map's, which makes no sound on the drawn map either) -->
    <div class="stub" data-map-stub role="presentation" data-sfx="none" onclick={(e) => e.target === e.currentTarget && miss()}>
      {#each shown as d (d.i)}
        {#each d.stops as s, k (k)}
          {#if s.lat != null && s.lng != null}
            <button type="button" data-pin={s.id} data-day={d.i} data-faded={focus != null && focus !== d.i ? '' : undefined} aria-pressed={selected === s.id}
              style:--dc={d.colour} data-sfx="tick" onclick={() => pickStop(s.id)}>{nameOf(s.name, locale)}</button>
          {/if}
        {/each}
      {/each}
      {#each cands as p (p.id)}
        <button type="button" class="cand" data-pin={p.id} aria-pressed={cand === p.id} style:--dc={KIND_COLOR[p.kind as Layer]} data-sfx="tick" onclick={() => pickCand(p.id)}>{pick(p.name, locale)}</button>
      {/each}
      {#each squares as p (p.id)}
        <button type="button" class="sq" class:sel={saved?.sel?.id === p.id} data-map-place={p.id} aria-label={p.name} data-sfx="tick" onclick={() => pickPlace(p.id)}></button>
      {/each}
    </div>
  {:else}
    <div class="gl" bind:this={gl}></div>
  {/if}
  <MapStatus failed={map.mode === 'failed'} note={status} text={noteText} top="{Math.max(52, ctlH)}px"
    loading={map.loading} offlineText={t('offline.mapRoute')} onretry={map.draw} />
  <button type="button" class="disc pill all" data-map-all aria-pressed={focus === null} data-sfx="tick" onclick={() => (all = focus !== null)}><span>{pick(S.all, locale)}</span></button>
  <div class="ctl" style:--lyr-max="{Math.max(96, mapH - ctlH - 14)}px">
    {#if locatable}<LocateDisc size="small" loc={here.state} label={t(`travel.map.locate.${here.state}`)} onclick={locate} />{/if}
    {#if rows.length}<MapLayers bind:open={layersOpen} label={pick(MS.layers, locale)} {rows} ontoggle={toggle} />{/if}
  </div>

  {#if layer?.selected && layer.on}<PlaceFloat p={layer.selected} bottom={FLOAT_AT} onclose={() => layer.select(null)} bind:h={floatH} />{/if}
  {#if candPlace && candPlace.kind !== 'camp'}
    <div class="cc map-float" data-map-card={candPlace.id}>
      <i class="kd" style:--dc={KIND_COLOR[candPlace.kind as Layer]}></i><b>{pick(candPlace.name, locale)}</b>
      <NavButton kind="close" sfx="tick" data-map-close onclick={() => (cand = null)} />
    </div>
  {/if}
</div>

{#if trip.camps?.length}<CampSheet bind:open={campOpen} {camp} {note} />{/if}

<style>
  /* the pane's box (its host gives the size); hidden while another tab shows, the map kept laid out */
  .whole { position: absolute; inset: 0; isolation: isolate; overflow: hidden; background: color-mix(in srgb, var(--c-sky) 30%, var(--card)); touch-action: none; -webkit-user-select: none; user-select: none; }
  .whole.off { visibility: hidden; pointer-events: none; }
  .gl { position: absolute; inset: 0; touch-action: none; }
  /* (clear of the 全体 pill over its top left and the discs down its right) */
  .stub { position: absolute; inset: 0; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 6px; padding: 52px 56px 12px 12px; overflow: auto; }
  .stub button { min-height: 32px; padding: 0 10px; border: 2px solid var(--dc); border-radius: var(--r-pill); background: var(--card); font: 500 var(--fs-s)/1 var(--font-ui); }
  .stub button[data-faded] { opacity: .4; }
  .stub button[aria-pressed='true'] { background: var(--dc); color: #fff; }
  .stub .sq { width: 32px; border: 0; border-radius: 6px; background: var(--c-ink); box-shadow: inset 0 0 0 3px var(--c-cream); }
  .stub .sq.sel { box-shadow: inset 0 0 0 3px var(--c-cream), 0 0 0 3px var(--c-yuzu); }

  /* 全体 top left (the kit's .disc pill; on: the selected yuzu); the locate button, the layers button under it (its
     panel under that), top right */
  /* (its pill drawn 6 px in from its 44 px hit all round, as the discs are: 10 px from the edge, level with ⌖) */
  .all { position: absolute; top: 4px; left: 4px; z-index: 1003; padding: 0 18px; font: 700 var(--fs-s)/1 var(--font-ui); }
  .all.disc::before { inset: 6px; }
  .all[aria-pressed='true'] { color: var(--c-ink); }
  .all[aria-pressed='true']::before { background: var(--ctl-sel); }
  .ctl { position: absolute; top: 4px; right: 4px; z-index: 1003; display: grid; justify-items: end; gap: 4px; pointer-events: none; }
  .ctl > :global(*) { pointer-events: auto; }

  /* a candidate's card (Okinawa's nature and food dots: its name) over the map's bottom */
  .cc { position: absolute; left: 12px; right: 12px; bottom: 8px; z-index: 1002; display: flex; align-items: center; gap: 10px; padding: 2px 2px 2px 14px; }
  .cc b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 700 var(--fs-body)/1.35 var(--font-body); }
  .kd { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--dc); }
</style>
