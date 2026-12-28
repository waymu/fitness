// The tables a dump carries (storeDump.ts; scripts/record/io.ts reads it too: plain TypeScript, no relay imports).
/**
 * The tables a dump carries, in its order (the backup's format: test/dump-golden.test.ts; scripts/record/io.ts reads
 * it too), each with the table its count reads (`counts`; none: not counted):
 * - `metrics`, `events`: paged (storeRows.ts rowsPage); `uploads`: the audit (by seq);
 * - `held`: metrics_held's rows, `[at, person, date, metric, value, last, n, promoted]` (HeldRow; in the admin's dump
 *   only when there are some);
 * - `share`, `share_visit`: 共有リンク's links and visits (share.ts dumpRows); `places`: 行きたい場所's (places.ts dumpRows);
 * - `img`: マイ食品's pictures (img.ts imgRows), the archive's text alone (the admin's pages them: imgdump; a load
 *   leaves them to imgload);
 * - `ledger`, `ledger_log`: the stored ledger's rows and its log (ledger.ts); `ledger_only`: the record's mark
 *   (storeShop.ts ledgerOnly: the stored ledger the record's alone, no shop rows to fold), `[[at]]` when set, `[]` when
 *   not, absent in a dump from before 2026-12-07 (record.ts load infers it);
 * - `fin_log`: the shared money's log (finance.ts dumpRows: `[seq, at, who, type, id, before, after, g]`; `g` absent
 *   before 2026-11-29);
 * - `cal`, `cal_mark`: カレンダー's calendars `[id, title, monthsJSON, membersJSON, by, at, upd, optsJSON]` (optsJSON
 *   absent before 2026-12-28: a 予定調整 one) and each member's
 *   marks `[cal, member, marksJSON, at]` (calendar.ts dumpRows; absent before 2026-12-09).
 */
export const DUMP_SPEC = [
  ['metrics', 'metrics'], ['events', 'events'], ['uploads', 'uploads'], ['held', null], ['share', 'share'], ['share_visit', 'share_visit'],
  ['places', 'places'], ['img', 'food_img'], ['ledger', 'ledger'], ['ledger_log', 'ledger_log'], ['ledger_only', null], ['fin_log', 'fin_log'],
  ['cal', 'cal'], ['cal_mark', 'cal_mark']
] as const;
export const DUMP_TABLES = DUMP_SPEC.map(([k]) => k);
export type DumpTable = (typeof DUMP_SPEC)[number][0];
/** The tables a load takes (`img`: imgload's). */
export const LOAD_TABLES = DUMP_TABLES.filter((k): k is Exclude<DumpTable, 'img'> => k !== 'img');
/** The tables after the audit, the admin's dump's first page alone (later pages send them empty; `held` absent). */
export const SIDE_TABLES = LOAD_TABLES.filter((k): k is Exclude<DumpTable, 'img' | 'metrics' | 'events' | 'uploads' | 'held'> => !['metrics', 'events', 'uploads', 'held'].includes(k));

/** The rows a load brings (the admin `load`: a dump's), each with its `at`. */
export type ImportRows = Partial<Record<Exclude<DumpTable, 'img'>, unknown[][]>>;
