<script lang="ts">
  // Names as the kit's tags (theme.css `.tag`: a label, never a control; the paste box's names look the same), a
  // wrap, none folded, the viewer's own (`me`) outlined in ink. Nothing to tap.
  import type { CalMember } from '#lib/contract/calendar.ts';

  let { names, me = null }: { names: readonly CalMember[]; me?: string | null } = $props();
</script>

<ul class="chips">{#each names as m (m.id)}<li class="tag" class:me={m.id === me}>{m.name}</li>{/each}</ul>

<style>
  .chips { list-style: none; margin: 0; padding: 0; }
  .tag { max-width: 100%; overflow: hidden; }
  .me { color: var(--text); box-shadow: inset 0 0 0 1.5px var(--text); }
</style>
