// Golden: the backup's bytes (docs/ops/runbook.md#6-backups). A record with a row in every table a dump carries
// (metrics, events, uploads, held values, a share and its visit, a calendar with its marks and link, the places, the stored ledger and its log, the
// ledger-only mark, the money's log, the pictures) dumps exactly as fixtures/dump-golden.json says: the archive's text
// (dumpText), the admin's dump pages and `all`, the pictures' pages and the counts; and a load of that dump into an
// empty record dumps the same. Made from the dump code of 2026-12-09 before its tables were listed once (relay review
// M8), regenerated on purpose when `cal` and `cal_mark` joined it (2026-12-09) and when a calendar gained its options (2026-12-28); a change to the format is a change to this
// file, on purpose. `GOLDEN_WRITE=1` writes it anew.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { parseList } from '../src/places.ts';
import { memSql } from './sqlite.ts';
import { idOf, jpeg } from './imgfix.ts';
import { KEY_A, storeOf } from './fixtures.ts';
import { DUMP_SPEC } from '../src/dumpTables.ts';

const FILE = fileURLToPath(import.meta.resolve('./fixtures/dump-golden.json'));
const PLACES = readFileSync(fileURLToPath(import.meta.resolve('./fixtures/places-list.txt')), 'utf8');

type Golden = { text: string; pages: string[]; all: string; img: string[]; counts: Record<string, number> };

async function filled(): Promise<{ store: StoreCore; tick: (ms: number) => void }> {
  const db = memSql();
  let now = Date.parse('2026-11-01T00:00:00.000Z');
  const store = storeOf(db, () => now);
  const iso = (ms: number) => new Date(ms).toISOString();
  const metrics: unknown[][] = [], events: unknown[][] = [];
  for (let i = 0; i < 9; i++) {
    const at = iso(now + i * 60_000), date = `2026-10-${String(10 + i).padStart(2, '0')}`;
    metrics.push([at, i % 2 ? 'A' : 'B', date, 'steps', 1000 + i]);
    if (i % 3 === 0) events.push([at, 'A', `t${i}`, 'tally', JSON.stringify({ date, counts: { 'fish:koi': i + 1 } })]);
  }
  const uploads = [0, 1].map((i) => [iso(now + i * 60_000 + 1), 'A', 'ok', 100 + i, i ? 'note' : '']);
  const held = [[iso(now + 5), 'B', '2026-10-09', 'steps', 4321, iso(now + 6), 2, null]];
  const share = [
    ['2'.repeat(16), 'b'.repeat(22), 'trails', 'all', '山', 'B', '2026-11-01T03:00:00.000Z', '2026-12-20T03:00:00.000Z', null, 3, 2, null, null],
    ['5'.repeat(16), 'c'.repeat(22), 'calendar', '4'.repeat(16), '', 'A', '2026-11-01T03:00:00.000Z', '2027-01-30T03:00:00.000Z', null, 0, 0, null, null]
  ];
  const share_visit = [['2'.repeat(16), '2026-11-01T04:00:00.000Z', 'iphone', 'JP', 1]];
  // a calendar (2 members, 3 marks) and its link above
  const members = [{ id: 'aaaaaaa1', name: 'さくら' }, { id: 'bbbbbbb2', name: 'Ken' }];
  const cal = [['4'.repeat(16), '忘年会', JSON.stringify(['2026-12']), JSON.stringify(members), 'A', '2026-11-01T03:00:00.000Z', '2026-11-01T03:00:00.000Z']];
  const cal_mark = [
    ['4'.repeat(16), 'aaaaaaa1', JSON.stringify({ '2026-12': 'o-x'.padEnd(31, '-') }), '2026-11-01T03:10:00.000Z'],
    ['4'.repeat(16), 'bbbbbbb2', JSON.stringify({ '2026-12': '-a'.padEnd(31, '-') }), '2026-11-01T03:11:00.000Z']
  ];
  expect(store.load({ rows: { metrics, events, uploads, held, share, share_visit, cal, cal_mark } })).toMatchObject({ ok: true, skipped: 0, cal: 1, cal_mark: 2 });
  const list = parseList(PLACES, 5000);
  if (!list.ok) throw new Error(list.why);
  store.places.apply(list.items.slice(0, 4), true);
  for (let i = 0; i < 3; i++) {
    const b = jpeg({ seed: i, pad: 10 });
    await store.imgPut('food', 'A', await idOf(b), b);
  }
  now += 3_600_000;
  // the stored ledger and its log (a day's catch sold), the money's log and its check (the dump's finHead)
  const send = (key: string, id: string, type: string, data: object) => store.handle({ key, action: 'event', id, type, data }, 0);
  send(KEY_A, 'l1', 'tally', { date: '2026-11-01', counts: { 'fish:koi': 2 } });
  send(KEY_A, 'l2', 'sell', { species: 'fish:koi', n: 1, v: 100 });
  send(KEY_A, 'f1', 'fin_e', { id: 'e1', k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: '', cat: '' });
  store.fin.check();
  expect(store.load({ rows: { ledger_only: [[iso(now)]] } })).toMatchObject({ ok: true });
  return { store, tick: (ms) => void (now += ms) };
}

/** Every output a backup or the admin's tools read, as text. */
function outputs(store: StoreCore): Golden {
  const pages: string[] = [];
  for (let after: string | undefined, i = 0; i < 20; i++) {
    const p = store.dumper.dumpPage({ limit: 4, ...(after ? { after } : {}) }) as { next?: string };
    pages.push(JSON.stringify(p));
    if (!p.next) break;
    after = p.next;
  }
  const img: string[] = [];
  for (let after = '', i = 0; i < 20; i++) {
    const p = store.imgDump({ after }) as { next?: string };
    img.push(JSON.stringify(p));
    if (!p.next) break;
    after = p.next;
  }
  return { text: [...store.dumper.dumpText(3)].join(''), pages, all: JSON.stringify(store.dumper.dumpPage({ all: true })), img, counts: store.dumper.counts() };
}

/** The record's tables no dump carries, each with why (a new table is in neither: red, R9d). */
const NOT_DUMPED: Record<string, string> = {
  metrics_latest: 'derived from metrics (storeSchema.ts)',
  metrics_held: 'the dump carries it as `held`',
  hike_img: 'its own bundles after the dump (hikeBak.ts, runbook §6)',
  img_count: 'derived from the picture tables',
  meta: "the record's own state (epoch, clock, marks): a restore starts its own",
  // (4c, 12-10: phones resend only un-acked ops, so after a restore a long-replaced id coming back is near-impossible;
  // every id ever in each nightly dump would cost size and a format change for that: runbook §6 has the phones sync
  // first)
  ids: 'every event id ever accepted: a load marks only the events it brings',
  fin_pair: 'one-time pairing codes, minutes long',
  admin_seen: "the admin's signatures seen (a replay guard, 5 minutes)",
  share_seen: "a link's visitors seen (its unique count; emptied as share.ts says)",
  place_opens: "行きたい場所's cards' opens: the details queue's order (places.ts ids), counted again by use"
};

describe('the backup’s format (golden)', () => {
  it('every table of the record is in the dump (DUMP_SPEC) or in NOT_DUMPED with why', () => {
    const db = memSql();
    storeOf(db, () => Date.parse('2026-11-01T00:00:00.000Z'));
    const tables = (db.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    const dumped = new Set<string>(DUMP_SPEC.flatMap(([, t]) => (t ? [t] : [])));
    expect(tables.filter((t) => !dumped.has(t) && !(t in NOT_DUMPED))).toEqual([]);
    expect(Object.keys(NOT_DUMPED).filter((t) => !tables.includes(t))).toEqual([]);
  });

  it('a record with every table dumps as the golden file says, and its dump loads back to the same', async () => {
    const { store } = await filled();
    const got = outputs(store);
    expect(JSON.parse(got.text).rows).toMatchObject({ held: [expect.any(Array)], share: [expect.any(Array), expect.any(Array)], cal: [expect.any(Array)], cal_mark: [expect.any(Array), expect.any(Array)], share_visit: [expect.any(Array)], ledger_only: [expect.any(Array)] });
    expect((JSON.parse(got.text).rows as Record<string, unknown[]>).fin_log.length).toBe(1);
    if (process.env.GOLDEN_WRITE === '1') writeFileSync(FILE, `${JSON.stringify(got, null, 1)}\n`);
    const want = JSON.parse(readFileSync(FILE, 'utf8')) as Golden;
    expect(got.counts).toEqual(want.counts);
    expect(got.pages).toEqual(want.pages);
    expect(got.all).toBe(want.all);
    expect(got.img).toEqual(want.img);
    expect(got.text).toBe(want.text);
    // a load of the text's rows (all but the pictures, which imgload brings) into an empty record: the same dump
    const db = memSql();
    const fresh = storeOf(db, () => Date.parse('2026-11-01T02:00:00.000Z'));
    const { img, ...rows } = JSON.parse(got.text).rows as Record<string, unknown[]>;
    expect(fresh.load({ rows })).toMatchObject({ ok: true, skipped: 0 });
    expect(await fresh.imgLoad('food', { img })).toMatchObject({ ok: true, added: 3 });
    fresh.fin.check();
    expect(JSON.parse(JSON.stringify(fresh.dumper.dumpPage({ all: true }))).rows).toEqual(JSON.parse(got.all).rows);
  });
});
