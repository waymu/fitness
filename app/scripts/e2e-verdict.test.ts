// scripts/e2e-verdict.ts: which failed e2e runs the flake hunt's and the WebKit tier's verdicts count as the engine's.
// Fixtures (scripts/data/e2e-crash/, trimmed of paths and machine ids): lab.json, Playwright 1.66.1's JSON report of
// macOS WebKit runs made to fail each way (a web content process crashed by WebKit's own Page.crash, a test timing
// out, a test closing its own page, the browser process killed, an assertion); the crash reports macOS wrote for them
// (lab-*.ips) and for the hunt's (hunt-*.ips: 12-29 shared-world, 12-30 food-recipe, 12-31 english-lesson), whose runs
// are rebuilt from their traces' times and errors (the artifact keeps no JSON report). (The lab: a scratch spec on
// e2e/fixtures.ts, the page crashed by `toImpl(page).delegate._session.send('Page.crash')`, the browser by a kill -SEGV
// of its process group, timeouts of 3-4 s.)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { awaitsReport, engineFailure, engineTest, parseCrashReport, type Crash, type Run } from './e2e-verdict.ts';
import { eachTest, type PwReport } from './pwReport.ts';

const DATA = join(import.meta.dirname, 'data/e2e-crash');
const ips = (f: string) => parseCrashReport(readFileSync(join(DATA, f), 'utf8'))!;
const clean = (m: string) => m.replace(/\u001b\[[0-9;]*m/g, '');
const lab = eachTest(JSON.parse(readFileSync(join(DATA, 'lab.json'), 'utf8')) as PwReport);
/** the lab run titled so, as e2e-report.ts reads it */
const labRun = (title: string): Run => {
  const r = lab.find((t) => t.titles.at(-1) === title)!.results[0];
  return { ...r, errors: (r.errors ?? []).map((e) => clean(e.message ?? '')) };
};
const LAB: Crash[] = ['lab-webcontent-wait.ips', 'lab-webcontent-phone.ips', 'lab-playwright-kill.ips'].map(ips);

describe('parseCrashReport', () => {
  it('the capture time, not the name or header (written 17-74 s later), the kind and the top WebKit frame', () => {
    expect(ips('hunt-1231-webcontent.ips')).toEqual({
      at: Date.parse('2026-12-31T19:40:31.477Z'),
      kind: 'page',
      what: 'EXC_BREAKPOINT SIGKILL in JSC::crashDueToGarbageCollectorClientDanglingReference_CheckRootsAndBarriers'
    });
    expect(ips('hunt-1229-webcontent.ips')).toMatchObject({ at: Date.parse('2026-12-29T20:28:39.532Z'), kind: 'page', what: expect.stringMatching(/^EXC_BAD_INSTRUCTION SIGILL in jsc_llint_/) });
    expect(ips('hunt-1230-playwright.ips')).toEqual({ at: Date.parse('2026-12-30T20:31:18.529Z'), kind: 'browser', what: 'EXC_CRASH SIGABRT in -[WKScreenTimeConfigurationObserver stopObserving]' });
    // (this Mac's, +0900)
    expect(ips('lab-webcontent-wait.ips')).toMatchObject({ at: Date.parse('2027-01-01T02:40:41.939Z'), kind: 'page', what: 'EXC_BREAKPOINT SIGKILL in non-virtual thunk to WebCore::InspectorPageAgent::crash' });
  });
  it('a jetsam event is memory; not a report: none', () => {
    const jetsam = '{"bug_type":"298","timestamp":"2026-12-30 20:31:18.00 +0000","name":"JetsamEvent"}\n{"crashReporterKey":"x"}';
    expect(parseCrashReport(jetsam)).toMatchObject({ kind: 'memory', at: Date.parse('2026-12-30T20:31:18Z') });
    expect(parseCrashReport('not a report')).toBeUndefined();
    // (another report with no capture time has none: its header's is the write time)
    const noCapture = readFileSync(join(DATA, 'hunt-1231-webcontent.ips'), 'utf8').replace(/"captureTime": "[^"]*",/, '');
    expect(parseCrashReport(noCapture)).toBeUndefined();
  });
});

describe('engineFailure: a run failed for the engine, or for the test', () => {
  it("a web content process crashed under a pending call (the hunt's words): the page's, by the fixture's note or the report alone", () => {
    const run = labRun('content-process crash under a pending waitForFunction');
    expect(run.status).toBe('failed');
    expect(run.errors[0]).toMatch(/^Error: page\.waitForFunction: Target page, context or browser has been closed/);
    expect(engineFailure(run, [])).toBe('page'); // (e2e/fixtures.ts's page-crash note)
    expect(engineFailure({ ...run, annotations: [] }, LAB)).toBe('page'); // (its crash report, 3 ms apart)
    expect(engineFailure({ ...run, annotations: [] }, [])).toBeUndefined();
  });

  it("the hunt's, from their traces: english-lesson 12-31 and shared-world 12-29 the page's, food-recipe 12-30 the browser's", () => {
    const closed = (call: string) => `Error: ${call}: Target page, context or browser has been closed`;
    // (the click 1.6 s into the test, the report captured 10 ms after its error; the wait 6.9 s in, 0.2 s after)
    const lesson: Run = { status: 'failed', startTime: '2026-12-31T19:40:29.867Z', duration: 1743, errors: [closed('locator.click')] };
    const world: Run = { status: 'failed', startTime: '2026-12-29T20:28:32.693Z', duration: 8336, errors: [closed('page.waitForFunction')] };
    const hunt = ['hunt-1231-webcontent.ips', 'hunt-1229-webcontent.ips', 'hunt-1230-playwright.ips'].map(ips);
    expect(engineFailure(lesson, hunt)).toBe('page');
    expect(engineFailure(world, hunt)).toBe('page');
    // (the browser aborting in a web view's dealloc 1.0 s in, as the context was set up: its words, any status)
    const recipe = ['Error: Cannot find parent object browser@cc5ccd6bde47e35ef0f8abed1cc2d0a7 to create debugger@d2678728dc3badc782e72224e262c434', 'Test timeout of 60000ms exceeded while setting up "context".'];
    for (const status of ['failed', 'timedOut']) expect(engineFailure({ status, startTime: '2026-12-30T20:31:17.503Z', duration: 1086, errors: recipe }, [])).toBe('browser');
    // (a report from another test's time proves nothing)
    expect(engineFailure(lesson, [ips('hunt-1229-webcontent.ips')])).toBeUndefined();
  });

  it("the browser process killed reads only the close words: the browser's by its report in the run", () => {
    const run = labRun('the browser process killed');
    expect(run.errors).toEqual(['Error: locator.click: Target page, context or browser has been closed']);
    expect(engineFailure(run, LAB)).toBe('browser');
    expect(engineFailure(run, [])).toBeUndefined();
  });

  it('a test closing its own page reads as a crash does: with no crash in it, the test’s', () => {
    const run = labRun('the test closes its own page under a wait');
    expect(run.errors[0]).toMatch(/^Error: page\.waitForFunction: Target page, context or browser has been closed/);
    expect(engineFailure(run, LAB)).toBeUndefined();
  });

  it('a timeout is the test’s, whatever its pending call says, unless a crash came before the timeout fired', () => {
    const click = labRun('a pending click at the timeout');
    expect(click.status).toBe('timedOut');
    expect(click.errors).toEqual(['Test timeout of 3000ms exceeded.', 'Error: locator.click: Test timeout of 3000ms exceeded.']);
    expect(engineFailure(click, LAB)).toBeUndefined();
    expect(engineFailure(labRun('timeout: a second phone (browser.newContext) waits'), LAB)).toBeUndefined(); // (…: Test ended.)
    // (the close words a timeout's pending call left before 1.66; a page process crashing in the teardown after it)
    const closed = { ...click, errors: [click.errors[0], 'Error: locator.click: Target page, context or browser has been closed'] };
    const start = Date.parse(click.startTime!);
    expect(engineFailure(closed, [])).toBeUndefined();
    expect(engineFailure(closed, [{ at: start + 3_200, kind: 'page', what: '' }])).toBeUndefined();
    expect(engineFailure(closed, [{ at: start + 2_000, kind: 'page', what: '' }])).toBe('page');
    // (one phone's page crashed 0.4 s in, the other waited out the 4 s: the crash's)
    expect(engineFailure(labRun('one phone crashes, the other waits till the timeout'), [])).toBe('page');
  });

  it('a timeout with no close among its errors: only its own page’s note excuses it, never a report of the time', () => {
    // (its own page crashing would have failed its pending click at once: a report in its 60 s is another page's)
    const plain: Run = { status: 'timedOut', startTime: '2026-12-31T19:40:00.000Z', duration: 60_050, errors: ['Test timeout of 60000ms exceeded.', 'Error: locator.click: Test timeout of 60000ms exceeded.'] };
    expect(engineFailure(plain, [ips('hunt-1231-webcontent.ips')])).toBeUndefined();
    expect(engineFailure({ ...plain, annotations: [{ type: 'page-crash', description: '2026-12-31T19:40:31.477Z' }] }, [])).toBe('page');
    expect(engineFailure({ ...plain, annotations: [{ type: 'page-crash', description: '2026-12-31T19:41:00.500Z' }] }, [])).toBeUndefined();
  });

  it('a report counts within the run and a second after its end, not later', () => {
    const run = labRun('the test closes its own page under a wait');
    const end = Date.parse(run.startTime!) + run.duration!;
    expect(engineFailure(run, [{ at: end + 500, kind: 'page', what: '' }])).toBe('page');
    expect(engineFailure(run, [{ at: end + 2_000, kind: 'page', what: '' }])).toBeUndefined();
    expect(engineFailure(run, [{ at: Date.parse(run.startTime!) - 500, kind: 'page', what: '' }])).toBeUndefined();
  });

  it('an assertion among its errors: the test’s, a crash in its time or not', () => {
    const run = labRun('a plain assertion');
    const inIt = [{ at: Date.parse(run.startTime!) + 500, kind: 'page' as const, what: '' }];
    expect(engineFailure(run, inIt)).toBeUndefined();
    const crashed = labRun('content-process crash under a pending waitForFunction');
    expect(engineFailure({ ...crashed, errors: [...crashed.errors, run.errors[0]] }, [])).toBeUndefined();
    // (a jetsam report is memory: counted, never a run's evidence)
    expect(engineFailure({ ...crashed, annotations: [] }, [{ ...LAB[0], kind: 'memory' }])).toBeUndefined();
  });
});

describe('awaitsReport: how long a report may still come that would excuse a run (mac-runner.sh waits)', () => {
  const killed = labRun('the browser process killed');
  const end = Date.parse(killed.startTime!) + killed.duration!;
  it('a failure reading like a crash with no evidence: up to 90 s after it ended; none with its report, for the rest, or later', () => {
    expect(awaitsReport(killed, [], end + 10_000)).toBe(80_000);
    expect(awaitsReport(killed, LAB, end + 10_000)).toBe(0);
    expect(awaitsReport(killed, [], end + 95_000)).toBe(0);
    for (const t of ['a plain assertion', 'a pending click at the timeout', 'content-process crash under a pending waitForFunction'])
      expect(awaitsReport(labRun(t), [], Date.parse(labRun(t).startTime!) + 5_000)).toBe(0);
  });
});

describe('engineTest: a failed test, from its failed runs', () => {
  const crashed = labRun('content-process crash under a pending waitForFunction');
  it("one run crashed: the engine's; a crash in each of two: maybe the test's doing; one real failure: the test's", () => {
    expect(engineTest([crashed], [])).toBe('page');
    expect(engineTest([crashed, crashed], [])).toBe('again');
    expect(engineTest([crashed, labRun('a plain assertion')], [])).toBeUndefined();
    expect(engineTest([], [])).toBeUndefined();
  });
});
