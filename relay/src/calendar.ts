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
import { fail, inserted, iso, jsonOf, type Rec, type Sql } from './sql.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';

/** The tables (storeSchema.ts MIGRATIONS step 22): a calendar a row; a member's marks in it a row (CalRow JSON). */
export const CAL_TABLES = [
  'CREATE TABLE IF NOT EXISTS cal (id TEXT PRIMARY KEY, title TEXT NOT NULL, months TEXT NOT NULL, members TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, upd TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS cal_mark (cal TEXT NOT NULL, member TEXT NOT NULL, marks TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (cal, member)) WITHOUT ROWID'
];
/** storeSchema.ts's step `2026-12-28-cal-opts`: a calendar's options column (CalOpts JSON; a row from before it, `{}`:
 *  a 予定調整 one), once (no row rewritten). */
export function addCalOpts(sql: Sql): void {
  if (!sql.exec<{ name: string }>('PRAGMA table_info(cal)').toArray().some((r) => r.name === 'opts')) sql.exec("ALTER TABLE cal ADD COLUMN opts TEXT NOT NULL DEFAULT '{}'");
}
/** An `avail` calendar's one member's name (never shown: its link's viewer draws no names). */
const AVAIL_NAME = 'わたしたち';

const CAL_ACTIONS = ['cal_list', 'cal_get', 'cal_save', 'cal_del', 'cal_mark'] as const;
export type CalAction = (typeof CAL_ACTIONS)[number];
export const isCalAction = (v: unknown): v is CalAction => (CAL_ACTIONS as readonly unknown[]).includes(v);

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
const STALE: CalMarkReply = { ok: false, error: 'stale' };
const BAD: CalMarkReply = { ok: false, error: 'bad' };

/** A stored row's months, members and options (stored by this file: the JSON is its own). */
const defOf = (r: CalCols): CalDef => ({
  id: r.id, title: r.title, months: JSON.parse(r.months) as string[], members: JSON.parse(r.members) as CalMember[], opts: calOptsOf(JSON.parse(r.opts)), by: r.by as Who, at: r.at, upd: r.upd
});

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
      const next = withCells(held ? (JSON.parse(held.marks) as CalRow) : {}, d.months, cells);
      if (!Object.keys(next).length) this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ? AND member = ?', id, m);
      else this.io.sql.exec('INSERT INTO cal_mark (cal, member, marks, at) VALUES (?, ?, ?, ?) ON CONFLICT (cal, member) DO UPDATE SET marks = excluded.marks, at = excluded.at', id, m, JSON.stringify(next), iso(this.io.now()));
      return { ok: true, data: this.dataOf(d) };
    });
  }

  // ---------------------------------------------------------------- the members' actions

  /** A phone's `/api` calendar action (any of the three keys). */
  api(me: Who, action: CalAction, b: Rec): Rec & { ok: boolean } {
    switch (action) {
      case 'cal_list': return this.list();
      case 'cal_get': return this.get(b);
      case 'cal_save': return this.save(me, b);
      case 'cal_del': return this.del(b);
      case 'cal_mark': return this.mark(b);
    }
  }

  /** `cal_list {}`: every calendar, the newest `upd` first, with its marking members' count (`n`) and newest live link. */
  private list(): Rec & { ok: boolean } {
    const n = new Map(this.io.sql.exec<{ cal: string; n: number }>('SELECT cal, count(*) AS n FROM cal_mark GROUP BY cal').toArray().map((r) => [r.cal, Number(r.n)]));
    const live = this.io.shares.liveAll();
    const cals = this.io.sql.exec<CalCols>(`SELECT ${COLS} FROM cal ORDER BY upd DESC, id`).toArray().map((r) => ({ ...defOf(r), n: n.get(r.id) ?? 0, share: live.get(r.id) ?? null }));
    return { ok: true, cals };
  }

  /** `cal_get {id}`: the calendar, its marks, its newest live link; `bad_request` `gone` when there's none. */
  private get(b: Rec): Rec & { ok: boolean } {
    if (!isCalId(b.id)) return fail('bad_request');
    const r = this.row(b.id);
    if (!r) return fail('bad_request', 'gone');
    return { ok: true, cal: defOf(r), marks: this.marksOf(b.id), share: this.io.shares.live(b.id) };
  }

  /** `cal_save {id?, upd?, title, months, members, opts?}` (calDraftOf's rules). Without `id`: a new calendar and its
   *  link (calShareDays), `cap` past CAL_LIVE_MAX; an `avail` one given its one member. With it: `upd` must be the
   *  stored one (else `stale`: nothing changed), the type the stored one (else `type`: a type is fixed); kept ids
   *  renamed, new names given ids, a removed member's row deleted (an `avail` one's member kept as it is: its
   *  theme and greeting change), the months no longer chosen cut from every row (a row emptied deleted), and when the
   *  months change, the live links that end before the new horizon moved on to it (a title or members edit leaves a
   *  link's chosen expiry as it is). */
  private save(me: Who, b: Rec): Rec & { ok: boolean } {
    const op = b.id === undefined ? 'make' : 'edit';
    const r = this.io.tx(() => (op === 'make' ? this.make(me, b) : this.edit(b)));
    this.io.log?.('cal', { op, ok: r.ok, ...(r.ok ? {} : { why: typeof r.detail === 'string' && ['cap', 'stale', 'gone', 'type'].includes(r.detail) ? r.detail : 'bad' }) });
    return r;
  }

  private make(me: Who, b: Rec): Rec & { ok: boolean } {
    const d = calDraftOf(b);
    if ('problem' in d) return fail('bad_request', d.problem);
    if (Number(this.io.sql.exec<{ n: number }>('SELECT count(*) AS n FROM cal').toArray()[0]?.n ?? 0) >= CAL_LIVE_MAX) return fail('bad_request', 'cap');
    const now = this.io.now(), at = iso(now);
    let id: string;
    do id = newShareId();
    while (this.row(id));
    const taken = new Set<string>();
    const members = (d.opts.type === 'avail' ? [{ name: AVAIL_NAME }] : d.members).map((x) => ({ id: this.memberId(taken), name: x.name }));
    this.io.sql.exec('INSERT INTO cal (id, title, months, members, opts, by, at, upd) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, d.title, JSON.stringify(d.months), JSON.stringify(members), JSON.stringify(d.opts), me, at, at);
    const share = this.io.shares.add(me, id, calShareDays(d.months, now));
    return { ok: true, cal: defOf(this.row(id)!), share };
  }

  private edit(b: Rec): Rec & { ok: boolean } {
    if (!isCalId(b.id) || typeof b.upd !== 'string') return fail('bad_request');
    const d = calDraftOf(b);
    if ('problem' in d) return fail('bad_request', d.problem);
    const r = this.row(b.id);
    if (!r) return fail('bad_request', 'gone');
    if (r.upd !== b.upd) return fail('bad_request', 'stale');
    const was = defOf(r), now = this.io.now();
    if (d.opts.type !== was.opts.type) return fail('bad_request', 'type');
    const known = new Set(was.members.map((x) => x.id)), taken = new Set(known), kept = new Set<string>();
    // (a kept id once; an id the calendar never had, or one given twice, is a new name's; an `avail` one's its own)
    const members = d.opts.type === 'avail'
      ? was.members.map((x) => (kept.add(x.id), x))
      : d.members.map((x) => (x.id && known.has(x.id) && !kept.has(x.id) ? (kept.add(x.id), { id: x.id, name: x.name }) : { id: this.memberId(taken), name: x.name }));
    for (const id of known) if (!kept.has(id)) this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ? AND member = ?', r.id, id);
    const monthsChanged = was.months.join() !== d.months.join();
    if (was.months.some((m) => !d.months.includes(m))) {
      for (const x of this.io.sql.exec<{ member: string; marks: string }>('SELECT member, marks FROM cal_mark WHERE cal = ?', r.id).toArray()) {
        const row = JSON.parse(x.marks) as CalRow;
        const next = Object.fromEntries(Object.entries(row).filter(([m]) => d.months.includes(m)));
        if (Object.keys(next).length === Object.keys(row).length) continue;
        if (Object.keys(next).length) this.io.sql.exec('UPDATE cal_mark SET marks = ?, at = ? WHERE cal = ? AND member = ?', JSON.stringify(next), iso(now), r.id, x.member);
        else this.io.sql.exec('DELETE FROM cal_mark WHERE cal = ? AND member = ?', r.id, x.member);
      }
    }
    // (`upd` always moves on: a save in the same millisecond as the last is still another version)
    const upd = iso(Math.max(now, Date.parse(r.upd) + 1));
    this.io.sql.exec('UPDATE cal SET title = ?, months = ?, members = ?, opts = ?, upd = ? WHERE id = ?', d.title, JSON.stringify(d.months), JSON.stringify(members), JSON.stringify(d.opts), upd, r.id);
    if (monthsChanged) this.io.shares.extend(r.id, shareExp(now, calShareDays(d.months, now)));
    return { ok: true, cal: defOf(this.row(r.id)!), share: this.io.shares.live(r.id) };
  }

  /** `cal_del {id}`: the calendar, its marks and its links (their visits too: the link then answers gone `off`). One
   *  already gone is ok. */
  private del(b: Rec): Rec & { ok: boolean } {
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
  private mark(b: Rec): Rec & { ok: boolean } {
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

  /** A dump's rows into the record (inside the load's transaction): a calendar once by its id (the draft rules, its
   *  members' ids; its options, none in a dump from before them: a 予定調整 one; an `avail` one with its one member), a
   *  member's marks once (its calendar held and naming it; calDataOf against the calendar). One held is kept as it is;
   *  the rest counted `skipped`. */
  load(rows: { cal?: unknown[]; cal_mark?: unknown[] }): { cal: number; cal_mark: number; skipped: number } {
    const out = { cal: 0, cal_mark: 0, skipped: 0 };
    for (const r of rows.cal ?? []) {
      const [id, title, months, members, by, at, upd, opts] = Array.isArray(r) ? (r as unknown[]) : [];
      // (no options, a dump from before them, or `{}`, a row from before them dumped as it was: a 予定調整 one; options
      // there but no object: the row skipped, never read as one friends may mark)
      const op = opts === undefined ? undefined : jsonOf(opts);
      const ms = jsonOf(months), mb = jsonOf(members);
      const d = opts !== undefined && !isRec(op) ? { problem: 'opts' } : calDraftOf({ title, months: ms, members: mb, opts: isRec(op) && op.type === undefined ? undefined : op });
      const ids = Array.isArray(mb) ? mb.map((x) => (x as { id?: unknown })?.id) : [];
      const avail = !('problem' in d) && d.opts.type === 'avail';
      // (an `avail` one's member as the relay made it: one, its name kept)
      const one = avail && Array.isArray(mb) && mb.length === 1 ? (mb[0] as { name?: unknown }).name : null;
      if (!isCalId(id) || 'problem' in d || typeof title !== 'string' || d.title !== title || !isWho(by) || !isIsoAt(at) || !isIsoAt(upd) || !ids.every(isCalMemberId) || new Set(ids).size !== ids.length
        || (avail && (typeof one !== 'string' || !one || calName(one) !== one || [...one].length > CAL_NAME_MAX))) {
        out.skipped++;
        continue;
      }
      const mem = avail ? [{ id: ids[0] as string, name: one as string }] : d.members.map((x, i) => ({ id: ids[i] as string, name: x.name }));
      if (inserted(this.io.sql, 'INSERT OR IGNORE INTO cal (id, title, months, members, opts, by, at, upd) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, d.title, JSON.stringify(d.months), JSON.stringify(mem), JSON.stringify(d.opts), by, at, upd)) out.cal++;
    }
    for (const r of rows.cal_mark ?? []) {
      const [cal, member, marks, at] = Array.isArray(r) ? (r as unknown[]) : [];
      const c = isCalId(cal) ? this.row(cal) : undefined;
      const def = c && defOf(c);
      const row = jsonOf(marks);
      const data = def && isCalMemberId(member) && def.members.some((x) => x.id === member) && row && typeof row === 'object'
        ? calDataOf({ id: def.id, title: def.title, months: def.months, members: def.members, marks: { [member]: row }, opts: def.opts, upd: def.upd })
        : null;
      const kept = data?.marks[member as string];
      if (!data || !kept || !Object.keys(kept).length || !isIsoAt(at)) {
        out.skipped++;
        continue;
      }
      if (inserted(this.io.sql, 'INSERT OR IGNORE INTO cal_mark (cal, member, marks, at) VALUES (?, ?, ?, ?)', cal as string, member as string, JSON.stringify(kept), at)) out.cal_mark++;
    }
    return out;
  }
}
