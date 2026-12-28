<script module lang="ts">
  /** The trip on now was jumped into this session (only the first opening does). */
  let jumped = false;
  /** The trip map's saved places (the app's alone: the viewer never makes the layer, so never loads the places' store). */
  const placesOf = (path: () => [number, number][] | null) => new PlacesLayer(path);
  /** 日程's map and 準備's campsites in this chunk (TripView Parts: offline, the map's own note, never a load error). */
  const parts: Parts = { map: async () => ({ default: AllDaysMap }), camps: async () => ({ default: CampList }) };
</script>

<script lang="ts">
  // りょこう's sheet (docs/design.md §Trips), its own chunk with its strings: a full sheet on the unified kit
  // (docs/design.md "Unified kit"). Two levels: the trips (TripList, from the small trips/meta.ts: no guide loads
  // for it), and a trip (TripView: its hero, its pages, its tab bar), its guide loaded when it is opened (each its own
  // chunk; offline before it is cached, 読み込めませんでした and もう一度).
  // The list (TripList: これから and これまで, no tab bar: the friends' viewer's list too) has a share disc → 共有
  // (shares/: every share's page, over this sheet; a new one starts on 旅行) and ⚙ → 設定 (TravelSettings: km | mi,
  // offline maps), a level. The levels (ui-state/levels.svelte.ts: ‹ back where it was, the push and pop motion): 設定
  // or a trip over the list, and a hike day's trail over its trip (hiking/TrailLevel.svelte, its own chunk: ‹ back to
  // the day, ✕ the sheet). The
  // session's first opening goes straight into the trip on now; any other, back where it was left (the trip and its
  // page, while the app runs). The island is paused under it (open.svelte.ts → the page's `paused`). Kept mounted between openings (Sheet's
  // `keep`: a reopening at once, where it was left, its scroll too), but for a trip on now (built again: today's day,
  // the row that is now in view) and a trip whose map was made (日程's, the first time it showed: a closed sheet holds
  // no MapLibre map, so it is let go at the close, whichever page it closes on; while open, the map stays made across
  // the pages: TripView). A mapless trip (Seattle's) is kept. Built again, a trip opens where it was left all the same
  // (its page, 日程's scroll, day and selected line: `tabs`, `spots`).
  import { untrack } from 'svelte';
  import '#lib/i18n/travel.ts';
  import Sheet from '../ui/Sheet.svelte';
  import NavBar from '../ui/NavBar.svelte';
  import LoadError from '../ui/LoadError.svelte';
  import Lazy from '../ui/Lazy.svelte';
  import TripList from './TripList.svelte';
  import TravelSettings from './TravelSettings.svelte';
  import TripView, { type Parts, type Spot, type Tab } from './TripView.svelte';
  import AllDaysMap from './whole/AllDaysMap.svelte';
  import CampList from './CampList.svelte';
  import PackList from './PackList.svelte';
  import OfficialArt from '../characters/OfficialArt.svelte';
  import { packing } from './packing.svelte.ts';
  import { PlacesLayer } from '../map/places/layer.svelte.ts';
  import ToolButton from '../ui/ToolButton.svelte';
  import { openShares } from '../shares/open.svelte.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import type { Trip, TripId } from '#lib/travel/types.ts';
  import { loadTrip } from '#lib/travel/trips/index.ts';
  import { TRIP_META } from '#lib/travel/trips/meta.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { minuteNow } from '#lib/time/clock.ts';
  import { NavLevels, levelMotion, liveScroller } from '#lib/ui-state/levels.svelte.ts';
  import { pick } from '#lib/i18n/pair.ts';
  import { phaseOf } from './when.ts';

  let { open = $bindable() }: { open: boolean } = $props();

  const now = $derived(minuteNow().getTime());

  type Level = { k: 'trip'; id: TripId } | { k: 'trail'; slug: string } | { k: 'settings' };
  let el: HTMLElement | undefined = $state();
  const tripTitle = (id: TripId) => pick(TRIP_META.find((m) => m.id === id)?.title, i18n.locale);
  /** The levels over the list (kept from one opening to the next): a trip, and over it a hike day's trail. */
  const levels: NavLevels<Level> = new NavLevels<Level>({
    // (the trail's view keeps its own scroll: the trip under it untouched)
    scroller: () => (levels.top?.k === 'trail' ? null : liveScroller(el)),
    root: () => el,
    title: (l) => (!l ? t('travel.title') : l.k === 'trip' ? tripTitle(l.id) : l.k === 'settings' ? t('travel.settings') : '')
  });
  /** The trip open (null: the list), the trail over it (null: none), and each trip's page. */
  const sel = $derived(levels.stack.find((l): l is Extract<Level, { k: 'trip' }> => l.k === 'trip')?.id ?? null);
  const trailSlug = $derived(levels.top?.k === 'trail' ? levels.top.slug : null);
  const atSettings = $derived(levels.top?.k === 'settings');
  let tabs = $state<Partial<Record<TripId, Tab>>>({});
  /** Where each trip's 日程 was left (TripView writes it as it scrolls and selects; plain: nothing here reads it). */
  const spots: Partial<Record<TripId, Spot>> = {};
  const spotOf = (id: TripId): Spot => (spots[id] ??= { top: null, day: null, selected: null });
  /** The guides loaded so far, and the one that failed (offline before its chunk was cached). */
  let guides = $state.raw<Partial<Record<TripId, Trip>>>({});
  let failed = $state<TripId | null>(null);
  /** The trip shown, the trail over it (Esc: a map's place card first). */
  let view: { escape(): boolean; mapped(): boolean } | undefined = $state();
  let trailView: { escape(): boolean } | undefined = $state();
  function openTrail(slug: string) {
    levels.go({ k: 'trail', slug }, `[data-trail-open="${slug}"]`);
  }
  const trip = $derived(sel ? (guides[sel] ?? null) : null);
  const meta = $derived(sel ? TRIP_META.find((m) => m.id === sel) : undefined);

  function load(id: TripId) {
    failed = null;
    if (guides[id]) return;
    loadTrip(id).then(
      (g) => (guides = { ...guides, [id]: g }),
      () => {
        if (sel === id) failed = id;
      }
    );
  }
  function show(id: TripId) {
    load(id);
    fresh++;
    levels.go({ k: 'trip', id }, `[data-trip="${id}"]`);
  }

  /** An opening: the session's first straight into the trip on now (at once), else where it was left. */
  function opening() {
    // (設定 is never where it opens: the list again, as the other sheets' ⚙)
    if (levels.top?.k === 'settings') levels.reset();
    const on = jumped ? undefined : TRIP_META.find((m) => phaseOf(m, now).k === 'now');
    jumped = true;
    if (on) {
      delete spots[on.id];
      levels.reset();
      show(on.id);
      levels.dir = 'none';
    } else if (sel) load(sel);
  }
  /** Bumped by each trip opened: its level built afresh, never its old page brought back while still sliding out (‹ then
   *  the same trip at once: Svelte revives a branch whose key comes back, NavLevels `key`; its scroll reset by the push).
   *  (Not levels.key: a trail's push and pop keep the trip under it.) */
  let fresh = $state(0);
  /** Kept at the close unless the trip shown has made its map (TripView mapped) or a trail is over it: a closed sheet
   *  holds no MapLibre map. Read off the live level alone: a popped trip sliding out, its map with it, never counts (its
   *  map goes with its outro, the sheet closed or not; a flag it cleared as it went raced the close and the next trip). */
  const keep = $derived(!(sel && view?.mapped()) && !trailSlug);

  function back() {
    failed = null;
    levels.back();
  }
  const close = () => (open = false);

  // Where it opens.
  $effect(() => {
    if (open) untrack(opening);
  });
</script>

{#snippet tools()}
  {#if week.view}<ToolButton icon="share" label={t('travel.shareOpen')} sfx="open" data-share-disc onclick={() => openShares('trips', true)} />{/if}
  <ToolButton icon="gear" label={t('travel.settings')} sfx="open" data-travel-settings-open onclick={() => levels.go({ k: 'settings' }, '[data-travel-settings-open]')} />
{/snippet}

<Sheet bind:open tunes label={t('travel.title')} variant="full" timed="travel" {keep} ondismiss={() => !(trailSlug ? trailView?.escape() : trip && view?.escape())}>
  <div class="tv" bind:this={el} data-travel data-level={trailSlug ? 'trail' : sel ? 'trip' : atSettings ? 'settings' : 'list'}>
    {#key `${sel}|${atSettings}|${fresh}`}
      <div class="lvl" class:under={!!trailSlug} in:levelMotion={levels} out:levelMotion={levels} inert={!!trailSlug}>
        {#if atSettings}
          <div class="top"><NavBar pad title={t('travel.settings')} depth={1} backTo={t('travel.title')} closes={t('travel.title')} onback={back} onclose={close} /></div>
          <div class="sheet-scroll end"><TravelSettings /></div>
        {:else if !sel}
          <div class="top"><NavBar pad title={t('travel.title')} closes={t('travel.title')} onclose={close} trailing={tools} /></div>
          <TripList trips={TRIP_META} {now} onopen={show} />
        {:else if trip}
          <!-- (the trip and its id held: a popped trip's view fading out still reads them, the root `trip` null by then) -->
          {@const shown = trip}
          {@const id = shown.id}
          <TripView bind:this={view} trip={shown} {now} note={packing.note(id)} {parts} places={placesOf} onback={back} onclose={close} depth={Math.min(levels.depth, 1)} backTo={t('travel.title')} ontrail={openTrail}
            spot={spotOf(id)} bind:tab={() => tabs[id] ?? 'days', (v) => (tabs[id] = v)} data-trip-view={id}>
            {#snippet pack()}<PackList trip={shown} store={packing} Art={OfficialArt} />{/snippet}
          </TripView>
        {:else}
          <div class="top"><NavBar pad title={pick(meta?.title, i18n.locale)} depth={1} backTo={t('travel.title')} closes={t('travel.title')} onback={back} onclose={close} /></div>
          <div class="scroll sheet-scroll" data-trip-view={sel}>
            {#if failed === sel}
              <LoadError text={t('common.loadFailed')} onretry={() => load(sel!)} data-travel-failed />
            {:else}
              <p class="center" aria-busy="true">{t('travel.loading')}</p>
            {/if}
          </div>
        {/if}
      </div>
    {/key}
    {#if trailSlug && sel}
      <!-- (its own chunk through Lazy, as every lazy part: a chunk a deploy removed reloads into the newer build, and
           もう一度 after a weak signal's failure isn't the same failed import again) -->
      <div class="trail" in:levelMotion={levels} out:levelMotion={levels}>
        <Lazy load={() => import('../hiking/TrailLevel.svelte')}>
          {#snippet bar()}<div class="top"><NavBar pad depth={1} backTo={tripTitle(sel)} onback={() => levels.back()} onclose={close} /></div>{/snippet}
          {#snippet children(T)}<T bind:this={trailView} slug={trailSlug} backTo={tripTitle(sel)} onback={() => levels.back()} onclose={close} />{/snippet}
        </Lazy>
      </div>
    {/if}
  </div>
</Sheet>

<style>
  .tv { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  /* (the motion: levelMotion, pushed in from the right, popped out to it) */
  .lvl { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  /* a hike day's trail over its trip (the trip kept under it, unseen and inert: its map and scroll as left) */
  .lvl.under { visibility: hidden; }
  .trail { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--surface); }
  .top { flex: none; background-color: var(--surface); }
  /* (no tab bar under the list or 設定: their ends clear the home indicator, as the viewer's list) */
  .lvl > :global([data-trip-list]) { flex: 1; min-height: 0; padding-bottom: calc(24px + var(--safe-bottom)); }
  .end { flex: 1; min-height: 0; padding-bottom: var(--safe-bottom); }
  .center { flex: 1; min-height: 60%; display: grid; place-content: center; justify-items: center; gap: 12px; margin: 0; color: var(--text-soft); }
  /* guide text: Japanese breaks only between its words (Txt's <wbr>s), a word too long for the line anywhere */
  .tv :global(.guide) { word-break: keep-all; line-break: strict; overflow-wrap: anywhere; text-wrap: pretty; }
</style>
