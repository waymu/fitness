// The viewer's requests to the relay (docs/sharing.md "The viewer"): `POST <relay>/share` (a read) and `/share/mark` (a
// calendar's marks), each text/plain JSON (a simple request: no preflight; the token never in a URL), no key (the
// viewer is another origin, never paired), no credentials, no referrer, 15 s at most, over the app's one HTTP client
// (lib/keyed.ts publicRead). Never throws: the reply (contract/share.ts readReplyOf) or `offline`.
import { calDataOf, type CalData } from '#lib/contract/calendar.ts';
import { readReplyOf, SHARE_READ_PATH, type ShareReadReply } from '#lib/contract/share.ts';
import { publicRead } from '#lib/keyed.ts';
import { relayUrl } from '#lib/sync/transport.ts';

const TIMEOUT_MS = 15_000;

export type ShareRead = ShareReadReply | { ok: false; error: 'offline' };

/** `body` posted to `url` (`keepalive` as the page hides): the reply's JSON (null when it isn't JSON), or why there is
 *  none: `offline` (nothing answered, a timeout, no relay in this build), `busy` (a 429, whatever its body: Cloudflare's
 *  own rate-limit page, before the relay, too). */
export async function friendPost(url: string, body: unknown, keepalive = false): Promise<{ body: unknown } | { ok: false; error: 'offline' | 'busy' }> {
  const r = await publicRead(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive,
    read: true
  }, TIMEOUT_MS);
  if (!r.res) return { ok: false, error: 'offline' };
  return r.res.status === 429 ? { ok: false, error: 'busy' } : { body: r.body };
}

/** A read's calendar (a `calendar` link's), null when it isn't one. */
export const calOf = (r: ShareRead): CalData | null => (r.ok && r.kind === 'calendar' ? calDataOf(r.data.cal) : null);

export async function shareRead(token: string): Promise<ShareRead> {
  const r = await friendPost(relayUrl(SHARE_READ_PATH), { t: token });
  if (!('body' in r)) return r;
  // (an answer that isn't ours: an error page on the way, a relay down) the page offers もう一度, as offline
  return readReplyOf(r.body) ?? { ok: false, error: 'offline' };
}
