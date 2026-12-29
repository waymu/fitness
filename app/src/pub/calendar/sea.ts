// A calendar link's page in the month's colours (docs/calendar.md "The friends' page"): the browser's bar (theme-color)
// the sea's top, the page round the board `bg` (the fish theme's sand, else the month's pale colour), each put back by
// the returned undo (an $effect's teardown: the month changed, the page left).
import { seaOf } from '#lib/calendar/avail.ts';

/** The fish theme's sand (umeway/ume's --sand). */
export const SAND = '#f4e3b5';

export function paintSea(month: string, bg: string): () => void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'), root = document.documentElement;
  const was = { theme: meta?.content, bg: root.style.background };
  if (meta) meta.content = seaOf(month)[0];
  root.style.background = bg;
  return () => {
    if (meta && was.theme) meta.content = was.theme;
    root.style.background = was.bg;
  };
}
