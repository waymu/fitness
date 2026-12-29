// The board's reads and writes in the app (lib/calendar/sync.svelte.ts CalIO, over the member's `cal_get` and
// `cal_mark`; the friends' viewer has its own over the link), and where the app keeps a calendar's last name pick
// (`island.calMe.<id>`, CalStore).
import { calStore as storeAt, type CalIO, type CalIOResult, type CalStore } from '#lib/calendar/sync.svelte.ts';
import { calDataOf } from '#lib/contract/calendar.ts';
import type { ApiResult } from '#lib/sync/transport.ts';
import { LIVE } from '#lib/sync/storage.ts';
import { swallowed } from '#lib/quiet.ts';
import { getCal, markCal } from './api.ts';

/** A refusal as the board takes it: `cal_mark`'s (bad_request with the reply's error, busy), offline; else busy (tried
 *  again later). */
function refused(r: Extract<ApiResult<object>, { ok: false }>): CalIOResult {
  if (r.error === 'offline') return { ok: false, error: 'offline' };
  if (r.error === 'bad_request' && (r.detail === 'stale' || r.detail === 'gone' || r.detail === 'bad')) return { ok: false, error: r.detail };
  return { ok: false, error: 'busy' };
}

/** A reply's calendar as the board takes it: busy when an ok reply's isn't one (the relay applied the cells: kept and
 *  tried again, as the viewer's linkIO does, never dropped), counted `swallow:cal.parse`. */
const ioOf = (x: unknown): CalIOResult => {
  const data = calDataOf(x);
  if (data) return { ok: true, data };
  swallowed('cal.parse');
  return { ok: false, error: 'busy' };
};

/** `ongone`: the calendar deleted meanwhile (the board's sync stops; the sheet goes back to its list). */
export function appIO(id: string, ongone: () => void): CalIO {
  const seen = (r: CalIOResult): CalIOResult => (!r.ok && r.error === 'gone' && ongone(), r);
  return {
    async read() {
      const r = await getCal(id);
      return r.ok ? ioOf({ ...r.cal, marks: r.marks }) : seen(refused(r));
    },
    async write(m, cells, keepalive) {
      const r = await markCal(id, m, cells, keepalive);
      return r.ok ? ioOf(r.data) : seen(refused(r));
    }
  };
}

/** A calendar's last pick on this phone and its marks not sent (`clear`: the calendar gone, they go too). */
export const calStore = (id: string): CalStore & { clear(): void } => storeAt(`${LIVE.calMe}.${id}`);
