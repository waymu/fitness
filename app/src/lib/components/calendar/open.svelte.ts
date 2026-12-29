// カレンダー's always-loaded part (docs/design.md "Island" Menu; the spec's §3): its sheet, a lazySheet (the chunk with
// the list, the calendar and the form, and their strings). The menu's カレンダー tile opens it, a page of its own.
import { lazySheet } from '#lib/ui-state/lazySheet.svelte.ts';

export const calendarSheet = lazySheet(() => import('./CalendarSheet.svelte'));
