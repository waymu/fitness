// The record's schema (src/storeSchema.ts MIGRATIONS, meta `schema_v`) and the tables the migrations add: metrics_latest
// (each day's latest value, an ingest's comparison: never the history).
import { beforeEach, describe, expect, it } from 'vitest';
import { SCHEMA_V, StoreCore } from '../src/store.ts';
import { EVENTS_FROZEN_V, MIGRATION_IDS, MIGRATIONS, SCHEMA } from '../src/storeSchema.ts';
import { memSql } from './sqlite.ts';
import { KEY_A, KEY_B } from './fixtures.ts';

const T0 = Date.parse('2026-11-02T03:00:00.000Z'); // 12:00 Tokyo

let now: number;
let db: ReturnType<typeof memSql>;
let store: StoreCore;
const make = () => new StoreCore({ sql: db.sql, tx: db.tx, keys: { KEY_A, KEY_B }, now: () => now, notify: () => {} });
const a = (action: string, extra: object = {}) => store.handle({ key: KEY_A, action, ...extra }, 100) as Record<string, any>;
const q = <T,>(sql: string, ...b: (string | number)[]) => db.db.prepare(sql).all(...b) as T[];

beforeEach(() => {
  now = T0;
  db = memSql();
  store = make();
});

/** A Shortcut body of `days` days to 2026-11-02 (its 32 days, as the phones send), steps `base + i`. */
function body(days: number, base: number) {
  const dates: string[] = [], steps: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(T0 - i * 86_400_000);
    dates.push(`${d.toLocaleString('en-US', { month: 'short', timeZone: 'Asia/Tokyo' })} ${d.getUTCDate()}, 2026 at 7:00 AM`);
    steps.push(String(base + i));
  }
  return { dates: dates.join('\n'), steps: steps.join('\n') };
}

describe('the migrations\' ids (schema_ok: 11-29\'s reverted migration, its number taken by a later one)', () => {
  const logs: [string, Record<string, unknown>][] = [];
  const mk = () => new StoreCore({ sql: db.sql, tx: db.tx, keys: { KEY_A, KEY_B }, now: () => now, notify: () => {}, log: (e, d) => void logs.push([e, d]) });
  const ids = () => JSON.parse(q<{ v: string }>("SELECT v FROM meta WHERE k = 'schema_ids'")[0].v) as { pre: number; ids: string[] };
  const ok = (s: StoreCore) => (s.handle({ action: 'health' }, 0) as unknown as { schema_ok: boolean }).schema_ok;
  beforeEach(() => void (logs.length = 0));

  it('one id a migration, each unique; a new record keeps every one it ran', () => {
    expect(MIGRATION_IDS).toHaveLength(MIGRATIONS.length);
    expect(new Set(MIGRATION_IDS).size).toBe(MIGRATION_IDS.length);
    expect(ids()).toEqual({ pre: 0, ids: [...MIGRATION_IDS] });
    expect(ok(store)).toBe(true);
  });

  it('a record from before the ids: taken as it is up to its schema_v, said once (schema.seed), then checked', () => {
    db.db.exec("DELETE FROM meta WHERE k = 'schema_ids'");
    const s = mk();
    expect(ids()).toEqual({ pre: SCHEMA_V, ids: [] });
    expect([ok(s), logs]).toEqual([true, [['schema.seed', { pre: SCHEMA_V }]]]);
    mk();
    expect(logs.filter(([e]) => e === 'schema.seed')).toHaveLength(1);
  });

  it('a copy that ran a migration since reverted, its number now another\'s: schema_ok false, do.error `schema`', () => {
    db.db.prepare("UPDATE meta SET v = ? WHERE k = 'schema_ids'").run(JSON.stringify({ pre: 0, ids: [...MIGRATION_IDS.slice(0, -1), '2026-11-29-fin-dev'] }));
    const s = mk();
    expect(ok(s)).toBe(false);
    expect(logs).toContainEqual(['do.error', { where: 'schema', name: 'mismatch', msg: '' }]);
  });

  it('a record ahead of the code (a rollback past a migration): schema_ok false', () => {
    db.db.prepare("UPDATE meta SET v = ? WHERE k = 'schema_v'").run(String(SCHEMA_V + 1));
    db.db.prepare("UPDATE meta SET v = ? WHERE k = 'schema_ids'").run(JSON.stringify({ pre: 0, ids: [...MIGRATION_IDS, '2027-01-01-next'] }));
    expect(ok(mk())).toBe(false);
  });
});

describe('the migrations', () => {
  it('run once each, in order, and say so (schema_v)', () => {
    expect(store.schemaV()).toBe(SCHEMA_V);
    expect(q<{ v: string }>("SELECT v FROM meta WHERE k = 'schema_v'")[0].v).toBe(String(SCHEMA_V));
    expect(q<{ name: string }>("SELECT name FROM sqlite_master WHERE name = 'events_type_person'")).toHaveLength(1);
    make(); // a restart: nothing again
    expect(store.schemaV()).toBe(SCHEMA_V);
  });

  it('a record from before them is brought up: each day’s latest from its history, and an ingest goes on as before', () => {
    a('ingest', body(3, 1000));
    now += 60_000;
    a('ingest', body(3, 2000));
    // the record as it was before: no metrics_latest, no schema_v
    db.db.exec("DROP TABLE metrics_latest; DROP INDEX events_type_person; DELETE FROM meta WHERE k = 'schema_v'");
    store = make();
    expect(store.schemaV()).toBe(SCHEMA_V);
    expect(q<{ date: string; value: number }>("SELECT date, value FROM metrics_latest WHERE metric = 'steps' ORDER BY date")).toEqual([
      { date: '2026-10-31', value: 2002 }, { date: '2026-11-01', value: 2001 }, { date: '2026-11-02', value: 2000 }
    ]);
    now += 60_000;
    expect(a('ingest', body(3, 2000)).metrics).toBe(0); // the same values: nothing appended
    expect(a('ingest', body(3, 3000)).metrics).toBe(3);
  });
});

describe('an ingest’s comparison (O8)', () => {
  it('reads each day’s latest row, never the history: a 32-day body over a month of hourly runs', () => {
    // 2026-11-05 relay review O8: each run reread the 32 days' every row (~24 runs a day × 32 days)
    for (let h = 0; h < 30 * 24; h += 1) {
      now = T0 + h * 3600_000 - 30 * 86_400_000;
      a('ingest', body(32, 5000 + h));
    }
    now = T0;
    const before = db.reads();
    a('ingest', body(32, 99_000));
    // 32 latest rows read (and the few reads of meta, uploads), not the ~32 × 720 rows of history
    expect(db.reads() - before).toBeLessThan(100);
    expect(q<{ n: number }>('SELECT count(*) AS n FROM metrics')[0].n).toBeGreaterThan(20_000); // the history kept
  });
});

describe('the events indexes (migration 4)', () => {
  /** A query's plan, its steps joined. */
  const plan = (sql: string, ...b: string[]) => q<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...b).map((r) => r.detail).join(' | ');

  it('drops events_type: the reads by type use events_type_person', () => {
    expect(q<{ name: string }>("SELECT name FROM sqlite_master WHERE name = 'events_type'")).toEqual([]);
    for (const [sql, ...b] of [
      ["SELECT seq, person, data FROM events WHERE type = 'board'"],
      ["SELECT count(*) AS n FROM events WHERE type = 'wtask'"],
      ["SELECT type, data FROM events WHERE type IN ('tally', 'tally_back') AND person = ?", 'A'],
      ["SELECT person, at, data FROM events WHERE type = 'farm' ORDER BY at, seq"],
      ["SELECT 1 FROM events WHERE type = 'farm' LIMIT 1"],
      ["SELECT type, data FROM events WHERE type IN ('spend', 'spend_void') AND instr(data, ?) > 0", 'x'],
      ['SELECT data FROM events WHERE type = ?', 'pack']
    ]) expect(plan(sql, ...b), sql).toContain('events_type_person');
  });

  it('a record from before it loses the index', () => {
    db.db.exec("CREATE INDEX events_type ON events (type); UPDATE meta SET v = '3' WHERE k = 'schema_v'");
    store = make();
    expect(store.schemaV()).toBe(SCHEMA_V);
    expect(q<{ name: string }>("SELECT name FROM sqlite_master WHERE name = 'events_type'")).toEqual([]);
  });
});

describe('the InBody sheets (migration 5, store.ts inbody)', () => {
  const sheets = () => q<{ id: string; person: string; data: string; slot: string }>("SELECT id, person, data, slot FROM events WHERE type = 'inbody' ORDER BY slot");
  const row = (id: string, at: string, who: string, d: object) =>
    db.db.prepare("INSERT INTO events (id, at, person, type, data, slot, late) VALUES (?, ?, ?, 'body_in', ?, NULL, NULL)").run(id, at, who, JSON.stringify(d));

  it('the readings (`body_in`, a row a metric) become a sheet a day, whose `person` they named; a new epoch; `body_in` gone', () => {
    // (made-up values: the record's own never live in the repo)
    row('i1', '2026-11-01T00:00:00.000Z', 'A', { date: '2026-11-01', m: 'muscle_kg', v: 30.1, person: 'B' });
    row('i2', '2026-11-01T00:00:01.000Z', 'A', { date: '2026-11-01', m: 'smm_kg', v: 17.2, person: 'B' });
    row('i3', '2026-11-02T00:00:00.000Z', 'B', { date: '2026-11-02', m: 'muscle_kg', v: 30.5 }); // half a sheet: dropped
    db.db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('schema_v', '4')").run();
    const rev = store.rev();
    store = make();
    expect(sheets()).toEqual([{ id: 'inbody-B-2026-11-01', person: 'B', data: JSON.stringify({ date: '2026-11-01', muscle_kg: 30.1, smm_kg: 17.2 }), slot: 'inbody|B|2026-11-01' }]);
    expect(q("SELECT 1 FROM events WHERE type = 'body_in'")).toEqual([]);
    expect(store.rev()).toBe(`e${Number(rev.slice(1)) + 1}`);
  });

  it('the admin’s alone: a sheet a day (again replaces it), its values in range; no phone’s', () => {
    expect(store.inbody({ id: 'ib-1', who: 'B', date: '2026-11-01', muscle_kg: 30.1, smm_kg: 17.2 })).toMatchObject({ ok: true, id: 'ib-1' });
    expect(store.inbody({ id: 'ib-1', who: 'B', date: '2026-11-01', muscle_kg: 30.1, smm_kg: 17.2 })).toEqual({ ok: true, duplicate: true });
    now += 1000;
    expect(store.inbody({ id: 'ib-2', who: 'B', date: '2026-11-01', muscle_kg: 30.2, smm_kg: 17.2 })).toMatchObject({ ok: true });
    expect(sheets().map((r) => [r.id, JSON.parse(r.data).muscle_kg])).toEqual([['ib-2', 30.2]]);
    for (const bad of [{ who: 'G' }, { muscle_kg: 5 }, { smm_kg: 17.25 }, { date: '2026-02-30' }, { id: '' }])
      expect(store.inbody({ id: 'ib-3', who: 'A', date: '2026-11-01', muscle_kg: 40, smm_kg: 24, ...bad })).toEqual({ ok: false, error: 'bad_request' });
    for (const [type, data] of [['inbody', { date: '2026-11-01', muscle_kg: 40, smm_kg: 24 }], ['body_in', { date: '2026-11-01', m: 'muscle_kg', v: 40 }]] as const)
      expect(a('event', { id: `p-${type}`, type, data })).toEqual({ ok: false, error: 'bad_request' });
  });
});

describe('the events schema is frozen (docs/decisions.md#the-events-schema-is-frozen)', () => {
  /** What a step may not do to `events`: a non-partial index (a row written per existing event, and per event for
   *  good), or a rebuild (a drop, a rename, a dropped column: every row rewritten). */
  const refused = (q: string): string | null => {
    const s = q.replace(/\s+/g, ' ');
    const ix = /\bCREATE (?:UNIQUE )?INDEX\b.*?\bON ["`]?events["`]? ?\(/i.exec(s);
    if (ix && !/\)\s*WHERE\b/i.test(s.slice(ix.index))) return 'a non-partial index on events';
    if (/\b(?:DROP TABLE(?: IF EXISTS)?|ALTER TABLE) ["`]?events["`]?(?!\w)(?! ADD\b)/i.test(s)) return 'a rebuild of events';
    return null;
  };

  it('the checker: refuses an index on events without a WHERE, and a rebuild; lets a partial index or a side table by', () => {
    expect(refused('CREATE INDEX IF NOT EXISTS events_x ON events (type, at)')).toBe('a non-partial index on events');
    expect(refused('CREATE UNIQUE INDEX e ON\n events(id, at)')).toBe('a non-partial index on events');
    expect(refused('DROP TABLE IF EXISTS events')).toBe('a rebuild of events');
    expect(refused('ALTER TABLE events RENAME TO events_old')).toBe('a rebuild of events');
    expect(refused('ALTER TABLE events DROP COLUMN late')).toBe('a rebuild of events');
    expect(refused("CREATE INDEX IF NOT EXISTS events_fin ON events (at) WHERE type = 'fin'")).toBeNull();
    expect(refused('ALTER TABLE events ADD COLUMN g TEXT')).toBeNull();
    expect(refused('CREATE INDEX IF NOT EXISTS fin_log_g ON fin_log (g) WHERE g IS NOT NULL')).toBeNull();
    expect(refused('CREATE TABLE IF NOT EXISTS events_side (id TEXT PRIMARY KEY)')).toBeNull();
    expect(refused('CREATE INDEX IF NOT EXISTS events_side_x ON events_side (id)')).toBeNull();
  });

  it('schemaV.ts says the migrations\' count (relay.yml\'s post-deploy check reads it): bump it with a migration', () => {
    expect(SCHEMA_V).toBe(MIGRATIONS.length);
  });

  it(`no migration after ${EVENTS_FROZEN_V} indexes events without a WHERE or rebuilds it`, () => {
    expect(EVENTS_FROZEN_V).toBeLessThanOrEqual(MIGRATIONS.length);
    // the record as it is at the frozen version, then each later step run on it, its statements read
    const d = memSql();
    for (const s of SCHEMA) d.sql.exec(s);
    for (let i = 0; i < EVENTS_FROZEN_V; i++) MIGRATIONS[i](d.sql);
    const seen: string[] = [];
    const rec = { exec: (q: string, ...b: never[]) => (seen.push(q), d.sql.exec(q, ...b)) } as typeof d.sql;
    for (let i = EVENTS_FROZEN_V; i < MIGRATIONS.length; i++) MIGRATIONS[i](rec);
    expect(seen.map((q) => [q, refused(q)]).filter(([, r]) => r)).toEqual([]);
  });

  it('step 22 (予定調整カレンダー): the two side tables only, empty, nothing written to `events`; a record at 21 brought up', () => {
    const d = memSql();
    for (const s of SCHEMA) d.sql.exec(s);
    for (let i = 0; i < 21; i++) MIGRATIONS[i](d.sql);
    const seen: string[] = [];
    MIGRATIONS[21]({ exec: (s: string, ...b: never[]) => (seen.push(s), d.sql.exec(s, ...b)) } as typeof d.sql);
    expect(seen.map((s) => s.match(/^CREATE TABLE IF NOT EXISTS (\w+)/)?.[1])).toEqual(['cal', 'cal_mark']);
    expect(seen.join('\n')).not.toMatch(/\bevents\b/);
    expect(q<{ n: number }>("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('cal', 'cal_mark')")[0].n).toBe(2);
    expect(store.schemaV()).toBe(23);
  });

  it('step 23 (a calendar’s options): one column on `cal`, its rows untouched and read as 予定調整; once (run again, nothing)', () => {
    const d = memSql();
    for (const s of SCHEMA) d.sql.exec(s);
    for (let i = 0; i < 22; i++) MIGRATIONS[i](d.sql);
    d.sql.exec("INSERT INTO cal (id, title, months, members, by, at, upd) VALUES ('0123456789abcdef', 't', '[\"2027-01\"]', '[]', 'A', 'x', 'x')");
    const seen: string[] = [];
    const spy = { exec: (s: string, ...b: never[]) => (seen.push(s), d.sql.exec(s, ...b)) } as typeof d.sql;
    MIGRATIONS[22](spy);
    MIGRATIONS[22](spy);
    expect(seen.filter((s) => /^ALTER TABLE/.test(s))).toEqual(["ALTER TABLE cal ADD COLUMN opts TEXT NOT NULL DEFAULT '{}'"]);
    expect(seen.join('\n')).not.toMatch(/\bevents\b/);
    expect(d.sql.exec<{ opts: string; title: string }>('SELECT opts, title FROM cal').toArray()).toEqual([{ opts: '{}', title: 't' }]);
  });
});
