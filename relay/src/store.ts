// The record (docs/backend.md#the-record): metrics, events and the ingest audit in the store Durable Object's SQLite,
// free of the Workers runtime so it is unit-testable (test/store.test.ts runs it on node:sqlite). One API for the app
// and the Shortcut: `{key, action, ...}` → `{ok, ...}`.
//
// - `at` is the record's clock: strictly increasing (max(now, last + 1 ms)), shared by the rows of one ingest.
// - An event id is accepted once, forever (`ids`: a replaced event's id still dedupes a late retry).
// - A slot (app contract/record.ts eventSlot) holds one event: a later one of the same slot replaces it, so a tally or an
//   island day is one row per person and day (a tally's counts the larger of the two rows', entry by entry: they only
//   grow), a cosmetic pref one per person, a goal one per person and Tokyo day, a decoration one per item, a board
//   post, a meal entry, a repeat, a recipe and a custom food one per id (each one's latest op).
// - A `sell` or a `buy` (the shop, contract/shop.ts) is kept only when the sender's own rows cover it: their tallies'
//   catches less their sells (the pocket), their sells' かいがら less their buys (shopLedger), a piece bought once.
// - A `farm` batch (the field, contract/farm.ts) keeps the ops the field and the sender's pocket allow, a harvest at the
//   yield the record reckons; a `buy_starts` only what their かいがら cover. A `wet` day is the record's own (wetTick).
// - An `sg_reward` (英語すごろく's かいがら, contract/shop.ts) is a row of each recipient's ledger (its `to`), whoever sent
//   it: kept when it pays at least one of them (a game pays each once), refused `reward paid` when it pays none.
// - `since` is answered from the `at` index. A row that arrives out of `at` order (an admin `load` of rows older
//   than the record's) is marked `late` with its arrival time, and a poll also returns the late rows that arrived after
//   `since` (less LATE_MARGIN_MS), so no phone misses one.
// - The shared money (`fin_*`, finance.ts): members only (the guest neither reads nor writes it, nor hears of its
//   writes); each op kept also a row of the append-only `fin_log`, in its transaction.
import { parseShortcut } from './parse.ts';
import { auditNotes, auditRow } from './audit.ts';
import { eventSlot } from '../../app/src/lib/contract/record.ts';
import { validEvent } from '../../app/src/lib/contract/shopCheck.ts';
import { eventSubject, EVENTS_MAX, EVENT_TYPES, FIN_BASE_KEY, FIN_LINKED, FIN_NOT_CAT, FIN_STALE, GROUP_MAX, isActivityMetric, isId, isMetricKey, isPersonId, isWho, PROFILE_PREF_KEYS, SNAPSHOT_PAGE_MAX, type Fail, type RowsToday, type SnapshotRows, type PersonId, type Who } from '../../app/src/lib/contract/api.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { localDateAt, prevDay } from '../../app/src/lib/contract/tokyo.ts';
import { isRoomScope, scopeMayWrite } from '../../app/src/lib/contract/layout.ts';
import { isIslandDay } from '../../app/src/lib/contract/island.ts';
import { todoClean } from '../../app/src/lib/contract/todo.ts';
import { migrate, oldOf } from './todoMigrate.ts';
import { hikeClean } from '../../app/src/lib/contract/hike.ts';
import { HIKE_TRK_CHARS } from '../../app/src/lib/contract/hikeTrack.ts';
import { cleanText } from '../../app/src/lib/contract/board.ts';
import { isPackType, packClean } from '../../app/src/lib/contract/pack.ts';
import { isWedType, wedClean, WNOTE_DATA_CHARS } from '../../app/src/lib/contract/wedding.ts';
import { foodCustomOp, repeatNext } from '../../app/src/lib/contract/food.ts';
import { CALM_EVENTS } from '../../app/src/lib/contract/live-protocol.ts';
import { inbodyOf } from '../../app/src/lib/contract/bodyEst.ts';
import { PLACES_OPS, verifyAdmin } from './sign.ts';
import { errName } from './log.ts';
import { isLogId, scrubMsg } from '../../app/src/lib/contract/log.ts';
import { roleOfKey } from './auth.ts';
import { guestMayWrite, guestSees, rowsFor } from '../../app/src/lib/contract/guest.ts';
import { finBaseStale, finClean, finEntryOf } from '../../app/src/lib/contract/finance.ts';
import { finBankOf, linkAgrees } from '../../app/src/lib/contract/finBank.ts';
import { FIN_RULES_CHARS } from '../../app/src/lib/contract/finRules.ts';
import { unknownCat } from '../../app/src/lib/contract/finCats.ts';
import { isFinType, isOwnerType, ownerOfId, SNAPSHOT_KINDS, type FinType, type SnapshotKind } from '../../app/src/lib/contract/finSlot.ts';
import { FinCore } from './finance.ts';
import { saveName } from '../../app/src/lib/contract/roomSave.ts';
import { isExpiringRemoval, lateOp, tombCut } from '../../app/src/lib/contract/tomb.ts';
import { isShopEvent, rewardOf, type LedgerEvent } from '../../app/src/lib/contract/shop.ts';
import { gameWet } from '../../app/src/lib/contract/wet.ts';
import { backCovered } from '../../app/src/lib/contract/tally.ts';
import { ShareCore } from './share.ts';
import { CalCore, isCalAction } from './calendar.ts';
import { PlacesCore } from './places.ts';
import { LedgerStore } from './ledger.ts';
import { isShareAction, isShareKind } from '../../app/src/lib/contract/share.ts';
import { nightlyAges, PRUNE_BATCH, runNightly, type NightlyDeps } from './nightly.ts';
import { HIKE, IMG_KINDS, imgCheck, imgGc, imgGet, imgId, imgLoad, imgPut, imgRows, type ImgErr, type ImgKindName } from './img.ts';
import { unb64 } from './bytes.ts';
import { StoreBase, type HeldRow, type Reply, type StoreIO } from './storeBase.ts';
import { cursorOf, isPageSize, rowsPage, type Cursor, type Hide } from './storeRows.ts';
import { StoreBooks, FOOD_PARSE, isFoodType, type FoodType } from './storeBooks.ts';
import { StoreShop, walletsTouched } from './storeShop.ts';
import { StoreDump, IMG_DUMP_PAGE } from './storeDump.ts';
import { LOAD_TABLES, type ImportRows } from './dumpTables.ts';
import { type Bind, fail, type Rec, type Sql } from './sql.ts';
import { WindowCounter } from './limit.ts';
/** A share's kind as the log names it. */
const shareLogKind = (k: unknown): string => (isShareKind(k) ? k : 'other');
/** The share actions logged (`share` `op`): the changes, never a list or a read of visits. */
const SHARE_LOG_OPS: Partial<Record<string, 'make' | 'set' | 'del' | 'clear'>> = { share_make: 'make', share_set: 'set', share_del: 'del', share_clear: 'clear' };

export { FIN_LOG_TOUCH, keepMetrics, METRICS_TOUCH, SCHEMA_V } from './storeSchema.ts';
export { LATE_MARGIN_MS } from './storeRows.ts';

export const RATE_PER_MINUTE = 120;
/** A snapshot's later pages (`after`) per key per minute: their own budget, so a cold fetch of a big record (a page
 *  each SNAPSHOT_PAGE rows) never spends the writes'. */
export const PAGES_PER_MINUTE = 600;
const MAX_EVENT_DATA_CHARS = 20_000;
const UPLOADS_SHOWN = 20;
/** The ingest audit keeps this long (ms): each ingest lets older rows go. */
const UPLOADS_KEEP_MS = 60 * 86_400_000;
/** The newest `at` of a removal let go (tombPrune), and the mark on a snapshot's `rev` for a `since` before it; the
 *  `at` its look through the removals has reached (its cursor). */
const TOMB_META = 'tomb_cut', TOMB_REV = '~t', TOMB_SCAN = 'tomb_scan';
/** The admin ops taken once per signature (a replay within the window would restore, start an epoch or purge again). */
const ADMIN_ONCE = ['restore', 'rev', 'logpurge'];
/** How long their signatures are remembered: past the signature's own window (±5 minutes) on both sides. */
const ADMIN_SEEN_MS = 10 * 60_000;
const utf8 = new TextEncoder();

/** An event's `group` in an `events` batch (store.ts group), or null. */
const groupOf = (e: unknown): string | null => (isRec(e) && isId(e.group) ? e.group : null);
/** An island day's row as sent (contract/island.ts isIslandDay, its shape) for a day before yesterday (Tokyo). */
const islandDayPast = (d: Rec, now: number): boolean => isIslandDay(d) && d.date < prevDay(localDateAt(now));
/** The island's snapshot (no `kinds`) as `me` gets it: rowsFor's rows (contract/guest.ts: its audience rule, everyone's),
 *  never an owner row (contract/finSlot.ts SNAPSHOT_KINDS: only the desk's `bank` carries one, its owner's). */
function islandRows(me: Who, rows: SnapshotRows): SnapshotRows {
  const r = rowsFor(me, rows);
  return r.events.some((e) => isOwnerType(e[3])) ? { ...r, events: r.events.filter((e) => !isOwnerType(e[3])) } : r;
}
/** The rows the island's snapshot never sends `me` (islandRows leaves them out), for rowsPage to skip as it reads:
 *  everyone's owner rows; the guest's metrics and events rowsFor drops (a member's metrics all theirs). */
const hiddenFrom = (me: Who): Hide => ({
  m: (r) => me === 'G' && rowsFor(me, { metrics: [r], events: [] }).metrics.length === 0,
  e: (r) => isOwnerType(r[3]) || rowsFor(me, { metrics: [], events: [r] }).events.length === 0
});
/** Thrown to roll a group's transaction back (store.ts group). */
class GroupRefused extends Error {}
/** A keep's refusal after its judge's drops ran: thrown so the transaction takes them back (keep). */
class KeepRefused extends Error {
  constructor(readonly reply: Reply) {
    super('refused');
  }
}

/**
 * The record's API: requests routed and checked here, its parts kept apart: the shared clock, meta and writes
 * (storeBase.ts), the rows read in `at` order (storeRows.ts), each feature's rules (storeBooks.ts), the かいがら and the
 * field (storeShop.ts), the load and the dump (storeDump.ts).
 */
export class StoreCore {
  private rate = new WindowCounter<Who>(60_000);
  private pages = new WindowCounter<Who>(60_000);
  private exc: string | null = null;
  /** The request's page session (its body's `sid`): an event's notice carries it, so that page alone skips it. */
  private sid: string | undefined;

  private readonly io: StoreIO;
  private readonly base: StoreBase;
  /** The per-feature rules (storeBooks.ts): the ops judged against their slots, the caps' counts; `decorcheck`. */
  readonly books: StoreBooks;
  /** The shop and the stored ledger's writes (storeShop.ts): the field, the wallets, the checks and prunes. */
  readonly shop: StoreShop;
  /** The load and the dump (storeDump.ts): `load`, `counts`, `dump`, the backup's text. */
  readonly dumper: StoreDump;
  /** 共有リンク (share.ts): the members' actions, the visitor's read, the sweep. */
  readonly share: ShareCore;
  /** 予定調整カレンダー (calendar.ts): the members' actions, a calendar's data and marks. */
  readonly cal: CalCore;
  /** 行きたい場所 (places.ts): the list's rows, the ticks' writes, `GET /places`. */
  readonly places: PlacesCore;
  /** The stored ledger (ledger.ts): each person's parts, the ops' log. */
  readonly ledger: LedgerStore;
  /** The shared money (finance.ts): its log, its snapshot, pairing, the nightly check, the import. */
  readonly fin: FinCore;
  /** Today's rows written as the log says them (storeObject.ts apiMeta, before a keyed `health` or a bulk `events`;
   *  null: not asked, or the log not answering), and whether they are past the write guard's share (log.ts writes; the
   *  log not answering: true, as for the optional work): a bulk write is refused then. */
  rowsToday: RowsToday | null = null;
  writesShed = false;

  constructor(io0: StoreIO) {
    const base = (this.base = new StoreBase(io0));
    const io = (this.io = base.io);
    this.books = new StoreBooks(base);
    // (a part or the field unreadable: told once a request per place, as rowRec's)
    this.ledger = new LedgerStore(io.sql, (where) => {
      if (base.told.has(where)) return;
      base.told.add(where);
      io.corrupt?.(where);
    });
    this.places = new PlacesCore({ sql: io.sql, tx: io.tx, now: io.now, meta: (k) => base.meta(k), setMeta: (k, v) => base.setMeta(k, v) });
    this.share = new ShareCore({
      sql: io.sql, tx: io.tx, now: io.now, meta: (k) => base.meta(k), setMeta: (k, v) => base.setMeta(k, v), rec: (d, w) => base.rowRec(d, w),
      // (a `trips` link's snapshot: the packing query alone, its four event types; built again when they change; a
      // `calendar` link's: its calendar's rows)
      source: { pack: (trip) => this.books.packBook(trip), calendar: (id) => this.cal.data(id) },
      mark: (cal, m, c) => this.cal.apply(cal, m, c, true),
      himg: (id) => this.imgGet('hike', id),
      kv: io.kv, dayMax: io.shareDayMax,
      log: (e, d) => io.log?.(e, d)
    });
    this.cal = new CalCore({ sql: io.sql, tx: io.tx, now: io.now, shares: this.share.cal, log: (e, d) => io.log?.(e, d) });
    this.shop = new StoreShop(base, this.ledger);
    this.fin = new FinCore(base);
    this.dumper = new StoreDump(base, this.books, this.shop, this.share, this.places, this.ledger, this.fin, this.cal);
    this.rules = this.keepRules();
  }

  /** The schema's version (the migrations run): `counts` says it. */
  schemaV(): number {
    return this.base.schemaV();
  }
  /** The data revision (docs/backend.md#revision): an epoch, changed only when the record is rebuilt (an import over it, a restore). */
  rev(): string {
    return this.base.rev();
  }
  /** Start a new epoch: every phone drops its cache and fetches everything, at once when it is open (the notice). */
  bumpRev(): string {
    return this.base.bumpRev();
  }
  /** The newest `at` in the record (for a notice after an import), or null. */
  newestAt(): string | null {
    return this.base.newestAt();
  }

  /** Within the key's minute: RATE_PER_MINUTE requests, and apart from them PAGES_PER_MINUTE snapshot pages after
   *  the first (`page`: a later page's). */
  private underRateLimit(me: Who, page = false): boolean {
    return (page ? this.pages : this.rate).hit(me, this.io.now()) <= (page ? PAGES_PER_MINUTE : RATE_PER_MINUTE);
  }

  /** Set while a restore is under way (storeObject.ts restore): every request is `unavailable` (the phones retry) until
   *  the object restarts on the bookmark, so nothing is acknowledged that the restore then drops. In memory only: the
   *  restart is its end. */
  private frozen = false;

  /** A restore begins (before its bookmark is set): no request is answered but `unavailable` from now on. */
  freeze(): void {
    this.frozen = true;
  }

  /** The restore didn't go ahead (its bookmark refused): requests are answered again. */
  thaw(): void {
    this.frozen = false;
  }

  /** An API request's parsed body (`bytes`: its size, for the audit). Never throws. */
  handle(body: unknown, bytes: number): Reply {
    this.exc = null;
    this.base.told.clear();
    this.sid = isRec(body) && isLogId(body.sid) ? body.sid : undefined;
    if (this.frozen) return fail('unavailable', 'restoring');
    try {
      return this.route(body, bytes);
    } catch (e) {
      return this.caught(e);
    }
  }

  /** A request's or a write's throw: `unavailable`, its class kept (lastError) and on the console with its scrubbed
   *  message only (a message can quote the body: docs/ops/observability.md). */
  private caught(e: unknown): Fail {
    this.exc = errName(e);
    console.error('store', this.exc, scrubMsg(e instanceof Error ? e.message : ''));
    return fail('unavailable');
  }

  /** The class of what the last request threw (its `unavailable`), or null: the log's `req` (reqMeta.ts). */
  lastError(): string | null {
    return this.exc;
  }

  /** An `/api` body as sent: the body parsed (undefined: none, or not JSON: `bad_request`), its size in bytes and the
   *  reply. Never throws. */
  answer(text: string): { body: unknown; bytes: number; reply: Reply } {
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    const bytes = utf8.encode(text).length;
    return { body, bytes, reply: body === undefined ? fail('bad_request') : this.handle(body, bytes) };
  }

  /** An `/api` body as sent → its JSON reply (answer). Never throws. */
  handleText(text: string): string {
    return JSON.stringify(this.answer(text).reply);
  }

  /** A signed `/admin` body: its `{op, ...}`, or the status and reply refusing it. */
  async signedOp(text: string, t: string | null, sig: string | null): Promise<{ op: Rec; by: 'admin' | 'places' } | { status: number; body: string }> {
    const by = await verifyAdmin(this.io.keys, t, sig, text, this.io.now());
    if (!by) return { status: 401, body: 'unauthorized' };
    let o: unknown;
    try {
      o = JSON.parse(text);
    } catch {
      return { status: 400, body: 'bad request' };
    }
    if (!isRec(o) || typeof o.op !== 'string') return { status: 400, body: 'bad request' };
    // PLACES_KEY's signature: its few ops only, each signature once
    if (by === 'places' && !PLACES_OPS.includes(o.op)) return { status: 403, body: 'forbidden' };
    if ((by === 'places' || ADMIN_ONCE.includes(o.op)) && sig && !this.firstSeen(sig)) return { status: 409, body: 'replayed' };
    return { op: o, by };
  }

  /** Whether a one-shot admin op's signature is new (and remember it; the old ones let go). */
  private firstSeen(sig: string): boolean {
    return this.io.tx(() => {
      const now = this.io.now();
      this.io.sql.exec('DELETE FROM admin_seen WHERE t < ?', now - ADMIN_SEEN_MS);
      if (this.io.sql.exec('SELECT 1 AS x FROM admin_seen WHERE sig = ?', sig).toArray().length) return false;
      this.io.sql.exec('INSERT INTO admin_seen (sig, t) VALUES (?, ?)', sig, now);
      return true;
    });
  }

  /** The admin `load {rows}`: rows that already have their `at` (a dump's), by the record's rules. */
  load(o: Rec): Record<string, unknown> {
    const rows = o.rows;
    if (!isRec(rows) || !LOAD_TABLES.every((k) => rows[k] === undefined || Array.isArray(rows[k]))) return { ok: false, error: 'bad_request' };
    // a dump's ledger rows over a ledger the record holds: refused whole, nothing written (an older dump's
    // would put every balance, seq and piece back, the phones' higher seqs hiding it, a blank part zeroing one); the
    // same rows again (a chunk retried) taken, and a ledger of seeds alone (every part empty: a fresh record's after
    // its nightly check) is none held; `force` (a restore drill) takes any. (The log's rows go once each; ledger_only
    // is a one-way mark.)
    const blank = (v: unknown): boolean => v === '[]' || v === '{"h":0,"p":[]}';
    const held = this.ledger.rows(), sent = Array.isArray(rows.ledger) ? (rows.ledger as unknown[]) : [];
    const key = (r: unknown) => JSON.stringify(r);
    const same = sent.length === held.length && held.every((h) => sent.some((r) => key(r) === key(h)));
    const ledgerPart = sent.length > 0 && held.some((r) => !blank(r[4])) && !same;
    if (ledgerPart && o.force !== true) return { ok: false, error: 'bad_request', detail: 'ledger held' };
    const r = this.dumper.import(rows as ImportRows);
    if (r.metrics + r.events) this.base.tellAll();
    // (rows that never went through keep(): the held snapshots built again when next asked)
    if (r.events) this.share.loaded();
    return { ok: true, ...r, ...(ledgerPart && o.force === true ? { forced: true } : {}) };
  }

  private route(body: unknown, bytes: number): Reply {
    if (!isRec(body)) return fail('bad_request');
    // (`schema_v`: the migrations run, relay.yml's post-deploy check against schemaV.ts)
    // (`schema_ok`: the migrations it ran are the code's, storeBase.ts migrate; a bare boolean, no ids)
    if (body.action === 'health' && body.key === undefined) return { ok: true, build: this.io.build ?? 'dev', schema_v: this.schemaV(), schema_ok: this.base.schemaOk };
    // a pairing code redeemed by a device that has no key yet (finPair.ts redeem: its own rate, its own refusals)
    if (body.action === 'pairredeem') return this.fin.pair.redeem(body, bytes);
    const me = roleOfKey(body.key, this.io.keys);
    if (!me) return fail('unauthorized');
    // (a money page reads every money row: a request's budget, not a page's, FinCore rows)
    if (!this.underRateLimit(me, body.action === 'snapshot' && body.page !== undefined && body.after !== undefined && body.kinds === undefined)) return fail('busy');
    // the guest (docs/backend.md#the-guest): no Health data in, no audit to read (the uploads hold the members' bodies)
    if (me === 'G' && (body.action === 'ingest' || body.action === 'uploads')) return fail('forbidden');
    // the money is the members' (contract/finSlot.ts FIN_AUDIENCE): no pairing code for the guest, no money's snapshot
    if (me === 'G' && (body.action === 'paircode' || body.action === 'finlog' || (body.action === 'snapshot' && body.kinds !== undefined))) return fail('forbidden');
    if (isShareAction(body.action)) return this.shareAct(me, body.action, body);
    if (isCalAction(body.action)) return this.cal.api(me, body.action, body);
    switch (body.action) {
      case 'ingest': return this.ingest(me as PersonId, body, bytes);
      case 'event': return this.event(me, body);
      case 'events': return this.events(me, body);
      case 'snapshot': return this.snapshot(me, body);
      case 'uploads': return this.uploads(me);
      case 'whoami': return { ok: true, me, build: this.io.build ?? 'dev' };
      // a member's or the guest's: the record's and today's rows written (the bulk tools' estimate, contract/api.ts bulkOver)
      case 'health': {
        const r = this.rowsToday;
        return { ok: true, build: this.io.build ?? 'dev', schema_v: this.schemaV(), ...(r ? { rows: { n: r.n, cap: r.cap, shedPct: r.shedPct } } : {}) };
      }
      case 'paircode': return this.fin.pair.mint(me as PersonId);
      case 'finlog': return this.fin.history(me as PersonId, body);
      default: return fail('bad_request');
    }
  }

  /** A share action (share.ts), its make or change logged (`share`: never the token or the id). */
  private shareAct(me: Who, action: Parameters<ShareCore['api']>[1], body: Rec): Reply {
    const t0 = this.io.now();
    const r = this.share.api(me, action, body);
    const op = SHARE_LOG_OPS[action];
    if (op) {
      const why = r.detail === 'cap' || r.detail === 'live' ? r.detail : 'bad';
      // (a 削除 knows no kind: its link's gone; 全部削除 says how many)
      const kind: Record<string, string> = op === 'del' || op === 'clear' ? {} : { kind: shareLogKind((r.row as { kind?: string } | undefined)?.kind ?? body.kind) };
      this.io.log?.('share', { op, ...kind, ok: r.ok, ...(r.ok ? {} : { why }), ...(op === 'clear' && typeof r.n === 'number' ? { n: r.n } : {}), ms: this.io.now() - t0 });
    }
    return r;
  }

  // ---------------------------------------------------------------- reads

  private snapshot(me: Who, body: Rec): Reply {
    let since = '';
    if (typeof body.since === 'string' && body.since) {
      const ms = Date.parse(body.since);
      if (Number.isNaN(ms)) return fail('bad_request');
      since = new Date(ms).toISOString();
    } else if (body.since !== undefined && body.since !== null && body.since !== '') return fail('bad_request');
    // paged (`page`: rows at most, `after`: the last page's `next`); without `page` one page of SNAPSHOT_PAGE_MAX, never
    // the whole record in one call (every caller pages since 2026-11-05, the money's since 12-05; no `pg` 0 in the log)
    let page: { limit: number; after: Cursor | null } = { limit: SNAPSHOT_PAGE_MAX, after: null };
    if (body.page !== undefined) {
      const after = body.after === undefined ? null : cursorOf(body.after);
      if (!isPageSize(body.page) || after === undefined) return fail('bad_request');
      page = { limit: body.page, after };
    } else if (body.after !== undefined) return fail('bad_request');
    // the stored field's `seq` the phone holds (0: none; absent: an app from before 2026-11-25, by `since` alone)
    if (body.fseq !== undefined && !(Number.isInteger(body.fseq) && (body.fseq as number) >= 0)) return fail('bad_request');
    const fseq = body.fseq as number | undefined;
    // the epoch the phone's cache is in (`rev`): another, and a `since` read is the
    // head alone, its rows never read (the phone fetches everything: they'd be thrown away, ~3k rows after a restore)
    if (body.rev !== undefined && !(typeof body.rev === 'string' && body.rev.length <= 64)) return fail('bad_request');
    // the money's rows alone (`kinds`: `fin` the members' types, `bank` the caller's own bank lines: contract/finSlot.ts
    // SNAPSHOT_KINDS; members only, route): no metrics, wallets or ledgers. A kind picks the rows; rowsFor still decides each
    if (body.kinds !== undefined && !(typeof body.kinds === 'string' && Object.hasOwn(SNAPSHOT_KINDS, body.kinds))) return fail('bad_request');
    // every row but, for the guest, the body data (contract/guest.ts rowsFor)
    // (the stored ledgers' parts changed after `since`, all on a first fetch, ledger.ts, the かいがら among them (`hp`,
    // the phones' only number for it): on a paged fetch's last page, read with its rows, so a part is never older than a
    // row the fetch brought; always there, if empty: a reply without it is an older relay's, and the phones fold the rows)
    const ledgers = (): Rec => {
      // (and the stored field, when it changed since or isn't the one the phone holds, `fseq`: ledger.ts fieldWire)
      const field = this.ledger.fieldWire(since, fseq);
      return { ledgers: this.ledger.wire(undefined, since), ...(field ? { field } : {}) };
    };
    // (`now`, the phone's next `since`, taken on the record's clock: the next write's `at` is after it (nextAt). A plain
    // io.now() could be handed to a write in the same ms, and a poll since it (`at > since`) would never bring that row)
    const head = () => ({ ok: true, me, now: new Date((this.base.lastAt = Math.max(this.base.lastAt, this.io.now()))).toISOString(), rev: this.base.rev() });
    // a cache from before a removal let go (tombPrune) may still hold its item: another `rev`, so the phone fetches
    // everything (an older build too: it starts over on any rev but its cache's)
    const cut = this.base.meta(TOMB_META);
    if (since && cut && since < cut) return { ...head(), rev: `${this.base.rev()}${TOMB_REV}`, rows: { metrics: [], events: [] } };
    if (since && body.rev !== undefined && body.rev !== this.base.rev() && body.kinds === undefined) return { ...head(), rows: { metrics: [], events: [] } };
    if (body.kinds !== undefined) {
      const kind = body.kinds as SnapshotKind;
      // (`bank`: read by person, the caller's own: never another's row read, then dropped)
      const f = this.fin.rows(since, page.after, page.limit, SNAPSHOT_KINDS[kind], kind === 'bank' ? (me as PersonId) : null);
      return { ...head(), rows: rowsFor(me, { metrics: [], events: f.events }), ...(f.next ? { next: f.next } : {}) };
    }
    // (a page skips the rows it never sends in the read, so its `next` is the last row it was sent: never a hidden
    // row's place, storeRows.ts rowsPage `hide`)
    const p = rowsPage(this.io.sql, since, page.after, page.limit, hiddenFrom(me));
    return { ...head(), rows: islandRows(me, p.rows), ...(p.next ? { next: p.next } : {}), ...(p.next ? {} : ledgers()) };
  }

  private uploads(me: Who): Reply {
    const rows = this.io.sql.exec<{ at: string; status: string; bytes: number; notes: string }>(
      'SELECT at, status, bytes, notes FROM uploads WHERE person = ? ORDER BY seq DESC LIMIT ?', me, UPLOADS_SHOWN
    ).toArray().map((r) => ({ at: r.at, status: r.status, bytes: r.bytes, notes: r.notes }));
    return { ok: true, rows };
  }

  // ---------------------------------------------------------------- ingest

  /** The Shortcut's health body (parse.ts): each value that differs from its day's latest row is appended. */
  private ingest(me: PersonId, body: Rec, bytes: number): Reply {
    let parsed: ReturnType<typeof parseShortcut>;
    try {
      parsed = parseShortcut(body);
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      this.io.tx(() => this.audit(auditRow(this.base.nextAt(), me, 'error', bytes, msg, body)));
      return fail('bad_request', msg);
    }
    let added: { n: number; at: string | null; act: boolean };
    try {
      added = this.ingestRows(me, parsed, bytes, body);
    } catch (err) {
      // the run rolled back, its audit row with it: an `error` row of its own after, so the failure is seen
      // (`unavailable`, the Shortcut's next run sends it again)
      this.io.tx(() => this.audit(auditRow(this.base.nextAt(), me, 'error', bytes, `not saved: ${errName(err)}`, body)));
      throw err;
    }
    // (the guest hears of it only when it brought rows the guest sees: room.ts guestNotice)
    if (added.at) this.io.notify({ what: 'ingest', who: me, at: added.at, rev: this.base.rev() }, added.act);
    return {
      ok: true, metrics: added.n,
      ...(parsed.skipped ? { skipped: parsed.skipped } : {}),
      ...(parsed.warnings.length ? { warnings: parsed.warnings } : {})
    };
  }

  /** An ingest's rows and its audit row, in one transaction. */
  private ingestRows(me: PersonId, parsed: ReturnType<typeof parseShortcut>, bytes: number, body: Rec): { n: number; at: string | null; act: boolean } {
    return this.io.tx(() => {
      const at = this.base.nextAt();
      // Apple Health's current total is the truth: a day's value is its latest row, and a different one is appended
      // (up or down). Read from metrics_latest over the body's days only (one row a day and metric, never the history).
      const latest = new Map<string, number>();
      const days = parsed.metrics.map((m) => m.date).sort();
      if (days.length) {
        const rows = this.io.sql.exec<{ date: string; metric: string; value: number }>(
          'SELECT date, metric, value FROM metrics_latest WHERE person = ? AND date >= ? AND date <= ?', me, days[0], days[days.length - 1]
        ).toArray();
        for (const r of rows) latest.set(`${r.date}|${r.metric}`, r.value);
      }
      // a past Tokyo day never drops to 0 from a value above it: a run that read nothing (Health locked, Fill
      // Missing's 0 for every day) would rewrite the history; today may still go down to 0
      const today = localDateAt(this.io.now());
      let n = 0, zeros = 0, act = false;
      for (const m of parsed.metrics) {
        const k = `${m.date}|${m.metric}`;
        if (latest.get(k) === m.value) continue;
        if (m.value === 0 && m.date < today && (latest.get(k) ?? 0) > 0) {
          // held, never thrown away (the user's rule: keep all Health data): apart from the history, never served,
          // the admin's to promote (heldRows, promoteHeld)
          this.base.hold(me, m.date, m.metric, m.value, at, 1, null);
          zeros++;
          continue;
        }
        latest.set(k, m.value);
        this.base.addMetric(at, me, m.date, m.metric, m.value, null);
        n++;
        act ||= isActivityMetric(m.metric);
      }
      const notes = [zeros ? `${zeros} past zeros held` : '', auditNotes(parsed)].filter(Boolean).join('; ');
      this.audit(auditRow(at, me, parsed.skipped ? 'partial' : 'ok', bytes, notes, body));
      return n ? { n, at, act } : { n, at: null, act };
    });
  }

  /** The admin's `promote {person, date, metric, value?}`: a held value made a row of `metrics` (the day's latest
   *  now, as an ingest's), the held row kept with its mark. `value`: which, when more than one is held (else the
   *  last seen). */
  promoteHeld(o: Rec): Record<string, unknown> {
    if (!isPersonId(o.person) || typeof o.date !== 'string' || !isMetricKey(o.metric) || (o.value !== undefined && typeof o.value !== 'number')) return fail('bad_request');
    const { person, date, metric } = o as { person: PersonId; date: string; metric: string };
    const r = this.io.tx(() => {
      const h = this.io.sql.exec<{ value: number }>(
        `SELECT value FROM metrics_held WHERE person = ? AND date = ? AND metric = ?${o.value !== undefined ? ' AND value = ?' : ''} ORDER BY last DESC LIMIT 1`,
        ...([person, date, metric, ...(o.value !== undefined ? [o.value as number] : [])] as Bind[])
      ).toArray()[0];
      if (!h) return fail('bad_request', 'nothing held');
      const cur = this.io.sql.exec<{ value: number }>('SELECT value FROM metrics_latest WHERE person = ? AND date = ? AND metric = ?', person, date, metric).toArray()[0];
      if (cur && cur.value === h.value) return fail('bad_request', 'is the latest');
      const at = this.base.nextAt();
      this.base.addMetric(at, person, date, metric, h.value, null);
      this.io.sql.exec('UPDATE metrics_held SET promoted = ? WHERE person = ? AND date = ? AND metric = ? AND value = ?', at, person, date, metric, h.value);
      return { ok: true as const, at, value: h.value };
    });
    if (r.ok) this.io.notify({ what: 'ingest', who: person, at: (r as { at: string }).at, rev: this.base.rev() }, isActivityMetric(metric));
    return r;
  }

  /** An ingest's audit row, and the rows older than UPLOADS_KEEP_MS let go (the (at, person) key's index). */
  private audit(r: readonly unknown[]): void {
    this.base.addUpload(r);
    this.io.sql.exec('DELETE FROM uploads WHERE at < ?', new Date(this.io.now() - UPLOADS_KEEP_MS).toISOString());
  }

  // ---------------------------------------------------------------- events

  private event(me: Who, body: Rec): Reply {
    this.ledger.written.clear();
    const r = this.keep(me, body);
    // (the guest never hears of a row it doesn't get, the money's or a からだ goal: room.ts guestNotice)
    // (an owner row's write only its owner's devices: room.ts notify `to`)
    if (r.ok && r.at) this.notifyEvents(me, r.at, calmType(body.type), guestSees(String(body.type), isRec(body.data) ? body.data : {}), isOwnerType(body.type));
    const { at: _at, ...reply } = r;
    return { ...reply, ...this.moved(walletsTouched(me, [body]), body.type === 'farm') };
  }

  /** `me`'s events kept, the last at `at`, to the open phones: the sender's session (`sid`: its own phone skips it),
   *  `calm` when the island draws none of them, the guest told only when it sees one (`forG`), only `me`'s devices for
   *  owner rows alone (`ownerOnly`: room.ts notify `to`). */
  private notifyEvents(me: Who, at: string, calm: boolean, forG: boolean, ownerOnly: boolean): void {
    this.io.notify({ what: 'event', who: me, at, rev: this.base.rev(), ...(this.sid ? { sid: this.sid } : {}), ...(calm ? { calm: true } : {}) }, forG ? undefined : false, ownerOnly ? me : undefined);
  }

  /** The stored ledger parts a reply carries (the かいがら: each touched person's `hp`), read after the commit: one that throws (a damaged row) is
   *  left out, told to the log (store.corrupt `shop`), never turning what was kept into `unavailable` (the phone
   *  refetches them with its next snapshot). */
  private moved(touched: ReadonlySet<Who>, farm: boolean): Rec {
    try {
      return this.shop.ledgersMoved(touched, farm);
    } catch {
      this.io.corrupt?.('shop');
      return {};
    }
  }

  /**
   * `events: [{id, type, data, group?}, …]` (≤ EVENTS_MAX; one group alone ≤ GROUP_MAX), kept in order, each as `event` would: `{ok, results}`, one
   * per event (`{id, ok, duplicate?, at?}` or `{id, ok: false, error, detail?}`), `at` the stored row's. One notice for
   * the lot. An event whose write throws is `unavailable` alone (nothing of it kept), never the batch. A `group` (the
   * shop's ぜんぶ: one id, its events side by side) is all or none, in one transaction (`group`).
   */
  private events(me: Who, body: Rec): Reply {
    const list = body.events;
    // (one group alone may be up to GROUP_MAX: a room's whole change, all or none)
    const oneGroup = Array.isArray(list) && list.length <= GROUP_MAX && !!groupOf(list[0]) && list.every((e) => groupOf(e) === groupOf(list[0]));
    if (!Array.isArray(list) || !list.length || (list.length > EVENTS_MAX && !oneGroup)) return fail('bad_request');
    // a bulk write (a group past EVENTS_MAX: the desk's import, a tool's) waits past the write guard's share; a
    // phone's batches (EVENTS_MAX at most) never do
    if (list.length > EVENTS_MAX && this.writesShed) return fail('budget');
    this.ledger.written.clear();
    let last: string | null = null, calm = true, forG = false, ownerOnly = true;
    const results: (Reply & { id: string | null })[] = [];
    for (let i = 0; i < list.length; ) {
      const g = groupOf(list[i]);
      let j = i + 1;
      while (g && j < list.length && groupOf(list[j]) === g) j++;
      const part = list.slice(i, j);
      const rs = g ? this.group(me, part) : [this.keepOne(me, part[0])];
      for (const [k, r] of rs.entries()) {
        const e = part[k];
        if (r.ok && r.at) (last = r.at), (calm &&= isRec(e) && calmType(e.type)), (forG ||= isRec(e) && guestSees(String(e.type), isRec(e.data) ? e.data : {})), (ownerOnly &&= isRec(e) && isOwnerType(e.type));
        const { at, ...rest } = r;
        results.push({ id: isRec(e) && typeof e.id === 'string' ? e.id : null, ...rest, ...(at ? { at } : {}) });
      }
      i = j;
    }
    // (owner rows alone, a member's bank lines: only that member's devices hear of it, room.ts notify `to`)
    if (last) this.notifyEvents(me, last, calm, forG, ownerOnly);
    // (the ledger parts the batch may have moved, kept or refused: a phone keeps each one's highest `seq`)
    return { ok: true, results, ...this.moved(walletsTouched(me, list), list.some((e) => isRec(e) && e.type === 'farm')) };
  }

  /** One event of a batch kept as `keep` would; a write that throws is `unavailable` (its transaction rolled back, its
   *  id still free for a retry). Its class only is logged (a message can quote the body). */
  private keepOne(me: Who, e: unknown, tx?: <R>(fn: () => R) => R): Reply & { at?: string } {
    try {
      return isRec(e) ? this.keep(me, e, tx) : fail('bad_request');
    } catch (err) {
      return this.caught(err);
    }
  }

  /**
   * A group's events (the shop's ぜんぶ かう: one `buy` a piece) kept all or none, in one transaction: a retry of a
   * group kept is each a duplicate; a buy of a piece the sender has already (their other phone got there first) is
   * refused `owned` alone and costs nothing, the rest kept; any other refusal (`wallet short`: their かいがら spent
   * meanwhile) or a write that throws rolls the lot back, that one answered as it was and the others `group`
   * (`unavailable` for a throw: the phone sends them all again). The money's ops of a group share one fin_log `g`: its
   * first event's id (an id is taken once, so a group's never names another's), their rows contiguous in `seq`.
   */
  private group(me: Who, part: readonly unknown[]): (Reply & { at?: string })[] {
    const out: (Reply & { at?: string })[] = [];
    const first = part[0], batch = isRec(first) && isId(first.id) ? first.id : null;
    let bad: { i: number; r: Reply } | null = null;
    try {
      this.io.tx(() => {
        for (const [i, e] of part.entries()) {
          const r = isRec(e) ? this.keep(me, e, (fn) => fn(), batch) : fail('bad_request');
          if (!r.ok && !(r.error === 'bad_request' && r.detail === 'owned')) {
            bad = { i, r };
            throw new GroupRefused();
          }
          out.push(r);
        }
      });
    } catch (err) {
      if (!(err instanceof GroupRefused)) {
        const f = this.caught(err);
        return part.map(() => f);
      }
    }
    const b = bad as { i: number; r: Reply } | null;
    return b ? part.map((_, i) => (i === b.i ? b.r : fail('bad_request', 'group'))) : out;
  }

  /**
   * Each event type's own part of keep (KeepRule): its data cleaned as the phone keeps it, its own cap, its judgement
   * against what the record holds, what it reads of its slot before its row goes in, and what follows the row.
   */
  private readonly rules: Partial<Record<string, KeepRule>>;
  private keepRules(): Partial<Record<string, KeepRule>> {
    const books = this.books, shop = this.shop, base = this.base;
    const each = (pred: (t: string) => boolean, r: KeepRule) => Object.fromEntries(EVENT_TYPES.filter(pred).map((t) => [t, r]));
    // the stored ledger (storeShop.ts): each ledger an op moves seeded before its row is in (ledgerReady); the kept row
    // into them after (ledgerNote: a tally's or a give-back's growth is the kept row less the one it replaces)
    const ledger = (who: (c: KeepCtx, j: Judged) => readonly Who[], tally = false): Pick<KeepRule, 'prior' | 'note'> => ({
      prior: (c, slot, j) => {
        const was = tally && slot ? books.slotTally(slot) : null;
        for (const w of who(c, j)) shop.ledgerReady(w);
        return { was };
      },
      note: (c, n, p) => shop.ledgerNote(c.me, c.id, n.at, c.type, n.kept, (p.was as Record<string, number> | null) ?? null, n.j.rewardTo ?? [], n.j.farm ?? null)
    });
    const me = (c: KeepCtx) => [c.me];
    const mine = ledger(me);
    // a trip's packing list (each person only their own ticks; the trip's cap: contract/pack.ts PackBook) or the
    // wedding board (a subtask only under a task held, the cap: contract/wedding.ts WedBook): an op beaten by the one
    // held is acknowledged; kept as the rules keep it (a note saved over one it wasn't edited from carries that one);
    // やること's items (anyone's, the cap: contract/todo.ts TodoBook); トレイル's hikes (anyone's: a removal drops its
    // track, the cap: contract/hike.ts HikeBook)
    const book = (kind: string, target: (c: KeepCtx) => { v: 'append'; row: { op: unknown }; drop: string[] } | { v: string }) => (c: KeepCtx): Reply | Judged => {
      const v = target(c);
      if (v.v !== 'append') return v.v === 'stale' ? base.stale(c.id) : fail('bad_request', `${kind} ${v.v}`);
      const a = v as { row: { op: unknown }; drop: string[] };
      return { kept: JSON.stringify(a.row.op), drop: a.drop };
    };
    const wed: KeepRule = { clean: (d, t) => wedClean(t as Parameters<typeof wedClean>[0], d), judge: book('wedding', (c) => books.wedTarget(c.me, c.type, c.data)) };
    const fin: KeepRule = {
      // the shared money's texts: one clean line each (contract/finance.ts finClean)
      clean: (d, t) => finClean(t as Parameters<typeof finClean>[0], d),
      // the money's write rules, from the slot as it is (in this transaction: a group's earlier op seen); its log
      // (finance.ts note) the slot's data before this op
      prior: (c, slot) => {
        const was = slot ? base.slotRow(slot)?.data ?? null : null;
        // (the slot's data parsed once, for the base and the write rules)
        const held = was === null ? null : this.base.rowRec(was, 'fin');
        // an edit made over a copy the slot has moved on from (`base`: the entry or cost it was made over):
        // refused, never a silent revert of another phone's change; without one (an older app's) as before
        if (finBaseStale(c.type, held, c.base)) return { refuse: fail('bad_request', FIN_STALE) };
        const why = this.finRefusal(c.me, c.type, c.data, held);
        return why ? { refuse: fail(why === 'not yours' ? 'forbidden' : 'bad_request', why) } : { was };
      },
      note: (c, n, p) => this.fin.note(n.at, c.me, c.type as FinType, String(c.data.id), p.was as string | null, n.kept, n.batch)
    };
    return {
      // a board note's text: plain text, sanitised here as on the phone (contract/board.ts cleanText)
      board: {
        clean: (d) => (typeof d.t === 'string' ? { ...d, t: cleanText(d.t) } : d),
        judge: (c) => {
          const v = books.boardTarget(c.me, c.data);
          if (v.v === 'forbidden') return fail('forbidden');
          if (v.v === 'stale') return base.stale(c.id);
          return { drop: 'drop' in v && v.drop ? [`board|${v.drop}`] : [] };
        }
      },
      // a meal entry, a repeat, a recipe or a custom food as the phone keeps it: names cleaned, grams to one decimal
      // (contract/food.ts); only its owner changes an entry or a repeat; a recipe or a custom food anyone, kept under its
      // creator's name, removed by its creator alone (sharedAccept); an op beaten by the one held is acknowledged
      // (foodAccept); a repeat's skipped days are never lost (repeatAccept)
      ...each(isFoodType, {
        clean: (d, t) => FOOD_PARSE[t as FoodType](d) ?? d,
        judge: (c) => {
          const type = c.type as FoodType, v = books.foodTarget(type, c.me, c.data);
          if (v === 'forbidden') return fail('forbidden');
          // a repeat's end that names the repeat following it (`nx`) only once the record holds that one, so a change is
          // both or neither (contract/food.ts repeatNext)
          const nx = type === 'food_repeat' ? repeatNext(c.sent) : undefined;
          const next = nx === undefined ? null : books.foodHeld('food_repeat', nx);
          if (nx !== undefined && (!next || next.rm || next.who !== c.me)) return fail('bad_request', 'no such repeat');
          if (v === 'stale') return base.stale(c.id);
          return { kept: JSON.stringify(v.op), by: v.who };
        }
      }),
      // a packing list's names and notes, a trip note's values: one clean line each (contract/pack.ts packClean)
      ...each(isPackType, { clean: (d, t) => packClean(t as Parameters<typeof packClean>[0], d), judge: book('pack', (c) => books.packTarget(c.me, c.type, c.data)) }),
      // the wedding board's titles, categories and settings: one clean line each (contract/wedding.ts wedClean); the note
      // its own cap (a document)
      ...each(isWedType, wed),
      wnote: { ...wed, cap: WNOTE_DATA_CHARS },
      // やること's items: the text one clean line, the note's lines kept (contract/todo.ts todoClean); a kept row may
      // move the next reminder (onTodo)
      todo: { clean: todoClean, judge: book('todo', (c) => books.todoTarget(c.me, c.data)), note: () => this.io.onTodo?.() },
      // トレイル's hikes: the name and area one clean line, the notes clean (contract/hike.ts hikeClean)
      hike: { clean: hikeClean, judge: book('hike', (c) => books.hikeTarget(c.me, c.data)) },
      // a hike's track: its own cap (contract/hikeTrack.ts), only for a hike held standing, only once (hikeTrkAccept)
      hike_trk: { cap: HIKE_TRK_CHARS, judge: (c) => (books.hikeTrkTarget(c.data) === 'stale' ? base.stale(c.id) : {}) },
      // a trail's photo: never edited, removed by its sender alone, a person's cap (contract/hikePic.ts HikePicBook)
      hike_pic: {
        judge: (c) => {
          const v = books.hikePicTarget(c.me, c.data);
          if (!('row' in v)) return v.v === 'stale' ? base.stale(c.id) : v.v === 'forbidden' ? fail('forbidden') : fail('bad_request', 'hike_pic full');
          return { kept: JSON.stringify(v.row.op) };
        },
        note: (c) => books.hikePicNote(c.me, c.data)
      },
      // a saved room's name: one clean line (contract/roomSave.ts saveName)
      room_save: { clean: (d) => (typeof d.name === 'string' ? { ...d, name: saveName(d.name) } : d) },
      ...each(isFinType, fin),
      // the member's import rules: their own cap (contract/finRules.ts)
      fin_r: { ...fin, cap: FIN_RULES_CHARS },
      // a void names a buy in the record; a second void of it (the other phone got there first) changes nothing
      spend_void: {
        judge: (c): Reply | Judged => {
          const v = books.voidTarget(c.data.spendId as string);
          return v === 'missing' ? fail('bad_request', 'no such spend') : v === 'voided' ? { ok: true, duplicate: true } : {};
        }
      },
      decor: {
        judge: (c) => {
          const v = books.decorTarget(c.me, c.data);
          if (v === 'full') return fail('bad_request', isRoomScope(c.data.sc) ? 'tent full' : c.data.sc ? 'layout full' : 'decor full');
          return v === 'stale' ? base.stale(c.id) : {};
        },
        // a layout reset: the ops it voids dropped; the caps' counts from the row its slot held (decorNote)
        prior: (c, slot) => {
          if (c.data.sc === 'r' && typeof c.data.at === 'number') books.dropVoided(c.data.at);
          return { was: slot ? base.slotRow(slot) : null };
        },
        note: (c, _n, p) => books.decorNote(c.me, c.data, p.was as { person: string; data: string } | null)
      },
      // the shop: only what the sender's pocket holds, only what their かいがら cover, a piece once (contract/shop.ts;
      // the stored ledger's judgement, ledger.ts)
      ...each(isShopEvent, {
        judge: (c) => {
          const why = shop.ledgerTarget(c.me, c.type as LedgerEvent, c.data);
          return why ? fail('bad_request', why === 'owned' ? 'owned' : `${why} short`) : {};
        },
        ...mine
      }),
      // 英語すごろく's reward: kept while it pays one of its recipients (contract/shop.ts: a game pays each once)
      sg_reward: {
        judge: (c) => {
          const rewardTo = rewardOf(c.data)?.to ?? [];
          return rewardTo.every((who) => shop.ledgerTarget(who, 'sg_reward', c.data)) ? fail('bad_request', 'reward paid') : { rewardTo };
        },
        ...ledger((_c, j) => j.rewardTo ?? [])
      },
      // a day's tally only grows: the slot keeps each entry's larger count of the held row and this one, so a stale
      // lower send (a second phone's, a queue that waited) never takes back a catch a sale counted (contract/tally.ts)
      tally: { judge: (c) => ({ kept: books.tallyKept(c.me, c.data) }), ...ledger(me, true) },
      // what's given back of a day (a claim race lost after its tally came in): only grows, and only what that day's
      // tally holds (contract/tally.ts backCovered)
      tally_back: {
        judge: (c) => {
          const kept = books.tallyKept(c.me, c.data, 'tally_back');
          return backCovered(books.slotTally(`tally|${c.me}|${String(c.data.date)}`), (JSON.parse(kept) as { counts: Record<string, number> }).counts) ? { kept } : fail('bad_request', 'tally short');
        },
        ...ledger(me, true)
      },
      island: { judge: (c) => ({ kept: books.islandKept(c.me, c.data) }) },
      // the field: the ops it allows at the row's `at`, a harvest at the record's yield (contract/farm.ts farmStep); none:
      // refused, by the first op's reason (`farm taken`: the ack carries the field as it is, ledgersMoved); the row's
      // `at` the one it was judged at
      farm: {
        judge: (c) => {
          const f = shop.farmKept(c.me, c.data);
          return f.ok ? { kept: JSON.stringify(f.data), farm: f } : fail('bad_request', `farm ${f.why}`);
        },
        prior: mine.prior,
        note: (c, n, p) => {
          shop.farmNote(n.j.farm!.f, n.at);
          mine.note!(c, n, p);
        }
      }
    };
  }

  /** One event checked and kept (or acknowledged): the reply, with the stored row's `at` when one was written. */
  private keep(me: Who, body: Rec, tx: <R>(fn: () => R) => R = (fn) => this.io.tx(fn), batch: string | null = null): Reply & { at?: string } {
    const id = body.id;
    if (!isId(id)) return fail('bad_request');
    // the guest's money op refused before the id is looked up, so its answer never says a members' id is kept
    // (contract/guest.ts; the data checked as sent: only a pref's `key` decides, which no cleaning changes)
    if (me === 'G' && !guestMayWrite(String(body.type), isRec(body.data) ? body.data : {})) return fail('forbidden');
    // a retry of an event already kept is acknowledged before any check: its time rules may have lapsed since (a buy
    // retried two days on), and a refusal would drop it on the phone with an error while the record holds it
    if (this.base.known(id)) return { ok: true, duplicate: true };
    if (typeof body.type !== 'string' || !(EVENT_TYPES as readonly string[]).includes(body.type)) return fail('bad_request');
    const sent = body.data === undefined ? {} : body.data;
    if (!isRec(sent)) return fail('bad_request');
    const type = body.type, rule = this.rules[type] ?? {};
    const data = rule.clean ? rule.clean(sent, type) : sent;
    // the profile is locked: no one sets or clears a sex or a birth date; a change
    // takes a code change (docs/backend.md `pref`). An older app drops it as any `forbidden`.
    if (type === 'pref' && PROFILE_PREF_KEYS.includes(data.key as string)) return fail('forbidden', 'profile locked');
    // the guest writes what a member does, but a からだ goal (contract/guest.ts)
    if (me === 'G' && !guestMayWrite(type, data)) return fail('forbidden');
    // a scoped decor op: a home's look and room its owner's, the outdoors anyone's (contract/layout.ts)
    if (type === 'decor' && !scopeMayWrite(me, data)) return fail('forbidden');
    const json = JSON.stringify(data);
    if (json.length > (rule.cap ?? MAX_EVENT_DATA_CHARS)) return fail('too_large');
    const subject = eventSubject(type, data, me);
    // an island day before yesterday (a phone back after days away sends the row it queued then): that day is over, so
    // its id kept and nothing stored (the island's day is past), never refused: the phone would drop it as an error
    if (subject && type === 'island' && islandDayPast(data, this.io.now())) return tx(() => this.base.stale(id));
    if (!subject || !validEvent(type, data, this.io.now())) return fail('bad_request');
    // each person sets only their own goals: a goal naming another (`person`) is refused
    if (subject !== me) return fail('forbidden', 'not your goal');
    const c: KeepCtx = { me, id, type, data, sent, json, ...(body[FIN_BASE_KEY] !== undefined ? { base: body[FIN_BASE_KEY] } : {}) };
    try {
      return tx((): Reply & { at?: string } => {
        if (this.base.known(id)) return { ok: true, duplicate: true };
        // an op on an empty slot whose item is older than a removal's keep: it may have been removed, its row let go
        // (contract/tomb.ts lateOp; tombPrune), so acknowledged and dropped
        if (lateOp(type, data, this.io.now())) {
          const sl = eventSlot(type, me, subject, data, this.io.now());
          if (sl && !this.base.slotRow(sl)) return this.base.stale(id);
        }
        const j = rule.judge?.(c) ?? {};
        if ('ok' in j) return j;
        const at = j.farm?.at ?? this.base.nextAt();
        for (const sl of j.drop ?? []) this.io.sql.exec('DELETE FROM events WHERE slot = ?', sl);
        const slot = eventSlot(type, me, subject, data, Date.parse(at));
        const p = rule.prior?.(c, slot, j) ?? {};
        // (a refusal after drops: thrown, so they roll back with it; a returned one would commit them)
        if (p.refuse) {
          if (j.drop?.length) throw new KeepRefused(p.refuse);
          return p.refuse;
        }
        const kept = j.kept ?? json;
        // (who the row is kept under: the sender, but a recipe's or a custom food's creator for an edit by anyone)
        this.base.put(id, at, j.by ?? me, type, kept, slot, null);
        rule.note?.(c, { at, kept, j, batch }, p);
        this.share.wrote(type);
        return { ok: true, at };
      });
    } catch (e) {
      if (e instanceof KeepRefused) return e.reply;
      throw e;
    }
  }

  /**
   * Why the record refuses a money op its contract takes (docs/finance.md "The record"), or null. An entry's `k` never
   * changes, nor its payer or sign while a live bank line links it as they agree (an amount may: the desk's
   * `differs`). A bank line is its owner's alone (its id `<P>:…`, P the sender), keyed by its facts (contract/bankKey.ts:
   * finBankOf takes no line whose key isn't its own acct, d and yen, so a kept line's facts never change); its `x` names
   * a live entry whose sign and payer agree (contract/finBank.ts
   * linkAgrees) and no other live line of its owner links (FinCore.linksTo, by events_fin_x). A category set is one of
   * Settings' (`not a category`; a row's own, unchanged, kept: contract/finCats.ts unknownCat). `held` the slot's data
   * before (null: empty). From keep, in its transaction (a group's earlier op seen).
   */
  private finRefusal(me: Who, type: string, data: Rec, held: Rec | null): string | null {
    // (an owner row: its id's prefix the sender, FIN_AUDIENCE)
    if (isOwnerType(type) && ownerOfId(data.id) !== me) return 'not yours';
    // a category from Settings, or the row's own unchanged (contract/finCats.ts; before any config is written, any)
    const cats = this.fin.cats();
    if (cats && unknownCat(type, data, held, cats)) return FIN_NOT_CAT;
    if (type === 'fin_e') {
      if (!held) return null;
      if (held.k !== data.k) return 'kind fixed';
      const [before, after] = [finEntryOf(held), finEntryOf(data)];
      if (!before || !after) return null;
      const broken = this.fin.linksTo(String(data.id)).some(({ line }) => {
        const owner = ownerOfId(line.id)!;
        return linkAgrees(owner, line.yen, before) && !linkAgrees(owner, line.yen, after);
      });
      return broken ? FIN_LINKED : null;
    }
    if (type !== 'fin_b') return null;
    if (data.x === undefined) return null;
    const row = this.base.slotRow(`fin_e|${String(data.x)}`);
    const rec = row ? this.base.rowRec(row.data, 'fin') : null;
    const e = rec ? finEntryOf(rec) : null;
    const line = finBankOf(data);
    if (!e || e.del !== undefined) return 'no such entry';
    if (!line || !linkAgrees(me as 'A' | 'B', line.yen, e)) return FIN_LINKED;
    const slot = `fin_b|${line.id}`;
    return line.gone === undefined && this.fin.linksTo(e.id).some((l) => l.slot !== slot && ownerOfId(l.line.id) === me) ? 'entry linked' : null;
  }

  /** The admin's `inbody {id, who, date, muscle_kg, smm_kg}`: a member's InBody sheet (contract/bodyEst.ts inbodyOf),
   *  which calibrates their 筋肉量 / 骨格筋量 estimates; a day's again replaces it (its slot). Never a phone's
   *  (contract/record.ts validEventData), never the guest's to see (contract/guest.ts). The phones fetch it as any new row. */
  inbody(o: Rec): Record<string, unknown> {
    const { id, who } = o;
    const data = inbodyOf({ date: o.date, muscle_kg: o.muscle_kg, smm_kg: o.smm_kg });
    if (!isId(id) || !isPersonId(who) || !data) return { ok: false, error: 'bad_request' };
    const r = this.io.tx((): Record<string, unknown> => {
      if (this.base.known(id)) return { ok: true, duplicate: true };
      const at = this.base.nextAt();
      this.base.put(id, at, who, 'inbody', JSON.stringify(data), eventSlot('inbody', who, who, { ...data }, Date.parse(at)), null);
      return { ok: true, id, at };
    });
    // (never told the guest: room.ts guestNotice)
    if (typeof r.at === 'string') this.io.notify({ what: 'ingest', who, at: r.at, rev: this.base.rev() }, false);
    return r;
  }

  /**
   * The daily prune of removals (nightly.ts tombprune; the admin's `tomb_prune`): each removal row that expires
   * (contract/tomb.ts isExpiringRemoval) stored more than TOMB_KEEP_DAYS ago deleted, its id kept (a retry is a
   * duplicate; a late op, lateOp), the newest such `at` in meta TOMB_META (a snapshot `since` before it refetches
   * everything). A cursor (TOMB_SCAN: the `at` looked through up to), so a run reads only the rows stored since (by
   * events_at), `max` removals a run (the rest the next tick's). Never another row. `dry`: counted only, with their ids.
   */
  tombPrune(dry = false, max = PRUNE_BATCH): { old: number; deleted: number; more: boolean; types: Record<string, number>; ids?: string[] } {
    const cut = new Date(tombCut(this.io.now())).toISOString(), from = this.base.meta(TOMB_SCAN) ?? this.base.meta(TOMB_META) ?? '';
    return this.io.tx(() => {
      const got = this.io.sql.exec<{ id: string; at: string; type: string; data: string }>(
        "SELECT id, at, type, data FROM events WHERE at >= ? AND at < ? AND json_valid(data) AND json_extract(data, '$.rm') = 1 ORDER BY at LIMIT ?", from, cut, dry ? -1 : max + 1
      ).toArray();
      const more = !dry && got.length > max, seen = more ? got.slice(0, max) : got;
      const rows = seen.filter((r) => {
        const x = this.base.rowRec(r.data, r.type);
        return x !== null && isExpiringRemoval(r.type, x);
      });
      const types: Record<string, number> = {};
      for (const r of rows) types[r.type] = (types[r.type] ?? 0) + 1;
      if (dry) return { old: rows.length, deleted: 0, more: false, types, ids: rows.map((r) => r.id) };
      let newest = this.base.meta(TOMB_META) ?? '';
      for (const r of rows) {
        this.io.sql.exec('DELETE FROM events WHERE id = ?', r.id);
        if (r.at > newest) newest = r.at;
      }
      if (rows.length) this.base.setMeta(TOMB_META, newest);
      // (a batch left over: from its last row's `at` the next run; else every removal before the cut looked through)
      const to = more ? seen[seen.length - 1].at : cut;
      if (to > from) this.base.setMeta(TOMB_SCAN, to);
      return { old: rows.length, deleted: rows.length, more, types };
    });
  }

  /** The nightly jobs not done today (nightly.ts runNightly: the 03:00 cron's, then the ticks' catch-up, `late`). */
  nightly(late: boolean, backedUp: boolean, hooks: Pick<NightlyDeps, 'fail' | 'done'>): ReturnType<typeof runNightly> {
    return runNightly({
      now: this.io.now, backedUp, stamps: () => this.nightlyStamps(), setMeta: (k, v) => this.base.setMeta(k, v), ...hooks,
      jobs: {
        ledgercheck: () => ({ n: this.shop.ledgerCheck().drift.length }),
        fincheck: () => {
          const r = this.fin.check();
          return { n: r.slots || (r.drift ? 1 : 0) };
        },
        sharesweep: () => this.share.sweep(),
        islandprune: () => {
          const r = this.shop.islandPrune();
          return { n: r.deleted, more: r.more };
        },
        ledgerprune: () => {
          const r = this.shop.ledgerPrune();
          return { n: r.shop + r.tallies, more: r.more };
        },
        tombprune: () => {
          const r = this.tombPrune();
          return { n: r.deleted, more: r.more };
        }
      }
    }, late);
  }

  /** `/health/log`'s nightly ages (nightly.ts nightlyAges) and whether the last money check drifted (`finDrift` 1:
   *  health.yml's alert). */
  nightlyStatus(): ReturnType<typeof nightlyAges> & { finDrift: number } {
    return { ...nightlyAges(this.nightlyStamps(), this.io.now()), finDrift: this.fin.lastDrift() };
  }

  /** The nightly jobs' meta rows: one range of meta's key. */
  private nightlyStamps(): Map<string, string> {
    return new Map(this.io.sql.exec<{ k: string; v: string }>("SELECT k, v FROM meta WHERE k >= 'nightly|' AND k < 'nightly}'").toArray().map((r) => [r.k, r.v]));
  }

  /**
   * The wet days (contract/wet.ts), from the room's weather cron (index.ts): `real`, the Tokyo days its timeline had a
   * wet hour of. The island's weather mode decides: `real` keeps those of yesterday and today, `game` its seeded wet
   * days of yesterday and today. Each a `wet` row of the record's own (slot `wet|<date>`), once; the dates kept.
   */
  wetTick(real: readonly string[]): string[] {
    const today = localDateAt(this.io.now()), days = [prevDay(today), today];
    const r = this.base.slotRow('pref|island|weatherMode');
    const game = r ? this.base.rowRec(r.data, 'pref')?.value === 'game' : false;
    const wet = days.filter((d) => (game ? gameWet(d) : real.includes(d)) && !this.base.slotRow(`wet|${d}`));
    if (!wet.length) return [];
    let last = '';
    this.io.tx(() => {
      for (const d of wet) {
        last = this.base.nextAt();
        // (the record's own row: its person a placeholder, every phone reads it alike)
        this.base.put(`wet-${d}`, last, 'A', 'wet', JSON.stringify({ date: d }), `wet|${d}`, null);
      }
    });
    this.io.notify({ what: 'event', who: 'A', at: last, rev: this.base.rev() });
    return wet;
  }

  // ---------------------------------------------------------------- pictures (img.ts)

  /** `POST /img`'s upload (`/himg`: a トレイル photo's picture; the Worker checked its key, size, magic and the day's
   *  cap): kept by imgPut's rules. */
  imgPut(kind: ImgKindName, who: Who, id: string, b: Uint8Array): Promise<{ ok: true; dup?: true } | { ok: false; error: ImgErr }> {
    return imgPut(this.io.sql, who, id, b, new Date(this.io.now()).toISOString(), IMG_KINDS[kind]);
  }

  /** `GET /img/<id>`'s bytes (`/himg/<id>`'s), or null. */
  imgGet(kind: ImgKindName, id: string): { type: string; bytes: Uint8Array } | null {
    return imgGet(this.io.sql, id, IMG_KINDS[kind]);
  }

  /** The 03:00 sweep (img.ts imgGc), in one transaction; its counts named by the kind (`imgDel`, `himgDel`, …). */
  imgGc(kind: ImgKindName): Record<string, number> {
    const k = IMG_KINDS[kind];
    const r = this.io.tx(() => {
      // (the photos' kept counts let go: counted from the rows again at the next op, so one gone wrong lasts a day)
      if (k === HIKE) this.base.dropMeta('hpic_live');
      return imgGc(this.io.sql, this.io.now(), k, (d, w) => this.base.rowRec(d, w));
    });
    return { [`${k.pre}Del`]: r.imgDel, [`${k.pre}Live`]: r.imgLive, [`${k.pre}Dangling`]: r.imgDangling };
  }

  /** The record's SQL, for the trails' photos' backup (hikeBak.ts: img.ts imgBatch reads it). */
  get sql(): Sql {
    return this.io.sql;
  }


  /** The admin's `imgdump {after?}`: IMG_DUMP_PAGE pictures (`next` the `after` of the next page). */
  imgDump(o: Rec): Record<string, unknown> {
    const after = typeof o.after === 'string' ? o.after : '';
    const img = imgRows(this.io.sql, after, IMG_DUMP_PAGE);
    return { ok: true, rev: this.base.rev(), img, ...(img.length === IMG_DUMP_PAGE ? { next: String(img[img.length - 1][2]) } : {}) };
  }

  /** The admin's `imgload {img}` (`himgload`: a photo backup's, hikeBak.ts): a dump's pictures (each checked as an
   *  upload is: img.ts imgLoad). */
  async imgLoad(kind: ImgKindName, o: Rec): Promise<Record<string, unknown>> {
    if (!Array.isArray(o.img)) return { ok: false, error: 'bad_request' };
    const out = { added: 0, had: 0, skipped: 0 };
    for (const r of o.img as unknown[]) out[Array.isArray(r) ? await imgLoad(this.io.sql, r, isWho, IMG_KINDS[kind]) : 'skipped']++;
    return { ok: true, ...out };
  }

  /**
   * The admin's `img-set {who, custom, data, ig?, dry?}`: a picture (`data`, base64: checked as an upload is, counted
   * against `who`'s cap) set on custom food `custom` as `who` would (anyone edits one: its latest op's
   * values, a new `at`, `img`, `ig` when an illustration; kept under its creator's name, sharedAccept); `dry`: what it
   * would do, nothing written.
   */
  async imgSet(o: Rec): Promise<Record<string, unknown>> {
    const { who, custom, data } = o;
    if (!isWho(who) || typeof custom !== 'string' || typeof data !== 'string' || (o.ig !== undefined && o.ig !== true)) return fail('bad_request');
    let b: Uint8Array;
    try { b = unb64(data); } catch { return fail('bad_request', 'base64'); }
    const c = imgCheck(b);
    if ('err' in c) return fail('bad_request', c.err);
    const img = await imgId(b);
    const held = this.books.foodHeld('food_custom', custom);
    if (!held || held.rm) return fail('bad_request', 'no such custom food');
    const { who: creator, ...was } = held;
    const { ig: _ig, ...rest } = was as Rec;
    const op = foodCustomOp({ ...rest, at: Math.max(this.io.now(), (was.at as number) + 1), img, ...(o.ig ? { ig: true } : {}) });
    if (!op) return fail('bad_request', 'op');
    if (o.dry === true) return { ok: true, dry: true, bytes: b.length, type: c.type, op: { ...op, img: '…' } };
    const put = await this.imgPut('food', who, img, b);
    if (!put.ok) return fail('bad_request', put.error);
    const at = this.io.tx(() => {
      const at = this.base.nextAt();
      this.base.put(`imgset-${custom}-${op.at}`, at, creator, 'food_custom', JSON.stringify(op), `food_custom|${custom}`, null);
      return at;
    });
    this.io.notify({ what: 'event', who, at, rev: this.base.rev(), calm: true });
    return { ok: true, at, bytes: b.length, type: c.type, dup: put.dup === true };
  }

  // ---------------------------------------------------------------- its parts' admin reads and ops

  /** The admin's `todo_migrate {dry?}` (docs/todo.md "The move from lists"): every list of the old shape made one item
   *  under its id (todoMigrate.ts), the lists' and their items' rows deleted, in one transaction; nothing of the old
   *  shape left, a second run changes nothing. Counts only (never a text); `dry`: counted, nothing written. The phones
   *  are told (the new rows fetched); the alarm re-armed (onTodo). */
  todoMigrate(o: Rec = {}): { ok: true; dry: boolean; lists: number; items: number; done: number; orphans: number; cut: number; due: number; rem: number } {
    const dry = o.dry === true;
    let last = '';
    const r = this.io.tx(() => {
      const lists: Parameters<typeof migrate>[0] = [], items: Parameters<typeof migrate>[1] = [], slots: string[] = [];
      for (const row of this.io.sql.exec<{ person: string; data: string; slot: string | null }>("SELECT person, data, slot FROM events WHERE type = 'todo'").toArray()) {
        const x = this.base.rowRec(row.data, 'todo');
        const old = x && isWho(row.person) ? oldOf(x, row.person) : null;
        if (!old) continue;
        if ('list' in old) lists.push(old.list);
        else items.push(old.item);
        if (row.slot) slots.push(row.slot);
      }
      const { moved, orphans } = migrate(lists, items, this.io.now());
      if (!dry) {
        for (const sl of slots) this.io.sql.exec('DELETE FROM events WHERE slot = ?', sl);
        for (const m of moved) this.base.put(`todo-mig-${m.op.id}`, (last = this.base.nextAt()), m.who, 'todo', JSON.stringify(m.op), `todo|${m.op.id}`, null);
      }
      const sum = (f: (m: (typeof moved)[number]) => number) => moved.reduce((n, m) => n + f(m), 0);
      return { ok: true as const, dry, lists: moved.length, items: sum((m) => m.items), done: sum((m) => m.done), orphans, cut: sum((m) => m.cut), due: sum((m) => (m.op.due ? 1 : 0)), rem: sum((m) => (m.op.rem ? 1 : 0)) };
    });
    const { ok: _ok, ...counts } = r;
    this.io.log?.('todo.migrate', counts);
    if (last) {
      this.io.notify({ what: 'event', who: 'A', at: last, rev: this.base.rev() });
      this.io.onTodo?.();
    }
    return r;
  }
  /** The held values (the admin's `held {person?}`), oldest first. */
  heldRows(person?: string): HeldRow[] {
    return this.base.heldRows(person);
  }
}

/** An event as keep judges it: its sender, id, type, data as kept (cleaned) and as sent, and that data's JSON. */
type KeepCtx = { me: Who; id: string; type: string; data: Rec; sent: Rec; json: string; base?: unknown };
/** A judgement that keeps the op (KeepRule judge): the row's data (else its JSON), who it is kept under (else the
 *  sender), the slots it drops, the field it moves (its `at` the row's), the reward's recipients. */
type Judged = { kept?: string; by?: Who; drop?: readonly string[]; farm?: Extract<ReturnType<StoreShop['farmKept']>, { ok: true }>; rewardTo?: readonly Who[] };
/** What a rule read of its slot before the row (KeepRule prior), or its refusal. */
type Prior = { refuse?: Reply; was?: unknown };
/** An event type's own part of keep (StoreCore rules), each step optional: `clean` its data as the phone keeps it,
 *  `cap` its JSON's chars at most (else MAX_EVENT_DATA_CHARS), `judge` against what the record holds (in the
 *  transaction: a Reply refuses or acknowledges it), `prior` what it reads of its slot before the row goes in (or a
 *  refusal), `note` what follows the row. */
interface KeepRule {
  clean?(d: Rec, type: string): Rec;
  cap?: number;
  judge?(c: KeepCtx): Reply | Judged;
  prior?(c: KeepCtx, slot: string | null, j: Judged): Prior;
  note?(c: KeepCtx, n: { at: string; kept: string; j: Judged; batch: string | null }, p: Prior): void;
}

/** An event the island doesn't draw (contract/live-protocol.ts CALM_EVENTS): its change's notice is `calm`. */
const calmType = (t: unknown): boolean => (CALM_EVENTS as readonly unknown[]).includes(t);
