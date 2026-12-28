<script lang="ts">
  // A shared trip as a friend sees it (the viewer's trips, docs/sharing.md "The viewer"): the app's trip pages
  // (components/travel/TripView) without what is ours alone: 日程's map for reference (`readOnly`: no saved places, no
  // locate button; it and the campsites their own chunks), `note` null (every {p:} value 🔒, src/pub/i18n/link.ts:
  // 非公開; a private link a locked chip), 持ち物 read-only from the relay's snapshot of the trip (PackList with no
  // store: `shared`), the note's free values over 準備 (redacted: Redacted's 🔒), and under 日程 and 準備 whose guide it
  // is and until when the link works. ‹ back to the list (the language is the list's).
  import type { Trip } from '#lib/travel/types.ts';
  import { sharedPackList, type SharedTrip, type ShareTripRef } from '#lib/contract/share.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Lazy from '#lib/components/ui/Lazy.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import TripView, { type Parts } from '#lib/components/travel/TripView.svelte';
  import Redacted from '#lib/components/travel/Redacted.svelte';
  import { untilDate } from '#lib/i18n/format.ts';

  let { trip, now, exp, shared, onback }: { trip: Trip; now: number; exp: string; shared: SharedTrip; onback: () => void } = $props();
  /** 日程's map and 準備's campsites each their own chunk, loaded when shown (the viewer is online or shows nothing). */
  const parts: Parts = { map: () => import('#lib/components/travel/whole/AllDaysMap.svelte'), camps: () => import('#lib/components/travel/CampList.svelte') };
</script>

{#snippet notes()}
  <section class="card pad notes" data-share-notes aria-labelledby="share-notes">
    <h3 id="share-notes" class="nh"><Icon name="edit" size={16} />{t('link.notes')}</h3>
    {#each shared.notes as n, i (i)}<p class="guide"><Redacted s={n} /></p>{/each}
  </section>
{/snippet}
{#snippet foot(locked: boolean)}
  <footer class="foot" data-share-foot>
    {#if locked}<p data-share-private><Phrases text={t('link.privateHint')} /></p>{/if}
    <p><Phrases text={t('link.foot', { date: untilDate(exp, i18n.locale) })} /></p>
  </footer>
{/snippet}
{#snippet pack()}
  <Lazy load={() => import('#lib/components/travel/PackList.svelte')}>
    {#snippet children(PackList)}<PackList {trip} list={sharedPackList(trip.id as ShareTripRef, trip.packing, shared)} />{/snippet}
  </Lazy>
{/snippet}

<div class="page">
  <TripView {trip} {now} note={null} {pack} {parts} readOnly {onback} backTo={t('travel.title')} prepTop={shared.notes.length ? notes : undefined} {foot} data-share-trip={trip.id} />
</div>

<style>
  .page { height: var(--vh-fill); display: flex; flex-direction: column; background: var(--surface); }
  .notes { display: grid; gap: 6px; }
  .notes .nh { margin: 0; display: flex; align-items: center; gap: 6px; font: 700 var(--fs-body)/1.3 var(--font-ui); }
  .notes p { margin: 0; font-size: var(--fs-body); line-height: 1.5; }
  .foot { margin: 18px 4px 0; font-size: var(--fs-s); color: var(--text-soft); text-align: center; }
  .foot p { margin: 4px 0; }
  .page :global(.guide) { word-break: keep-all; line-break: strict; overflow-wrap: anywhere; text-wrap: pretty; }
</style>
