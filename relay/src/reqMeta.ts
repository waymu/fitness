// A `/api` request as the log keeps it (docs/ops/observability.md, the relay's `req` event): the record's answer and,
// beside it, what it was: the action, the caller's role (never the key), the status (`ok` or the error code), sizes,
// and for a batch of events how many were refused and the first refusal's rule, for an ingest how many metrics it
// added, skipped and warned of (counts only: an ingest's warnings name values). The ids the phone sent (`rid`, `sid`)
// join it to the phone's own events. Only enums and numbers.
import { isLogId, isToken, LOG_ACTIONS, LOG_STATUS } from '../../app/src/lib/contract/log.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { FARM_REFUSALS } from '../../app/src/lib/contract/farm.ts';
import type { StoreCore } from './store.ts';
import type { Who } from '../../app/src/lib/contract/api.ts';
import type { Bind } from './sql.ts';

export interface ReqMeta {
  action: string;
  st: string;
  role: Who | null;
  rid: string | null;
  sid: string | null;
  inB: number;
  outB: number;
  n?: number;
  rej?: number;
  dup?: number;
  why?: string;
  m?: number;
  sk?: number;
  w?: number;
  exc?: string;
  /** A snapshot's page size (0: unpaged, an app from before paging). */
  pg?: number;
  /** A money snapshot's kinds (`fin`: the /money app's and the desk's read; `bank`: the desk's own lines): the bare
   *  pages log nothing of their own, so their use is read here. */
  k?: 'fin' | 'bank';
  /** The rows the record wrote and read for it (its SQLite cursors' counts: the Free plan's rows a day). */
  rw?: number;
  /** Refused `unauthorized` at the Worker: the presented key's hash (storeRoute.ts keyHash). */
  kh?: string;
  rr?: number;
  /** A refusal's line (storeRoute.ts refusedReq): how many alike (key hash, action, status) it stands for, the ones since
   *  the last line folded into it. */
  same?: number;
}

interface Cursor { toArray(): unknown[]; rowsWritten?: number; rowsRead?: number }

/** `sql` with the rows its statements wrote and read counted (Durable Objects' cursors say so: `rowsWritten`, final
 *  once consumed; node:sqlite's don't, and count nothing). `take()`: the counts since the last take. */
export function countingSql<S extends { exec(q: string, ...b: Bind[]): Cursor }>(sql: S): { sql: S; take(): { rw: number; rr: number } } {
  let open: Cursor[] = [];
  const counted = { exec: (q: string, ...b: Bind[]) => {
    const c = sql.exec(q, ...b);
    open.push(c);
    return c;
  } } as unknown as S;
  return {
    sql: counted,
    take() {
      let rw = 0, rr = 0;
      for (const c of open) {
        rw += Number(c.rowsWritten) || 0;
        rr += Number(c.rowsRead) || 0;
      }
      open = [];
      return { rw, rr };
    }
  };
}

/** The record's refusal details that are a rule's name (store.ts), as tokens; anything else is just the code. */
const RULES: Record<string, string> = {
  'no such spend': 'no_such_spend', 'tent full': 'tent_full', 'layout full': 'layout_full', 'decor full': 'decor_full',
  owned: 'owned', 'pocket short': 'pocket_short', 'wallet short': 'wallet_short', 'no such repeat': 'no_such_repeat',
  'pack full': 'pack_full', 'pack owner': 'pack_owner', 'wedding full': 'wedding_full', 'wedding parent': 'wedding_parent', 'profile locked': 'profile_locked',
  'reward paid': 'reward_paid',
  // (a farm batch refused whole, by its first op's reason: contract/farm.ts farmRefusal)
  ...Object.fromEntries(FARM_REFUSALS.map((w) => [`farm ${w}`, w]))
};

/** One refusal as a rule: `<type>.<rule or code>`. */
function ruleOf(type: unknown, r: { error?: unknown; detail?: unknown }): string {
  const t = typeof type === 'string' && /^[a-z_]{1,16}$/.test(type) ? type : 'event';
  const rule = typeof r.detail === 'string' && Object.hasOwn(RULES, r.detail) ? RULES[r.detail] : String(r.error ?? 'refused');
  const w = `${t}.${rule}`;
  return isToken(w) ? w : t;
}

/** The record's reply to `text` and its `req` meta (`role`: who the key is, from the store's own check). */
export function apiWithMeta(core: StoreCore, text: string, roleOf: (key: unknown) => Who | null, rows?: () => { rw: number; rr: number }): { body: string; meta: ReqMeta } {
  const { body: parsed, bytes: inB, reply } = core.answer(text), r: Record<string, unknown> = reply;
  const body = JSON.stringify(r);
  const b = isRec(parsed) ? parsed : {};
  const action = (LOG_ACTIONS as readonly unknown[]).includes(b.action) ? String(b.action) : 'other';
  const meta: ReqMeta = { action, st: 'ok', role: roleOf(b.key), rid: isLogId(b.rid) ? b.rid : null, sid: isLogId(b.sid) ? b.sid : null, inB, outB: body.length };
  if (r.ok !== true) {
    meta.st = (LOG_STATUS as readonly unknown[]).includes(r.error) ? String(r.error) : 'unavailable';
    if (action === 'event') meta.why = ruleOf(b.type, r);
    if (action === 'ingest' && r.error === 'bad_request') meta.why = 'ingest.parse';
    // (finlog's refused field: its name only, finance.ts history)
    if (action === 'finlog' && r.error === 'bad_request') meta.why = `finlog.${typeof r.detail === 'string' && /^[a-z]{1,8}$/.test(r.detail) ? r.detail : 'body'}`;
    // (a calendar action's refusal: its detail when a word (calendar.ts: a draft's problem, `cap`, `stale`, `gone`,
    // `type`; cal_mark's `bad`), never a title or a name)
    if (action.startsWith('cal_') && r.error === 'bad_request') meta.why = `cal.${typeof r.detail === 'string' && /^[a-z]{1,8}$/.test(r.detail) ? r.detail : 'body'}`;
    const exc = core.lastError();
    if (meta.st === 'unavailable' && exc) meta.exc = exc;
  } else if (action === 'events' && Array.isArray(r.results)) {
    const results = r.results as { ok?: unknown; duplicate?: unknown; error?: unknown; detail?: unknown }[];
    const sent = Array.isArray(b.events) ? (b.events as unknown[]) : [];
    meta.n = results.length;
    meta.dup = results.filter((x) => x.ok === true && x.duplicate === true).length;
    const refused = results.map((x, i) => [x, i] as const).filter(([x]) => x.ok !== true);
    meta.rej = refused.length;
    // an event whose write threw (`unavailable` alone, store.ts events): its class
    const exc = core.lastError();
    if (exc) meta.exc = exc;
    if (refused.length) {
      const [x, i] = refused[0];
      meta.why = ruleOf(isRec(sent[i]) ? sent[i].type : undefined, x);
    }
  } else if (action === 'event' && r.duplicate === true) meta.dup = 1;
  else if (action === 'snapshot') {
    meta.pg = typeof b.page === 'number' ? b.page : 0;
    if (b.kinds === 'fin' || b.kinds === 'bank') meta.k = b.kinds;
  }
  else if (action === 'ingest') {
    meta.m = typeof r.metrics === 'number' ? r.metrics : 0;
    if (typeof r.skipped === 'number') meta.sk = r.skipped;
    if (Array.isArray(r.warnings)) meta.w = r.warnings.length;
  }
  const n = rows?.();
  if (n?.rw) meta.rw = n.rw;
  if (n?.rr) meta.rr = n.rr;
  return { body, meta };
}
