<script module lang="ts">
  import type AllDaysMap from './whole/AllDaysMap.svelte';
  import type CampList from './CampList.svelte';

  export type Tab = 'days' | 'prep' | 'pack';
  /** 日程's map and 準備's campsites, through Lazy: the app's already in its chunk (`ready`: a chunk of their own offline
   *  would be a load error where the map's offline note goes), the viewer's each its own chunk (`import()`). */
  export interface Parts {
    map: () => Promise<{ default: typeof AllDaysMap }>;
    camps: () => Promise<{ default: typeof CampList }>;
  }
</script>

<script lang="ts">
  // A trip on the unified kit (docs/design.md §Trips, level 2), the app's and the friends' viewer's alike (src/pub/trips
  // TripShare): its pages under one TabBar, 日程 · 準備 · 持ち物 (`pack`: the app's PackList on its store, the viewer's
  // on the share's snapshot), the title bar (‹ the place, ✕ where there is one) over them all. 日程 is the trip's map
  // on top (AllDaysMap, the whole trip; a box ≈40% of the height between the bars) over every day on one page under it
  // (Itinerary: its own scroller, the day headings held under the map; the line we're heading to lit during the trip,
  // the page opening on it); a trip without a map (Seattle's) the list alone. The map follows the list
  // (lib/travel/itinerary.ts MapTabProps): the day at the list's top (`viewDay`) and the selected line (`selected`); a
  // pin tapped selects its line (Itinerary show: scrolled into view, opened), the empty map deselects. The map is made
  // the first time 日程 shows and kept (KeptPane: hidden on the other pages, never rebuilt). 準備 the logistics cards
  // (PrepCard; `prepTop` over them: the viewer's notes), a trip's campsites (Okinawa's: CampList) and the guide's foot.
  // Back on 日程 from another page, it is where it was left. `tab` is the sheet's (kept while the app runs). Its private
  // values not in yet (`note` null: offline, or the viewer's never), a line says so, or `foot` does (the viewer's, under
  // 日程 and 準備: given whether any is locked). `places`: the saved places' layer on the map (the app's alone: the
  // viewer's visitor isn't our user); `readOnly` (the viewer's): the map for reference, no locate button.
  import { tick, untrack, type Snippet } from 'svelte';
  import type { Trip } from '#lib/travel/types.ts';
  import { itinerary, guideLocale } from '#lib/travel/itinerary.ts';
  import { privateKeys } from '#lib/travel/tokens.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import NavBar from '../ui/NavBar.svelte';
  import TabBar from '../ui/TabBar.svelte';
  import Icon, { type IconName } from '../ui/Icon.svelte';
  import KeptPane from '../ui/KeptPane.svelte';
  import Lazy from '../ui/Lazy.svelte';
  import Itinerary from './Itinerary.svelte';
  import PrepCard from './PrepCard.svelte';
  import type { PlacesLayer } from '../map/places/layer.svelte.ts';
  import Txt from './Txt.svelte';
  import { pick } from '#lib/i18n/pair.ts';
  import { todayDay } from './when.ts';

  interface Props {
    trip: Trip;
    now: number;
    tab?: Tab;
    /** The trip note's private values (null: none to show). */
    note: Record<string, string> | null;
    /** 持ち物's page. */
    pack: Snippet;
    parts: Parts;
    onback: () => void;
    onclose?: () => void;
    /** ‹'s name (旅行), and whether it shows (0: popped, on its way out). */
    backTo?: string;
    depth?: number;
    /** Over 準備's cards (a 準備 page even with nothing else in it). */
    prepTop?: Snippet;
    /** Under 日程 and 準備, given whether any value is locked (then the top line is left to it). */
    foot?: Snippet<[boolean]>;
    /** The map's saved places (the app's). */
    places?: (path: () => [number, number][] | null) => PlacesLayer;
    readOnly?: boolean;
    /** A hike day's トレイル (its trail pushed over this level). */
    ontrail?: (slug: string) => void;
    [data: `data-${string}`]: unknown;
  }
  let { trip, now, tab = $bindable('days'), note, pack, parts, onback, onclose, backTo, depth = 1, prepTop, foot, places, readOnly = false, ontrail, ...rest }: Props = $props();

  const locked = $derived(note === null && privateKeys(JSON.stringify(trip)).length > 0);
  const title = $derived(pick(trip.title, i18n.locale));
  const hasMap = $derived(trip.places.length > 0);
  const hasPrep = $derived(trip.logistics.length > 0 || !!trip.camps?.length || !!trip.foot || !!prepTop);
  const items = $derived<{ id: Tab; label: string; icon: IconName }[]>([
    { id: 'days', label: t('travel.tab.days'), icon: 'calendar' },
    ...(hasPrep ? [{ id: 'prep' as const, label: t('travel.prep'), icon: 'clipboard' as const }] : []),
    { id: 'pack', label: t('travel.tab.pack'), icon: 'backpack' }
  ]);
  const tabName = $derived(items.find((x) => x.id === tab)?.label ?? '');
  const itin = $derived(itinerary(trip, i18n.locale));

  let scroller: HTMLElement | undefined = $state();
  let list: ReturnType<typeof Itinerary> | undefined = $state();
  /** The day at the top of 日程's list (today's, during the trip, till it scrolls): the map's day. */
  let viewDay = $state(untrack(() => todayDay(trip, now) ?? trip.days[0]?.n ?? 1));
  /** The list's selected line (its stop: the map rings it), or none. */
  let selected = $state<string | null>(null);
  /** 日程's scroll when another page was picked (null: not left yet; it opens on the lit line). */
  let daysTop = $state<number | null>(null);
  let mapMade = $state(false);

  /** Another page: 日程 where it was left, the others from their top. */
  function pickTab(id: Tab) {
    if (id === tab) return;
    if (tab === 'days' && scroller) daysTop = scroller.scrollTop;
    tab = id;
    if (id !== 'days') void tick().then(() => scroller?.scrollTo({ top: 0 }));
  }
  /** A pin tapped: its line selected, scrolled into view and opened; the empty map: none selected. */
  const onstop = (id: string | null) => (id ? list?.show(id) : (selected = null));

  let pane: { escape(): boolean } | undefined = $state();
  /** Esc: on 日程, the map's open card (or its layers) closes (true), else the sheet's own Esc. */
  export const escape = (): boolean => tab === 'days' && !!pane?.escape();
  /** Its map made (the sheet keeps no map once closed: TravelSheet's `keep`). */
  export const mapped = (): boolean => mapMade;
</script>

<div class="trip" {...rest} data-pane-tab={tab}>
  <div class="hd">
    <NavBar pad title={tab === 'days' ? title : `${title} · ${tabName}`} {depth} {backTo} closes={onclose ? t('travel.title') : undefined} {onback} {onclose} />
  </div>

  <div class="mid">
    {#if hasMap}
      <div class="map" class:off={tab !== 'days'} data-trip-map>
        <KeptPane shown={tab === 'days'} bind:made={mapMade}>
          <Lazy load={parts.map}>
            {#snippet children(Whole)}<Whole bind:this={pane} {trip} itinerary={itin} day={viewDay} stop={selected} {onstop} active={tab === 'days'} locale={guideLocale(trip, i18n.locale)} {note} {places} {readOnly} />{/snippet}
          </Lazy>
        </KeptPane>
      </div>
    {/if}

    <div class="scroll sheet-scroll" bind:this={scroller}>
      {#if locked && !foot}<p class="hint" data-locked-hint><Icon name="lock" size={14} /> {t('travel.locked')}</p>{/if}

      <div class="pane" data-pane={tab}>
        {#if tab === 'days'}
          <Itinerary bind:this={list} bind:viewDay bind:selected {trip} {note} {now} {scroller} at={daysTop} {ontrail} />
          {@render foot?.(locked)}
        {:else if tab === 'prep'}
          <div class="cards" data-prep>
            {@render prepTop?.()}
            {#each trip.logistics as c (c.id)}<PrepCard card={c} {note} />{/each}
          </div>
          {#if trip.camps?.length}
            <h2 class="sh">{t('travel.tab.camps')}</h2>
            <Lazy load={parts.camps}>{#snippet children(Camps)}<Camps {trip} {note} />{/snippet}</Lazy>
          {/if}
          {#if trip.foot}<p class="foot guide"><Txt l={trip.foot} {note} /></p>{/if}
          {@render foot?.(locked)}
        {:else if tab === 'pack'}
          {@render pack()}
        {/if}
      </div>
    </div>
  </div>
  <TabBar {items} value={tab} label={t('travel.tabs')} attr="trip-tab" onpick={pickTab} />
</div>

<style>
  .trip { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; }
  .hd { flex: none; position: relative; z-index: 6; background: var(--surface); box-shadow: 0 var(--lip-s) 0 var(--lip); }
  /* the pages between the bars: a size container, 日程's map a share of its height (no measuring) */
  .mid { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; container-type: size; }
  /* 日程's map: ≈40% of that height (200–360px) over the list's scroller, which starts under it (its day headings held
     there); on the other pages out of the flow and hidden at the same size (the map kept as it was laid out) */
  .map { flex: none; position: relative; z-index: 3; height: clamp(200px, 40cqh, 360px); box-shadow: 0 var(--lip-s) 0 var(--lip); }
  .map.off { position: absolute; top: 0; left: 0; right: 0; visibility: hidden; }
  .scroll { padding-bottom: 24px; }
  .hint { margin: 8px 16px 0; display: flex; align-items: center; gap: 6px; font-size: var(--fs-s); color: var(--text-soft); }
  .pane { display: grid; grid-template-columns: minmax(0, 1fr); }
  .pane[data-pane='prep'], .pane[data-pane='pack'] { padding: 6px 12px 0; }
  .cards { display: grid; gap: 8px; }
  .sh { margin: 18px 4px 8px; font: 700 var(--fs-body)/1.3 var(--font-ui); }
  .foot { margin: 14px 4px 0; font-size: var(--fs-s); color: var(--text-soft); }
</style>
