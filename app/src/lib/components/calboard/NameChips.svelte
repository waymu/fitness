<script lang="ts">
  // Names as chips (the day detail's groups, 入力状況's 未入力): a wrap of 32 px pills, none folded, the viewer's own
  // (`me`) bold and outlined. Not buttons: nothing to tap.
  import type { CalMember } from '#lib/contract/calendar.ts';

  let { names, me = null }: { names: readonly CalMember[]; me?: string | null } = $props();
</script>

<ul class="chips">{#each names as m (m.id)}<li class:me={m.id === me}>{m.name}</li>{/each}</ul>

<style>
  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .chips li { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: var(--r-pill); background: var(--card); font: 600 var(--fs-s)/1 var(--font-ui); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chips li.me { font-weight: 800; box-shadow: inset 0 0 0 1.5px var(--text); }
</style>
