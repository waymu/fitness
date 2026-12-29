// The log's reader (docs/ops/observability.md "Reading"): the phones' and the relay's events through the signed
// `/admin` op `logs` (admin.ts: the keys never leave this machine), filtered, printed or summed up.
//   npm run logs -- [--since 2h] [--until …] [--level warn] [--person A] [--event js.error | api.] [--sid …] [--rid …]
//                   [--src phone|relay] [--build …] [--os ios] [--limit 200] [--json] [--force] [--test]
//   npm run logs -- report [--since 1d] [--person …] [--os ios] [--test]
//                                 errors and warnings, latencies, failures, performance (phones only: no macos), builds, usage
//   npm run logs -- stats [--test]                                the log's health (the alert's numbers)
//   npm run logs -- purge --before <time> [--person A] [--test]   delete events (a person's, or all) before a time
//   npm run logs -- --help                                        this
// Times: `90m`, `2h`, `7d`, an ISO date or time (UTC unless it says), or ms. `--os`: a prefix of the phone's word (the
// user agent's: `ios18.7` on iOS 26 and 27 alike, `macos`); the relay's own rows pass it. A filtered list or a report
// reads every row of its window (the Free plan's 5M rows read a day, the account's: 1.47M in one 5-minute session on
// 2026-11-23): one that would read over SCAN_MAX is refused without `--force`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { signed, TEST } from './admin.ts';
import { API_SLOW_MS } from '../../app/src/lib/contract/log.ts';
import { ZONE_OFFSET_MS } from '../../app/src/lib/contract/tokyo.ts';

type Row = { id: number; ts: number; ct: number | null; lvl: number; ev: string; src: 'c' | 'r'; role: string | null; sid: string | null; rid: string | null; q: number | null; build: string | null; os: string | null; d: Record<string, number | boolean | string> };

const argv = process.argv.slice(2).filter((a: string) => a !== '--test');
const cmd = argv[0] && !argv[0].startsWith('--') ? argv.shift()! : 'list';
const opt = (k: string): string | undefined => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const flag = (k: string) => argv.includes(`--${k}`);
/** `--os`: kept on this machine (the op has no such filter): a phone row's os starts with it; the relay's rows pass. */
const osOk = (r: Row) => !opt('os') || r.src === 'r' || (r.os ?? '').startsWith(opt('os')!);

/** `2h` → ms ago; an ISO date or ms → that time. */
function timeOf(s: string | undefined, dflt: number): number {
  if (!s) return dflt;
  const m = /^(\d+(?:\.\d+)?)(s|m|h|d)$/.exec(s);
  if (m) return Date.now() - Number(m[1]) * { s: 1e3, m: 6e4, h: 3.6e6, d: 8.64e7 }[m[2] as 's']!;
  if (/^\d{12,}$/.test(s)) return Number(s);
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`not a time: ${s}`);
  return t;
}
/** The rows a run may read without `--force` (1 % of the day's 5M). */
const SCAN_MAX = 50_000;

/** A run reading `[since, until)` (a filtered list, a report): refused past SCAN_MAX without `--force`, estimated
 *  from today's events (logstats `today`) over the window, the log's 30 days at most. */
async function scanCheck(since: number, until: number): Promise<void> {
  const st = (await signed({ op: 'logstats' })) as { today?: number; oldestDays?: number };
  const dayH = Math.max(1, (Date.now() % 86_400_000) / 3_600_000);
  const perDay = (Number(st.today) || 0) * (24 / dayH);
  const from = Math.max(since, Date.now() - (Number(st.oldestDays) || 30) * 86_400_000), to = Math.min(until, Date.now());
  const est = Math.round(((to - from) / 86_400_000) * perDay);
  // (always said first, --force too: the log's scans were the day's biggest reader on 12-07 and 12-10, 613k and 579k)
  console.error(`logs: this reads ~${est.toLocaleString('en-US')} rows (${((est / 5_000_000) * 100).toFixed(1)} % of the account's 5M a day)`);
  if (est > SCAN_MAX && !flag('force')) throw new Error(`this would read ~${est} rows (over ${SCAN_MAX}; the Free plan's 5M a day): narrow --since/--until, or --force`);
}
const LEVELS: Record<string, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const LV = ['dbg', 'inf', 'WRN', 'ERR'];

function query(): Record<string, unknown> {
  const lvl = opt('level');
  if (lvl && !(lvl in LEVELS)) throw new Error(`--level: one of ${Object.keys(LEVELS).join(', ')}`);
  const src = opt('src');
  return {
    since: timeOf(opt('since'), Date.now() - 86_400_000), until: timeOf(opt('until'), Date.now() + 86_400_000),
    ...(lvl ? { lvl: LEVELS[lvl] } : {}), ...(opt('event') ? { ev: opt('event') } : {}), ...(opt('person') ? { role: opt('person')!.toUpperCase() } : {}),
    ...(opt('sid') ? { sid: opt('sid') } : {}), ...(opt('rid') ? { rid: opt('rid') } : {}), ...(opt('build') ? { build: opt('build') } : {}),
    ...(src ? { src: src.startsWith('r') ? 'r' : 'c' } : {})
  };
}

/** Every row of the query, oldest first, a page at a time (at most `max`: `cut` the last row's time when it stopped
 *  there, R9c RB-L5). */
async function all(q: Record<string, unknown>, max = 50_000): Promise<{ rows: Row[]; cut: number | null }> {
  const out: Row[] = [];
  let after: number | undefined;
  for (;;) {
    const r = (await signed({ op: 'logs', ...q, limit: 1000, ...(after ? { after } : {}) })) as { ok: boolean; rows?: Row[]; next?: number | null; error?: string };
    if (!r.ok) throw new Error(`logs: ${JSON.stringify(r)}`);
    out.push(...(r.rows ?? []));
    if (!r.next) return { rows: out, cut: null };
    if (out.length >= max) return { rows: out, cut: out[out.length - 1].ts };
    after = r.next;
  }
}

const tokyo = (ms: number) => new Date(ms + ZONE_OFFSET_MS).toISOString().slice(5, 19).replace('T', ' ');
const fmtD = (d: Row['d']) => Object.entries(d).map(([k, v]) => (k === 'msg' || k === 'stack' ? `${k}=${JSON.stringify(v)}` : `${k}=${v}`)).join(' ');

function line(r: Row): string {
  const who = `${r.src === 'r' ? 'relay' : 'phone'}${r.role ? `:${r.role}` : '  '}`;
  const ids = [r.sid ? `s=${r.sid}` : '', r.rid ? `r=${r.rid}` : ''].filter(Boolean).join(' ');
  const { stack, ...d } = r.d;
  return `${tokyo(r.ts)}  ${LV[r.lvl]}  ${who.padEnd(8)} ${r.ev.padEnd(12)} ${fmtD(d)}${ids ? `  ${ids}` : ''}${stack ? `\n${String(stack).split('\n').map((f) => `      at ${f}`).join('\n')}` : ''}`;
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const ms = (x: number) => (Number.isNaN(x) ? '-' : `${Math.round(x)}`);
function table(title: string, head: string[], rows: (string | number)[][]): void {
  if (!rows.length) return;
  console.log(`\n${title}`);
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  console.log(`  ${head.map((h, i) => h.padEnd(w[i])).join('  ')}`);
  for (const r of rows) console.log(`  ${r.map((c, i) => String(c).padEnd(w[i])).join('  ')}`);
}
const countBy = <T>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
};

/** `cut`: the rows stopped at all()'s max, this the last one's time (the window's rates up to it). */
function report(rows: Row[], since: number, cut: number | null): void {
  const sessions = new Set(rows.filter((r) => r.sid).map((r) => r.sid));
  if (cut) console.log(`(the first ${rows.length} rows only, to ${tokyo(cut)}: narrow --since/--until)`);
  console.log(`${rows.length} events since ${tokyo(since)} (Tokyo), ${sessions.size} sessions; ` +
    LV.map((l, i) => `${l} ${rows.filter((r) => r.lvl === i).length}`).join(', '));
  const errs = rows.filter((r) => r.lvl === 3);
  const warns = rows.filter((r) => r.lvl === 2);
  table('Errors by fingerprint', ['n', 'event', 'who', 'builds', 'last (Tokyo)', 'fingerprint'], countBy(errs, (r) => `${r.ev}|${r.d.msg ?? r.d.st ?? r.d.fail ?? ''}|${String(r.d.stack ?? '').split('\n')[0]}`).slice(0, 15).map(([k, xs]) => {
    const [ev, msg, top] = k.split('|');
    return [xs.reduce((n, x) => n + (Number(x.d.n) || 1), 0), ev, [...new Set(xs.map((x) => x.role ?? '-'))].join(''), [...new Set(xs.map((x) => x.build ?? '-'))].length, tokyo(Math.max(...xs.map((x) => x.ts))), `${msg}${top ? ` @ ${top}` : ''}`.slice(0, 90)];
  }));
  // the warnings by event and their commonest detail (chunk.fail's file, gl.lost's where, js.error while leaving…)
  const detail = (r: Row) => Object.entries(r.d).filter(([k]) => k !== 'stack' && k !== 'msg' && k !== 'n' && k !== 'ms').slice(0, 3).map(([k, v]) => `${k}=${v}`).join(' ');
  table('Warnings by event', ['n', 'event', 'who', 'last (Tokyo)', 'top detail'], countBy(warns, (r) => r.ev).slice(0, 15).map(([ev, xs]) => {
    const [top, ys] = countBy(xs, detail)[0];
    return [xs.reduce((n, x) => n + (Number(x.d.n) || 1), 0), ev, [...new Set(xs.map((x) => x.role ?? '-'))].join(''), tokyo(Math.max(...xs.map((x) => x.ts))), `${top || '-'}${ys.length < xs.length ? ` (${ys.length})` : ''}`.slice(0, 80)];
  }));
  const req = rows.filter((r) => r.ev === 'req');
  // (a fast ok request is a 1-in-REQ_SAMPLE sample since 2026-12-12, its row's `sw` its weight: counts, percentiles and
  // rows written scaled by it; every other request whole)
  const sw = (r: Row) => Number(r.d.sw) || 1;
  table('Relay /api requests (wall ms; fast ok ones sampled, weighed)', ['action', 'n', 'p50', 'p95', 'max', 'not ok', 'refused', 'by status'], countBy(req, (r) => String(r.d.action)).map(([a, xs]) => {
    const t = xs.flatMap((x) => (Number.isFinite(Number(x.d.ms)) ? Array<number>(sw(x)).fill(Number(x.d.ms)) : []));
    const bad = xs.filter((x) => x.d.st !== 'ok');
    return [a, xs.reduce((n, x) => n + sw(x), 0), ms(pct(t, 0.5)), ms(pct(t, 0.95)), ms(Math.max(...t)), bad.length, xs.reduce((n, x) => n + (Number(x.d.rej) || 0), 0), countBy(bad, (x) => String(x.d.st)).map(([s, ys]) => `${s} ${ys.length}`).join(', ')];
  }));
  // the Free plan's rows written (100k a day, the account's): the record's per request (a sampled one's × its weight);
  // the log's own only in `stats` (rowsLog), the room's only in Cloudflare's count (ボット → Jobs, /jobs `usage`)
  const sum = (xs: Row[]) => xs.reduce((n, x) => n + (Number(x.d.rw) || 0) * sw(x), 0);
  const days = Math.max(1, ((cut ?? Date.now()) - since) / 86_400_000);
  const rwStore = sum(req);
  console.log(`\nRows written in the window by the record's requests: ${rwStore} (${countBy(req.filter((r) => r.d.rw), (r) => String(r.d.action)).map(([a, xs]) => `${a} ${sum(xs)}`).join(', ')}); ` +
    `${Math.round(rwStore / days)} a day of the plan's 100,000 (the log's own: stats rowsLog; the room's and the account's: /jobs usage)`);
  table('Refusals by rule', ['n', 'rule'], countBy(req.filter((r) => r.d.why), (r) => String(r.d.why)).slice(0, 10).map(([w, xs]) => [xs.length, w]));
  // the signed ops (the reads only when they failed): by op, outcome and tool, the record's rows they wrote
  table('Admin ops', ['n', 'op', 'st', 'via', 'rows written', 'max ms'], countBy(rows.filter((r) => r.ev === 'admin'), (r) => `${r.d.op}|${r.d.st}|${r.d.via ?? r.d.by ?? '-'}`).map(([k, xs]) => [xs.length, ...k.split('|'), sum(xs), ms(Math.max(...xs.map((x) => Number(x.d.ms) || 0)))]));
  const api = rows.filter((r) => r.ev === 'api.ok' || r.ev === 'api.fail');
  // (an ok under API_SLOW_MS is a 10 % sample, weighed ×10; one of 1 s or more always kept since 11-29's builds: ×1. A
  // p95 of a handful of rows is their slowest one: `ok` says how many)
  const weighed = (t: number[]) => t.flatMap((x) => (x >= API_SLOW_MS ? [x] : Array<number>(10).fill(x)));
  table('Phones: /api as they saw it (ok < 1 s 10 % sampled, weighed; ms)', ['action', 'ok', 'p50', 'p95', '≥ 1 s', 'fail', 'by error'], countBy(api, (r) => String(r.d.action ?? '?')).map(([a, xs]) => {
    const ok = xs.filter((x) => x.ev === 'api.ok'), fail = xs.filter((x) => x.ev === 'api.fail');
    const t = ok.map((x) => Number(x.d.ms)).filter(Number.isFinite);
    return [a, ok.length, ms(pct(weighed(t), 0.5)), ms(pct(weighed(t), 0.95)), t.filter((x) => x >= API_SLOW_MS).length, fail.length, countBy(fail, (x) => String(x.d.err)).map(([e, ys]) => `${e} ${ys.length}`).join(', ')];
  }));
  // where a phone's call spent its time (sync/apiLog.ts, the relay's Timing-Allow-Origin): before the
  // network (the worker, a queue), the lookup, TCP + TLS, the first byte, the body, and the page's own (the parse); p50/p95,
  // and the slow calls' (≥ 1 s) p50 apart
  const phased = api.filter((r) => r.d.ttfb !== undefined && (r.d.action === 'snapshot' || Number(r.d.ms) >= API_SLOW_MS));
  const PH = ['pre', 'dns', 'con', 'ttfb', 'dl'] as const;
  const page = (d: Row['d']) => Number(d.ms) - PH.reduce((n, k) => n + Number(d[k]), 0);
  const ph = (xs: Row[], q: number) => [...PH.map((k) => ms(pct(xs.map((x) => Number(x.d[k])), q))), ms(pct(xs.map((x) => page(x.d)), q))];
  const slowOnes = phased.filter((r) => Number(r.d.ms) >= API_SLOW_MS);
  table('Phones: /api phases (the snapshot, and any call ≥ 1 s; ms)', ['rows', 'n', ...PH, 'page'], [['p50', phased.length, ...ph(phased, 0.5)], ['p95', phased.length, ...ph(phased, 0.95)], ['≥ 1 s p50', slowOnes.length, ...ph(slowOnes, 0.5)]].filter((r) => Number(r[1]) > 0));
  // the members-only calls that failed (keyed.ts: ジム's settings, the places, やること's push, a hike's import, …)
  table('Members-only calls failed (keyed.fail)', ['n', 'ep', 'why', 'who', 'last (Tokyo)'], countBy(rows.filter((r) => r.ev === 'keyed.fail'), (r) => `${r.d.ep}|${r.d.why}`).map(([k, xs]) => [xs.reduce((n, x) => n + (Number(x.d.n) || 1), 0), ...k.split('|'), [...new Set(xs.map((x) => x.role ?? '-'))].join(''), tokyo(Math.max(...xs.map((x) => x.ts)))]));
  const q = rows.filter((r) => r.ev.startsWith('queue.') || r.ev === 'sync.fail' || r.ev === 'auth.lost');
  table('Sync: the queue, refreshes, the key', ['n', 'event', 'detail'], countBy(q, (r) => `${r.ev} ${r.d.type ?? ''} ${r.d.err ?? r.d.from ?? ''}`).slice(0, 10).map(([k, xs]) => [xs.length, k.split(' ')[0], k.split(' ').slice(1).join(' ')]));
  const ws = rows.filter((r) => r.ev === 'ws.close' || r.ev === 'room.close');
  // (the relay's clean closes, 1000, aren't kept since 2026-12-12: the phones' column says them)
  table('Live socket closes by code', ['code', 'phones', 'relay', 'median secs'], countBy(ws, (r) => String(r.d.code)).map(([c, xs]) => [c, xs.filter((x) => x.src === 'c').length, xs.filter((x) => x.src === 'r').length, ms(pct(xs.map((x) => Number(x.d.secs)).filter((x) => x >= 0), 0.5))]));
  // (the phones' Home Screen app only: A's Mac sessions, a desktop /editor tab, a Safari tab (its session's app.open
  // `pwa` false: one opened before the window is kept) would mix into the p50/p95)
  const notApp = (r: Row) => (r.os ?? '').startsWith('macos') || r.d.pwa === false || r.d.route === '/editor';
  const tabs = new Set(rows.filter((r) => r.ev === 'app.open' && r.sid && notApp(r)).map((r) => r.sid));
  const phone = (ev: string) => rows.filter((r) => r.ev === ev && !notApp(r) && !tabs.has(r.sid));
  // (a launch hidden before ready, `hid`, counts its time away: left out, its count in the label)
  const readyAll = phone('app.ready'), ready = readyAll.filter((r) => r.d.hid !== true).map((r) => Number(r.d.ms));
  const frames = phone('perf.frames');
  // the island's launches (perf.boot: app/src/lib/components/world3d/boot.ts), warm (every model from a cache) and cold;
  // a page loaded out of sight (`hid`, or its session's app.open `vis: hidden` for builds before it: a deploy's reload
  // at a hide) is no launch: left out, its count in the label
  const outOfSight = new Set(phone('app.open').filter((r) => r.d.vis === 'hidden' && r.sid).map((r) => r.sid));
  const bootsAll = phone('perf.boot'), boots = bootsAll.filter((r) => r.d.hid !== true && !outOfSight.has(r.sid));
  const bootRows = ([true, false] as const).flatMap((w) => {
    const bs = boots.filter((r) => (r.d.warm === true) === w), k = w ? 'warm' : 'cold';
    const p = (f: string | ((d: Row['d']) => number)): [number, string, string] => {
      const v = bs.map((r) => (typeof f === 'string' ? Number(r.d[f]) : f(r.d))).filter(Number.isFinite);
      return [v.length, ms(pct(v, 0.5)), ms(pct(v, 0.95))];
    };
    // the wait as the player has it: `pre` (the worker's fetch event to the page's clock, on WebKit before every mark:
    // the worker's start, its cache lookups, its race) + `shown`; a launch with no `pre` (no worker's answer) left out
    const real = (d: Row['d']) => (d.pre === undefined ? NaN : Math.max(0, Number(d.pre)) + Number(d.shown));
    const out = bootsAll.length - boots.length, hid = out ? `; ${out} out of sight left out` : '';
    return [[`${k} launch: first frame (ms${hid})`, ...p('first')], [`${k} launch: island whole (ms${hid})`, ...p('shown')], [`${k} launch: pre + island whole, the real wait (ms)`, ...p(real)], [`${k} launch: appearing frame (ms)`, ...p('appear')], [`${k} launch: longest frame (ms)`, ...p('long')]];
  });
  table('Performance (phones)', ['metric', 'n', 'p50', 'p95'], [
    [`cold load to the island (ms; ${readyAll.length - ready.length} hidden left out)`, ready.length, ms(pct(ready, 0.5)), ms(pct(ready, 0.95))],
    ['frame p50 (ms)', frames.length, ms(pct(frames.map((r) => Number(r.d.p50)), 0.5)), ms(pct(frames.map((r) => Number(r.d.p50)), 0.95))],
    ['frame p95 (ms)', frames.length, ms(pct(frames.map((r) => Number(r.d.p95)), 0.5)), ms(pct(frames.map((r) => Number(r.d.p95)), 0.95))],
    ['fps', frames.length, ms(pct(frames.map((r) => Number(r.d.fps)), 0.5)), ms(pct(frames.map((r) => Number(r.d.fps)), 0.05))],
    ['long frames in 5 s', frames.length, ms(pct(frames.map((r) => Number(r.d.long)), 0.5)), ms(pct(frames.map((r) => Number(r.d.long)), 0.95))],
    ...bootRows,
    // warm launches with a deploy's new worker beside them (perf.boot `swi`, ui-state/launchSw.ts) or none: the real
    // wait, the mount, and the app's last file begun before the mount (`chunkEnd`). Both a deploy's first launches (the
    // network named a newer build: `shell` new), like with like: the others are mostly a relaunch within FRESH_MS (`skip`,
    // a warm worker and cache), which no deploy's launch is (perf review 11-29: 1.6 / 7.3 s beside vs 1.4 / 5.0 s was the
    // mix; 1.5 / 2.8 s vs 1.9 / 4.7 s like with like)
    ...([true, false] as const).flatMap((w) => {
      const bs = boots.filter((r) => r.d.warm === true && r.d.pre !== undefined && r.d.shell === 'new' && (r.d.swi !== undefined) === w), k = w ? 'a deploy\'s first, new worker beside' : 'a deploy\'s first, no new worker';
      const p = (f: (d: Row['d']) => number) => {
        const v = bs.map((r) => f(r.d)).filter(Number.isFinite);
        return [v.length, ms(pct(v, 0.5)), ms(pct(v, 0.95))];
      };
      return [[`warm, ${k}: real wait (ms)`, ...p((d) => Math.max(0, Number(d.pre)) + Number(d.shown))], [`warm, ${k}: mount (ms)`, ...p((d) => Number(d.mount))], [`warm, ${k}: last app file in (ms)`, ...p((d) => (d.chunkEnd === undefined ? NaN : Number(d.chunkEnd)))]];
    }),
    // a resume: the show to its first frame (`f1`: the main thread held at the show) and to its second (`ms`)
    ...(() => {
      const shows = phone('app.show'), f1 = shows.map((r) => (r.d.f1 === undefined ? NaN : Number(r.d.f1))).filter(Number.isFinite), m = shows.map((r) => (r.d.ms === undefined ? NaN : Number(r.d.ms))).filter(Number.isFinite);
      return [['resume: show to first frame (ms)', f1.length, ms(pct(f1, 0.5)), ms(pct(f1, 0.95))], ['resume: show to second frame (ms)', m.length, ms(pct(m, 0.5)), ms(pct(m, 0.95))]];
    })(),
    // a page loaded out of sight (a deploy taken at a hide: perf.boot's `hid`, left out above), from its front to the
    // island whole (0: whole before; world3d/boot.ts perf.resume)
    ...(() => {
      const v = phone('perf.resume').map((r) => Number(r.d.ms)).filter(Number.isFinite);
      return [['reloaded out of sight: front to island whole (ms)', v.length, ms(pct(v, 0.5)), ms(pct(v, 0.95))]];
    })()
  ].filter((r) => Number(r[1]) > 0));
  // the other perf lines, the app's only (`phone`): a sheet's open (perf.sheet: its chunk, its content, the opening's
  // animation, the longest frame; ms), the island at rest (perf.rest: its fps, wake-ups and what kept it awake), a room's
  // open (perf.room) and the food data's (perf.food), each p50/p95 by its kind
  // (a -1 is the mark's timeout, a room's models or a sheet's animation not in by the cap: never averaged in as -1 ms,
  // counted apart: XT-02)
  const pp = (xs: Row[], f: string) => {
    const all = xs.map((x) => Number(x.d[f])).filter(Number.isFinite), v = all.filter((x) => x >= 0), out = all.length - v.length;
    return [ms(pct(v, 0.5)), ms(pct(v, 0.95))].join(' / ') + (out ? ` (+${out} timed out)` : '');
  };
  table('Sheets opening (perf.sheet; p50 / p95 ms)', ['sheet', 'n', 'chunk', 'content', 'anim', 'long'], countBy(phone('perf.sheet'), (r) => String(r.d.sheet ?? '?')).slice(0, 12).map(([k, xs]) => [k, xs.length, pp(xs, 'chunk'), pp(xs, 'content'), pp(xs, 'anim'), pp(xs, 'long')]));
  const rest = phone('perf.rest');
  if (rest.length) {
    const why = countBy(rest, (r) => String(r.d.why1 ?? '-')).slice(0, 4).map(([k, xs]) => `${k} ${xs.length}`).join(', ');
    console.log(`\nThe island at rest (perf.rest, ${rest.length}; p50 / p95): fps ${pp(rest, 'fps')}, wake-ups ${pp(rest, 'wakes')}, draw calls ${pp(rest, 'calls')}, full-rate share ${pp(rest, 'full')} %; kept awake most by ${why}`);
  }
  table('Rooms opening (perf.room; p50 / p95 ms)', ['room', 'n', 'first', 'models', 'long'], countBy(phone('perf.room'), (r) => String(r.d.room ?? '?')).map(([k, xs]) => [k, xs.length, pp(xs, 'first'), pp(xs, 'models'), pp(xs, 'long')]));
  table('Food data (perf.food; p50 / p95 ms)', ['set', 'n', 'ms'], countBy(phone('perf.food'), (r) => String(r.d.set ?? '?')).map(([k, xs]) => [k, xs.length, pp(xs, 'ms')]));
  // a phone whose deploys don't install (sw.installFail; perf.boot `new` launches: the network names a newer build than
  // its worker's) on one build over more than a day: stuck, the new worker never in (its log's sw.installFail rows)
  const stuck = countBy(bootsAll.filter((r) => r.d.shell === 'new'), (r) => `${r.role ?? '-'} ${r.build ?? '-'}`).filter(([, xs]) => {
    const ts = xs.map((x) => x.ts);
    return xs.length >= 3 && Math.max(...ts) - Math.min(...ts) > 86_400_000;
  });
  // what the worker fetched during launches, by its biggest fetch (perf.boot swBig: 64 KB or more) and the shell
  const bigs = countBy(boots.filter((r) => r.d.swBig !== undefined), (r) => `${r.d.swBig} (${r.d.shell ?? '-'})`);
  if (bigs.length) console.log(`\nThe worker's biggest fetch during a launch: ${bigs.map(([k, xs]) => `${k} ×${xs.length}`).join('; ')}`);
  const fails = phone('sw.installFail');
  if (stuck.length || fails.length) console.log(`\nStuck on an old build? ${stuck.map(([k, xs]) => `${k}: ${xs.length} launches shell=new over ${((Math.max(...xs.map((x) => x.ts)) - Math.min(...xs.map((x) => x.ts))) / 86_400_000).toFixed(1)} days`).join('; ') || 'none'}; sw.installFail ${fails.length}${fails.length ? ` (${countBy(fails, (r) => r.role ?? '-').map(([w, xs]) => `${w} ${xs.length}`).join(', ')})` : ''}`);
  // the launches that drew WebP fallbacks (perf.boot txFail/txWebp/txOff: world3d/ktx2.ts ktx2Stats; a session's later
  // ones: swallow:ktx2.fail and ktx2.off in the counters below)
  const fell = bootsAll.filter((r) => Number(r.d.txFail) > 0 || Number(r.d.txWebp) > 0 || r.d.txOff === true);
  const total = (f: string) => fell.reduce((n, r) => n + (Number(r.d[f]) || 0), 0);
  if (bootsAll.length) console.log(`\nKTX2 fallbacks: ${fell.length} of ${bootsAll.length} launches drew WebPs${fell.length ? ` (${total('txFail')} KTX2s not had, ${total('txWebp')} WebPs drawn, ${fell.filter((r) => r.d.txOff === true).length} gave the transcoder up)` : ''}`);
  // each person's newest storage report (storage.use, once a Tokyo day: sync/persist.ts), the app's only (`phone`)
  const store = phone('storage.use'), latest = new Map<string, Row>();
  for (const r of store) if (!latest.has(r.role ?? '-') || latest.get(r.role ?? '-')!.ts < r.ts) latest.set(r.role ?? '-', r);
  const left = rows.filter((r) => r.ev === 'storage.use').length - store.length;
  table(`Storage (each phone's newest storage.use; MB, entries${left ? `; ${left} from a Mac or a tab left out` : ''})`, ['who', 'when (Tokyo)', 'use', 'kept', 'room', 'roomN', 'art', 'shell', 'ents'], [...latest].sort().map(([w, r]) =>
    [w, tokyo(r.ts), String(r.d.useMb ?? '-'), r.d.persisted === true ? 'yes' : 'no', String(r.d.room ?? '-'), String(r.d.roomN ?? '-'), String(r.d.art ?? '-'), String(r.d.shell ?? '-'), String(r.d.ents ?? '-')]));
  // the newest 10 builds (by their last event), the rest summed
  const builds = countBy(rows.filter((r) => r.src === 'c'), (r) => r.build ?? '-').map(([b, xs]) => ({ b, xs, last: Math.max(...xs.map((x) => x.ts)) })).sort((a, b) => b.last - a.last);
  table(`Builds (the newest 10 of ${builds.length})`, ['build', 'sessions', 'events', 'errors', 'os', 'last (Tokyo)'], builds.slice(0, 10).map(({ b, xs, last }) => [b, new Set(xs.map((x) => x.sid)).size, xs.length, xs.filter((x) => x.lvl === 3).length, [...new Set(xs.map((x) => x.os ?? '-'))].join(' '), tokyo(last)]));
  if (builds.length > 10) console.log(`  … ${builds.length - 10} older: ${builds.slice(10).reduce((n, x) => n + x.xs.length, 0)} events`);
  // each person's newest live socket: the protocol version and build their phone speaks (docs/backend.md: before
  // dropping an old version): the phone's ws.close `v` and the relay's ws.hello (since 2026-11-22: the page's build `b`
  // and protocol revision `pr`; a hello is v3's, the only one the relay speaks)
  const hellos = new Map<string, Row>();
  for (const r of rows) if (((r.ev === 'ws.close' && r.d.v !== undefined) || r.ev === 'ws.hello') && r.role && (!hellos.has(r.role) || hellos.get(r.role)!.id < r.id)) hellos.set(r.role, r);
  table('Live protocol (each person\'s newest socket)', ['who', 'v', 'rev', 'build', 'when (Tokyo)', 'from'], [...hellos].sort().map(([w, r]) => {
    const hello = r.ev === 'ws.hello';
    return [w, hello ? '3' : String(r.d.v), String(r.d.pr ?? '-'), String((hello ? r.d.b : r.build) ?? '-'), tokyo(r.ts), hello ? 'relay' : 'phone'];
  }));
  // the phones' reloads by why (app.reload), and the errors the app caught and let go (`use`'s swallow: counters)
  table('Reloads (app.reload)', ['n', 'why', 'who'], countBy(rows.filter((r) => r.ev === 'app.reload'), (r) => String(r.d.why ?? '-')).map(([w, xs]) => [xs.length, w, countBy(xs, (x) => x.role ?? '-').map(([p, ys]) => `${p} ${ys.length}`).join(', ')]));
  const use = new Map<string, number>(), swallow = new Map<string, number>();
  for (const r of rows) if (r.ev === 'use') for (const [k, v] of Object.entries(r.d)) {
    const m = k.startsWith('swallow:') ? swallow : use;
    m.set(k, (m.get(k) ?? 0) + Number(v));
  }
  table('Swallowed (caught and let go: use swallow:, every one)', ['n', 'what'], [...swallow.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => [n, k.slice(8)]));
  table('Usage (counters)', ['n', 'what'], [...use.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, n]) => [n, k]));
  // the pages that log nothing of their own (bare: no sync/log.ts): /money and the desk by their money reads (req `k`),
  // /gym by gym-bot's day counts on the backup line (gymViews: the app's sheet, gymPageViews: /gym from LINE), the
  // friends' viewer by its counted visits (`share` op read) and its calendars' marks (`share` op mark: each line's `n`)
  const fin = req.filter((r) => r.d.action === 'snapshot' && r.d.k);
  const backups = rows.filter((r) => r.ev === 'cron.backup');
  const tot = (f: string) => backups.reduce((n, r) => n + (Number(r.d[f]) || 0), 0);
  const visits = rows.filter((r) => r.ev === 'share' && r.d.op === 'read');
  const marks = rows.filter((r) => r.ev === 'share' && r.d.op === 'mark').reduce((n, r) => n + (Number(r.d.n) || 0), 0);
  table('Bare pages (no log of their own)', ['page', 'reads', 'sessions', 'who'], [
    ...(['fin', 'bank'] as const).map((k) => {
      const xs = fin.filter((r) => r.d.k === k);
      return [k === 'fin' ? '/money + desk (money reads)' : 'desk (bank lines)', xs.length, new Set(xs.map((r) => r.sid).filter(Boolean)).size, countBy(xs, (r) => r.role ?? '-').map(([w, ys]) => `${w} ${ys.length}`).join(', ')];
    }),
    ['/gym from LINE (config reads, nightly)', tot('gymPageViews'), '-', '-'],
    ['ジム sheet (config reads, nightly)', tot('gymViews'), '-', '-'],
    ['friends\' viewer (counted visits, share read)', visits.length, '-', '-'],
    ['friends\' marks (share mark, n summed)', marks, '-', '-']
  ].filter((r) => Number(r[1]) > 0));
  // (the failed fetches, and the daily health since 2026-11-13: every ok fetch before)
  const cron = rows.filter((r) => r.ev === 'cron.wx'), failed = cron.filter((r) => r.d.ok !== true);
  if (cron.length) console.log(`\nWeather: ${failed.length} failed${failed.length ? ` (${[...new Set(failed.map((r) => r.d.fail).filter(Boolean))].join(', ')})` : ''}; ${cron.length - failed.length} ok rows`);
  // the log's own caps and the phones' drops, one line each per kind (a phone may say ~90 drops a week)
  const caps = rows.filter((r) => r.ev === 'log.cap' || r.ev === 'log.drop');
  if (caps.length) console.log(`\nThe log itself: ${countBy(caps, (r) => `${r.ev} ${fmtD({ why: r.d.why, bucket: r.d.bucket })} ${r.role ?? ''}`).map(([k, xs]) => {
    const n = xs.reduce((s, x) => s + (Number(x.d.n) || 0), 0), ts = xs.map((x) => x.ts);
    return `${k.replace(/ (why|bucket)=undefined/g, '').trim()} ×${xs.length}${n && n !== xs.length ? ` (${n} events)` : ''} ${tokyo(Math.min(...ts))} – ${tokyo(Math.max(...ts))}`;
  }).join('; ')}`);
}

try {
  if (flag('help') || cmd === 'help') {
    // the header comment
    const head = String(readFileSync(fileURLToPath(import.meta.url), 'utf8')).split('\n');
    console.log(head.slice(0, head.findIndex((l: string) => !l.startsWith('//'))).map((l: string) => l.slice(3)).join('\n'));
    process.exit(0);
  }
  if (TEST) console.error('(the test relay)');
  switch (cmd) {
    case 'list': {
      const limit = Math.min(1000, Number(opt('limit') ?? 200));
      const q = query();
      // (a filter reads the window till `limit` match; none, only the newest `limit`)
      if (['lvl', 'ev', 'role', 'sid', 'rid', 'build', 'src'].some((k) => k in q)) await scanCheck(q.since as number, q.until as number);
      const r = (await signed({ op: 'logs', ...q, desc: true, limit })) as { ok: boolean; rows?: Row[]; next?: number | null };
      if (!r.ok) throw new Error(JSON.stringify(r));
      const rows = (r.rows ?? []).reverse().filter(osOk);
      if (flag('json')) console.log(JSON.stringify(rows, null, 1));
      else for (const x of rows) console.log(line(x));
      if (r.next) console.error(`(the newest ${limit}${limit < 1000 ? ': --limit up to 1000, or' : ', the most a list shows:'} narrow --since/--until)`);
      break;
    }
    case 'report': {
      const q = { ...query(), since: timeOf(opt('since'), Date.now() - 86_400_000) };
      await scanCheck(q.since, Number((q as Record<string, unknown>).until));
      const { rows, cut } = await all(q);
      report(rows.filter(osOk), q.since as number, cut);
      break;
    }
    case 'stats':
      console.log(JSON.stringify(await signed({ op: 'logstats' })));
      break;
    case 'purge': {
      if (!opt('before')) throw new Error('purge needs --before <time>');
      console.log(JSON.stringify(await signed({ op: 'logpurge', before: timeOf(opt('before'), Date.now()), ...(opt('person') ? { role: opt('person')!.toUpperCase() } : {}) })));
      break;
    }
    default:
      console.error('commands: [list] | report | stats | purge  (see the top of scripts/logs.ts)');
      process.exit(1);
  }
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
}
