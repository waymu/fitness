// カレンダー on the relay (docs/calendar.md, docs/sharing.md, docs/backend.md; the contract
// app/src/lib/contract/calendar.ts): the record's `cal` and `cal_mark` side tables (never `events`), the members' `/api`
// actions (cal_list, cal_get, cal_save, cal_del, cal_mark), a calendar's data as its share's snapshot and a mark's reply
// (data), a mark batch applied (apply: the friends' `POST /share/mark` through share.ts ShareCore.mark, refused on a
// 空き予定 (`avail`) calendar; the app's keyed cal_mark), and the backup's rows. One row a (calendar, member): their
// marks packed, a char a day (CalRow); an `avail` calendar has one member, made here (AVAIL_NAME). Free of the Workers
// runtime (test/calendar.test.ts).
import { isIsoAt, isWho, type Who } from '../../app/src/lib/contract/api.ts';
import {
  calCellsOf, calDataOf, calDraftOf, calName, calOptsOf, calShareDays, inCalRange, isCalId, isCalMemberId, withCells, CAL_GONE, CAL_LIVE_MAX,
  CAL_NAME_MAX, type CalCell, type CalData, type CalDef, type CalMarkReply, type CalMarks, type CalMember, type CalRow
} from '../../app/src/lib/contract/calendar.ts';
import { newShareId, shareExp, type SharePreset, type ShareRow } from '../../app/src/lib/contract/share.ts';
import { randomHex } from '../../app/src/lib/contract/hex.ts';
import { fail, inserted, iso, jsonOf, type Bind, type Rec, type Sql } from './sql.ts';
import { isRec, oneOf } from '../../app/src/lib/contract/guards.ts';

/** The tables (storeSchema.ts MIGRATIONS step 22): a calendar a row; a member's marks in it a row (CalRow JSON). */
export const CAL_TABLES = [
  'CREATE TABLE IF NOT EXISTS cal (id TEXT PRIMARY KEY, title TEXT NOT NULL, months TEXT NOT NULL, members TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, upd TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS cal_mark (cal TEXT NOT NULL, member TEXT NOT NULL, marks TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (cal, member)) WITHOUT ROWID'
];
/** storeSchema.ts's step `2026-12-28-cal-opts`: a calendar's options column (CalOpts JSON; a row from before it, `{}`:
 *  a 日程調整 one), once (no row rewritten). */
export function addCalOpts(sql: Sql): void {
  if (!sql.exec<{ name: string }>('PRAGMA table_info(cal)').toArray().some((r) => r.name === 'opts')) sql.exec("ALTER TABLE cal ADD COLUMN opts TEXT NOT NULL DEFAULT '{}'");
}
/** An `avail` calendar's one member's name (never shown: its link's viewer draws no names). */
const AVAIL_NAME = 'わたしたち';

const CAL_ACTIONS = ['cal_list', 'cal_get', 'cal_save', 'cal_del', 'cal_mark'] as const;
export type CalAction = (typeof CAL_ACTIONS)[number];
export const isCalAction = oneOf(CAL_ACTIONS);

/** What a calendar asks of 共有 (share.ts ShareCore): its newest live link, a new one, the live ones' expiry moved on
 *  to a horizon, every one of them deleted (with their visits). */
interface CalShares {
  live(ref: string): ShareRow | null;
  liveAll(): Map<string, ShareRow>;
  add(me: Who, ref: string, days: SharePreset): ShareRow;
  extend(ref: string, exp: string): void;
  drop(ref: string): void;
}

export interface CalIO {
  sql: Sql;
  tx<R>(fn: () => R): R;
  now(): number;
  shares: CalShares;
  /** `cal` (info, a refusal warn): an edit's outcome, never a title or a name. */
  log?(e: 'cal', d: { op: 'make' | 'edit' | 'del'; ok: boolean; why?: string }): void;
}

type CalCols = { id: string; title: string; months: string; members: string; opts: string; by: string; at: string; upd: string };
const COLS = 'id, title, months, members, opts, by, at, upd';
const INSERT_CAL = `INTO cal (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
type Out = Rec & { ok: boolean };
const STALE: CalMarkReply = { ok: false, error: 'stale' };
const BAD: CalMarkReply = { ok: false, error: 'bad' };

/** A stored row's months, members and options (stored by this file: the JSON is its own). */
const defOf = (r: CalCols): CalDef => ({
  id: r.id, title: r.title, months: JSON.parse(r.months) as string[], members: JSON.parse(r.members) as CalMember[], opts: calOptsOf(JSON.parse(r.opts)), by: r.by as Who, at: r.at, upd: r.upd
});
/** A calendar as its row's values, in COLS's order (defOf's inverse). */
const valsOf = (c: CalDef): Bind[] => [c.id, c.title, JSON.stringify(c.months), JSON.stringify(c.members), JSON.stringify(c.opts), c.by, c.at, c.upd];

/** A dump's `cal` row as a calendar, or null (skipped): its id, `by` and times; the draft rules (calDraftOf), the title
 *  as kept, each member with its own id, once. Options none (a dump from before them) or without a type (`{}`: a row
 *  from before them, dumped as it was): a 日程調整 one; there but no object: skipped, never read as one friends may
 *  mark. An `avail` one's member the one the relay made, its name as kept. */
function calOfRow(r: unknown): CalDef | null {
  const [id, title, months, members, by, at, upd, opts] = Array.isArray(r) ? (r as unknown[]) : [];
  const o = opts === undefined ? {} : jsonOf(opts), mb = jsonOf(members);
  if (!isCalId(id) || !isWho(by) || !isIsoAt(at) || !isIsoAt(upd) || !isRec(o) || !Array.isArray(mb)) return null;
  const d = calDraftOf({ title, months: jsonOf(months), members: mb, opts: o.type === undefined ? undefined : o });
  const ids = mb.map((x) => (isRec(x) ? x.id : undefined));
  if ('problem' in d || d.title !== title || !ids.every(isCalMemberId) || new Set(ids).size !== ids.length) return null;
  let kept: CalMember[] = d.members.map((x, i) => ({ id: ids[i], name: x.name }));
  if (d.opts.type === 'avail') {
    const name = mb.length === 1 && isRec(mb[0]) ? mb[0].name : null;
    if (typeof name !== 'string' || !name || calName(name) !== name || [...name].length > CAL_NAME_MAX) return null;
    kept = [{ id: ids[0], name }];
  }
  return { id, title: d.title, months: d.months, members: kept, opts: d.opts, by, at, upd };
}

export class CalCore {
  constructor(private io: CalIO) {}

  /** A member id (8 hex) not in `taken`. */
  private memberId(taken: Set<string>): string {
    for (;;) {
      const id = randomHex(4);
      if (!taken.has(id)) return (taken.add(id), id);
    }
  }

  private row(id: string): CalCols | undefined {
    return this.io.sql.exec<CalCols>(`SELECT ${COLS} FROM cal WHERE id = ?`, id).toArray()[0];
  }
  private marksOf(id: string): CalMarks {
    const out: CalMarks = {};
    for (const r of this.io.sql.exec<{ member: string; marks: string }>('SELECT member, marks FROM cal_mark WHERE cal = ?', id).toArray()) out[r.member] = JSON.parse(r.marks) as CalRow;
    return out;
  }
  /** A member's row written (`at` its time), deleted when it has no mark left. */
  private put(id: string, m: string, row: CalRow, at: string): void {
    if (Object.keys(row).length) this.io.sql.exec('INSERT INTO cal_mark (cal, member, marks, at) VALUES (?, ?, ?, ?) ON CONFLICT (cal, member) DO UPDATE SET marks = excluded.marks, at = excluded.at', id, m, JSON.stringify(row), at);
    else this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ? AND member = ?', id, m);
  }

  /** A calendar's data (its share's snapshot, a mark's reply): 1 + M rows by its primary key; null when there's none. */
  data(id: string): CalData | null {
    const r = isCalId(id) ? this.row(id) : undefined;
    return r ? this.dataOf(defOf(r)) : null;
  }
  /** A calendar's data from its row already read: its marks' M rows. */
  private dataOf(d: CalDef): CalData {
    return { id: d.id, title: d.title, months: d.months, members: d.members, marks: this.marksOf(d.id), opts: d.opts, upd: d.upd };
  }

  /** A mark batch (already of its shape: isCalMemberId, calCellsOf) on calendar `id` as member `m`: gone `off` when
   *  there's no such calendar (a link left dangling by a restore answers as a read does), `bad` when it's a `friend`'s
   *  (its link's) on a 空き予定 one (ours alone to mark: nothing applied), `stale` when the member or a date isn't in it
   *  any more (nothing applied); else the member's row patched cell by cell (withCells: last writer wins a cell,
   *  nobody else's touched; deleted when emptied) in one transaction, and the calendar's data. */
  apply(id: string, m: string, cells: CalCell[], friend = false): CalMarkReply {
    return this.io.tx(() => {
      const r = this.row(id);
      if (!r) return CAL_GONE;
      const d = defOf(r);
      if (friend && d.opts.type === 'avail') return BAD;
      if (!d.members.some((x) => x.id === m) || !cells.every(([date]) => inCalRange(d.months, date))) return STALE;
      const held = this.io.sql.exec<{ marks: string }>('SELECT marks FROM cal_mark WHERE cal = ? AND member = ?', id, m).toArray()[0];
      this.put(id, m, withCells(held ? (JSON.parse(held.marks) as CalRow) : {}, d.months, cells), iso(this.io.now()));
      return { ok: true, data: this.dataOf(d) };
    });
  }

  // ---------------------------------------------------------------- the members' actions

  /** A phone's `/api` calendar action (any of the three keys). */
  api(me: Who, action: CalAction, b: Rec): Out {
    switch (action) {
      case 'cal_list': return this.list();
      case 'cal_get': return this.get(b);
      case 'cal_save': return this.save(me, b);
      case 'cal_del': return this.del(b);
      case 'cal_mark': return this.mark(b);
    }
  }

  /** `cal_list {}`: every calendar, the newest `upd` first, with its newest live link (no marks read). */
  private list(): Out {
    const live = this.io.shares.liveAll();
    const cals = this.io.sql.exec<CalCols>(`SELECT ${COLS} FROM cal ORDER BY upd DESC, id`).toArray().map((r) => ({ ...defOf(r), share: live.get(r.id) ?? null }));
    return { ok: true, cals };
  }

  /** `cal_get {id}`: the calendar, its marks, its newest live link; `bad_request` `gone` when there's none. */
  private get(b: Rec): Out {
    if (!isCalId(b.id)) return fail('bad_request');
    const r = this.row(b.id);
    if (!r) return fail('bad_request', 'gone');
    return { ok: true, cal: defOf(r), marks: this.marksOf(b.id), share: this.io.shares.live(b.id) };
  }

  /** `cal_save {id?, upd?, title, months, members, opts?}` (calDraftOf's rules). Without `id`: a new calendar and its
   *  link (calShareDays), `cap` past CAL_LIVE_MAX; an `avail` one given its one member. With it: `upd` must be the
   *  stored one (else `stale`: nothing changed), the type the stored one (else `type`: a type is fixed); kept ids
   *  renamed, new names given ids, a removed member's row deleted (an `avail` one's member kept as it is), the months
   *  no longer chosen cut from every row (a row emptied deleted), and when the months change, the live links that end
   *  before the new horizon moved on to it (a title or members edit leaves a link's chosen expiry as it is). */
  private save(me: Who, b: Rec): Out {
    const op = b.id === undefined ? 'make' : 'edit';
    const r = this.io.tx(() => (op === 'make' ? this.make(me, b) : this.edit(b)));
    this.io.log?.('cal', { op, ok: r.ok, ...(r.ok ? {} : { why: typeof r.detail === 'string' && ['cap', 'stale', 'gone', 'type'].includes(r.detail) ? r.detail : 'bad' }) });
    return r;
  }

  private make(me: Who, b: Rec): Out {
    const d = calDraftOf(b);
    if ('problem' in d) return fail('bad_request', d.problem);
    if (Number(this.io.sql.exec<{ n: number }>('SELECT count(*) AS n FROM cal').toArray()[0]?.n ?? 0) >= CAL_LIVE_MAX) return fail('bad_request', 'cap');
    const now = this.io.now(), at = iso(now), taken = new Set<string>();
    let id: string;
    do id = newShareId();
    while (this.row(id));
    const members = (d.opts.type === 'avail' ? [{ name: AVAIL_NAME }] : d.members).map((x) => ({ id: this.memberId(taken), name: x.name }));
    const cal: CalDef = { id, title: d.title, months: d.months, members, opts: d.opts, by: me, at, upd: at };
    this.io.sql.exec(`INSERT ${INSERT_CAL}`, ...valsOf(cal));
    return { ok: true, cal, share: this.io.shares.add(me, id, calShareDays(d.months, now)) };
  }

  private edit(b: Rec): Out {
    if (!isCalId(b.id) || typeof b.upd !== 'string') return fail('bad_request');
    const d = calDraftOf(b);
    if ('problem' in d) return fail('bad_request', d.problem);
    const r = this.row(b.id);
    if (!r) return fail('bad_request', 'gone');
    if (r.upd !== b.upd) return fail('bad_request', 'stale');
    const was = defOf(r), now = this.io.now(), at = iso(now);
    if (d.opts.type !== was.opts.type) return fail('bad_request', 'type');
    // (a member kept by its id, the draft's ids being distinct; an id the calendar never had is a new name's)
    const known = new Set(was.members.map((x) => x.id)), taken = new Set(known);
    const members = d.opts.type === 'avail' ? was.members : d.members.map((x) => ({ id: x.id && known.has(x.id) ? x.id : this.memberId(taken), name: x.name }));
    const ids = new Set(members.map((x) => x.id));
    for (const id of known) if (!ids.has(id)) this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ? AND member = ?', r.id, id);
    if (was.months.some((m) => !d.months.includes(m))) {
      for (const [member, row] of Object.entries(this.marksOf(r.id))) {
        const next = Object.fromEntries(Object.entries(row).filter(([m]) => d.months.includes(m)));
        if (Object.keys(next).length !== Object.keys(row).length) this.put(r.id, member, next, at);
      }
    }
    // (`upd` always moves on: a save in the same millisecond as the last is still another version)
    const upd = iso(Math.max(now, Date.parse(r.upd) + 1));
    this.io.sql.exec('UPDATE cal SET title = ?, months = ?, members = ?, opts = ?, upd = ? WHERE id = ?', d.title, JSON.stringify(d.months), JSON.stringify(members), JSON.stringify(d.opts), upd, r.id);
    if (was.months.join() !== d.months.join()) this.io.shares.extend(r.id, shareExp(now, calShareDays(d.months, now)));
    return { ok: true, cal: { ...was, title: d.title, months: d.months, members, opts: d.opts, upd }, share: this.io.shares.live(r.id) };
  }

  /** `cal_del {id}`: the calendar, its marks and its links (their visits too: the link then answers gone `off`). One
   *  already gone is ok. */
  private del(b: Rec): Out {
    if (!isCalId(b.id)) return fail('bad_request');
    const id = b.id;
    this.io.tx(() => {
      this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ?', id);
      this.io.sql.exec('DELETE FROM cal WHERE id = ?', id);
      this.io.shares.drop(id);
    });
    this.io.log?.('cal', { op: 'del', ok: true });
    return { ok: true };
  }

  /** `cal_mark {id, m, c}`: the friends' write's core (apply) on a member's key, none of the friends' budgets. Its
   *  refusals are `/api` Fails with the CalMarkReply error as the detail: `bad` (malformed), `gone` (no such
   *  calendar), `stale` (the member or a date not in it); else the CalMarkReply ok body. */
  private mark(b: Rec): Out {
    const cells = calCellsOf(b.c);
    if (!isCalId(b.id) || !isCalMemberId(b.m) || !cells) return fail('bad_request', 'bad');
    const r = this.apply(b.id, b.m, cells);
    return r.ok ? r : fail('bad_request', r.error);
  }

  // ---------------------------------------------------------------- the backup

  /** The backup's rows: `cal` `[id, title, monthsJSON, membersJSON, by, at, upd, optsJSON]`, `cal_mark` `[cal,
   *  member, marksJSON, at]`. */
  dumpRows(): { cal: unknown[][]; cal_mark: unknown[][] } {
    // (the options as read: a row from before them, `{}`, written out whole)
    const cal = this.io.sql.exec<CalCols>(`SELECT ${COLS} FROM cal ORDER BY at, id`).toArray().map((r) => [r.id, r.title, r.months, r.members, r.by, r.at, r.upd, JSON.stringify(defOf(r).opts)]);
    const cal_mark = this.io.sql.exec<{ cal: string; member: string; marks: string; at: string }>('SELECT cal, member, marks, at FROM cal_mark ORDER BY cal, member').toArray().map((r) => [r.cal, r.member, r.marks, r.at]);
    return { cal, cal_mark };
  }

  /** A dump's rows into the record (inside the load's transaction): a calendar once by its id (calOfRow), a member's
   *  marks once (its calendar held and naming it; calDataOf against the calendar). One held is kept as it is; the rest
   *  counted `skipped`. */
  load(rows: { cal?: unknown[]; cal_mark?: unknown[] }): { cal: number; cal_mark: number; skipped: number } {
    const out = { cal: 0, cal_mark: 0, skipped: 0 };
    for (const r of rows.cal ?? []) {
      const c = calOfRow(r);
      if (!c) out.skipped++;
      else if (inserted(this.io.sql, `INSERT OR IGNORE ${INSERT_CAL}`, ...valsOf(c))) out.cal++;
    }
    for (const r of rows.cal_mark ?? []) {
      const [cal, member, marks, at] = Array.isArray(r) ? (r as unknown[]) : [];
      const c = isCalId(cal) ? this.row(cal) : undefined;
      // (the marks as the calendar's data reads them: a member's, of its months; none left, skipped)
      const kept = c && isCalMemberId(member) ? calDataOf({ ...defOf(c), marks: { [member]: jsonOf(marks) } })?.marks[member] : undefined;
      if (!kept || !isIsoAt(at)) {
        out.skipped++;
        continue;
      }
      if (inserted(this.io.sql, 'INSERT OR IGNORE INTO cal_mark (cal, member, marks, at) VALUES (?, ?, ?, ?)', cal as string, member as string, JSON.stringify(kept), at)) out.cal_mark++;
    }
    return out;
  }
}
