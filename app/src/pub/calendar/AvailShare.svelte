<script lang="ts">
  // The friends' viewer of a 空き予定 calendar (docs/calendar.md "空き予定"): our one row, read-only (the link can't
  // mark: the relay refuses it; no name is ever picked here, so nothing is written), read again as the board's sync
  // reads (on show, focus, online), nothing kept on the phone; the link's CalIO (linkIO.ts: a reply saying the link went
  // hands back to the page, `ongone`). Its look by the calendar's theme: plain, the title bar (日本 | EN) over the
  // greeting (「陽菜、会いたいよ！」, none without a name) and the board (AvailBoard); fish, the fish scene (FishScene: its
  // own chunk, App's `scene` when the link was fish-themed as read, else loaded once the theme turns fish).
  import { onDestroy, untrack } from 'svelte';
  import '#lib/i18n/calboard.ts';
  import type { CalData } from '#lib/contract/calendar.ts';
  import { calSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import AvailBoard from '#lib/components/calboard/AvailBoard.svelte';
  import FullTitle from '#lib/components/calboard/FullTitle.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import LangSwitch from '../LangSwitch.svelte';
  import type { ShareRead } from '../shareRead.ts';
  import type FishScene from './FishScene.svelte';
  import { linkIO } from './linkIO.ts';

  type Scene = typeof FishScene;
  let { token, data, scene = null, ongone }: { token: string; data: CalData; scene?: Scene | null; ongone: (r?: ShareRead) => void } = $props();
  // (one board a link: App keys this on the read's data)
  // svelte-ignore state_referenced_locally
  const sync = calSync(linkIO(token, ongone), data);
  onDestroy(() => sync.dispose());

  // svelte-ignore state_referenced_locally
  let Fish = $state.raw<Scene | null>(scene);
  const fishy = $derived(sync.data.opts.theme === 'fish');
  // (Fish untracked: the effect never follows what it writes)
  $effect(() => {
    if (fishy && !untrack(() => Fish)) void import('./FishScene.svelte').then((m) => (Fish = m.default), () => {});
  });
  let page = $state<HTMLElement>();
</script>

{#if fishy && Fish}
  <Fish {sync} />
{:else}
  {#snippet lang()}<LangSwitch />{/snippet}
  <div class="page" data-pub-avail={sync.data.id} bind:this={page}>
    <NavBar pad title={sync.data.title} trailing={lang} />
    <div class="body">
      <FullTitle title={sync.data.title} root={page} />
      {#if sync.data.opts.to}<p class="hi" data-cal-hi><Phrases text={t('calboard.hi', { name: sync.data.opts.to })} /></p>{/if}
      <AvailBoard {sync} />
    </div>
  </div>
{/if}

<style>
  .page { min-height: var(--vh-page); }
  .body { padding: 0 calc(12px + var(--safe-right)) calc(var(--safe-bottom) + 32px) calc(12px + var(--safe-left)); }
  .hi { margin: 2px 0 6px; text-align: center; font: 700 var(--fs-talk)/1.35 var(--font-ui); }
</style>
