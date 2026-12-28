<script lang="ts">
  // A pane made the first time it shows, then kept (hidden, never display: none: a map in it keeps its size, never
  // rebuilt) while another page shows: 旅行's map over 日程, トレイル's 地図 over its list. `made` says whether it was
  // made yet.
  //   <KeptPane shown={tab === 'days'} bind:made><AllDaysMap … /></KeptPane>
  import type { Snippet } from 'svelte';

  let { shown, made = $bindable(false), children }: { shown: boolean; made?: boolean; children: Snippet } = $props();
  $effect.pre(() => {
    if (shown) made = true;
  });
</script>

{#if made}
  <div class="kept" class:on={shown} inert={!shown}>{@render children()}</div>
{/if}

<style>
  .kept { position: absolute; inset: 0; z-index: 3; visibility: hidden; pointer-events: none; }
  .kept.on { visibility: visible; pointer-events: auto; }
</style>
