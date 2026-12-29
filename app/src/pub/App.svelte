<script lang="ts">
  // The friends' viewer (https://umeway.github.io/#<token>, docs/sharing.md "The viewer"): the share the link's token
  // names, read live from the relay once the page is visible (shareRead.ts: a preview or a prerender that never shows
  // isn't a visit; the token never stored), drawn by its kind: `trips`, the app's trips pages (trips/TripsShare: the
  // list, each trip's guide from the bundle with the snapshot's 持ち物 and notes); `trails`, トレイル's own screens on the
  // share's read-only source (components/hiking/Trails.svelte, shareSource.ts: リスト · 地図, a trail's view); `calendar`,
  // the 日程調整 board friends mark on (calendar/CalendarShare: docs/calendar.md "The viewer"), or a 空き予定 one's, only
  // seen (calendar/AvailShare: umeway/ume's page: docs/calendar.md "The friends' page"); either's fish theme kit loaded
  // with it; a calendar's page always in Japanese, with no 日本 | EN. Its
  // states, one paper card each: expired (with the date), unusable (no token, a turned-off link and an unknown one
  // alike: no oracle), busy, offline (もう一度). 日本 | EN (LangSwitch) in every other screen's title bar, its trailing control
  // (where the app has ✕): the trips list (TripsShare), トレイル's list and 地図 (Trails `trailing`: not a trail's page), a message's.
  // A level (a trip, a trail) is a history entry of its own (`{lvl}` on this URL: the #token never rewritten), so the
  // system's back (Safari's, a swipe) is ‹: back to the list, still on the viewer; a new link (hashchange) starts over.
  import { onMount, untrack } from 'svelte';
  import './i18n/link.ts';
  import { i18n, setLocale, t } from '#lib/i18n/index.ts';
  import { sharePicPath, sharedTrailsOf, sharedTripsOf, tokenFromHash, type SharedTrips } from '#lib/contract/share.ts';
  import type { CalData } from '#lib/contract/calendar.ts';
  import { relayUrl } from '#lib/sync/transport.ts';
  import { minuteNow } from '#lib/time/clock.ts';
  import { S } from '#lib/hiking/strings.ts';
  import { pick } from '#lib/i18n/pair.ts';
  import type { TrailSource } from '#lib/components/hiking/source.ts';
  import type { TripId } from '#lib/travel/types.ts';
  import Icon from '#lib/components/ui/Icon.svelte';
  import LoadError from '#lib/components/ui/LoadError.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import LangSwitch, { startLang } from './LangSwitch.svelte';
  import { calOf, shareRead, type ShareRead } from './shareRead.ts';
  import { untilDate } from '#lib/i18n/format.ts';

  type View =
    | { k: 'loading' }
    | { k: 'trips'; data: SharedTrips; exp: string; Page: typeof import('./trips/TripsShare.svelte').default }
    | { k: 'trails'; source: TrailSource; Page: typeof import('#lib/components/hiking/Trails.svelte').default }
    | { k: 'calendar'; token: string; data: CalData; Page: typeof import('./calendar/CalendarShare.svelte').default; fish: typeof import('#lib/calendar/fish.ts') | null }
    | { k: 'avail'; token: string; data: CalData; Page: typeof import('./calendar/AvailShare.svelte').default; fish: typeof import('#lib/calendar/fish.ts') | null }
    | { k: 'gone'; why: 'off' | 'expired'; exp?: string }
    | { k: 'busy' }
    | { k: 'offline' };
  let view = $state.raw<View>({ k: 'loading' });
  let busy = $state(false);
  const now = $derived(minuteNow().getTime());
  const L = $derived(i18n.locale);

  // a trails share: the trail shown (its slug), or null: the list; a trips share: the trip open
  let slug = $state<string | null>(null);
  let trip = $state<TripId | null>(null);

  let token: string | null = null;
  /** Reads begun: only the latest draws (one still on its way when another link was pasted, a hashchange, never puts
   *  the old link's share under the new one). */
  let reads = 0;
  /** The link read (or the reply a page read already: the calendar's that went), drawn. */
  async function read(got?: ShareRead) {
    const n = ++reads, t = token;
    if (!t) return void ((busy = false), (view = { k: 'gone', why: 'off' }));
    busy = true;
    const r = got ?? (await shareRead(t));
    // (each kind's pages their own chunks, loaded with its reply: a link carries only its own; a chunk that fails, offline)
    let next: View;
    try {
      if (r.ok && r.kind === 'trips') next = { k: 'trips', data: sharedTripsOf(r.data), exp: r.exp, Page: (await import('./trips/TripsShare.svelte')).default };
      else if (r.ok && r.kind === 'calendar') {
        const data = calOf(r);
        // (a calendar's reply that isn't one: as a link that went; its type's page, and the fish theme's kit with it when
        // it's fish-themed: both at once)
        const kit = () => (data?.opts.theme === 'fish' ? import('#lib/calendar/fish.ts') : null);
        if (!data) next = { k: 'gone', why: 'off' };
        else if (data.opts.type === 'avail') {
          const [page, fish] = await Promise.all([import('./calendar/AvailShare.svelte'), kit()]);
          next = { k: 'avail', token: t, data, Page: page.default, fish };
        } else {
          const [page, fish] = await Promise.all([import('./calendar/CalendarShare.svelte'), kit()]);
          next = { k: 'calendar', token: t, data, Page: page.default, fish };
        }
      } else if (r.ok) {
        const [{ default: Page }, { shareTrailSource }] = await Promise.all([import('#lib/components/hiking/Trails.svelte'), import('#lib/components/hiking/shareSource.ts')]);
        next = { k: 'trails', source: shareTrailSource(sharedTrailsOf(r.data), (key, n, s) => relayUrl(sharePicPath(t, key, n, s))), Page };
      } else next = r.error === 'gone' ? { k: 'gone', why: r.why, ...(r.exp ? { exp: r.exp } : {}) } : { k: r.error };
    } catch {
      next = { k: 'offline' };
    }
    if (n !== reads) return;
    busy = false;
    // (a calendar's page, either type, is always Japanese: no 日本 | EN on it)
    if (next.k === 'avail' || next.k === 'calendar') setLocale('ja');
    view = next;
  }

  function start() {
    // (the visitor's language again: a 空き予定 link before this one set Japanese)
    startLang();
    token = tokenFromHash(location.hash);
    ((slug = null), (trip = null), (pushed = null), (view = { k: 'loading' }));
    void read();
  }
  // ---- a level's history entry: open, it's pushed (another in its place: replaced); closed by ‹, it's gone back
  // over; the system's back (popstate) closes it, its forward reopens it
  let pushed: string | null = null;
  const level = $derived(view.k === 'trips' ? trip : view.k === 'trails' ? slug : null);
  $effect(() => {
    const l = level;
    untrack(() => {
      if (l === pushed) return;
      if (l && pushed) history.replaceState({ lvl: l }, '');
      else if (l) history.pushState({ lvl: l }, '');
      else if ((history.state as { lvl?: string } | null)?.lvl) history.back();
      pushed = l;
    });
  });
  function popped(e: PopStateEvent) {
    const l = (e.state as { lvl?: string } | null)?.lvl ?? null;
    pushed = l;
    if (view.k === 'trips') trip = l as TripId | null;
    else if (view.k === 'trails') slug = l;
  }
  onMount(() => {
    startLang();
    // (a reload on a level's entry: the viewer starts on its list, that entry the list's)
    if ((history.state as { lvl?: string } | null)?.lvl) history.replaceState(null, '');
    addEventListener('popstate', popped);
    // (another link pasted over this one)
    addEventListener('hashchange', start);
    const off = () => (removeEventListener('hashchange', start), removeEventListener('popstate', popped));
    // (once visible: Safari's prerender and a tab opened in the background read nothing until they are shown)
    if (document.visibilityState === 'visible') return (start(), off);
    const shown = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', shown);
      start();
    };
    document.addEventListener('visibilitychange', shown);
    return () => (off(), document.removeEventListener('visibilitychange', shown));
  });

  const trailName = $derived(view.k === 'trails' && slug ? view.source.trail(slug)?.name : null);
  const title = $derived(view.k === 'avail' ? t('link.avail') : view.k === 'calendar' ? `${view.data.title} · ${t('link.cal')}` : view.k === 'trips' ? `${t('travel.title')} · ${t('link.title')}` : view.k === 'trails' ? (trailName ? `${pick(trailName, L)} · ${pick(S.title, L)}` : pick(S.title, L)) : t('link.title'));
</script>

<svelte:head><title>{title}</title></svelte:head>

{#if view.k === 'trips'}
  <main class="app sheet-copy kit" data-pub="trips"><view.Page data={view.data} exp={view.exp} {now} bind:sel={trip} /></main>
{:else if view.k === 'calendar'}
  <main class="app sheet-copy kit" data-pub="calendar">{#key view.data}<view.Page token={view.token} data={view.data} fish={view.fish} ongone={read} />{/key}</main>
{:else if view.k === 'avail'}
  <main data-pub="calendar" data-pub-type="avail">{#key view.data}<view.Page token={view.token} data={view.data} fish={view.fish} ongone={read} />{/key}</main>
{:else if view.k === 'trails'}
  {#snippet trailing()}<LangSwitch />{/snippet}
  <main class="app sheet-copy kit" data-pub="trails">{#key view.source}<view.Page source={view.source} bind:slug {trailing} />{/key}</main>
{:else}
  {#snippet lang()}<LangSwitch />{/snippet}
  <main class="app msg sheet-copy kit" data-pub={view.k}>
    <NavBar pad trailing={lang} />
    <div class="state">
      {#if view.k === 'loading'}
        <p class="soft" aria-busy="true"><Phrases text={t('link.loading')} /></p>
      {:else if view.k === 'gone'}
        <div class="card pad gone" data-pub-gone={view.why}>
          <span class="ic" aria-hidden="true"><Icon name="lock" size={28} /></span>
          <h1>{t(view.why === 'expired' ? 'link.expired' : 'link.off')}</h1>
          {#if view.why === 'expired' && view.exp}<p>{t('link.expiredOn', { date: untilDate(view.exp, L) })}</p>{/if}
          <p class="soft"><Phrases text={t('link.offSub')} /></p>
        </div>
      {:else}
        <div class="card pad gone" data-pub-gone={view.k}>
          <LoadError text={t(view.k === 'busy' ? 'link.busy' : 'link.offline')} {busy} onretry={read} data-pub-retry />
        </div>
      {/if}
    </div>
  </main>
{/if}

<style>
  :global(html), :global(body) { margin: 0; background: var(--bg); }
  /* the info sheets' scope (ui/Sheet.svelte dialog.full: .kit's tags and fields, the body text; .sheet-copy's sizes and
     Japanese breaking): the app's pages are drawn in one, and here no dialog is round them */
  .app { position: fixed; inset: 0; display: flex; flex-direction: column; background: var(--surface); font: 400 var(--fs-body)/1.45 var(--font-body); font-variant-numeric: tabular-nums; }
  .app:is([data-pub='trips'], [data-pub='calendar']) { position: static; min-height: var(--vh-page); display: block; }
  .msg { background: var(--bg); }
  .state { flex: 1; display: grid; place-items: center; padding: 16px calc(16px + var(--safe-right)) calc(var(--safe-bottom) + 48px) calc(16px + var(--safe-left)); }
  .gone { width: min(360px, 100%); display: grid; justify-items: center; gap: 8px; text-align: center; padding: 22px 18px; }
  .gone h1 { margin: 0; font-size: var(--fs-talk); }
  .gone p { margin: 0; }
  .gone :global(.load-error) { width: 100%; }
  .ic { color: var(--text-soft); }
  .soft { color: var(--text-soft); font-size: var(--fs-s); margin: 0; }
</style>
