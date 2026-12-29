// The board's saving (calendar/sync.svelte.ts, docs/calendar.md "Saving"), on fake timers and a relay answered by
// hand: the 1.2 s batch, chunks of 62, the overlay and the sent-value rule; the keepalive leaves the cells in flight
// (and in a keepalive still out) out; dispose sends what's left and lets go of the page; the backoff ends, busy
// retries once, a hidden page owes its retry; stale read once (nothing sent meanwhile) then bad; bad and gone drop (bad's
// failed kept through the sends after it, an ended board taking no tap); a keepalive taken shows its cells; a read older
// than a write's reply dropped; idle polls stop; always opening on the results, edit() and done() (sending at once);
// each name's unsent cells kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calDates, type CalCell, type CalData } from '#lib/contract/calendar.ts';
import { calSync, type CalIOResult, type CalSaved, type CalStore } from './sync.svelte.ts';

const A = 'aaaaaaaa', B = 'bbbbbbbb';
const cal = (marks: CalData['marks'] = {}, over: Partial<CalData> = {}): CalData => ({
  id: '0123456789abcdef', title: '新年会', months: ['2027-01', '2027-02', '2027-03'], members: [{ id: A, name: 'さくら' }, { id: B, name: 'たろう' }], marks, opts: { type: 'poll', theme: 'plain', to: '' }, upd: 'u1', ...over
});
const row = (s: string) => s.padEnd(31, '-');

type Call<T> = { args: T; answer: (r: CalIOResult) => Promise<void> };
/** A relay whose every read and write waits for the test's answer. */
function relay() {
  const reads: Call<null>[] = [], writes: Call<{ m: string; cells: CalCell[]; keepalive?: boolean }>[] = [];
  const pending = <T>(list: Call<T>[], args: T) => new Promise<CalIOResult>((res) => list.push({ args, answer: async (r) => { res(r); await vi.advanceTimersByTimeAsync(0); } }));
  return {
    reads, writes,
    io: { read: () => pending(reads, null), write: (m: string, cells: CalCell[], keepalive?: boolean) => pending(writes, { m, cells, ...(keepalive ? { keepalive } : {}) }) }
  };
}
function memStore(first: CalSaved | null = null): CalStore & { kept: CalSaved | null } {
  const s = { kept: first, load: () => s.kept, save: (v: CalSaved) => void (s.kept = v) };
  return s;
}
const ok = (data: CalData): CalIOResult => ({ ok: true, data });
/** A page to hide and show (its document and window stubbed), its listeners counted. */
function page() {
  const doc = new EventTarget() as EventTarget & { visibilityState: 'visible' | 'hidden'; readonly hidden: boolean };
  doc.visibilityState = 'visible';
  Object.defineProperty(doc, 'hidden', { get: () => doc.visibilityState === 'hidden' });
  const win = new EventTarget();
  let on = 0;
  const add = (t: EventTarget) => (type: string, fn: EventListener) => ((on += 1), EventTarget.prototype.addEventListener.call(t, type, fn));
  const remove = (t: EventTarget) => (type: string, fn: EventListener) => ((on -= 1), EventTarget.prototype.removeEventListener.call(t, type, fn));
  Object.assign(doc, { addEventListener: add(doc), removeEventListener: remove(doc) });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('addEventListener', add(win));
  vi.stubGlobal('removeEventListener', remove(win));
  const vis = (v: 'visible' | 'hidden') => ((doc.visibilityState = v), doc.dispatchEvent(new Event('visibilitychange')));
  return { hide: () => vis('hidden'), show: () => vis('visible'), fire: (e: string) => win.dispatchEvent(new Event(e)), listeners: () => on };
}

beforeEach(() => vi.useFakeTimers({ now: Date.parse('2027-01-05T03:00:00Z') }));
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

describe('calSync', () => {
  it('opens on the results, a name kept or not; a pick is input; done() the results; a name gone is no name', () => {
    const r = relay();
    expect(calSync(r.io, cal()).mode).toBe('results');
    expect(calSync(r.io, cal({ [A]: { '2027-01': row('o') } }), memStore({ me: A, pending: {} })).mode).toBe('results');
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    expect([s.me, s.mode]).toEqual([A, 'results']);
    s.edit();
    expect(s.mode).toBe('input');
    s.done();
    expect(s.mode).toBe('results');
    const gone = memStore({ me: 'cccccccc', pending: { '2027-01-02': 'o' } });
    const g = calSync(r.io, cal(), gone);
    expect([g.me, g.mode, gone.kept]).toEqual([null, 'results', { me: null, pending: {} }]);
    // (no name: nothing to enter)
    g.edit();
    expect(g.mode).toBe('results');
    s.setMe(B);
    expect(s.mode).toBe('input');
    s.setMe(null);
    expect(s.mode).toBe('results');
  });

  it('done(): what waits goes at once (no 1.2 s); after a failed send, tried again', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.edit();
    s.tap('2027-01-02');
    s.done();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.writes.map((w) => w.args.cells)).toEqual([[['2027-01-02', 'o']]]);
    await r.writes[0].answer({ ok: false, error: 'busy' });
    expect(s.status).toBe('failed');
    s.edit();
    s.done();
    expect(r.writes).toHaveLength(2);
    await r.writes[1].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect([s.status, s.unsent, s.mode]).toEqual(['saved', 0, 'results']);
  });

  it('done() while offline: saving while its send is out (the board waits for it), offline again if it fails', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'offline' });
    s.set('2027-01-03', 'a');
    expect(s.status).toBe('offline');
    s.done();
    expect([s.status, r.writes.length]).toEqual(['saving', 2]);
    await r.writes[1].answer({ ok: false, error: 'offline' });
    expect(s.status).toBe('offline');
    s.done();
    await r.writes[2].answer(ok(cal({ [A]: { '2027-01': row('-oa') } })));
    expect([s.status, s.unsent]).toEqual(['saved', 0]);
    s.dispose();
  });

  it('three quick taps are one write 1.2 s after the last; the reply replaces the data; saved', async () => {
    const r = relay(), store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.tap('2027-01-02');
    s.tap('2027-01-02');
    await vi.advanceTimersByTimeAsync(1000);
    s.tap('2027-01-03');
    expect(s.data.marks[A]['2027-01'].slice(0, 3)).toBe('-ao');
    expect([s.status, s.unsent, store.kept?.pending]).toEqual(['saving', 2, { '2027-01-02': 'a', '2027-01-03': 'o' }]);
    await vi.advanceTimersByTimeAsync(1199);
    expect(r.writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'a'], ['2027-01-03', 'o']] }]);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-ao') }, [B]: { '2027-01': row('x') } })));
    expect([s.status, s.unsent, store.kept?.pending]).toEqual(['saved', 0, {}]);
    expect(s.data.marks[B]['2027-01'][0]).toBe('x');
  });

  it('a cell changed while its write is out stays pending (shown over the reply) and goes next', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    s.set('2027-01-02', 'x');
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect([s.data.marks[A]['2027-01'][1], s.unsent, s.status]).toEqual(['x', 1, 'saving']);
    await vi.advanceTimersByTimeAsync(1200);
    expect(r.writes[1].args.cells).toEqual([['2027-01-02', 'x']]);
  });

  it('chunks of 62, one in flight at a time', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    for (const m of ['2027-01', '2027-02', '2027-03']) s.fill('empty-o', m);
    expect(s.unsent).toBe(31 + 28 + 31);
    await vi.advanceTimersByTimeAsync(1200);
    expect(r.writes.map((w) => w.args.cells.length)).toEqual([62]);
    await r.writes[0].answer(ok(cal()));
    expect(r.writes.map((w) => w.args.cells.length)).toEqual([62, 28]);
  });

  it('fills: blanks to ○, weekdays, weekends, clear; one undo', () => {
    const r = relay();
    const s = calSync(r.io, cal({ [A]: { '2027-01': row('x') } }), memStore({ me: A, pending: {} }));
    const jan = () => s.data.marks[A]?.['2027-01'] ?? '';
    s.fill('weekdays-o', '2027-01');
    // (2027-01-01 a Friday, 02-03 the weekend)
    expect(jan().slice(0, 7)).toBe('o--oooo');
    s.undo();
    expect(jan().slice(0, 7)).toBe('x------');
    s.fill('weekends-o', '2027-01');
    expect(jan().slice(0, 4)).toBe('xoo-');
    s.fill('empty-o', '2027-01');
    expect(jan()).toBe('x' + 'o'.repeat(30));
    s.fill('clear', '2027-01');
    expect(s.data.marks[A]).toBeUndefined();
    s.undo();
    expect(jan()).toBe('x' + 'o'.repeat(30));
    s.undo();
    expect(jan()).toBe('x' + 'o'.repeat(30));
    s.fill('clear', '2027-01');
    s.set('2027-01-02', 'o');
    s.fill('empty-x', '2027-01');
    expect(jan()).toBe('xo' + 'x'.repeat(29));
  });

  it('hidden: a keepalive of the pending cells not in flight; the next send waits for it', async () => {
    const p = page();
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    s.set('2027-01-02', 'a');
    s.set('2027-01-03', 'x');
    p.hide();
    // (01-02 is in flight with its older value: never overtaken)
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'o']] }, { m: A, cells: [['2027-01-03', 'x']], keepalive: true }]);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect(r.writes).toHaveLength(2);
    await r.writes[1].answer(ok(cal({ [A]: { '2027-01': row('-ox') } })));
    expect(r.writes[2].args).toEqual({ m: A, cells: [['2027-01-02', 'a']] });
    s.dispose();
  });

  it('a keepalive the relay took: its cells shown, folded in (its older reply never adopted whole)', async () => {
    const p = page();
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    p.hide();
    p.show();
    await r.writes[0].answer(ok(cal({}, { upd: 'old' })));
    expect([s.unsent, s.data.marks[A]?.['2027-01']?.[1], s.data.upd]).toEqual([0, 'o', 'u1']);
    s.dispose();
  });

  it('a second hide skips the cells of a keepalive still out (one changed since goes after it)', async () => {
    const p = page();
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    p.hide();
    p.show();
    s.set('2027-01-02', 'x');
    s.set('2027-01-03', 'a');
    p.hide();
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'o']], keepalive: true }, { m: A, cells: [['2027-01-03', 'a']], keepalive: true }]);
    await r.writes[1].answer(ok(cal({ [A]: { '2027-01': row('--a') } })));
    expect(r.writes).toHaveLength(2);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-oa') } })));
    expect(r.writes[2].args).toEqual({ m: A, cells: [['2027-01-02', 'x']] });
    s.dispose();
  });

  it('dispose: the unsent cells (a batch in its wait) go as a keepalive; the page let go, nothing more', async () => {
    const p = page();
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    // (onHidden's visibilitychange and pagehide; onReturn's visibilitychange, pageshow, online and focus)
    expect(p.listeners()).toBe(6);
    s.set('2027-01-02', 'o');
    s.dispose();
    expect([p.listeners(), r.writes.map((w) => w.args)]).toEqual([0, [{ m: A, cells: [['2027-01-02', 'o']], keepalive: true }]]);
    await r.writes[0].answer({ ok: false, error: 'offline' });
    p.fire('online');
    await vi.advanceTimersByTimeAsync(600_000);
    expect([r.writes.length, r.reads.length]).toEqual([1, 0]);
  });

  it('disposed, a write the relay took leaves the store: the next opening neither resends it nor draws it over a newer mark', async () => {
    page();
    const r = relay();
    const store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.set('2027-01-02', 'o');
    s.dispose();
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect(store.kept).toEqual({ me: A, pending: {} });
    // (the friend's ✕ since, through the link: the reopened board shows it and sends nothing)
    const again = calSync(r.io, cal({ [A]: { '2027-01': row('-x') } }), store);
    expect([again.data.marks[A]['2027-01'][1], r.writes.length]).toEqual(['x', 1]);
    again.dispose();
  });

  it('disposed with a send in flight (done(), then ✕): its ok reply leaves the store, a cell changed since stays', async () => {
    page();
    const r = relay();
    const store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.set('2027-01-02', 'o');
    s.set('2027-01-03', 'a');
    s.done();
    s.set('2027-01-03', 'x');
    s.dispose();
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'o'], ['2027-01-03', 'a']] }]);
    // (a board opened meanwhile writes the same key: only the cells unchanged since leave it)
    store.kept = { me: A, pending: { '2027-01-02': 'o', '2027-01-03': 'x', '2027-01-04': 'o' } };
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-oa') } })));
    expect(store.kept).toEqual({ me: A, pending: { '2027-01-03': 'x', '2027-01-04': 'o' } });
  });

  it('offline: retried after 5 s, 15 s and 60 s, then only at online / focus / shown', async () => {
    const p = page();
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    const gaps: number[] = [];
    for (let i = 0; i < 3; i++) {
      await r.writes[i].answer({ ok: false, error: 'offline' });
      expect([s.status, s.unsent]).toEqual(['offline', 1]);
      const t = Date.now();
      while (r.writes.length === i + 1) await vi.advanceTimersByTimeAsync(1000);
      gaps.push(Date.now() - t);
    }
    expect(gaps).toEqual([5000, 15000, 60000]);
    await r.writes[3].answer({ ok: false, error: 'offline' });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect([r.writes.length, r.reads.length, s.status]).toEqual([4, 0, 'offline']);
    p.fire('online');
    expect(r.writes).toHaveLength(5);
    await r.writes[4].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect([s.status, s.unsent]).toEqual(['saved', 0]);
    s.dispose();
  });

  it('a retry is never timed while hidden: owed, and set again when shown', async () => {
    const p = page();
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'busy' });
    p.hide();
    await r.writes[1].answer({ ok: false, error: 'busy' });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(r.writes).toHaveLength(2);
    p.show();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(r.writes).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.writes).toHaveLength(3);
    s.dispose();
  });

  it('busy: 送れませんでした at once, retried once after 60 s; busy again stays failed till もう一度', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'busy' });
    expect([s.status, s.unsent]).toEqual(['failed', 1]);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(r.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await r.writes[1].answer({ ok: false, error: 'busy' });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect([r.writes.length, s.status, s.unsent]).toEqual([2, 'failed', 1]);
    s.retry();
    expect(s.status).toBe('saving');
    await r.writes[2].answer({ ok: false, error: 'busy' });
    await vi.advanceTimersByTimeAsync(60_000);
    await r.writes[3].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect([s.status, s.unsent, r.writes.length]).toEqual(['saved', 0, 4]);
  });

  it('stale: read again once, the cells of a member or month gone dropped, the rest sent; stale again is bad', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    s.set('2027-03-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'stale' });
    expect(r.reads).toHaveLength(1);
    await r.reads[0].answer(ok(cal({}, { months: ['2027-01'] })));
    expect(r.writes[1].args.cells).toEqual([['2027-01-02', 'o']]);
    await r.writes[1].answer({ ok: false, error: 'stale' });
    expect([r.reads.length, s.unsent, s.status]).toEqual([1, 0, 'failed']);
    expect(s.data.marks[A]).toBeUndefined();
  });

  it('stale: nothing is sent while its read is out (a tap meanwhile goes after it)', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'stale' });
    s.set('2027-01-03', 'a');
    await vi.advanceTimersByTimeAsync(5000);
    expect([r.writes.length, r.reads.length]).toEqual([1, 1]);
    await r.reads[0].answer(ok(cal()));
    expect(r.writes[1].args.cells).toEqual([['2027-01-02', 'o'], ['2027-01-03', 'a']]);
  });

  it('bad: those cells dropped, 送れませんでした; retry reads again', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'bad' });
    expect([s.unsent, s.status, s.data.marks[A]]).toEqual([0, 'failed', undefined]);
    s.retry();
    expect([s.status, r.reads.length]).toEqual(['idle', 1]);
  });

  it('bad: failed stays said through the sends after it (the rest past 62), till a tap', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    for (const d of calDates(['2027-01', '2027-02', '2027-03']).slice(0, 70)) s.set(d, 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'bad' });
    expect([r.writes.length, s.status, s.unsent]).toEqual([2, 'failed', 8]);
    await r.writes[1].answer(ok(cal()));
    expect([s.status, s.unsent]).toEqual(['failed', 0]);
    s.set('2027-01-02', 'x');
    expect(s.status).toBe('saving');
  });

  it('gone: pending dropped, nothing more sent or read', async () => {
    const r = relay(), store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    s.set('2027-01-03', 'o');
    await r.writes[0].answer({ ok: false, error: 'gone' });
    expect([s.unsent, store.kept?.pending]).toEqual([0, {}]);
    // (an ended board takes no tap: nothing kept, nothing said)
    s.set('2027-01-04', 'o');
    s.setMe(B);
    expect([s.unsent, s.status, s.me, store.kept]).toEqual([0, 'idle', A, { me: A, pending: {} }]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect([r.writes.length, r.reads.length]).toEqual([1, 0]);
  });

  it('a reload sends the kept cells first; a name switched from with cells unsent sends them at once', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: { '2027-01-02': 'x', '2027-09-01': 'o' } }));
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'x']] }]);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-x') } })));
    s.set('2027-01-05', 'o');
    s.setMe(B);
    expect(r.writes[1].args).toEqual({ m: A, cells: [['2027-01-05', 'o']] });
  });

  it('a name switched from keeps its unsent cells in the store; a reload sends them first', async () => {
    const r = relay(), store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.set('2027-01-05', 'o');
    s.setMe(B);
    s.set('2027-01-06', 'x');
    expect(store.kept).toEqual({ me: B, pending: { '2027-01-06': 'x' }, others: { [A]: { '2027-01-05': 'o' } } });
    s.dispose();
    const r2 = relay();
    calSync(r2.io, cal(), memStore({ ...store.kept!, others: { ...store.kept!.others, cccccccc: { '2027-01-01': 'o' } } }));
    expect(r2.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-05', 'o']] }]);
  });

  it('a read older than a write’s reply is dropped; none while a write is pending', async () => {
    const p = page();
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    await vi.advanceTimersByTimeAsync(15_000);
    p.fire('focus');
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(15_000);
    p.fire('focus');
    expect([r.reads.length, r.writes.length]).toEqual([1, 1]);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } }, { upd: 'new' })));
    await r.reads[0].answer(ok(cal({}, { upd: 'old' })));
    expect(s.data.upd).toBe('new');
  });

  it('polls every 60 s while touched in the last 3 minutes, then stops', async () => {
    const r = relay();
    calSync(r.io, cal());
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(60_000);
      await r.reads.at(-1)?.answer(ok(cal()));
    }
    expect(r.reads).toHaveLength(3);
  });

  it('disposed, a write taken for a name switched from leaves its cells in the store (its key once none are left)', async () => {
    page();
    const r = relay();
    const store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.set('2027-01-02', 'o');
    s.setMe(B);
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'o']] }]);
    s.dispose();
    // (the one in flight isn't sent again as a keepalive)
    expect(r.writes).toHaveLength(1);
    expect(store.kept).toEqual({ me: B, pending: {}, others: { [A]: { '2027-01-02': 'o' } } });
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect(store.kept).toEqual({ me: B, pending: {}, others: {} });

    // a board opened meanwhile marked another of A's: only the cell sent leaves the store
    const r2 = relay(), store2 = memStore({ me: A, pending: {} });
    const s2 = calSync(r2.io, cal(), store2);
    s2.set('2027-01-02', 'o');
    s2.setMe(B);
    s2.dispose();
    store2.kept = { me: B, pending: {}, others: { [A]: { '2027-01-02': 'o', '2027-01-09': 'x' } } };
    await r2.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect(store2.kept).toEqual({ me: B, pending: {}, others: { [A]: { '2027-01-09': 'x' } } });

    // the store emptied since (the calendar gone): an ok reply writes nothing back
    const r3 = relay(), store3 = memStore({ me: A, pending: {} });
    const s3 = calSync(r3.io, cal(), store3);
    s3.set('2027-01-02', 'o');
    s3.dispose();
    store3.kept = null;
    await r3.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect(store3.kept).toBeNull();
  });

  it('a read that finds the calendar gone ends the board: nothing more read or sent', async () => {
    const p = page();
    const r = relay(), store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    await vi.advanceTimersByTimeAsync(15_000);
    p.fire('focus');
    await r.reads[0].answer({ ok: false, error: 'gone' });
    expect(s.status).toBe('idle');
    s.set('2027-01-02', 'o');
    s.retry();
    await vi.advanceTimersByTimeAsync(600_000);
    expect([r.reads.length, r.writes.length]).toEqual([1, 0]);
    // (a read made elsewhere after the end changes nothing)
    s.adopt(cal({ [B]: { '2027-01': row('x') } }));
    expect(s.data.marks[B]).toBeUndefined();
  });

  it('a read without my name: back to no name, its cells dropped unsent; a month gone drops its cells, the rest go', async () => {
    const r = relay(), store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.edit();
    s.set('2027-01-02', 'o');
    s.adopt(cal({}, { members: [{ id: B, name: 'たろう' }] }));
    expect([s.me, s.mode, s.unsent, store.kept]).toEqual([null, 'results', 0, { me: null, pending: {} }]);
    await vi.advanceTimersByTimeAsync(1200);
    expect(r.writes).toHaveLength(0);
    // (a name not on the calendar can't be picked)
    s.setMe('cccccccc');
    expect([s.me, s.mode]).toEqual([null, 'results']);

    s.setMe(B);
    s.set('2027-01-02', 'o');
    s.set('2027-03-02', 'a');
    s.adopt(cal({}, { months: ['2027-01'], members: [{ id: B, name: 'たろう' }] }));
    expect(s.unsent).toBe(1);
    await vi.advanceTimersByTimeAsync(1200);
    expect(r.writes.map((w) => w.args)).toEqual([{ m: B, cells: [['2027-01-02', 'o']] }]);
    // (a month no longer on the calendar takes no fill)
    s.fill('empty-o', '2027-03');
    expect(s.unsent).toBe(1);
  });

  it('stale, and its read gets no answer: the cells kept, offline, sent again on the retry table; stale once its read landed is bad', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'stale' });
    await r.reads[0].answer({ ok: false, error: 'offline' });
    expect([s.status, s.unsent]).toEqual(['offline', 1]);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(r.writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.writes[1].args.cells).toEqual([['2027-01-02', 'o']]);
    // (that read never landed: stale again reads once more; once one has, stale again is bad)
    await r.writes[1].answer({ ok: false, error: 'stale' });
    expect(r.reads).toHaveLength(2);
    await r.reads[1].answer(ok(cal()));
    expect(r.writes[2].args.cells).toEqual([['2027-01-02', 'o']]);
    await r.writes[2].answer({ ok: false, error: 'stale' });
    expect([r.reads.length, s.unsent, s.status]).toEqual([2, 0, 'failed']);
  });

  it('every date of the months is markable; one outside them is not', () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-04-01', 'o');
    expect(s.unsent).toBe(0);
    for (const d of calDates(['2027-02'])) s.set(d, 'a');
    expect(s.unsent).toBe(28);
  });
});
