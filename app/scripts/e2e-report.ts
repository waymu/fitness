// The e2e run's failures from Playwright's JSON report (playwright-results.json), for CI's job summary and annotations
// (docs/ops/testing.md): each failed test once, with how many of its runs failed (a --repeat-each hunt runs it N
// times). `node scripts/e2e-report.ts [report.json] [heading]`: Markdown on stdout (for $GITHUB_STEP_SUMMARY); with
// ANNOTATE=1, instead one ::warning per test at its file and line (it shows on the spec). Exit 0 whatever it finds: the
// caller decides what a failure means. CRASH_REPORTS=<dir>: the macOS runner's WebKit crash reports
// (.github/scripts/mac-runner.sh copies them, before this runs), counted in the summary with the crashes only a page's
// note tells of; CRASHES=1: only that count (the `file` job's sum); PENDING=1: the seconds a report may still take that
// would excuse a failure, nothing when none (mac-runner.sh waits). VERDICT=1 (for a run that failed): exit 0 only when
// every failed test failed once, for the engine crashing under it (e2e-verdict.ts: its page's web process or the
// browser, by the page's 'crash' or a crash report in the run's time, or the browser's own "Cannot find parent object
// browser@…"), which the summary names apart; else (or no report, or no failed test in it) 1. A run Playwright stopped
// at its --global-timeout (the flake hunt's 110 min) says so and how many tests it never ran; stopped with no failed
// test, VERDICT is 0 (what ran is clean; the caller reads the stop itself). STOPPED=1: only that count on stdout,
// nothing when the run wasn't stopped (nor when there is no report: a shard whose setup broke). Not run: never started,
// or cut off at the stop (a result left `skipped` with no skip/fixme annotation, a test the stop caught mid-run or
// tearing down after its failure: named, its trace in the artifact); a test skipped by its own condition is neither.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { awaitsReport, engineTest, parseCrashReport, type Crash, type Run } from './e2e-verdict.ts';
import { eachTest, type PwReport } from './pwReport.ts';

const [file = 'playwright-results.json', heading = 'Failed e2e tests'] = process.argv.slice(2);
/** the macOS runner's crash reports of this shard (WebKit's processes, jetsam) */
const dir = process.env.CRASH_REPORTS;
const crashes: Crash[] = dir && existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.ips')).flatMap((f) => parseCrashReport(readFileSync(join(dir, f), 'utf8')) ?? []) : [];
if (!existsSync(file)) {
  if (process.env.CRASHES) console.log(crashes.length);
  if (process.env.STOPPED || process.env.CRASHES || process.env.PENDING) process.exit(0);
  if (!process.env.ANNOTATE) console.log(`### ${heading}\n\nNo report (${file}): the run broke before its tests did (the build? the server?).`);
  process.exit(process.env.VERDICT ? 1 : 0);
}
const report = JSON.parse(readFileSync(file, 'utf8')) as PwReport;
const clean = (m: string) => m.replace(/\u001b\[[0-9;]*m/g, '');
const rows: { where: string; title: string; failed: number; runs: number; error: string; bad: Run[] }[] = [];
const all = eachTest(report);
for (const t of all) {
  const ran = t.results.filter((r) => r.status !== 'skipped'), bad = ran.filter((r) => r.status !== 'passed');
  if (!ran.length) continue;
  const error = clean(bad[0]?.error?.message ?? bad[0]?.status ?? '').split('\n')[0].slice(0, 160);
  const runsOf = bad.map((r) => ({ ...r, errors: r.errors?.length ? r.errors.map((e) => clean(e.message ?? '')) : [clean(r.error?.message ?? r.status)] }));
  rows.push({ where: `e2e/${t.file}:${t.line}`, title: t.titles.join(' › '), failed: bad.length, runs: ran.length, error, bad: runsOf });
}

// a test repeated N times shows once, its failures summed
const merged = new Map<string, (typeof rows)[number]>();
for (const r of rows) {
  const k = `${r.where} ${r.title}`, m = merged.get(k);
  if (m) (m.failed += r.failed), (m.runs += r.runs), m.bad.push(...r.bad);
  else merged.set(k, { ...r, bad: [...r.bad] });
  if (m && !m.error) m.error = r.error;
}
const list = [...merged.values()].filter((r) => r.failed).sort((a, b) => b.failed - a.failed);
/** a report in a run's time is evidence only where one worker ran (the hunt): with two (the tier) it may be the other's */
const oneWorker = new Set(all.flatMap((t) => t.results.map((r) => r.parallelIndex ?? 0))).size <= 1;
const evidence = oneWorker ? crashes : [];
/** the page crashes only their notes tell of (no report yet, or none: Linux), counted with the reports */
const notes = all.flatMap((t) => t.results.flatMap((r) => (r.annotations ?? []).filter((a) => a.type === 'page-crash').map((a) => Date.parse(a.description ?? ''))));
const unreported = notes.filter((at) => !crashes.some((c) => c.kind === 'page' && Math.abs(c.at - at) <= 2_000)).length;
if (process.env.CRASHES) {
  console.log(crashes.length + unreported);
  process.exit(0);
}
if (process.env.PENDING) {
  const wait = oneWorker ? Math.max(0, ...list.flatMap((r) => r.bad).map((r) => awaitsReport(r, evidence, Date.now()))) : 0;
  if (wait) console.log(Math.ceil(wait / 1000));
  process.exit(0);
}
/** stopped at the run's time limit (Playwright's "Timed out waiting Ns for the test suite to run"); the tests it didn't
 *  run: never started (no result), or cut off (a result left skipped with no skip/fixme annotation). A test skipped by
 *  its own condition is neither: at run time it has a skipped result with the annotation, and one skipped at load
 *  (test.skip(…) static, a describe's condition) carries it on the test even with no result, the stop never reaching it */
const stopped = (report.errors ?? []).some((e) => /Timed out waiting \S+ for the test suite to run/.test(clean(e.message ?? '')));
const selfSkipped = (t: (typeof all)[number]) => [...t.annotations, ...t.results.flatMap((r) => r.annotations ?? [])].some((a) => a.type === 'skip' || a.type === 'fixme');
const never = stopped ? all.filter((t) => !t.results.length && !selfSkipped(t)) : [];
const cutOff = stopped ? all.filter((t) => t.results.length && t.results.every((r) => r.status === 'skipped') && !selfSkipped(t)) : [];
const unrun = never.length + cutOff.length;
if (process.env.STOPPED) {
  if (stopped) console.log(unrun);
  process.exit(0);
}
const verdicts = new Map(list.map((r) => [r, engineTest(r.bad, evidence)]));
const env = list.filter((r) => ['page', 'browser'].includes(verdicts.get(r) ?? ''));
const LABEL = { page: " (the page's web process crashed: environment, not the test)", browser: ' (the browser crashed: environment, not the test)' };
const label = (r: (typeof list)[number]) => {
  const v = verdicts.get(r);
  return v === 'again' ? ` (the engine crashed under each of its ${r.failed} failed runs: maybe the test's doing)` : v ? LABEL[v] : '';
};
if (process.env.ANNOTATE) {
  for (const r of list) {
    const [f, line] = r.where.split(':');
    console.log(`::warning file=app/${f},line=${line},title=${heading}::${r.title} (failed ${r.failed} of ${r.runs})`);
  }
} else {
  console.log(`### ${heading}\n`);
  if (stopped) {
    console.log(`**Stopped at the run's time limit (--global-timeout): ${unrun} tests not run** (${never.length} never started, ${cutOff.length} cut off).\n`);
    for (const t of cutOff) console.log(`- cut off at the stop: \`e2e/${t.file}:${t.line}\` ${t.titles.join(' › ')} (mid-run, or tearing down after a failure: its trace, if any, is in the artifact)`);
    if (cutOff.length) console.log('');
  }
  if (!list.length) console.log('None.');
  for (const r of list) console.log(`- \`${r.where}\` ${r.title}: failed ${r.failed} of ${r.runs}${label(r)}. ${r.error.replace(/`/g, "'")}`);
  // (counted whether or not a test failed under them: climbing, they are memory or an engine regression)
  if (crashes.length + unreported) {
    const KIND = { page: 'web content', browser: 'browser', memory: 'jetsam' };
    const kinds = (['page', 'browser', 'memory'] as const).flatMap((k) => {
      const of = crashes.filter((c) => c.kind === k), alone = k === 'page' ? unreported : 0;
      const said = [...new Set(of.map((c) => c.what).filter(Boolean))].slice(0, 2);
      if (alone) said.push(`${alone} told by its page's note alone`);
      return of.length + alone ? [`${KIND[k]} ×${of.length + alone}${said.length ? `: ${said.join(', ')}` : ''}`] : [];
    });
    console.log(`\n**WebKit crashes: ${crashes.length + unreported}** (${kinds.join('; ')})${crashes.length ? ", their reports in the artifact's crash/" : ''}.`);
  }
}
// (a run that failed with no failed test in its report broke some other way: red; unless stopped at its time limit)
if (process.env.VERDICT && ((!list.length && !stopped) || list.length > env.length)) process.exit(1);
