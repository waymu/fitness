// The calendar board's state and its saving (docs/calendar.md "Saving"), the friends' viewer's and the app's alike:
// the calendar as last read with the unsent marks laid over it; who is marking and the mode (results, the home; input,
// a task entered with edit() and left with done(), which sends what's waiting at once); taps sent in batches.
//   - A tap (or a set, a fill) is shown at once and kept as pending (date → mark); 1,200 ms after the last one the
//     pending cells go out, CAL_CELLS_MAX at a time, one request in flight. The reply's calendar replaces the one shown,
//     the still unconfirmed cells over it; a cell leaves pending only if it's unchanged since it went.
//   - The page hidden (or the board disposed): a keepalive write of the pending cells that aren't in the request in
//     flight or in a keepalive still out (one of those changed since stays pending, in the store, and goes first next
//     time): a keepalive never overtakes an older value of a cell. Pending (each name's) and the name live in the store
//     (CalStore: the viewer's under a hash of the token); a reload sends them first. A write taken after the board
//     closed still takes its cells out of the store (else the next opening would send an old value over a newer one).
//   - Offline: retried after 5 s, 15 s and 60 s, then only at online / focus / shown or a tap; busy: `failed`
//     (もう一度), retried once after 60 s; gone: pending dropped (the host shows its card: its CalIO sees the reply);
//     stale: read again once (nothing sent meanwhile), the cells whose member or date went dropped, the rest sent again
//     (a second stale for the same cells, once that read has landed, is bad); bad: those cells dropped, status
//     `failed` (kept through the sends after it till a tap or もう一度; the drop counted: quiet.ts swallowed). None of
//     them loops, and a retry's timer never runs hidden (owed, set again when shown): a forgotten tab sends a handful at
//     most. A board ended (gone, disposed) takes no tap.
//   - A keepalive the relay took: its cells are folded into the calendar shown (its reply may be older than a write's
//     that landed since: never adopted whole).
//   - Read again (refresh) on visible / pageshow / focus / online at most every 15 s, and every 60 s while visible and
//     touched in the last 3 minutes; a write's reply counts as a read. Never while a write is pending or in flight; a
//     read older than a write's reply is dropped.
// The same person on two phones: the last write wins per cell.
import { CAL_CELLS_MAX, calDates, inCalRange, markAt, withCells, type CalCell, type CalData, type CalMark } from '#lib/contract/calendar.ts';
import { isRec } from '#lib/contract/guards.ts';
import { localKV, readJson, remove, writeJson } from '#lib/sync/storage.ts';
import { onHidden, onReturn } from '#lib/onReturn.ts';
import { swallowed } from '#lib/quiet.ts';
import { dayCol } from './grid.ts';

export type CalIOResult = { ok: true; data: CalData } | { ok: false; error: 'gone' | 'busy' | 'stale' | 'bad' | 'offline' };
/** The board's relay: the viewer's (`POST /share`, `POST /share/mark` with the token), the app's (`cal_get`, `cal_mark`). */
export interface CalIO {
  read(): Promise<CalIOResult>;
  write(m: string, cells: CalCell[], keepalive?: boolean): Promise<CalIOResult>;
}
/** What is kept between visits: the name picked (null: none, only looking) and its unsent cells; `others`, the unsent cells of a
 *  name switched from. */
export interface CalSaved { me: string | null; pending: Record<string /*date*/, CalMark | ''>; others?: Record<string /*member*/, Record<string, CalMark | ''>> }
export interface CalStore { load(): CalSaved | null; save(s: CalSaved): void }
/** The store under localStorage `key` (the app's LIVE.calMe.<id>, the viewer's VIEWER.calMarks; its shapes checked as
 *  they're read: the constructor's), `clear` the calendar gone. One that can't be read or written keeps nothing. */
export const calStore = (key: string): CalStore & { clear(): void } => ({
  load: () => readJson<CalSaved>(localKV(), key),
  save: (s) => void writeJson(localKV(), key, s),
  clear: () => remove(localKV(), key)
});
export type CalFill = 'empty-o' | 'empty-x' | 'weekdays-o' | 'weekends-o' | 'clear';
export interface CalSync {
  readonly data: CalData; readonly me: string | null; readonly mode: 'input' | 'results';
  readonly status: 'idle' | 'saving' | 'saved' | 'offline' | 'failed'; readonly unsent: number;
  setMe(id: string | null): void; edit(): void; done(): void;
  tap(date: string): void; set(date: string, v: CalMark | ''): void;
  fill(kind: CalFill, month: string): void; undo(): void;
  retry(): void; dispose(): void;
  /** A read made elsewhere (the app's sheet's own cal_get): shown as a refresh's would be, no read of its own. */
  adopt(data: CalData): void;
}

/** Offline, the retries (then none till online / focus / shown or a tap); busy, its one. */
const SEND_MS = 1_200, RETRY_MS = [5_000, 15_000, 60_000] as const, BUSY_MS = 60_000;
const POLL_MS = 60_000, IDLE_MS = 180_000, WAKE_GAP_MS = 15_000;
/** A tap's next mark: blank → ○ → △ → ✕ → blank. */
const NEXT: Record<CalMark | '', CalMark | ''> = { '': 'o', o: 'a', a: 'x', x: '' };
const MARK = /^[oax]?$/;

type Cells = Map<string, CalMark | ''>;
type Failure = Exclude<CalIOResult, { ok: true }>['error'];
type Timer = 'send' | 'retry' | 'poll';

/** The calendar with the unsent cells over it (the members still in it). */
function overlay(d: CalData, pend: ReadonlyMap<string, Cells>): CalData {
  if (!pend.size) return d;
  const marks = { ...d.marks };
  for (const [m, cells] of pend) {
    if (!d.members.some((x) => x.id === m)) continue;
    const row = withCells(marks[m] ?? {}, d.months, [...cells]);
    if (Object.keys(row).length) marks[m] = row;
    else delete marks[m];
  }
  return { ...d, marks };
}

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
/** A store's cells of one name: those well formed, in the months. */
const cellsOf = (p: unknown, months: readonly string[]): Cells =>
  new Map(isRec(p) ? Object.entries(p).filter((e): e is [string, CalMark | ''] => typeof e[1] === 'string' && MARK.test(e[1]) && inCalRange(months, e[0])) : []);

class Sync implements CalSync {
  #server = $state.raw<CalData>(null as unknown as CalData);
  /** Bumped on every change to the pending cells (a Map isn't reactive). */
  #ver = $state(0);
  #me = $state<string | null>(null);
  #mode = $state<'input' | 'results'>('results');
  #status = $state<CalSync['status']>('idle');
  /** The unsent cells per member: the name's, and a name switched from with some still unsent (those go first). */
  #pend = new Map<string, Cells>();
  #flight: { m: string; cells: Cells } | null = null;
  /** The cells of the keepalive writes still out, per member: the next send waits for them, a second hide skips them
   *  (never two of the same cell racing). */
  #kept = new Map<string, Cells>();
  /** A stale reply's read out: nothing is sent meanwhile. */
  #reading = false;
  /** `m date` of the cells a stale reply came back for once. */
  #staled = new Set<string>();
  #undo: { m: string; cells: CalCell[] } | null = null;
  /** The batch's 1.2 s, a retry's wait, the next poll. */
  #timer: Record<Timer, ReturnType<typeof setTimeout> | null> = { send: null, retry: null, poll: null };
  #tries = 0;
  /** Busy's one retry taken. */
  #busied = false;
  /** The wait of a retry not run (the page hidden): set again when it's shown. */
  #owed = 0;
  #seq = 0;
  #read = 0;
  #touched = Date.now();
  #gone = false;
  #off: () => void = () => {};
  readonly #io: CalIO;
  readonly #store: CalStore | undefined;

  readonly data: CalData = $derived.by(() => {
    void this.#ver;
    return overlay(this.#server, this.#pend);
  });
  readonly unsent: number = $derived.by(() => {
    void this.#ver;
    return [...this.#pend.values()].reduce((s, c) => s + c.size, 0);
  });
  get me() { return this.#me; }
  get mode() { return this.#mode; }
  get status() { return this.#status; }

  constructor(io: CalIO, first: CalData, store?: CalStore) {
    this.#io = io;
    this.#store = store;
    this.#server = first;
    this.#read = Date.now();
    const s = store?.load() ?? null;
    const member = (id: unknown): id is string => typeof id === 'string' && first.members.some((x) => x.id === id);
    const me = member(s?.me) ? s.me : null;
    const others = isRec(s?.others) ? s.others : {};
    for (const [m, p] of [...Object.entries(others), ...(me ? [[me, s?.pending] as const] : [])]) {
      const cells = member(m) ? cellsOf(p, first.months) : null;
      if (cells?.size) this.#pend.set(m, cells);
    }
    this.#me = me;
    if (s && (s.me !== me || Object.keys(others).some((m) => !this.#pend.has(m)))) this.#save();
    this.#listen();
    this.#armPoll();
    if (this.#pend.size) void this.#out();
  }

  setMe(id: string | null): void {
    if (this.#gone || (id !== null && !this.#server.members.some((x) => x.id === id))) return;
    const was = this.#me;
    this.#me = id;
    this.#mode = id ? 'input' : 'results';
    this.#undo = null;
    this.#save();
    this.#touch();
    // (the name left with cells unsent: they go now)
    if (was && was !== id && this.#pend.get(was)?.size) void this.#out();
  }

  /** Input, for the name picked. */
  edit(): void {
    if (!this.#me) return;
    this.#mode = 'input';
    this.#touch();
  }

  /** Input done: back to the results, what's waiting sent now (no batch wait; a failed send tried again; offline,
   *  saving while it's out: the board says sent or offline by its answer, #fail sets offline back). */
  done(): void {
    this.#mode = 'results';
    this.#touch();
    if (this.#status === 'failed') this.retry();
    else if (this.unsent) {
      if (this.#status === 'offline') this.#status = 'saving';
      void this.#out();
    }
  }

  tap(date: string): void {
    if (this.#me) this.set(date, NEXT[markAt(this.data.marks[this.#me] ?? {}, date)]);
  }

  set(date: string, v: CalMark | ''): void {
    if (!this.#me || !inCalRange(this.#server.months, date)) return;
    this.#undo = null;
    this.#put(this.#me, [[date, v]]);
  }

  fill(kind: CalFill, month: string): void {
    const me = this.#me;
    if (!me || !this.#server.months.includes(month)) return;
    const row = this.data.marks[me] ?? {};
    const was: CalCell[] = [], cells: CalCell[] = [];
    for (const d of calDates([month])) {
      const cur = markAt(row, d), wk = dayCol(d) < 5;
      const v = kind === 'clear' ? '' : kind === 'empty-o' ? (cur || 'o') : kind === 'empty-x' ? (cur || 'x') : (kind === 'weekdays-o') === wk ? 'o' : cur;
      if (v === cur) continue;
      was.push([d, cur]);
      cells.push([d, v]);
    }
    this.#undo = cells.length ? { m: me, cells: was } : null;
    if (cells.length) this.#put(me, cells);
  }

  undo(): void {
    const u = this.#undo;
    this.#undo = null;
    if (u) this.#put(u.m, u.cells);
  }

  async #refresh(): Promise<void> {
    if (this.#gone || this.#flight || this.#kept.size || this.#reading || this.unsent) return;
    const seq = ++this.#seq;
    this.#read = Date.now();
    const r = await this.#io.read();
    if (seq !== this.#seq || this.#gone) return;
    if (r.ok) this.#adopt(r.data);
    else if (r.error === 'gone') this.#end();
  }

  adopt(data: CalData): void {
    if (!this.#gone) this.#adopt(data);
  }

  retry(): void {
    if (this.#gone) return;
    this.#tries = 0;
    this.#busied = false;
    this.#clear('retry');
    this.#owed = 0;
    if (this.#status === 'failed') this.#status = this.unsent ? 'saving' : 'idle';
    if (this.unsent) void this.#out();
    else void this.#refresh();
  }

  /** The board closed: the cells still unsent (a batch in its 1.2 s wait too) go as keepalive writes; then nothing. */
  dispose(): void {
    this.#keepalive();
    this.#off();
    this.#clear('send');
    this.#clear('retry');
    this.#clear('poll');
    this.#gone = true;
  }

  // ---- pending and sending

  #put(m: string, cells: readonly CalCell[]) {
    if (this.#gone) return;
    let c = this.#pend.get(m);
    if (!c) this.#pend.set(m, (c = new Map()));
    for (const [d, v] of cells) c.set(d, v);
    this.#ver++;
    this.#save();
    this.#touch();
    if (this.#status !== 'offline') this.#status = 'saving';
    this.#clear('send');
    this.#timer.send = setTimeout(() => ((this.#timer.send = null), void this.#out()), SEND_MS);
  }

  /** Send the next batch: a name switched from first, then the name's; CAL_CELLS_MAX cells. */
  async #out(): Promise<void> {
    this.#clear('send');
    if (this.#flight || this.#kept.size || this.#reading || this.#gone) return;
    const keys = [...this.#pend.keys()], m = keys.find((k) => k !== this.#me) ?? keys[0];
    if (!m) return;
    this.#clear('retry');
    this.#owed = 0;
    const cells: Cells = new Map([...this.#pend.get(m)!].slice(0, CAL_CELLS_MAX));
    this.#flight = { m, cells };
    // (offline stays said till a send lands; failed, till a tap or もう一度)
    if (this.#status !== 'offline' && this.#status !== 'failed') this.#status = 'saving';
    const r = await this.#io.write(m, [...cells]);
    this.#flight = null;
    if (this.#gone) return r.ok ? this.#forget(m, cells) : undefined;
    // (a read sent before this reply is older than it)
    this.#seq++;
    if (r.ok) {
      this.#tries = 0;
      // (busy's `failed`: sent after all)
      if (this.#busied) ((this.#busied = false), (this.#status = 'saving'));
      this.#settle(m, cells);
      this.#adopt(r.data);
      this.#armPoll();
      return this.#next();
    }
    if (r.error === 'stale') {
      const keys = [...cells.keys()].map((d) => `${m} ${d}`);
      if (!keys.some((k) => this.#staled.has(k))) {
        this.#reading = true;
        const rr = await this.#io.read();
        this.#reading = false;
        if (this.#gone) return;
        this.#seq++;
        // (no answer: the cells kept, the read still owed them)
        if (!rr.ok) return this.#fail(rr.error);
        for (const k of keys) this.#staled.add(k);
        this.#adopt(rr.data);
        return this.#next();
      }
    } else if (r.error !== 'bad') return this.#fail(r.error);
    // bad, or stale twice: those cells dropped
    swallowed(r.error === 'bad' ? 'cal.bad' : 'cal.stale');
    this.#settle(m, cells);
    this.#status = 'failed';
    this.#next();
  }

  /** No answer, busy or gone (a read's stale or bad as no answer): the cells kept; a retry while the table allows. */
  #fail(e: Failure) {
    if (e === 'gone') return this.#end();
    if (e === 'busy') {
      this.#status = 'failed';
      if (!this.#busied) ((this.#busied = true), this.#later(BUSY_MS));
      return;
    }
    this.#status = 'offline';
    if (this.#tries < RETRY_MS.length) this.#later(RETRY_MS[this.#tries++]);
  }

  /** More to send now (the rest past CAL_CELLS_MAX, a name's left behind), unless a tap's wait is on; else settled. */
  #next() {
    if (this.unsent) {
      if (!this.#timer.send) void this.#out();
    } else if (this.#status !== 'failed') this.#status = 'saved';
  }

  /** The cells that went, unchanged since, leave pending. */
  #settle(m: string, cells: Cells) {
    const c = this.#pend.get(m);
    for (const [d, v] of cells) {
      if (c?.get(d) === v) c.delete(d);
      this.#staled.delete(`${m} ${d}`);
    }
    if (c && !c.size) this.#pend.delete(m);
    this.#ver++;
    this.#save();
  }

  /** A calendar read (or a write's reply): shown, and the read time (any read still out is older: dropped); the
   *  pending cells of a member or a month that went dropped, the name too when it went (back to none); the store
   *  written only then. */
  #adopt(d: CalData) {
    this.#server = d;
    this.#seq++;
    this.#read = Date.now();
    const was = this.unsent, me = this.#me;
    for (const [m, c] of this.#pend) {
      if (!d.members.some((x) => x.id === m)) this.#pend.delete(m);
      else for (const day of c.keys()) if (!inCalRange(d.months, day)) c.delete(day);
      if (!c.size) this.#pend.delete(m);
    }
    if (me && !d.members.some((x) => x.id === me)) {
      this.#me = null;
      this.#mode = 'results';
    }
    this.#ver++;
    if (this.unsent !== was || this.#me !== me) this.#save();
  }

  /** The link went (gone): nothing more is sent or read. */
  #end() {
    this.#pend.clear();
    this.#ver++;
    this.#save();
    this.#status = 'idle';
    this.dispose();
  }

  /** A retry in `ms`; hidden, owed till shown. */
  #later(ms: number) {
    this.#clear('retry');
    this.#owed = ms;
    if (!hidden()) this.#timer.retry = setTimeout(() => ((this.#timer.retry = null), (this.#owed = 0), void this.#out()), ms);
  }

  #clear(k: Timer) {
    const t = this.#timer[k];
    if (t) clearTimeout(t);
    this.#timer[k] = null;
  }

  /** Disposed, a write taken: the cells that went leave the STORE where they're still what was sent (a board opened since
   *  shares it; this one's #pend is old), so the next opening neither resends them nor draws them over a newer mark. */
  #forget(m: string, cells: Cells) {
    const s = this.#store?.load();
    const row = s?.me === m ? s.pending : s?.others?.[m];
    if (!s || !isRec(row)) return;
    const left = Object.fromEntries(Object.entries(row).filter(([d, v]) => cells.get(d) !== v));
    if (Object.keys(left).length === Object.keys(row).length) return;
    if (s.me === m) s.pending = left;
    else if (Object.keys(left).length) s.others![m] = left;
    else delete s.others![m];
    this.#store!.save(s);
  }

  #save() {
    const me = this.#me, c = me ? this.#pend.get(me) : undefined;
    const others = [...this.#pend].flatMap(([m, x]) => (m === me ? [] : [[m, Object.fromEntries(x)] as const]));
    this.#store?.save({ me, pending: c ? Object.fromEntries(c) : {}, ...(others.length ? { others: Object.fromEntries(others) } : {}) });
  }

  // ---- the page's life

  /** Hidden (or disposed): the pending cells not in flight, nor in a keepalive still out, go as keepalive writes. */
  #keepalive() {
    this.#clear('send');
    if (this.#gone) return;
    for (const [m, c] of this.#pend) {
      const out = (d: string) => (this.#flight?.m === m && this.#flight.cells.has(d)) || !!this.#kept.get(m)?.has(d);
      const free = [...c].filter(([d]) => !out(d));
      for (let i = 0; i < free.length; i += CAL_CELLS_MAX) {
        const chunk: Cells = new Map(free.slice(i, i + CAL_CELLS_MAX));
        const kept = this.#kept.get(m) ?? new Map<string, CalMark | ''>();
        for (const [d, v] of chunk) kept.set(d, v);
        this.#kept.set(m, kept);
        void this.#io.write(m, [...chunk], true).then((r) => {
          const k = this.#kept.get(m);
          for (const d of chunk.keys()) k?.delete(d);
          if (!k?.size) this.#kept.delete(m);
          if (this.#gone) return r.ok ? this.#forget(m, chunk) : undefined;
          if (r.ok) {
            this.#server = overlay(this.#server, new Map([[m, chunk]]));
            this.#settle(m, chunk);
          }
          // (stale, bad: the cells kept, the next send's reply says what to do)
          else if (r.error !== 'stale' && r.error !== 'bad') return this.#fail(r.error);
          if (!this.#kept.size) this.#next();
        });
      }
    }
  }

  /** Shown again, focus, online: cells kept offline go now, a retry owed is set again; read again if the last read is
   *  15 s old. */
  #wake = () => {
    if (hidden() || this.#gone) return;
    if (this.#status === 'offline' && this.unsent) void this.#out();
    else if (this.#owed && !this.#timer.retry) this.#later(this.#owed);
    if (Date.now() - this.#read >= WAKE_GAP_MS) void this.#refresh();
    this.#armPoll();
  };

  /** Hidden or left (onHidden: hidden, pagehide): the keepalive, no timer; back (shown, pageshow, focus, online:
   *  onReturn.ts): #wake. */
  #listen() {
    if (typeof document === 'undefined') return;
    const off = onHidden(() => (this.#keepalive(), this.#clear('poll'), this.#clear('retry')));
    const back = onReturn(this.#wake, { focus: true });
    this.#off = () => (off(), back());
  }

  #touch() {
    this.#touched = Date.now();
    if (!this.#timer.poll) this.#armPoll();
  }

  /** The next read in 60 s, while shown and touched in the last 3 minutes (decided as it's armed: a late timer never
   *  drops the last one). */
  #armPoll() {
    this.#clear('poll');
    if (this.#gone || hidden() || Date.now() - this.#touched >= IDLE_MS) return;
    this.#timer.poll = setTimeout(() => {
      this.#timer.poll = null;
      void this.#refresh();
      this.#armPoll();
    }, POLL_MS);
  }
}

/** The board's state over `io`, from the calendar first read; `store` keeps the name and the unsent cells. */
export function calSync(io: CalIO, first: CalData, store?: CalStore): CalSync {
  return new Sync(io, first, store);
}
