// e2e-report.ts on Playwright JSON reports: a run stopped at its --global-timeout (the flake hunt's 110 min), as
// Playwright 1.66 writes one (the test cut off and the rest "skipped", the run's error "Timed out waiting …"); WebKit
// crashing under a test (scripts/data/e2e-crash/: 1.66's report of macOS WebKit runs made to fail each way, and the
// crash reports macOS wrote, as e2e-verdict.test.ts reads them).
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, 'e2e-report.ts');
let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});
const result = (status: string, message?: string) => ({ status, ...(message ? { error: { message } } : {}) });
const spec = (title: string, line: number, results: object[], annotations: object[] = []) => ({ title, file: 'a.spec.ts', line, tests: [{ results, annotations }] });
/** a test skipped by its own condition (test.skip(…) at run time, or test.skip(…) static), as 1.66 writes it */
const SKIP = [{ type: 'skip', description: 'not on this engine' }];
/** a report of a.spec.ts's tests, the run's own errors */
function report(specs: object[], errors: string[] = []) {
  const d = mkdtempSync(join(tmpdir(), 'e2e-report-'));
  dirs.push(d);
  const f = join(d, 'r.json');
  writeFileSync(f, JSON.stringify({ suites: [{ title: 'a.spec.ts', file: 'a.spec.ts', specs }], errors: errors.map((message) => ({ message })) }));
  return f;
}
const run = (f: string, env: Record<string, string> = {}) => {
  const r = spawnSync('node', [SCRIPT, f, 'Flaky in shard 1 (×2)'], { encoding: 'utf8', env: { ...process.env, ...env } });
  return { code: r.status, out: r.stdout.trim() };
};
const STOP = ['\u001b[31mTimed out waiting 6600s for the test suite to run\u001b[39m', '\u001b[31mTimed out waiting 6600s for the teardown for test suite to run\u001b[39m'];

describe('e2e-report: a run stopped at its time limit', () => {
  it('stopped, nothing failed: said with the tests not run (never started, cut off, named; not a self-skipped one), VERDICT 0, STOPPED the count', () => {
    const f = report([spec('quick', 2, [result('passed')]), spec('cut off', 3, [result('skipped')]), spec('never', 4, []), spec('webkit only', 5, [{ status: 'skipped', annotations: SKIP }], SKIP), spec('skipped at load', 6, [], SKIP)], STOP);
    const out = run(f).out;
    expect(out).toContain("**Stopped at the run's time limit (--global-timeout): 2 tests not run** (1 never started, 1 cut off).");
    expect(out).toContain('- cut off at the stop: `e2e/a.spec.ts:3` cut off');
    // (neither self-skipped one counts: at run time, nor at load with no result, the stop never reaching it: I7-01)
    expect(out).not.toContain('webkit only');
    expect(out).not.toContain('skipped at load');
    expect(run(f, { VERDICT: '1' }).code).toBe(0);
    expect(run(f, { STOPPED: '1' })).toEqual({ code: 0, out: '2' });
  });

  it("no report (the shard's setup broke): STOPPED prints nothing, exit 0; the summary still says so", () => {
    const f = join(mkdtempSync(join(tmpdir(), 'e2e-report-')), 'none.json');
    dirs.push(join(f, '..'));
    expect(run(f, { STOPPED: '1' })).toEqual({ code: 0, out: '' });
    expect(run(f).out).toContain('No report');
    expect(run(f, { VERDICT: '1' }).code).toBe(1);
  });

  it('stopped with a test failed: VERDICT 1 (red), the failure listed', () => {
    const f = report([spec('flaky', 2, [result('passed'), result('failed', 'Error: boom')]), spec('never', 4, [])], STOP);
    expect(run(f, { VERDICT: '1' }).code).toBe(1);
    expect(run(f).out).toContain('`e2e/a.spec.ts:2` flaky: failed 1 of 2. Error: boom');
  });

  it('not stopped: STOPPED says nothing, and a failed run with no failed test is red as before', () => {
    const f = report([spec('quick', 2, [result('passed')])], ['Error: the web server exited early']);
    expect(run(f, { STOPPED: '1' })).toEqual({ code: 0, out: '' });
    expect(run(f, { VERDICT: '1' }).code).toBe(1);
    expect(run(f).out).not.toContain('Stopped');
  });
});

describe('e2e-report: WebKit crashing under a test (CRASH_REPORTS)', () => {
  const DATA = join(import.meta.dirname, 'data/e2e-crash');
  const lab = JSON.parse(readFileSync(join(DATA, 'lab.json'), 'utf8')) as { suites: { specs: { title: string; tests: { results: { annotations?: object[] }[] }[] }[] }[] };
  const labSpecs = (...titles: string[]) => lab.suites[0].specs.filter((s) => titles.includes(s.title));
  /** a crash dir holding those reports */
  const reports = (...files: string[]) => {
    const d = mkdtempSync(join(tmpdir(), 'e2e-crash-'));
    dirs.push(d);
    mkdirSync(join(d, 'crash'));
    for (const f of files) copyFileSync(join(DATA, f), join(d, 'crash', f));
    return join(d, 'crash');
  };
  const LAB = ['lab-webcontent-wait.ips', 'lab-webcontent-phone.ips', 'lab-playwright-kill.ips'];
  const CRASHED = 'content-process crash under a pending waitForFunction';

  it('each crash named apart and counted; the timeouts, the self-closed page and the assertion the tests’: red', () => {
    const f = report(lab.suites[0].specs);
    const out = run(f, { CRASH_REPORTS: reports(...LAB) }).out;
    expect(out).toContain(`\`e2e/lab.spec.ts:20\` ${CRASHED}: failed 1 of 1 (the page's web process crashed: environment, not the test).`);
    expect(out).toContain('the browser process killed: failed 1 of 1 (the browser crashed: environment, not the test).');
    expect(out).toContain("one phone crashes, the other waits till the timeout: failed 1 of 1 (the page's web process crashed: environment, not the test).");
    for (const t of ['a pending click at the timeout', 'timeout: a second phone (browser.newContext) waits', 'the test closes its own page under a wait', 'a plain assertion'])
      expect(out).toMatch(new RegExp(`${t.replace(/[()]/g, '\\$&')}: failed 1 of 1\\. `));
    expect(out).toContain(
      "**WebKit crashes: 3** (web content ×2: EXC_BREAKPOINT SIGKILL in non-virtual thunk to WebCore::InspectorPageAgent::crash; browser ×1: EXC_CRASH SIGSEGV), their reports in the artifact's crash/."
    );
    expect(run(f, { VERDICT: '1', CRASH_REPORTS: reports(...LAB) }).code).toBe(1);
  });

  it("only crashed runs: VERDICT 0; the report alone proves it (the fixture's note gone), the words alone never", () => {
    const [spec] = labSpecs(CRASHED);
    const f = report([spec]);
    expect(run(f, { VERDICT: '1' }).code).toBe(0);
    const unnoted = structuredClone(spec);
    unnoted.tests[0].results[0].annotations = [];
    const g = report([unnoted]);
    expect(run(g, { VERDICT: '1', CRASH_REPORTS: reports('lab-webcontent-wait.ips') }).code).toBe(0);
    expect(run(g, { VERDICT: '1', CRASH_REPORTS: reports('hunt-1231-webcontent.ips') }).code).toBe(1);
    expect(run(g, { VERDICT: '1' }).code).toBe(1);
  });

  it("a crash in each of a test's runs: red, said", () => {
    const [spec] = labSpecs(CRASHED);
    const twice = { ...spec, tests: [{ ...spec.tests[0], results: [spec.tests[0].results[0], spec.tests[0].results[0]] }] };
    const f = report([twice]);
    expect(run(f).out).toContain(`${CRASHED}: failed 2 of 2 (the engine crashed under each of its 2 failed runs: maybe the test's doing).`);
    expect(run(f, { VERDICT: '1' }).code).toBe(1);
  });

  it('every error of a run is read, not only its first: a close, then an assertion, is the test’s', () => {
    const [spec] = labSpecs(CRASHED);
    const both = structuredClone(spec) as unknown as { tests: { results: { errors: { message: string }[] }[] }[] };
    both.tests[0].results[0].errors.push({ message: 'Error: expect(locator).toHaveText(expected) failed' });
    expect(run(report([both]), { VERDICT: '1' }).code).toBe(1);
    expect(run(report([spec]), { VERDICT: '1' }).code).toBe(0);
  });

  it("two workers (the tier): a report is no run's evidence, it may be the other's; a page's note still is", () => {
    const [killed, passes, crashed] = ['the browser process killed', 'passes', CRASHED].map((t) => structuredClone(labSpecs(t)[0]) as unknown as { tests: { results: { parallelIndex: number }[] }[] });
    const crash = reports('lab-playwright-kill.ips');
    expect(run(report([killed, passes]), { VERDICT: '1', CRASH_REPORTS: crash }).code).toBe(0);
    passes.tests[0].results[0].parallelIndex = 1;
    expect(run(report([killed, passes]), { VERDICT: '1', CRASH_REPORTS: crash }).code).toBe(1);
    expect(run(report([crashed, passes]), { VERDICT: '1', CRASH_REPORTS: crash }).code).toBe(0);
    // (nor does it wait for one: a failure 11 s ago that would wait on one worker doesn't on two)
    const closed = 'Error: locator.click: Target page, context or browser has been closed';
    const at = (parallelIndex: number, status: string, ago: number) => ({ status, parallelIndex, startTime: new Date(Date.now() - ago).toISOString(), duration: 1_000, ...(status === 'failed' ? { errors: [{ message: closed }], error: { message: closed } } : {}) });
    const recent = (other: number) => [spec('recent', 7, [at(0, 'failed', 11_000)]), spec('beside', 8, [at(other, 'passed', 12_000)])];
    expect(Number(run(report(recent(0)), { PENDING: '1' }).out)).toBeGreaterThan(70);
    expect(run(report(recent(1)), { PENDING: '1' }).out).toBe('');
  });

  it('one count: the reports and the crashes only a page noted (CRASHES), as the summary says; a jetsam has no frame to name', () => {
    const f = report(lab.suites[0].specs);
    // (both lab page crashes have their report, 3 ms apart: counted once)
    expect(run(f, { CRASHES: '1', CRASH_REPORTS: reports(...LAB) }).out).toBe('3');
    expect(run(f, { CRASHES: '1' }).out).toBe('2');
    expect(run(f).out).toContain("**WebKit crashes: 2** (web content ×2: 2 told by its page's note alone).");
    const jetsam = reports();
    writeFileSync(join(jetsam, 'JetsamEvent-2027-01-01-113900.ips'), '{"bug_type":"298","timestamp":"2027-01-01 11:39:00.00 +0900","name":"JetsamEvent"}\n{}\n');
    expect(run(report([labSpecs('passes')[0]]), { CRASH_REPORTS: jetsam }).out).toContain("**WebKit crashes: 1** (jetsam ×1), their reports in the artifact's crash/.");
    expect(run(join(f, '..', 'none.json'), { CRASHES: '1', CRASH_REPORTS: jetsam }).out).toBe('1');
  });

  it('PENDING: the seconds a report may still take for a recent failure that reads like a crash, nothing otherwise', () => {
    const recent = (message: string, ago: number) => spec('recent', 7, [{ status: 'failed', parallelIndex: 0, startTime: new Date(Date.now() - ago).toISOString(), duration: 1_000, errors: [{ message }], error: { message } }]);
    const closed = 'Error: locator.click: Target page, context or browser has been closed';
    expect(Number(run(report([recent(closed, 11_000)]), { PENDING: '1' }).out)).toBeGreaterThan(70);
    expect(run(report([recent(closed, 100_000)]), { PENDING: '1' }).out).toBe('');
    expect(run(report([recent('Error: expect(locator).toHaveText(expected) failed', 11_000)]), { PENDING: '1' }).out).toBe('');
    expect(run(report(lab.suites[0].specs), { PENDING: '1' }).out).toBe('');
  });

  it("the file jobs read the summaries: the hunt's places of the red tests, the tier's of those failing every run", () => {
    const [spec] = labSpecs(CRASHED);
    const twice = { ...spec, title: 'crashed twice', line: 99, tests: [{ ...spec.tests[0], results: [spec.tests[0].results[0], spec.tests[0].results[0]] }] };
    const f = report([...labSpecs(CRASHED, 'the browser process killed', 'a plain assertion', 'passes'), twice]);
    const d = mkdtempSync(join(tmpdir(), 'e2e-file-'));
    dirs.push(d);
    const summary = run(f, { CRASH_REPORTS: reports(...LAB) }).out;
    for (const sub of ['flake/flake-1', 'wk/wk-1']) {
      mkdirSync(join(d, sub), { recursive: true });
      writeFileSync(join(d, sub, 'summary.md'), summary);
    }
    const where = (wf: string, dirName: string) => {
      const yml = readFileSync(join(import.meta.dirname, `../../.github/workflows/${wf}`), 'utf8');
      const line = yml.split('\n').find((l) => l.trim().startsWith(`where=$(cat ${dirName}/`))!.trim();
      return spawnSync('bash', ['-c', `${line}\nprintf '%s' "$where"`], { cwd: d, encoding: 'utf8' }).stdout.split('\n');
    };
    expect(where('e2e-flake-hunt.yml', 'flake')).toEqual(['e2e/lab.spec.ts:99', 'e2e/lab.spec.ts:52']);
    expect(where('e2e-webkit.yml', 'wk')).toEqual(['e2e/lab.spec.ts:99', 'e2e/lab.spec.ts:52']);
  });

  it("the hunt's 12-31 english-lesson, rebuilt from its trace: the page's, its report counted", () => {
    const f = report([
      spec('english-lesson 408', 408, [
        { status: 'failed', startTime: '2026-12-31T19:40:29.867Z', duration: 1743, errors: [{ message: 'Error: locator.click: Target page, context or browser has been closed' }], error: { message: 'Error: locator.click: Target page, context or browser has been closed' } },
        { status: 'passed', startTime: '2026-12-31T19:41:02.000Z', duration: 5200 }
      ])
    ]);
    const crash = reports('hunt-1231-webcontent.ips');
    expect(run(f, { CRASH_REPORTS: crash }).out).toContain("english-lesson 408: failed 1 of 2 (the page's web process crashed: environment, not the test).");
    expect(run(f, { CRASH_REPORTS: crash }).out).toContain('**WebKit crashes: 1** (web content ×1: EXC_BREAKPOINT SIGKILL in JSC::crashDueToGarbageCollectorClientDanglingReference_CheckRootsAndBarriers)');
    expect(run(f, { VERDICT: '1', CRASH_REPORTS: crash }).code).toBe(0);
    expect(run(f, { VERDICT: '1' }).code).toBe(1);
  });
});
