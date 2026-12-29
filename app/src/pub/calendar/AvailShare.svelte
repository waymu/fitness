<script lang="ts">
  // The friends' viewer of a 空き予定 calendar (docs/calendar.md "The friends' page"): our one row, read-only (the link
  // can't mark: the relay refuses it; no name is ever picked here, so nothing is written), read again as the board's
  // sync reads (on show, focus, online), nothing kept on the phone, on the link's CalIO (linkIO.ts: a reply saying the
  // link went hands back to the page, `ongone`); drawn by AvailPage (umeway/ume's page). The fish theme's kit
  // (lib/calendar/fish.ts, its own chunk) is App's, loaded when the link opened fish-themed: the theme turned on
  // meanwhile shows at the next opening, turned off at once.
  import { onDestroy } from 'svelte';
  import '#lib/i18n/calboard.ts';
  import type { CalData } from '#lib/contract/calendar.ts';
  import { calSync } from '#lib/calendar/sync.svelte.ts';
  import type { ShareRead } from '../shareRead.ts';
  import AvailPage from './AvailPage.svelte';
  import { linkIO } from './linkIO.ts';

  type FishKit = typeof import('#lib/calendar/fish.ts');
  let { token, data, fish = null, ongone }: { token: string; data: CalData; fish?: FishKit | null; ongone: (r?: ShareRead) => void } = $props();
  // (one board a link: App keys this on the read's data)
  // svelte-ignore state_referenced_locally
  const sync = calSync(linkIO(token, ongone), data);
  onDestroy(() => sync.dispose());
</script>

<AvailPage {sync} fish={sync.data.opts.theme === 'fish' ? fish : null} />
