<script lang="ts">
  // The friends' viewer, a `calendar` share (docs/calendar.md "The viewer"): the title bar (the calendar's title,
  // 日本 | EN: the page's one level) over the board (components/calboard/Board.svelte), on the link's CalIO (linkIO.ts:
  // a reply saying the link went hands back to the page, `ongone`), the name and unsent marks kept under a hash of the
  // token (VIEWER.calMarks: FNV-1a, the token itself never stored). The snackbar's banner hosted here (no sheet round
  // the page). The fish theme (`opts.theme`; lib/calendar/fish.ts, its own chunk: App's `fish` when the link was
  // fish-themed as read, else loaded once it turns so): the 空き予定 page's scenery (FishSea), the title on its wooden
  // sign between the shown month's two fish, the board on a card over the sand with a fish a day, 日本 | EN under it;
  // the browser's bar and the page round it in the month's colours (avail.ts seaOf).
  import { onDestroy, untrack } from 'svelte';
  import type { CalData } from '#lib/contract/calendar.ts';
  import { seaOf, seaVars } from '#lib/calendar/avail.ts';
  import { shownMonth } from '#lib/calendar/grid.ts';
  import { calStore, calSync } from '#lib/calendar/sync.svelte.ts';
  import { VIEWER } from '#lib/sync/storage.ts';
  import { fnv1a } from '#lib/random.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import Board from '#lib/components/calboard/Board.svelte';
  import FullTitle from '#lib/components/calboard/FullTitle.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import ToastHost from '#lib/components/ui/ToastHost.svelte';
  import LangSwitch from '../LangSwitch.svelte';
  import type { ShareRead } from '../shareRead.ts';
  import FishSea from './FishSea.svelte';
  import { linkIO } from './linkIO.ts';

  type FishKit = typeof import('#lib/calendar/fish.ts');
  let { token, data, fish = null, ongone }: { token: string; data: CalData; fish?: FishKit | null; ongone: (r?: ShareRead) => void } = $props();
  // (one board a link: App keys this on the read's data)
  // svelte-ignore state_referenced_locally
  const sync = calSync(linkIO(token, ongone), data, calStore(VIEWER.calMarks(fnv1a(token).toString(16).padStart(8, '0'))));
  onDestroy(() => sync.dispose());
  let page = $state<HTMLElement>();

  // svelte-ignore state_referenced_locally
  let kit = $state.raw<FishKit | null>(fish);
  const fishy = $derived(sync.data.opts.theme === 'fish');
  // (kit untracked: the effect never follows what it writes)
  $effect(() => {
    if (fishy && !untrack(() => kit)) void import('#lib/calendar/fish.ts').then((m) => (kit = m), () => {});
  });
  const theme = $derived(fishy ? kit : null);
  let stepped = $state<string | null>(null);
  const month = $derived(shownMonth(sync.data.months, stepped, dayKey(minuteNow())));
  const seeds = $derived(theme?.bannerSeeds(month));

  // (the fish theme: the browser's bar and the page round the board in the month's colours, as the 空き予定 page sets
  // them; put back on leaving)
  $effect(() => {
    if (!theme) return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'), root = document.documentElement;
    const was = { theme: meta?.content, bg: root.style.background };
    if (meta) meta.content = seaOf(month)[0];
    root.style.background = '#f4e3b5';
    return () => {
      if (meta && was.theme) meta.content = was.theme;
      root.style.background = was.bg;
    };
  });
</script>

{#snippet lang()}<LangSwitch />{/snippet}
{#if theme && seeds}
  <div class="page fish" style={seaVars(month)} data-pub-calendar={sync.data.id} data-cal-fish={month}>
    <FishSea />
    <header class="top">
      <img class="banner-fish" src={theme.fishSrc(seeds[0], false)} alt="" />
      <div class="mid"><h1 class="sign" data-cal-sign><Phrases text={sync.data.title} /></h1></div>
      <img class="banner-fish right" src={theme.fishSrc(seeds[1], false)} alt="" />
    </header>
    <div class="card"><Board {sync} fish={theme} bind:stepped /></div>
    <div class="foot">{@render lang()}</div>
    <ToastHost active={!ui.sheets.length} />
  </div>
{:else}
  <div class="page" data-pub-calendar={sync.data.id} bind:this={page}>
    <NavBar pad title={sync.data.title} trailing={lang} />
    <div class="body">
      <FullTitle title={sync.data.title} root={page} />
      <Board {sync} bind:stepped />
    </div>
    <ToastHost active={!ui.sheets.length} />
  </div>
{/if}

<style>
  .page { min-height: var(--vh-page); }
  .body { padding: 0 calc(12px + var(--safe-right)) calc(var(--safe-bottom) + 32px) calc(12px + var(--safe-left)); }
  /* (the snackbar's figure is the island's, never drawn here: no empty place kept for it) */
  .page :global(.banner .pebble:empty) { display: none; }
  .page :global(.banner.snack) { padding-left: 14px; }

  /* ---- the fish theme: the 空き予定 page's sand, wood and sign (AvailPage), the board on the kit's paper */
  .fish {
    --sand: #f4e3b5; --sand-edge: #e2c98a; --card-edge: #e3d3ab; --wood: #9a6a3c; --wood-dark: #5a3a1e; --sign-text: #fff4d6;
    position: relative; isolation: isolate; overflow-x: hidden; background: var(--sand);
  }
  .top {
    position: relative; max-width: 760px; margin: 0 auto; display: flex; align-items: flex-end; gap: 4px;
    padding: calc(10px + var(--safe-top)) calc(8px + var(--safe-right)) 0 calc(8px + var(--safe-left));
  }
  .top::after {
    content: ''; position: absolute; left: 0; right: 0; bottom: 0; z-index: -1; height: 24px; background: var(--sand);
    border-top: 3px solid var(--sand-edge); border-radius: 50% 50% 0 0 / 12px 12px 0 0;
  }
  .banner-fish { flex: none; display: block; width: clamp(52px, 15vw, 96px); height: auto; aspect-ratio: 132 / 222; }
  .right { scale: -1 1; }
  .mid { flex: 1; min-width: 0; display: flex; justify-content: center; padding-bottom: 28px; }
  .sign {
    margin: 0; max-width: 100%; padding: 6px 12px; border: 3px solid var(--wood-dark); border-radius: 12px;
    background: repeating-linear-gradient(0deg, transparent 0 9px, rgba(90, 58, 30, 0.25) 9px 11px), var(--wood);
    color: var(--sign-text); font: 800 clamp(1rem, 4.6vw, 1.6rem)/1.3 var(--font-ui); text-align: center; overflow-wrap: anywhere;
    text-shadow: 2px 2px 0 var(--wood-dark); box-shadow: 3px 4px 0 rgba(90, 58, 30, 0.45); transform: rotate(-2deg);
  }
  .card {
    max-width: 760px; margin: 0 calc(6px + var(--safe-right)) 0 calc(6px + var(--safe-left)); padding: 4px 8px 14px;
    border: 2px solid var(--card-edge); border-radius: 20px; background: var(--bg); box-shadow: 0 6px 18px rgba(31, 58, 107, 0.18);
  }
  @media (min-width: 780px) { .card { margin: 0 auto; } }
  .foot { display: flex; justify-content: center; padding: 14px 0 calc(var(--safe-bottom) + 28px); }
</style>
