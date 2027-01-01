// WebKit's keepalive budget: 64 KiB of request bodies in flight for the page (Fetch's inflight keepalive bytes), shared by
// the sends as the page goes: every keepalive post of the transport's (transport.ts: the write queue's, a calendar's
// marks, a share's 削除) and the log's (log.ts). Each holds its body's bytes before it sends and gives them back when
// the request settles; what doesn't fit waits for the next open (each caller keeps what it didn't send). The friends'
// viewer has no queue and no log: its board's marks are its only keepalive sends (the browser's own cap refuses one past
// it the same way, `offline`, the cells kept).

const BUDGET = 64 * 1024;
let held = 0;

/** The bytes a keepalive request may still carry now. */
export const keepaliveLeft = (): number => BUDGET - held;

/** `bytes` held for a keepalive request; the call returned gives them back (once). */
export function keepaliveHold(bytes: number): () => void {
  held += bytes;
  let back = false;
  return () => void (!back && ((back = true), (held -= bytes)));
}
