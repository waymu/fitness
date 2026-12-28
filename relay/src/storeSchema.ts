// The record's tables (store.ts): the SQL it needs, the guard that keeps Apple Health's rows, the schema and its
// ordered migrations.
import { isPersonId } from '../../app/src/lib/contract/api.ts';
import { inbodyOf } from '../../app/src/lib/contract/bodyEst.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { IMG_COUNT_TABLE, IMG_KINDS, imgTable } from './img.ts';
import { LEDGER_TABLES } from './ledger.ts';
import { addFinLogG, FIN_TABLES, FIN_X_INDEX } from './finance.ts';
import { addDetCols, dropOsmCols, PLACES_TABLES } from './places.ts';
import { purgeShares, SHARE_TABLES } from './share.ts';
import { addCalOpts, CAL_TABLES } from './calendar.ts';
import type { Rec, Sql } from './sql.ts';


/** A statement that deletes, changes or drops Apple Health's rows (the `metrics` table itself: never pruned or
 *  compacted, the user's standing rule); keepMetrics refuses it. test/metrics-kept.test.ts checks the source too. */
export const METRICS_TOUCH = /\b(?:DELETE\s+FROM|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|UPDATE(?:\s+OR\s+\w+)?|(?:INSERT\s+OR\s+)?REPLACE\s+INTO|ALTER\s+TABLE|TRUNCATE(?:\s+TABLE)?)\s+["`]?metrics\b/i;

/** A statement that deletes, changes or drops a row of the money's history (`fin_log`: append-only, its rows never
 *  rewritten, docs/finance.md; the nightly digest would call it a drift), or its table. A column added (`ALTER TABLE
 *  fin_log ADD …`: no row rewritten) and `INSERT OR IGNORE` (the load) are not. keepMetrics refuses it too;
 *  test/metrics-kept.test.ts checks the source. */
export const FIN_LOG_TOUCH = /\b(?:DELETE\s+FROM|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|UPDATE(?:\s+OR\s+\w+)?|(?:INSERT\s+OR\s+)?REPLACE\s+INTO|TRUNCATE(?:\s+TABLE)?)\s+["`]?fin_log\b|\bALTER\s+TABLE\s+["`]?fin_log\b["`]?\s+(?!\s*ADD\b)/i;

/** `sql` that throws on a METRICS_TOUCH or FIN_LOG_TOUCH statement (before it runs). */
export function keepMetrics(sql: Sql): Sql {
  return {
    exec: (q, ...b) => {
      if (METRICS_TOUCH.test(q)) throw new Error('metrics are never deleted or changed');
      if (FIN_LOG_TOUCH.test(q)) throw new Error('fin_log is never deleted or changed');
      return sql.exec(q, ...b);
    }
  } as Sql;
}

export const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  // value is REAL: weights and body metrics have one decimal
  'CREATE TABLE IF NOT EXISTS metrics (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, person TEXT NOT NULL, date TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, late INTEGER, UNIQUE (person, date, metric, at))',
  'CREATE INDEX IF NOT EXISTS metrics_at ON metrics (at)',
  'CREATE INDEX IF NOT EXISTS metrics_late ON metrics (late) WHERE late IS NOT NULL',
  'CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, at TEXT NOT NULL, person TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL, slot TEXT UNIQUE, late INTEGER)',
  'CREATE INDEX IF NOT EXISTS events_at ON events (at)',
  'CREATE INDEX IF NOT EXISTS events_late ON events (late) WHERE late IS NOT NULL',
  // the signatures of the admin's one-shot ops (ADMIN_ONCE) of the last ADMIN_SEEN_MS: a replay is refused
  'CREATE TABLE IF NOT EXISTS admin_seen (sig TEXT PRIMARY KEY, t INTEGER NOT NULL) WITHOUT ROWID',
  // every event id ever accepted, also of events a later one replaced
  'CREATE TABLE IF NOT EXISTS ids (id TEXT PRIMARY KEY) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS uploads (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, person TEXT NOT NULL, status TEXT NOT NULL, bytes INTEGER NOT NULL, notes TEXT NOT NULL, UNIQUE (at, person))',
  'CREATE INDEX IF NOT EXISTS uploads_person ON uploads (person, seq)'
];

/**
 * The ordered migrations (meta `schema_v`: how many have run). Each runs once, in its own transaction, after SCHEMA;
 * a new table or index is a new step at the end, never an edit of one that shipped. A step that fills a table from the
 * rows already there is how it starts out right; from then on the writes keep it.
 */
export const MIGRATIONS: readonly ((sql: Sql) => void)[] = [
  // 1 (2026-11-05): the shop's and the tallies' reads by person
  (sql) => void sql.exec('CREATE INDEX IF NOT EXISTS events_type_person ON events (type, person)'),
  // 2 (2026-11-05): each day's latest value per person and metric, so an ingest compares against it without reading
  // the body's days of history. The history (`metrics`) is unchanged, append-only.
  (sql) => {
    sql.exec('CREATE TABLE IF NOT EXISTS metrics_latest (person TEXT NOT NULL, date TEXT NOT NULL, metric TEXT NOT NULL, at TEXT NOT NULL, seq INTEGER NOT NULL, value REAL NOT NULL, PRIMARY KEY (person, date, metric)) WITHOUT ROWID');
    sql.exec(`INSERT OR REPLACE INTO metrics_latest (person, date, metric, at, seq, value)
      SELECT person, date, metric, at, seq, value FROM (
        SELECT person, date, metric, at, seq, value, row_number() OVER (PARTITION BY person, date, metric ORDER BY at DESC, seq DESC) AS rn FROM metrics
      ) WHERE rn = 1`);
  },
  // 3 (2026-11-05): the values an ingest holds back rather than append (a past day's 0 over a value above it: a run
  // that read nothing, or a real correction), kept for good, never served; the admin lists and promotes them
  (sql) => void sql.exec('CREATE TABLE IF NOT EXISTS metrics_held (person TEXT NOT NULL, date TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, at TEXT NOT NULL, last TEXT NOT NULL, n INTEGER NOT NULL, promoted TEXT, PRIMARY KEY (person, date, metric, value)) WITHOUT ROWID'),
  // 4 (2026-11-13): `events_type ON events (type)` dropped: events_type_person's leftmost column serves every read by
  // type, and the index cost a row written per event
  (sql) => void sql.exec('DROP INDEX IF EXISTS events_type'),
  // 5 (2026-11-19): the InBody readings (`body_in`, a row a metric) made `inbody` sheets (a row a day, the admin's:
  // contract/bodyEst.ts), then dropped: nothing of the からだ is typed in. A new epoch after, so
  // the phones fetch the sheets (their `at` the readings')
  (sql) => {
    const sheets = new Map<string, { at: string; who: unknown; d: Rec }>();
    for (const r of sql.exec<{ at: string; person: string; data: string }>("SELECT at, person, data FROM events WHERE type = 'body_in' ORDER BY at, seq").toArray()) {
      let d: unknown;
      try { d = JSON.parse(r.data); } catch { continue; }
      if (!isRec(d) || typeof d.m !== 'string') continue;
      const who = d.person ?? r.person, k = `${String(who)}|${String(d.date)}`;
      const sh = sheets.get(k) ?? { at: r.at, who, d: { date: d.date } };
      sh.at = r.at;
      sh.d[d.m] = d.v;
      sheets.set(k, sh);
    }
    for (const sh of sheets.values()) {
      const data = inbodyOf(sh.d);
      if (!data || !isPersonId(sh.who)) continue;
      const id = `inbody-${sh.who}-${data.date}`;
      sql.exec('INSERT OR IGNORE INTO ids (id) VALUES (?)', id);
      sql.exec("INSERT OR REPLACE INTO events (id, at, person, type, data, slot, late) VALUES (?, ?, ?, 'inbody', ?, ?, NULL)", id, sh.at, sh.who, JSON.stringify(data), `inbody|${sh.who}|${data.date}`);
    }
    if (sheets.size) sql.exec("UPDATE meta SET v = 'e' || (CAST(substr(v, 2) AS INTEGER) + 1) WHERE k = 'rev'");
    sql.exec("DELETE FROM events WHERE type = 'body_in'");
  },
  // 6 (2026-11-20): the custom foods' pictures (img.ts: `food_custom` `img`), a row each, its bytes a BLOB
  (sql) => void sql.exec(imgTable(IMG_KINDS.food)),
  // 7 (2026-11-20): 共有リンク (share.ts): the links, their visits, the day's visitor hashes
  (sql) => {
    for (const q of SHARE_TABLES) sql.exec(q);
  },
  // 8 (2026-11-22): 行きたい場所 (places.ts): the shared Maps list, its categories and OpenStreetMap's hours
  (sql) => {
    for (const q of PLACES_TABLES) sql.exec(q);
  },
  // 9 (2026-11-23): 行きたい場所: the uncategorised by an index (places_uncat) (and OpenStreetMap's matches looked up
  // again: gone with its columns, step 12)
  (sql) => {
    for (const q of PLACES_TABLES) sql.exec(q);
  },
  // 10 (2026-11-24): the stored ledger (ledger.ts): each person's かいがら, pocket, pieces, games and ずかん totals, kept
  // in place, and the log of the ops applied (docs/backend.md#the-ledger); seeded at each person's first op (ledgerReady)
  (sql) => {
    for (const q of LEDGER_TABLES) sql.exec(q);
  },
  // 11 (2026-11-24): 行きたい場所: Google's details on each place (places.ts DET_COLS: the daily scrape's, admin
  // places_details)
  (sql) => addDetCols(sql),
  // 12 (2026-11-24): 行きたい場所: OpenStreetMap's columns dropped (places.ts dropOsmCols)
  (sql) => dropOsmCols(sql),
  // 13 (2026-11-24): 行きたい場所: each card's openings (places.ts place_opens: the details queue's order)
  (sql) => {
    for (const q of PLACES_TABLES) sql.exec(q);
  },
  // 14 (2026-11-28): the shared money (finance.ts): its append-only log and the pairing codes; two new tables, empty,
  // and no index on `events` (its rows read by events_type_person and events_at)
  (sql) => {
    for (const q of FIN_TABLES) sql.exec(q);
  },
  // 15 (2026-11-29): the money's history grouped (finance.ts addFinLogG): fin_log's `g` (a desk batch's, an import's or
  // a sync's run; a column added, no row rewritten) and a partial index on it (the rows with a `g` only: every row
  // there is null, so building it writes nothing; then a row per batched op)
  (sql) => addFinLogG(sql),
  // 16 (2026-11-29): 15 again — a record already at 15 from the reverted per-device keys (6e2bcbe7b's fin_dev, deployed
  // to the test copy and production on 11-28 before f3b8c8eb3 reverted it) skipped 15 above, so its fin_log had no `g`
  // and every money write failed (the test copy's smoke, 2026-11-29); addFinLogG adds what's missing, nothing twice.
  // (fin_dev, empty, stays: never read.)
  (sql) => addFinLogG(sql),
  // 17 (2026-12-06): the bank lines by the entry each links (finance.ts FIN_X_INDEX: partial, the fin_b rows alone),
  // for the write rules' one-link-an-entry and the entry edits that would break a link (store.ts finRefusal)
  (sql) => void sql.exec(FIN_X_INDEX),
  // 18 (2026-12-08): トレイル's photos (img.ts HIKE: `hike_pic` `img`, `th`), a row each picture, its bytes a BLOB; a side
  // table, empty (nothing written but its schema)
  (sql) => void sql.exec(imgTable(IMG_KINDS.hike)),
  // 19 (2026-12-08): a static share's secret and the picked trails' items, two columns on `share` (gone with the
  // table's rebuild, step 21: a record that never had them needs nothing here)
  () => {},
  // 20 (2026-12-08): each person's pictures counted (img.ts IMG_COUNT_TABLE), so an upload's cap check reads one row,
  // not the whole table; a side table, filled once from food_img and hike_img (both read once, ≤ 6 rows written; not
  // `events`)
  (sql) => {
    sql.exec(IMG_COUNT_TABLE);
    for (const t of ['food_img', 'hike_img']) sql.exec(`INSERT OR REPLACE INTO img_count (tbl, who, n) SELECT '${t}', who, count(*) FROM ${t} GROUP BY who`);
  },
  // 21 (2026-12-08): every share deleted, its visits and the day's hashes too, the user's call (none was ever really
  // shared: a share is now a kind, nothing picked); `share` rebuilt empty without `secret` and `items` (share.ts
  // purgeShares; rows deleted ≤ the few links and their visits; not `events`)
  (sql) => purgeShares(sql),
  // 22 (2026-12-09): 日程調整カレンダー (calendar.ts): the calendars and each member's marks, two side tables, empty
  // (nothing written but their schema; not `events`)
  (sql) => {
    for (const q of CAL_TABLES) sql.exec(q);
  },
  // 23 (2026-12-28): a calendar's options (calendar.ts addCalOpts: its type, 日程調整 or 空き予定, and a 空き予定 one's
  // theme and greeting), one column on `cal` (no row rewritten; not `events`)
  (sql) => addCalOpts(sql)
];
/** Each migration's id, for good (storeBase.ts migrate: the record keeps the ids it ran, meta `schema_ids`, and says
 *  `schema_ok` false when they aren't the code's: 11-29's reverted migration, whose number a later one took and was
 *  skipped on a copy that had run it). A new migration takes a new id, never one used before (`<date>-<slug>`); the
 *  first 22 are `s1`…`s22`. */
export const MIGRATION_IDS: readonly string[] = [...Array.from({ length: 22 }, (_, i) => `s${i + 1}`), '2026-12-28-cal-opts'];
/** (relay/src/schemaV.ts: a literal, MIGRATIONS.length, held equal by test/schema.test.ts) */
export { SCHEMA_V } from './schemaV.ts';

/** The migrations from here on keep `events` as it is (docs/decisions.md#the-events-schema-is-frozen): no non-partial
 *  index on it, no rebuild; a side table or a partial index instead, the rows a step writes estimated in its comment.
 *  test/schema.test.ts refuses the rest. */
export const EVENTS_FROZEN_V = 17;
