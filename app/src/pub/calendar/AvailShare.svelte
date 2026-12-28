<script lang="ts">
  // The friends' viewer of a 空き予定 calendar (docs/calendar.md "空き予定"): our one row, read-only (the link can't
  // mark: the relay refuses it), read again as the board's sync reads (on show, focus, online; lib/calendar/sync.svelte.ts:
  // nothing is ever written, nothing kept on the phone). Its look by the calendar's theme: plain, the title bar (日本 |
  // EN) over the greeting (「陽菜、会いたいよ！」, none without a name) and the board (AvailBoard); fish, the fish scene
  // (FishScene: its own chunk, App's `scene` when the link was fish-themed as read, else loaded once the theme turns
  // fish). A reply saying the link went hands back to the page (`ongone`).
  import { onDestroy } from 'svelte';
  import '#lib/i18n/calboard.ts';
  import type { CalData } from '#lib/contract/calendar.ts';
  import { calSync, type CalIO } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import AvailBoard from '#lib/components/calboard/AvailBoard.svelte';
  import FullTitle from '#lib/components/calboard/FullTitle.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import LangSwitch from '../LangSwitch.svelte';
  import { calOf, shareRead, type ShareRead } from '../shareRead.ts';
  import type FishScene from './FishScene.svelte';

  type Scene = typeof FishScene;
  let { token, data, scene = null, ongone }: { token: string; data: CalData; scene?: Scene | null; ongone: (r?: ShareRead) => void } = $props();

  const io: CalIO = {
    read: async () => {
      const r = await shareRead(token);
      if (!r.ok) {
        if (r.error === 'gone') ongone(r);
        return { ok: false, error: r.error };
      }
      const d = calOf(r);
      if (d) return { ok: true, data: d };
      ongone({ ok: false, error: 'gone', why: 'off' });
      return { ok: false, error: 'gone' };
    },
    // (never called: no name is ever picked here)
    write: async () => ({ ok: false, error: 'bad' })
  };
  // (one board a link: App keys this on the read's data)
  // svelte-ignore state_referenced_locally
  const sync = calSync(io, data);
  onDestroy(() => sync.dispose());

  // svelte-ignore state_referenced_locally
  let Fish = $state.raw<Scene | null>(scene);
  const fishy = $derived(sync.data.opts.theme === 'fish');
  $effect(() => {
    if (fishy && !Fish) void import('./FishScene.svelte').then((m) => (Fish = m.default), () => {});
  });
  let page = $state<HTMLElement>();
</script>

{#if fishy && Fish}
  <Fish {sync} />
{:else}
  {#snippet lang()}<LangSwitch />{/snippet}
  <div class="page" data-pub-avail={sync.data.id} bind:this={page}>
    <NavBar pad title={sync.data.title} trailing={lang} />
    <div class="ft"><FullTitle title={sync.data.title} root={page} /></div>
    {#if sync.data.opts.to}<p class="hi" data-cal-hi><Phrases text={t('calboard.hi', { name: sync.data.opts.to })} /></p>{/if}
    <AvailBoard {sync} pad />
  </div>
{/if}

<style>
  .page { min-height: var(--vh-page); }
  .ft { padding: 0 calc(12px + var(--safe-right)) 0 calc(12px + var(--safe-left)); }
  .hi { margin: 2px calc(12px + var(--safe-right)) 6px calc(12px + var(--safe-left)); text-align: center; font: 700 var(--fs-talk)/1.35 var(--font-ui); }
</style>
