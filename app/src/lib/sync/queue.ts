// The write queue (docs/backend.md#write-queue): events persisted in localStorage and replayed in order, with backoff,
// until the server acks them. Undo windows (`holdMs`) are decided here.
import { EVENTS_MAX, FIN_BASE_KEY, GROUP_MAX, MAX_BODY_CHARS, type EventType } from '#lib/contract/api.ts';
import { isLedgerEvent } from '#lib/contract/shopEvents.ts';
import type { Who } from '#lib/types.ts';
import { LIVE, getKey, localKV, readJson, remove, writeJson, writeRaw, type KV } from './storage.ts';
import { lastOkAt, post, type ApiError } from './transport.ts';
import { newestLedgers } from './ledgers.ts';
import type { FieldWire, Ledgers } from '#lib/contract/ledger.ts';
import { count, log } from './logLite.ts';
import { keepaliveLeft } from './keepalive.ts';
import { swallowed } from '#lib/quiet.ts';
import { localDateAt } from '#lib/time/dates.ts';
import { backoffMs } from '../math.ts';

export interface QueuedEvent {
  id: string;
  type: EventType;
  data: Record<string, unknown>;
  /** Client time it was queued (ms). */
  queuedAt: number;
  tries: number;
  /** Earliest next attempt (ms). */
  nextAt: number;
  /** Demo only: the sender when it isn't `me` (the demo's two players share one event list across tabs). */
  person?: Who;
  /** Client time the server acked it (ms): set once it left the queue for `ackedEvents()`. */
  ackedAt?: number;
  /** Times the record answered it with a failure it may get over (`unavailable`: its write threw): PARK_AFTER of them
   *  set it aside. Absent: none. */
  served?: number;
  /** Set aside: the record refused it PARK_AFTER times, or it is too large to send. Kept (shown, never
   *  dropped), not sent, and every later event on its subject waits with it; `unpark` (a sync tap) tries it again. */
  parked?: true;
  /** When it was set aside (ms, Date.now) and the Tokyo day (the flush's clock) it last went again by itself: a parked event goes again
   *  once the record answers ok after it was parked, at most once a day (a whole-record outage parked
   *  every queued write; they waited for a sync tap). */
  parkedAt?: number;
  autoDay?: string;
  /** Kept all or none with the queue's other events of this id (the shop's ぜんぶ かう: relay store.ts group): sent side
   *  by side in one request, none of them before all of them may go. Absent: on its own. */
  group?: string;
  /** お金's edit: the entry's data it was made over (contract/api.ts FIN_BASE_KEY), sent beside `data`: the record refuses
   *  a stale one (bad_request 'stale', dropped with its detail), never a silent revert. */
  base?: Record<string, unknown>;
}

export function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * The queue as last saved, while storage refuses it (full, private mode): the taps still go out while the app is
 * open, they just don't survive a reload (the store says so). Null when storage holds the queue.
 */
let unsaved: QueuedEvent[] | null = null;

const isEvent = (x: unknown): x is QueuedEvent => !!x && typeof (x as QueuedEvent).id === 'string' && typeof (x as QueuedEvent).type === 'string';

/** The queue and the acked list as last read or written here, by key, with the text they were read from: parsed again
 *  only when storage holds another text (another tab's write, the tests'), never at every look (
 *  a flush of a backlog parsed and wrote the whole queue once per event, 110 MB written for a 732 KB queue). */
const lists = new Map<string, { kv: KV | null; raw: string | null; list: QueuedEvent[] }>();
function readList(k: string): QueuedEvent[] {
  const kv = localKV();
  let raw: string | null = null;
  try {
    raw = kv?.getItem(k) ?? null;
  } catch {
    swallowed('queue.unreadable'); // (as empty)
  }
  const c = lists.get(k);
  if (c && c.kv === kv && c.raw === raw) return c.list;
  let q: unknown = null;
  try {
    q = raw ? JSON.parse(raw) : null;
  } catch {
    /* corrupt: as empty, counted below */
  }
  // (a text that isn't a list: its unsent events are gone at the next write. Counted once per text (the cache above),
  // the only trace of a lost queue in IslandLog)
  if (raw && !Array.isArray(q)) swallowed('queue.corrupt');
  const list = Array.isArray(q) ? q.filter(isEvent) : [];
  // (entries that aren't events, left out: lost at the next write as the corrupt text's; counted once per text too)
  if (Array.isArray(q) && list.length < q.length) swallowed('queue.bad');
  lists.set(k, { kv, raw, list });
  return list;
}
/** False when storage refused it (the caller keeps it in memory). */
function writeList(k: string, list: QueuedEvent[]): boolean {
  const kv = localKV(), raw = JSON.stringify(list);
  if (!writeRaw(kv, k, raw)) return false;
  lists.set(k, { kv, raw, list });
  return true;
}

/** The queue, oldest first (not to be changed in place: a copy goes to saveQueue). */
export function queued(): readonly QueuedEvent[] {
  return unsaved ?? readList(LIVE.queue);
}

function saveQueue(q: QueuedEvent[]): void {
  unsaved = writeList(LIVE.queue, q) ? null : q;
}

/** Pairing as someone else: their unsent events are not mine to send (nor their acked ones mine to show). */
export function clearQueue(): void {
  unsaved = null;
  unsavedAcked = null;
  remove(localKV(), LIVE.queue);
  remove(localKV(), LIVE.acked);
}

/** The queued and acked events `drop` says, gone (お金's この端末を外す: its own ops only, the island's other events kept
 *  where the two share storage). */
export function dropEvents(drop: (ev: QueuedEvent) => boolean): void {
  if (queued().some(drop)) saveQueue(queued().filter((x) => !drop(x)));
  if (ackedEvents().some(drop)) keepAcked(ackedEvents().filter((x) => !drop(x)));
}

/**
 * Events the server acked whose rows the snapshot cache doesn't have yet. Persisted next to the queue, so a cold
 * open paints everything the user did before any fetch: without it, a tap acked just before the app was closed
 * vanished from the screen until the next snapshot brought its row back. The store drops each one once the cache
 * holds its id (`keepAcked`).
 */
let unsavedAcked: QueuedEvent[] | null = null;

export function ackedEvents(): readonly QueuedEvent[] {
  return unsavedAcked ?? readList(LIVE.acked);
}

export function keepAcked(list: readonly QueuedEvent[]): void {
  if (!list.length) {
    unsavedAcked = null;
    remove(localKV(), LIVE.acked);
    return;
  }
  unsavedAcked = writeList(LIVE.acked, [...list]) ? null : [...list];
}

/** A day's whole row (a tally's counts only grow, an island day is sent whole): a newer one of the same day and
 *  sender makes an unsent one redundant. The key, or null for any other event. */
const dayRow = (ev: Pick<QueuedEvent, 'type' | 'data' | 'person'>): string | null =>
  (ev.type === 'tally' || ev.type === 'island') && typeof ev.data.date === 'string' ? `${ev.type}|${ev.data.date}|${ev.person ?? ''}` : null;

/**
 * `holdMs`: not sent before then (an undo window); it still shows in the optimistic view at once. A day row (`dayRow`)
 * replaces the same day's rows still queued (not in flight), in the first one's place: hours offline queue one row a
 * day, not dozens of 12-20k ones, and nothing queued after the first (a sell of what it counted) passes it. One tried
 * already may have reached the record: the newer row holds all it did (a new id: never taken for a duplicate).
 */
export function enqueue(type: EventType, data: Record<string, unknown>, now = Date.now(), holdMs = 0, group?: string, base?: Record<string, unknown>): QueuedEvent {
  const ev: QueuedEvent = { id: newId(), type, data, queuedAt: now, tries: 0, nextAt: now + holdMs, ...(group ? { group } : {}), ...(base ? { base } : {}) };
  const q = queued();
  const row = dayRow(ev);
  const stale = (x: QueuedEvent) => dayRow(x) === row && !inFlight(x.id);
  const gone = row === null ? -1 : q.findIndex(stale);
  if (gone < 0) saveQueue([...q, ev]);
  else {
    const rest = q.filter((x, i) => i <= gone || !stale(x));
    rest[gone] = ev;
    saveQueue(rest);
    count('act:queue.superseded');
  }
  return ev;
}

/** Several events at once (one write of the queue). */
export function enqueueAll(events: readonly { type: EventType; data: Record<string, unknown>; base?: Record<string, unknown> }[], now = Date.now(), group?: string): QueuedEvent[] {
  const evs = events.map(({ type, data, base }): QueuedEvent => ({ id: newId(), type, data, queuedAt: now, tries: 0, nextAt: now, ...(group ? { group } : {}), ...(base ? { base } : {}) }));
  if (!evs.length) return evs;
  saveQueue([...queued(), ...evs]);
  return evs;
}

/** Undo: drop a queued event that has not been sent yet. False if it already went out. */
export function unqueue(id: string): boolean {
  const q = queued();
  if (!q.some((x) => x.id === id) || inFlight(id)) return false;
  saveQueue(q.filter((x) => x.id !== id));
  return true;
}

/** A still-held event's data replaced (a farm tap joining its batch: store/farm.svelte.ts), sent at `until`: moved to the
 *  queue's end with `now` as its time, as an unqueue and an enqueue would, but one write, and its id kept (its undo and
 *  hold still hold it). False once it was tried or sent (one tried may have reached the record under that id). */
export function replaceHeld(id: string, data: Record<string, unknown>, now: number, until: number): boolean {
  const q = queued();
  const ev = q.find((x) => x.id === id);
  if (!ev || ev.tries > 0 || inFlight(id)) return false;
  saveQueue([...q.filter((x) => x !== ev), { ...ev, data, queuedAt: now, nextAt: until }]);
  return true;
}

/** Move a still-held event's send time (the undo banner was paused or resumed). False once it was tried or sent. */
export function holdEvent(id: string, until: number): boolean {
  const q = queued();
  const ev = q.find((x) => x.id === id);
  if (!ev || ev.tries > 0 || inFlight(id)) return false;
  saveQueue(q.map((x) => (x.id === id ? { ...x, nextAt: until } : x)));
  return true;
}

/**
 * The connection is back (the `online` event) or the user asked to sync: events waiting out a backoff go again now.
 * Without it a queue that backed off to minutes while offline sat out the rest of its wait with the network up (and
 * the sync pill gone, since the snapshot succeeds). Held events (undo
 * windows) keep their time.
 */
export function retryNow(now = Date.now()): void {
  const q = queued();
  if (!q.some((x) => x.tries > 0 && x.nextAt > now)) return;
  saveQueue(q.map((x) => (x.tries > 0 && x.nextAt > now ? { ...x, nextAt: now } : x)));
}

/** The events set aside (`parked`) go again (a sync tap): from the start, at once. */
export function unpark(now = Date.now()): void {
  const q = queued();
  if (!q.some((x) => x.parked)) return;
  saveQueue(q.map(({ parked, served: _s, ...x }) => (parked ? { ...x, tries: 0, nextAt: now } : x)));
}

/** The day rows (`tally`, `island`) still in their hold go now: the page is being hidden (store/live.ts). Their hold
 *  only gathers a busy stretch into one request; a phone locked right after a catch would otherwise leave the record
 *  and the partner behind until the next open. An undo window (a buy's) keeps its time. */
export function releaseHeld(now = Date.now()): boolean {
  const q = queued();
  const go = (x: QueuedEvent) => dayRow(x) !== null && isHeld(x, now) && !inFlight(x.id);
  if (!q.some(go)) return false;
  saveQueue(q.map((x) => (go(x) ? { ...x, nextAt: now } : x)));
  return true;
}

/** How long a write waits, not held, before the island says it hasn't gone (A10: an online queue stuck was invisible). */
export const STUCK_MS = 120_000;

/** The events not sent yet when one of them has waited STUCK_MS past its hold (backed off, set aside or blocked):
 *  their count, else 0. */
export function unsentStuck(now = Date.now()): number {
  const q = queued();
  return q.some((x) => !isHeld(x, now) && now - Math.max(x.queuedAt, x.tries ? 0 : x.nextAt) >= STUCK_MS) ? q.length : 0;
}

/** When the record last acked one of this phone's events (ms), or null. */
export function lastSentAt(): number | null {
  const v = readJson<{ at?: unknown }>(localKV(), LIVE.sentAt);
  return v && typeof v.at === 'number' ? v.at : null;
}

/** An event's retry wait after `tries` failures: 1 s, 2 s, 4 s … capped at 5 min, ±20 % jitter. */
const RETRY = { base: 1000, max: 300_000, jitter: 0.2 } as const;

/**
 * `acked`: the events the server confirmed in this flush (not merely ones that left the queue, e.g. by undo);
 * `stored`: those the record wrote a row for just now, with its `at` (the row the next snapshot would bring).
 */
/** `ledgers`: the stored ledgers' parts the acks carried (docs/backend.md#the-ledger: `hp` the かいがら), each part's
 *  newest; `field`: the stored field, the newest. */
export interface FlushResult { sent: number; acked: QueuedEvent[]; stored: { ev: QueuedEvent; at: string }[]; dropped: (QueuedEvent & { detail?: string })[]; remaining: number; error?: ApiError; ledgers?: Ledgers; field?: FieldWire }

/** At most this many events in one request to the record. */
const BATCH_MAX = EVENTS_MAX;
/** Types sent in a request of their own: a hike's track (large, and only the hike's detail) never shares a request
 *  with the hike or anything else, so a track that fails or crawls on a weak signal can't hold back the rest
 *  (hikes.svelte.ts: the hike at once, then its track). */
const ALONE: ReadonlySet<EventType> = new Set<EventType>(['hike_trk']);
/** At most this many characters of events in one request, under the record's body cap (the envelope's room left), and
 *  one event may be 20k (a wedding note 140k). */
const BATCH_CHARS = MAX_BODY_CHARS - 100_000;
/** A request that outlives the page (`keepalive`): the envelope's room (key, action, rid, sid) beside its events, in
 *  bytes (UTF-8: a Japanese character is 3); the events take what the page's budget has left (keepalive.ts: the
 *  transport holds a request's bytes while it's out; the log's leave and a calendar's marks share it). */
const KEEPALIVE_ENVELOPE = 1024;
/** Refusals (`type:detail`) that mean another phone got there first, nothing lost: logged as info, not an error
 *  (every other drop opens the alert issue: relay log.ts crit6h). The farm's are contract/farm.ts FARM_REFUSALS less
 *  `seed` (a plant without the start in the pocket is this phone's mistake). */
const OTHER_FIRST: ReadonlySet<string> = new Set(['sg_reward:reward paid', ...['taken', 'unripe', 'empty', 'ripe', 'watered'].map((w) => `farm:farm ${w}`)]);
/** The relay's own failures (`unavailable`: its write threw) one event takes before it is set aside, ~8 minutes of
 *  backoff (30 was ~2 h, every later event waiting behind it; a relay that throws for an event does so
 *  every time, a passing fault clears in seconds). The network's failures never count. */
export const PARK_AFTER = 10;
/** One event's answer in an `events` reply. */
type EventResult = { id: string | null; ok: true; duplicate?: true; at?: string } | { id: string | null; ok: false; error: ApiError; detail?: string };

/** Which of the queue's events a flush sends (お金's /money app: its own `fin_*` only, the island's left for the island's
 *  page, whose acks show what it sent: store/live.ts). */
export type FlushOnly = (ev: QueuedEvent) => boolean;
/** The flush under way in this tab, by what it sends (`only`; undefined: everything). */
const flushing = new Map<FlushOnly | undefined, Promise<FlushResult>>();
/** The one flush asked for while one was under way, by `only`: it runs once that one settles, for every caller meanwhile. */
const trailing = new Map<FlushOnly | undefined, Promise<FlushResult>>();
/** The Web Locks name every tab's flush holds (two tabs never send the one queue side by side). */
const LOCK = 'island.queue';
/** `f` under the queue's lock, or as it is where the browser has none. */
function locked<T>(f: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? (locks.request(LOCK, f) as Promise<T>) : f();
}
/** The events currently in flight (they can't be undone any more): one set per flush under way (a keepalive's may run
 *  beside another: flush). */
const flights = new Set<Set<string>>();
const inFlight = (id: string): boolean => [...flights].some((f) => f.has(id));

/** Still inside its undo window (never tried yet, not due): later events may pass it. */
const isHeld = (ev: QueuedEvent, now: number): boolean => ev.tries === 0 && ev.nextAt > now;

/**
 * What an event changes, for ordering: a later event on the same spend never passes a held one, so the server keeps
 * the order the screen showed (a `spend_void` stamped before its `spend` would be ignored on read); nor does a sell or
 * a buy pass a held tally, sell or buy (the shop: the record checks a sell against the tallies it holds and a buy
 * against the sells, contract/shop.ts), nor a `tally_back` (the record takes one only while the day's tally covers it:
 * a catch given back after a reload, its tally still held), nor a pref past a held write of the same key and person (a
 * held コーデ delete, then a save, rename or overwrite: each sends the whole list, so the record must get them in
 * screen order: prefs fold last row wins, model/state.ts). Null: nothing else touches it.
 */
function subjectOf(ev: Pick<QueuedEvent, 'type' | 'data'>): string | null {
  if (ev.type === 'tally' || ev.type === 'tally_back' || isLedgerEvent(ev.type) || ev.type === 'farm') return 'shop';
  if (ev.type === 'pref' && typeof ev.data.key === 'string') return `pref|${String(ev.data.person ?? '')}|${ev.data.key}`;
  return ev.type === 'spend' || ev.type === 'spend_void' ? `spend|${String(ev.data.spendId)}` : null;
}

/**
 * The queue in send order at `now`: the events that may go now, then whether a due-later (backed-off) event blocks
 * the rest. Held events are skipped (with every later event on the same subject); a backed-off one stops the scan.
 * `skip`: passed over (in this batch already); `defer`: passed over as a held one is (too big for a keepalive).
 */
function due(q: readonly QueuedEvent[], now: number, skip: (ev: QueuedEvent) => boolean = () => false, defer: (ev: QueuedEvent) => boolean = () => false): { ev: QueuedEvent | null; wake: number | null } {
  const heldSubjects = new Set<string>();
  // a group waits while any of it is held (its undo window): then all of it goes, side by side
  const heldGroups = new Set(q.flatMap((x) => (x.group && isHeld(x, now) ? [x.group] : [])));
  let wake: number | null = null;
  for (const ev of q) {
    const subj = subjectOf(ev);
    if (ev.parked) {
      if (subj) heldSubjects.add(subj);
      continue;
    }
    if (skip(ev)) continue;
    const held = defer(ev) || isHeld(ev, now);
    if (held || (ev.group && heldGroups.has(ev.group))) {
      // (one of a held group waits for the held one's time, not its own)
      if (held) wake = wake === null ? ev.nextAt : Math.min(wake, ev.nextAt);
      if (subj) heldSubjects.add(subj);
      continue;
    }
    if (subj && heldSubjects.has(subj)) continue; // waits for the held one (it wakes the queue)
    if (ev.nextAt > now) return { ev: null, wake: wake === null ? ev.nextAt : Math.min(wake, ev.nextAt) };
    return { ev, wake: ev.nextAt };
  }
  return { ev: null, wake };
}

/**
 * Send queued events in order until one fails. Events still in their undo window are skipped, not waited for
 * (a held buy must not delay a goal behind it by 5 s), except by later events on the same subject;
 * everything else keeps queue order. Acked (`{ok}` or `{ok, duplicate}`) → removed. `bad_request` /
 * `too_large` / `forbidden` can never succeed → dropped (reported). Transient errors keep the event (and everything after it,
 * so order is preserved) with a backoff; the record's own failure of one event PARK_AFTER times sets it aside
 * (`parked`, kept). A batch is at most BATCH_MAX events and BATCH_CHARS; one refused whole is halved. `unauthorized`
 * stops the flush. `paced`: a batch short of full is the flush's last (what came while it was out waits for the caller's
 * next flush: store/live.ts SEND_PACE_MS), so a stream of taps can't make a request each.
 */
export function flush(now: () => number = Date.now, opts: { keepalive?: boolean; paced?: boolean; only?: FlushOnly } = {}): Promise<FlushResult> {
  // The page being hidden (keepalive) doesn't wait for a flush under way, nor for the lock: that request may not outlive
  // the page, so the keepalive sends what is due now, that flush's batch again too (in order; the record acks a repeat
  // as a duplicate). The one under way stays `flushing`. Any other asked for meanwhile is one more once it settles: what
  // came or was unparked (a sync tap) after its last look goes then, not at the next trigger (never more than one).
  const { only } = opts;
  const under = flushing.get(only);
  if (under && !opts.keepalive) {
    let next = trailing.get(only);
    if (!next) {
      // (the key refused, `unauthorized`: that answer for all, never one more request doomed to it)
      const go = (r?: FlushResult) => (trailing.delete(only), r?.error === 'unauthorized' ? r : flush(now, opts));
      next = under.then(go, () => go());
      trailing.set(only, next);
    }
    return next;
  }
  /** A batch's most: a keepalive's what the page's budget has left (the log's leave, a calendar's marks may hold
   *  some), else BATCH_CHARS. */
  const room = () => (opts.keepalive ? keepaliveLeft() - KEEPALIVE_ENVELOPE : BATCH_CHARS);
  /** This flush's request in flight. */
  const mine = new Set<string>();
  /** Not this flush's to send (`only`). */
  const other = (ev: QueuedEvent) => !!only && !only(ev);
  const run = async (): Promise<FlushResult> => {
    flights.add(mine);
    const out: FlushResult = { sent: 0, acked: [], stored: [], dropped: [], remaining: 0 };
    const body = (ev: QueuedEvent) => ({ id: ev.id, type: ev.type, data: ev.data, ...(ev.group ? { group: ev.group } : {}), ...(ev.base ? { [FIN_BASE_KEY]: ev.base } : {}) });
    const tried = new Set<string>();
    /** Passed over by a batch: in it already, or not this flush's (`only`). */
    const skip = (ev: QueuedEvent) => tried.has(ev.id) || other(ev);
    /** Over a keepalive's cap alone: left for the next flush with the page open, the rest sent past it. */
    const tooBig = new Set<string>();
    // A reply's acks, drops and backoffs, gathered and written once (commit): the acked list before the queue, so
    // closing the app between the two never loses one
    const gone = new Set<string>(), acked: QueuedEvent[] = [], changed = new Map<string, Partial<QueuedEvent>>();
    const commit = () => {
      if (acked.length) {
        const ids = new Set(acked.map((x) => x.id));
        keepAcked([...ackedEvents().filter((x) => !ids.has(x.id)), ...acked]);
      }
      if (gone.size || changed.size) saveQueue(queued().filter((x) => !gone.has(x.id)).map((x) => (changed.has(x.id) ? { ...x, ...changed.get(x.id) } : x)));
      gone.clear();
      acked.length = 0;
      changed.clear();
    };
    const ack = (ev: QueuedEvent, at?: string) => {
      out.sent++;
      out.acked.push(ev);
      if (at) out.stored.push({ ev, at });
      acked.push({ ...ev, ackedAt: now() });
      gone.add(ev.id);
    };
    const drop = (ev: QueuedEvent, error: ApiError, detail?: string) => {
      // its reason (the record's rule, store.ts) once; the other phone first loses nothing, so not an error: a game's
      // reward another phone of the table sent (`reward paid`: every recipient paid it already), or the shared farm's
      // plots another phone harvested, planted or watered first (`farm taken|unripe|…`; the relay logs farm.refused)
      const why = detail?.replace(/ /g, '_');
      log('queue.drop', { type: ev.type, err: error, tries: ev.tries + 1, ...(why ? { why } : {}) }, OTHER_FIRST.has(`${ev.type}:${detail}`) ? 1 : 3);
      out.dropped.push(detail ? { ...ev, detail } : ev);
      gone.add(ev.id);
    };
    /** Set aside, kept: it no longer blocks the queue (only its subject). */
    const park = (ev: QueuedEvent, error: ApiError) => {
      // (its type, size and error only, never its content)
      log('queue.poison', { type: ev.type, err: error, tries: ev.tries + 1, b: JSON.stringify(ev.data).length }, 3);
      changed.set(ev.id, { tries: ev.tries + 1, parked: true, parkedAt: Date.now() });
      commit();
    };
    /** `served`: the record itself answered it so (its write threw), not the network. */
    /** True when it was set aside instead (the flush goes on). */
    const backOff = (ev: QueuedEvent, error: ApiError, served = false): boolean => {
      const n = (ev.served ?? 0) + (served ? 1 : 0);
      if (n >= PARK_AFTER) {
        park(ev, error);
        return true;
      }
      out.error = error;
      if (error === 'unauthorized') return false;
      const tries = ev.tries + 1;
      // the first and every fifth (offline, it retries for as long as it takes)
      if (tries === 1 || tries % 5 === 0) log('queue.retry', { type: ev.type, err: error, tries, n: queued().length }, 2);
      changed.set(ev.id, { tries, nextAt: now() + backoffMs(tries - 1, RETRY), ...(n ? { served: n } : {}) });
      commit();
      return false;
    };
    // (a keepalive's in bytes, the browser's measure; else characters, the record's)
    const utf8 = new TextEncoder();
    const size = (ev: QueuedEvent) => (opts.keepalive ? utf8.encode(JSON.stringify(body(ev))).length : JSON.stringify(body(ev)).length) + 1;
    /** Does the record take writes at all? A whole-request failure the relay served (`unavailable`, a 5xx) is the
     *  event's only while the record answers other requests: else it is the record's (the Durable Objects'
     *  free-tier rows ran out and every call threw for hours), counted towards no event's parking and not split. Asked
     *  once a flush: a `whoami` (the record's own read). */
    let up: boolean | null = null;
    const recordUp = async (): Promise<boolean> => {
      // (a hiding page's keepalive asks nothing more: counted as down, so nothing parks on its word)
      if (up === null) up = !opts.keepalive && (await post('whoami')).ok;
      return up;
    };
    // parked events go again by themselves once the record answers ok after they were parked (a probe when nothing
    // else has since this page loaded), each at most once a day; a sync tap still sends them at once (`unpark`)
    const day = localDateAt(now());
    const wake = queued().filter((x) => x.parked && x.autoDay !== day && !other(x));
    if (wake.length && !opts.keepalive && (wake.every((x) => lastOkAt() > (x.parkedAt ?? 0)) || (await recordUp()))) {
      const ids = new Set(wake.map((x) => x.id));
      // (one more try: a write that still fails with the record up is set aside again at once, the rest going past it)
      const again = ({ parked: _p, ...x }: QueuedEvent): QueuedEvent => ({ ...x, tries: 0, nextAt: now(), autoDay: day, served: PARK_AFTER - 1 });
      saveQueue(queued().map((x) => (ids.has(x.id) ? again(x) : x)));
      // (a counter, the log's Usage: no new event kind, so no relay deploy for it)
      count('act:queue.unpark', wake.length);
    }
    /** A batch refused whole for its size halves the next one (order kept); one alone is set aside. */
    let cap = BATCH_MAX;
    for (;;) {
      // what may go now, in send order: the record takes up to BATCH_MAX at once, in order, under its body cap
      const batch: QueuedEvent[] = [], most = room();
      let chars = 0, full = false;
      // (a batch of one group alone goes whole up to GROUP_MAX: a room's whole change, all or none; not once halved)
      const oneGroup = () => !!batch[0].group && batch.every((x) => x.group === batch[0].group);
      while (batch.length < cap || (cap === BATCH_MAX && batch.length < GROUP_MAX && oneGroup())) {
        const { ev } = due(queued(), now(), skip, (x) => tooBig.has(x.id));
        if (!ev) break;
        if (batch.length >= cap && ev.group !== batch[0].group) break;
        const n = size(ev);
        // (one alone may go over BATCH_CHARS: the record caps an event below its body's; never over a keepalive's)
        if (opts.keepalive && n > most) {
          tooBig.add(ev.id);
          continue;
        }
        if (batch.length && chars + n > most) {
          full = true;
          break;
        }
        // (one that goes alone: after what is in the batch, and nothing after it in the same request)
        if (batch.length && (ALONE.has(ev.type) || ALONE.has(batch[0].type))) break;
        tried.add(ev.id);
        batch.push(ev);
        chars += n;
      }
      if (!batch.length) break;
      // a group cut by the batch's end goes whole in the next one (unless it is all the batch: then as it is)
      const g = batch[batch.length - 1].group;
      const next = g ? due(queued(), now(), skip, (x) => tooBig.has(x.id)).ev : null;
      if (g && next?.group === g && batch[0].group !== g) {
        while (batch[batch.length - 1].group === g) tried.delete(batch.pop()!.id);
      }
      for (const ev of batch) mine.add(ev.id);
      const key = getKey();
      const r = await post<{ results: EventResult[]; ledgers?: Ledgers; field?: FieldWire }>('events', { events: batch.map(body) }, opts.keepalive ? { keepalive: true } : {});
      mine.clear();
      // Paired as someone else meanwhile (setKey cleared the queue): the reply is the old person's, not ours to show.
      if (getKey() !== key) break;
      if (!r.ok) {
        const refused = r.error === 'bad_request' || r.error === 'too_large' || r.error === 'forbidden';
        // a whole batch refused (its body, never one event's: those are answered by id), or one the relay itself failed
        // whole (`served`: a write that threw past the record's own catch, a Worker over its limits): halved
        // and sent again now (tried again as it was, it blocked every later event for good), so one bad
        // event can't hold the rest; one alone refused is set aside, one alone failed counts towards PARK_AFTER
        // (the record down whole: nothing split, nothing counted; the batch backs off as for no network)
        const served = !!r.served && (await recordUp());
        if ((refused || served) && batch.length > 1) {
          cap = Math.ceil(batch.length / 2);
          for (const ev of batch) tried.delete(ev.id);
          log('queue.split', { n: batch.length, err: r.error }, 2);
          continue;
        }
        if (refused) {
          park(batch[0], r.error);
          continue;
        }
        if (backOff(batch[0], r.error, served)) continue;
        break;
      }
      const results: EventResult[] = Array.isArray(r.results) ? r.results : [];
      if (r.ledgers) out.ledgers = newestLedgers(out.ledgers, r.ledgers);
      if (r.field && (!out.field || r.field.seq >= out.field.seq)) out.field = r.field;
      let stop = false;
      // (one gone from the queue meanwhile was answered in the other request of the same batch, the hide's keepalive
      // beside a flush under way: never dropped or logged twice; a second ack is harmless, keepAcked)
      const still = new Set(queued().map((x) => x.id));
      for (const [i, ev] of batch.entries()) {
        const x = results[i];
        if (!x?.ok && !still.has(ev.id)) continue;
        if (x?.ok) ack(ev, x.at);
        // (`forbidden`: the guest's phone asked for what only a member may: never again)
        else if (x && (x.error === 'bad_request' || x.error === 'too_large' || x.error === 'forbidden')) drop(ev, x.error, x.detail);
        else {
          // it and the rest wait (in order): the record already has any of them it took, and acks a repeat as a duplicate
          // (set aside instead: the rest go again now)
          stop = !backOff(ev, x?.error ?? 'unavailable', !!x);
          for (const later of batch.slice(i + 1)) tried.delete(later.id);
          break;
        }
      }
      commit();
      if (stop || (opts.paced && !full && batch.length < cap)) break;
    }
    out.remaining = queued().filter((x) => !other(x)).length;
    if (out.sent) writeJson(localKV(), LIVE.sentAt, { at: now() });
    return out;
  };
  const p = (opts.keepalive ? run() : locked(run)).finally(() => flights.delete(mine));
  if (opts.keepalive && under) return p;
  flushing.set(only, p);
  // cleared however it settles: a throw (storage) must not wedge every later flush
  void p.finally(() => {
    if (flushing.get(only) === p) flushing.delete(only);
  }).catch(() => {});
  return p;
}

/** When the flush can next make progress (ms): the earliest held event or the first blocking one; null if empty.
 *  `only`: of those events (as the flush's). */
export function nextRetryAt(now = Date.now(), only?: FlushOnly): number | null {
  return due(only ? queued().filter(only) : queued(), now).wake;
}
