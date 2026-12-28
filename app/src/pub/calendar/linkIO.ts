// A calendar link's relay (docs/calendar.md "The viewer"): the board's CalIO over the link's token, reading `POST /share`
// (pub/shareRead.ts) and writing `POST /share/mark`. A reply saying the link went hands back to the page (`ongone`: a
// read's with that reply, so no second read; a write's reads the link again for its card); a read that isn't a calendar
// is a link that went.
import { CAL_MARK_PATH, calMarkReplyOf, type CalCell } from '#lib/contract/calendar.ts';
import type { CalIO, CalIOResult } from '#lib/calendar/sync.svelte.ts';
import { relayUrl } from '#lib/sync/transport.ts';
import { calOf, friendPost, shareRead, type ShareRead } from '../shareRead.ts';

export function linkIO(token: string, ongone: (r?: ShareRead) => void): CalIO {
  return {
    async read() {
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
    async write(m, cells, keepalive) {
      const r = await markWrite(token, m, cells, keepalive);
      if (!r.ok && r.error === 'gone') ongone();
      return r;
    }
  };
}

/** The mark write: `{t, m, c}` (friendPost: text/plain, no credentials, no referrer, 15 s at most; `keepalive` as the
 *  page hides: sync's). Never throws: the reply as the board reads it (contract/calendar.ts calMarkReplyOf), `offline`
 *  when nothing answered, `busy` for an answer that isn't ours (a 429 whatever its body, a 403, a 500, an error page on
 *  the way): the cells kept and retried once, never looping as offline. */
export async function markWrite(token: string, m: string, cells: CalCell[], keepalive = false, url = relayUrl(CAL_MARK_PATH)): Promise<CalIOResult> {
  const r = await friendPost(url, { t: token, m, c: cells }, keepalive);
  if (!('body' in r)) return r;
  const x = calMarkReplyOf(r.body);
  if (!x) return { ok: false, error: 'busy' };
  return x.ok ? x : { ok: false, error: x.error };
}
