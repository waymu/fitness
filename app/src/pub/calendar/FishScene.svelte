<script lang="ts">
  // The fish theme of a 空き予定 calendar's link (docs/calendar.md "The fish theme"; umeway/ume's page, which it
  // replaces): the month's sea (lib/calendar/fish.ts seaVars, following the month shown) with sky flowers and rising
  // bubbles behind everything; the banner, the month's two fish either side of the title on its wooden sign and the
  // greeting in a speech bubble from the left one (none without a name); the board on paper (AvailBoard with the fish
  // kit: each day's fish, the flowers); at the foot 日本 | EN and the signpost. Its own chunk with fish.ts, loaded only for
  // a fish-themed link. Nothing here is an image file or a font: the fish are SVG images made in code, the type the
  // phone's own rounded Gothic.
  import * as fish from '#lib/calendar/fish.ts';
  import { shownMonth } from '#lib/calendar/grid.ts';
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import AvailBoard from '#lib/components/calboard/AvailBoard.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import LangSwitch from '../LangSwitch.svelte';

  let { sync }: { sync: CalSync } = $props();
  let month = $state<string | null>(null);
  const data = $derived(sync.data);
  const shown = $derived(shownMonth(data.months, month, dayKey(minuteNow())));
  const seeds = $derived(fish.bannerSeeds(shown));
</script>

<div class="scene" style={fish.seaVars(shown)} data-cal-fish={shown}>
  <div class="sea" aria-hidden="true"></div>
  <div class="bubbles" aria-hidden="true">{#each [1, 2, 3, 4, 5, 6] as b (b)}<span></span>{/each}</div>
  <header class="banner">
    <img class="bf" src={fish.fishSrc(seeds[0], false)} alt="" />
    <div class="mid">
      <h1 class="sign"><Phrases text={data.title} /></h1>
      {#if data.opts.to}<p class="speech" data-cal-hi><Phrases text={t('calboard.hi', { name: data.opts.to })} /></p>{/if}
    </div>
    <img class="bf right" src={fish.fishSrc(seeds[1], false)} alt="" />
  </header>
  <main class="paper"><AvailBoard {sync} {fish} bind:month /></main>
  <footer class="foot">
    <LangSwitch />
    <p class="post" aria-hidden="true">ビキニ<br />タウン</p>
  </footer>
</div>

<style>
  .scene {
    --sand: #f4e3b5; --sand-edge: #e2c98a; --wood: #9a6a3c; --wood-dark: #5a3a1e; --sign-text: #fff4d6; --ink: #1b1b1b;
    --fish-font: 'Hiragino Maru Gothic ProN', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', system-ui, sans-serif;
    position: relative; isolation: isolate; min-height: var(--vh-page); overflow-x: hidden; color: #1f3a6b; font-family: var(--fish-font);
  }
  /* (fixed behind the page: iOS ignores background-attachment fixed) the sea over the sand, and the sky's flowers */
  .sea { position: fixed; inset: 0; z-index: -2; background: linear-gradient(var(--sea-top), var(--sea-bottom) 60%, var(--sand) 60%); }
  .sea::after {
    content: ''; position: absolute; inset: 0; background: rgb(255 255 255 / .3);
    --flowers: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Ccircle cx='60' cy='49' r='10'/%3E%3Ccircle cx='70.5' cy='56.6' r='10'/%3E%3Ccircle cx='66.5' cy='68.9' r='10'/%3E%3Ccircle cx='53.5' cy='68.9' r='10'/%3E%3Ccircle cx='49.5' cy='56.6' r='10'/%3E%3Ccircle cx='170' cy='132.3' r='7'/%3E%3Ccircle cx='177.3' cy='137.6' r='7'/%3E%3Ccircle cx='174.5' cy='146.2' r='7'/%3E%3Ccircle cx='165.5' cy='146.2' r='7'/%3E%3Ccircle cx='162.7' cy='137.6' r='7'/%3E%3Ccircle cx='80' cy='176.8' r='12'/%3E%3Ccircle cx='92.6' cy='185.9' r='12'/%3E%3Ccircle cx='87.8' cy='200.7' r='12'/%3E%3Ccircle cx='72.2' cy='200.7' r='12'/%3E%3Ccircle cx='67.4' cy='185.9' r='12'/%3E%3C/svg%3E") 0 0 / 240px 240px;
    -webkit-mask: var(--flowers); mask: var(--flowers);
  }
  .bubbles { position: fixed; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
  .bubbles span { position: absolute; bottom: -40px; width: 14px; height: 14px; border: 2px solid rgb(255 255 255 / .8); border-radius: 50%; animation: rise 11s linear infinite; }
  .bubbles span:nth-child(1) { left: 6%; }
  .bubbles span:nth-child(2) { left: 18%; width: 22px; height: 22px; animation-delay: 4s; animation-duration: 14s; }
  .bubbles span:nth-child(3) { left: 35%; width: 10px; height: 10px; animation-delay: 7s; }
  .bubbles span:nth-child(4) { left: 62%; width: 18px; height: 18px; animation-delay: 2s; animation-duration: 13s; }
  .bubbles span:nth-child(5) { left: 80%; animation-delay: 6s; }
  .bubbles span:nth-child(6) { left: 92%; width: 24px; height: 24px; animation-delay: 9s; animation-duration: 16s; }
  @keyframes rise { to { transform: translate(12px, -110vh); } }

  .banner { position: relative; max-width: 760px; margin: 0 auto; display: flex; align-items: flex-end; justify-content: space-between; gap: 4px;
    padding: max(14px, var(--safe-top)) max(8px, var(--safe-right)) 0 max(8px, var(--safe-left)); }
  /* (the sand's edge under the fish) */
  .banner::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; z-index: -1; height: 28px; background: var(--sand); border-top: 3px solid var(--sand-edge); border-radius: 50% 50% 0 0 / 14px 14px 0 0; }
  .bf { flex: none; display: block; width: clamp(76px, 23vw, 130px); height: auto; aspect-ratio: 132 / 222; }
  .bf.right { scale: -1 1; }
  .mid { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 10px; padding-bottom: 34px; }
  .sign {
    margin: 0; max-width: 100%; box-sizing: border-box; padding: 8px 12px; border: 3px solid var(--wood-dark); border-radius: 12px;
    background: repeating-linear-gradient(0deg, transparent 0 9px, rgb(90 58 30 / .25) 9px 11px), var(--wood);
    color: var(--sign-text); font: 800 clamp(1rem, 4.6vw, 2rem)/1.25 var(--fish-font); letter-spacing: .02em; text-align: center; text-wrap: balance; overflow-wrap: anywhere;
    text-shadow: 2px 2px 0 var(--wood-dark); box-shadow: 3px 4px 0 rgb(90 58 30 / .45); transform: rotate(-2deg);
  }
  .speech { position: relative; align-self: flex-start; max-width: 100%; box-sizing: border-box; margin: 0; padding: 8px 14px; border: 3px solid var(--ink); border-radius: 18px;
    background: #fff; color: var(--ink); font: 800 clamp(.95rem, 4.2vw, 1.2rem)/1.3 var(--fish-font); overflow-wrap: anywhere; }
  .speech::before { content: ''; position: absolute; left: -10px; bottom: 6px; width: 16px; height: 16px; background: #fff;
    border-left: 3px solid var(--ink); border-bottom: 3px solid var(--ink); transform: rotate(30deg) skewX(-10deg); }

  .paper { max-width: 760px; margin: 0 max(6px, var(--safe-right)) 0 max(6px, var(--safe-left)); padding: 10px; box-sizing: border-box;
    border: 2px solid #e3d3ab; border-radius: 20px; background: #fbf5e6; box-shadow: 0 6px 18px rgb(31 58 107 / .18); }
  @media (min-width: 780px) { .paper { margin: 0 auto; } }

  .foot { max-width: 760px; margin: 0 auto; display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
    padding: 14px max(16px, var(--safe-right)) calc(28px + var(--safe-bottom)) max(10px, var(--safe-left)); }
  .post { position: relative; margin: 0 0 40px; padding: 6px 14px; border: 3px solid var(--wood-dark); border-radius: 8px; background: var(--wood);
    color: var(--sign-text); font: 800 var(--fs-body)/1.2 var(--fish-font); text-align: center; text-shadow: 1px 1px 0 var(--wood-dark); transform: rotate(4deg); }
  .post::after { content: ''; position: absolute; left: 50%; top: 100%; width: 10px; height: 40px; margin-left: -5px; background: var(--wood-dark); }

  @media (max-width: 380px) {
    .paper { padding: 8px 6px; }
    .bf { width: 70px; }
    .speech { padding: 6px 10px; font-size: .85rem; }
  }
  @media (prefers-reduced-motion: reduce) { .bubbles { display: none; } }
</style>
