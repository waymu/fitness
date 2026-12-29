// The record's primitives (store.ts): its clock, meta, revision, the rows' writes and reads every part shares.
import { isWho, type Who } from '../../app/src/lib/contract/api.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import type { Notice } from '../../app/src/lib/contract/live-protocol.ts';
import type { Keys } from './auth.ts';
import type { RelayEvent } from './log.ts';
import { keepMetrics, MIGRATION_IDS, MIGRATIONS, SCHEMA } from './storeSchema.ts';
import type { Bind, Rec, Sql } from './sql.ts';

/** The ids of the migrations the record ran (migrate). */
const SCHEMA_IDS = 'schema_ids';

/** A store reply. */
export type Reply = Rec & { ok: boolean };


export interface StoreIO {
  sql: Sql;
  /** Run `fn` as one transaction (`ctx.storage.transactionSync`). */
  tx<R>(fn: () => R): R;
  keys: Keys;
  /** The deployed commit (index.ts Env COMMIT): `health`'s and `whoami`'s `build` (`dev` without one). */
  build?: string;
  now(): number;
  /** Tell the open phones the record changed (the room's `changed`); best effort, after the commit. `guest`: whether
   *  the guest may hear of it (an ingest that brought activity rows; room.ts guestNotice). */
  /** `to`: only that person's devices (a write of owner rows alone: contract/finSlot.ts FIN_AUDIENCE). */
  notify(n: Notice, guest?: boolean, to?: Who): void;
  /** A stored row that isn't JSON (or not an object) was skipped, at `where` (a fold's name): the log's warning
   *  (`store.corrupt`), once a request per place. */
  corrupt?(where: string): void;
  /** Events to the log: the stored ledger's (ledgerReady's `ledger.seed`, ledgerCheck's `ledger.drift`, farmKept's `farm.refused`), todoMigrate's `todo.migrate`, 共有's (share.ts: `share`, `share.budget`, a snapshot's `do.error`), カレンダー's `cal`, the money's (finance.ts: `fin.check`, `fin.import`, `fin.pair`). */
  log?(e: RelayEvent['e'], d: Record<string, string | number | boolean>): void;
  /** A `todo` row was kept (やること's reminders: the object re-arms its alarm, pusher.ts). */
  onTodo?(): void;
  /** The object's small storage (storage.kv): 共有's friends' day (share.ts ShareDay). None: memory only. */
  kv?: { get<T>(k: string): T | undefined; put<T>(k: string, v: T): void };
  /** 共有's friends' requests a Tokyo day, reads, photos and marks alike (share.ts; default SHARE_DAY_MAX). */
  shareDayMax?: number;
}

/** A value an ingest held back (metrics_held): first held at `at`, last seen at `last`, `n` times; `promoted` when the
 *  admin made it a row of `metrics` (null: never). */
export interface HeldRow { person: string; date: string; metric: string; value: number; at: string; last: string; n: number; promoted: string | null }

/** The record's shared state and writes (store.ts StoreCore holds one; its parts, storeBooks/storeShop/storeDump, share it). */
export class StoreBase {
  /** The record's clock: the last `at` handed out or a snapshot's `now` (store.ts head: a read's time, with no row at it,
   *  FIN-02), kept in memory (a write a row cheaper than meta's). At start the newest `at` stored (events, metrics,
   *  uploads, the ledgers', the money's logs). */
  lastAt: number;
  /** The places a corrupt row was skipped this request (each told once). */
  readonly told = new Set<string>();
  readonly io: StoreIO;

  constructor(io: StoreIO) {
    this.io = { ...io, sql: keepMetrics(io.sql) };
    for (const s of SCHEMA) this.io.sql.exec(s);
    this.migrate();
    this.lastAt = this.storedLastAt();
    if (this.meta('rev') === null) this.setMeta('rev', 'e1');
  }

  /** The newest `at` the record holds, in ms (each table's max read by its `at` index: a row each). */
  private storedLastAt(): number {
    // (and the writes with no events row: a walletset, a seed, the field (the ledger: a row a part); the ledger's and
    // the money's logs by their newest seq, a row each)
    const r = this.io.sql.exec<{ e: string | null; m: string | null; u: string | null; l: string | null; ll: string | null; f: string | null }>(
      `SELECT (SELECT max(at) FROM events) AS e, (SELECT max(at) FROM metrics) AS m, (SELECT max(at) FROM uploads) AS u, (SELECT max(at) FROM ledger) AS l,
        (SELECT at FROM ledger_log ORDER BY seq DESC LIMIT 1) AS ll, (SELECT at FROM fin_log ORDER BY seq DESC LIMIT 1) AS f`
    ).toArray()[0];
    let ms = 0;
    for (const at of [r?.e, r?.m, r?.u, r?.l, r?.ll, r?.f]) {
      const t = at ? Date.parse(at) : NaN;
      if (t > ms) ms = t;
    }
    return ms;
  }

  /** Whether the migrations the record ran are the code's (migrate: meta `schema_ids`); keyless `health` says it. */
  schemaOk = true;

  /** The migrations not run yet, in order (meta `schema_v`), each with its mark and its id (meta `schema_ids` `{pre,
   *  ids}`) in one transaction; then whether the ids run are the code's (MIGRATION_IDS), else `do.error` `schema`. A
   *  record from before the ids (none kept) is taken as it is up to its `schema_v` (`pre`, `schema.seed`): only the
   *  ones run after are checked. */
  private migrate(): void {
    const v = Number(this.meta('schema_v') ?? 0);
    const kept = this.metaJson<{ pre?: unknown; ids?: unknown }>(SCHEMA_IDS);
    const rec = kept && Number.isInteger(kept.pre) && Array.isArray(kept.ids) ? { pre: kept.pre as number, ids: kept.ids.map(String) } : null;
    const ids = rec ?? { pre: v, ids: [] as string[] };
    if (!rec) {
      this.setMetaJson(SCHEMA_IDS, ids);
      if (v > 0) this.io.log?.('schema.seed', { pre: v });
    }
    for (let i = v; i < MIGRATIONS.length; i++) {
      this.io.tx(() => {
        MIGRATIONS[i](this.io.sql);
        this.setMeta('schema_v', String(i + 1));
        this.setMetaJson(SCHEMA_IDS, { pre: ids.pre, ids: [...ids.ids, MIGRATION_IDS[i]] });
      });
      ids.ids.push(MIGRATION_IDS[i]);
    }
    const sv = this.schemaV();
    this.schemaOk = sv <= MIGRATIONS.length && ids.pre + ids.ids.length === sv && ids.ids.every((id, k) => MIGRATION_IDS[ids.pre + k] === id);
    if (!this.schemaOk) this.io.log?.('do.error', { where: 'schema', name: 'mismatch', msg: '' });
  }

  /** The schema's version (the migrations run): `counts` says it. */
  schemaV(): number {
    return Number(this.meta('schema_v') ?? 0);
  }

  /** A metrics row appended (or loaded): the day's latest value moves to it when it is later (metrics_latest). */
  noteLatest(person: string, date: string, metric: string, at: string, seq: number, value: number): void {
    this.io.sql.exec(
      `INSERT INTO metrics_latest (person, date, metric, at, seq, value) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (person, date, metric) DO UPDATE SET at = excluded.at, seq = excluded.seq, value = excluded.value
       WHERE excluded.at > metrics_latest.at OR (excluded.at = metrics_latest.at AND excluded.seq > metrics_latest.seq)`,
      person, date, metric, at, seq, value
    );
  }

  /** Append a metrics row and keep the day's latest (the one way rows go into `metrics`). */
  addMetric(at: string, person: string, date: string, metric: string, value: number, late: number | null): void {
    const r = this.io.sql.exec<{ seq: number }>('INSERT INTO metrics (at, person, date, metric, value, late) VALUES (?, ?, ?, ?, ?, ?) RETURNING seq', at, person, date, metric, value, late).toArray()[0];
    this.noteLatest(person, date, metric, at, Number(r.seq), value);
  }

  meta(k: string): string | null {
    return this.io.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k = ?', k).toArray()[0]?.v ?? null;
  }
  setMeta(k: string, v: string): void {
    this.io.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, v);
  }
  /** A meta key's JSON object (a kept count), or null: none, or not one (rowRec: told as the key). */
  metaJson<T extends object = Rec>(k: string): T | null {
    const raw = this.meta(k);
    return raw ? (this.rowRec(raw, k) as T | null) : null;
  }
  setMetaJson(k: string, v: object): void {
    this.setMeta(k, JSON.stringify(v));
  }
  /** Meta keys let go (a kept count: counted again from the rows when next asked). */
  dropMeta(...ks: string[]): void {
    this.io.sql.exec(`DELETE FROM meta WHERE k IN (${ks.map(() => '?').join(', ')})`, ...ks);
  }

  /** The data revision (docs/backend.md#revision): an epoch, changed only when the record is rebuilt (an import over it, a restore). */
  rev(): string {
    return this.meta('rev') ?? 'e1';
  }

  /** Start a new epoch: every phone drops its cache and fetches everything, at once when it is open (the notice;
   *  `tell` false: the caller tells them, after its transaction). */
  bumpRev(tell = true): string {
    const n = Number(/^e(\d+)$/.exec(this.rev())?.[1] ?? 0) + 1;
    this.setMeta('rev', `e${n}`);
    if (tell) this.tellAll();
    return `e${n}`;
  }

  /** The admin's change (a new epoch, a load) to the open phones: `changed` at the newest `at` (`ingest`, never
   *  skipped as a phone's own event; a phone refetches when the rev or the `at` is new to it). */
  tellAll(): void {
    this.io.notify({ what: 'ingest', who: 'A', at: this.newestAt() ?? new Date(this.io.now()).toISOString(), rev: this.rev() });
  }

  /** The next `at`: strictly after every one handed out before. */
  nextAt(): string {
    this.lastAt = Math.max(this.io.now(), this.lastAt + 1);
    return new Date(this.lastAt).toISOString();
  }

  /** Take `at` (an import's) into the clock, so later ones stay after it; true when it is out of order (late). */
  seeAt(at: string): boolean {
    const ms = Date.parse(at);
    if (ms > this.lastAt) {
      this.lastAt = ms;
      return false;
    }
    return ms < this.lastAt;
  }

  /** A stored row's data as an object, or null when it isn't one: a corrupt row, skipped by the fold `where` and told
   *  to the log (never silently: the record's own writes are always JSON objects, so one that isn't is a bug or
   *  damage). */
  rowRec(data: string, where: string): Rec | null {
    let x: unknown;
    try {
      x = JSON.parse(data);
    } catch {
      x = undefined;
    }
    if (isRec(x)) return x;
    if (!this.told.has(where)) {
      this.told.add(where);
      this.io.corrupt?.(where);
    }
    return null;
  }

  /** A held value (metrics_held) seen at `at` (`n` times; a load's row brings its own `last`, `n` and mark). */
  hold(person: string, date: string, metric: string, value: number, at: string, n: number, promoted: string | null, last = at): void {
    this.io.sql.exec(
      `INSERT INTO metrics_held (person, date, metric, value, at, last, n, promoted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (person, date, metric, value) DO UPDATE SET last = max(last, excluded.last), n = CASE WHEN excluded.last > last THEN n + excluded.n ELSE max(n, excluded.n) END, promoted = coalesce(promoted, excluded.promoted)`,
      person, date, metric, value, at, last, n, promoted
    );
  }

  /** The held values (the admin's `held {person?}`), oldest first. */
  heldRows(person?: string): HeldRow[] {
    const q = 'SELECT person, date, metric, value, at, last, n, promoted FROM metrics_held';
    return (person ? this.io.sql.exec<HeldRow & Record<string, Bind>>(`${q} WHERE person = ? ORDER BY at, date, metric`, person) : this.io.sql.exec<HeldRow & Record<string, Bind>>(`${q} ORDER BY at, date, metric`))
      .toArray().map((r) => ({ person: r.person, date: r.date, metric: r.metric, value: r.value, at: r.at, last: r.last, n: Number(r.n), promoted: r.promoted ?? null }));
  }

  addUpload(r: readonly unknown[]): void {
    this.io.sql.exec('INSERT OR IGNORE INTO uploads (at, person, status, bytes, notes) VALUES (?, ?, ?, ?, ?)', ...(r as Bind[]));
  }

  /** An op beaten by the one held (a board's, a book's, a food's, a decoration's): only its id kept, acknowledged. */
  stale(id: string): Reply {
    this.markId(id);
    return { ok: true, duplicate: true };
  }

  /** An op's id known without its row (beaten, or its row kept already): a resend is a duplicate. */
  markId(id: string): void {
    this.io.sql.exec('INSERT OR IGNORE INTO ids (id) VALUES (?)', id);
  }

  known(id: string): boolean {
    return this.io.sql.exec('SELECT 1 AS x FROM ids WHERE id = ?', id).toArray().length > 0;
  }

  /** Append an event (its slot's earlier event replaced). */
  put(id: string, at: string, who: Who, type: string, json: string, slot: string | null, late: number | null): void {
    const sql = this.io.sql;
    if (slot) sql.exec('DELETE FROM events WHERE slot = ?', slot);
    sql.exec('INSERT INTO ids (id) VALUES (?)', id);
    sql.exec('INSERT INTO events (id, at, person, type, data, slot, late) VALUES (?, ?, ?, ?, ?, ?, ?)', id, at, who, type, json, slot, late);
  }

  /** A slot's row (its sender, type and data), or null. */
  slotRow(slot: string): { person: string; type: string; data: string } | null {
    return this.io.sql.exec<{ person: string; type: string; data: string }>('SELECT person, type, data FROM events WHERE slot = ?', slot).toArray()[0] ?? null;
  }

  /** A slot's row with its data as an object (rowRec: a corrupt one skipped, told as `tag`), or null. */
  slotRec(slot: string, tag: string): { person: string; type: string; d: Rec } | null {
    const r = this.slotRow(slot);
    const d = r ? this.rowRec(r.data, tag) : null;
    return d && r ? { person: r.person, type: r.type, d } : null;
  }

  /** The `events` rows `where` matches (`b` its binds) that a person sent, each one's data as an object (rowRec: a
   *  corrupt one skipped, told as `tag`), as `parse` makes it (null: left out). */
  rows<T>(tag: string, where: string, b: Bind[], parse: (d: Rec, r: { seq: number; person: Who; type: string }) => T | null | undefined): T[] {
    const out: T[] = [];
    for (const r of this.io.sql.exec<{ seq: number; person: string; type: string; data: string }>(`SELECT seq, person, type, data FROM events WHERE ${where}`, ...b).toArray()) {
      const d = this.rowRec(r.data, tag);
      const v = d && isWho(r.person) ? parse(d, { seq: Number(r.seq), person: r.person, type: r.type }) : null;
      if (v != null) out.push(v);
    }
    return out;
  }

  /** At most `max` of the `events` rows `where` matches deleted (their seqs read first: a bounded write), and whether
   *  more are left. */
  dropBatch(where: string, b: Bind[], max: number): { n: number; more: boolean } {
    if (max <= 0) return { n: 0, more: !!this.io.sql.exec(`SELECT 1 FROM events WHERE ${where} LIMIT 1`, ...b).toArray().length };
    const seqs = this.io.sql.exec<{ seq: number }>(`SELECT seq FROM events WHERE ${where} LIMIT ?`, ...b, Number.isFinite(max) ? max + 1 : -1).toArray().map((r) => Number(r.seq));
    const take = seqs.slice(0, max);
    if (take.length) this.io.sql.exec('DELETE FROM events WHERE seq IN (SELECT value FROM json_each(?))', JSON.stringify(take));
    return { n: take.length, more: seqs.length > take.length };
  }

  /** The record's clock (lastAt: at or after its newest row, a read's `now` possibly), for a notice after an import and
   *  admin counts' `newest`, or null. */
  newestAt(): string | null {
    return this.lastAt ? new Date(this.lastAt).toISOString() : null;
  }

  uploadRows(): unknown[][] {
    return this.io.sql.exec<{ at: string; person: string; status: string; bytes: number; notes: string }>('SELECT at, person, status, bytes, notes FROM uploads ORDER BY seq').toArray()
      .map((r) => [r.at, r.person, r.status, r.bytes, r.notes]);
  }
}
