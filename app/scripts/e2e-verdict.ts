// Which failed e2e runs failed for the engine, not the test (scripts/e2e-report.ts's VERDICT and summary; docs/ops/
// testing.md "Flakes"). Pure, for scripts/e2e-verdict.test.ts.
// WebKit's words can't tell its crash from a close: its content process crashing fails the test's pending call "Target
// page, context or browser has been closed" (Playwright 1.66's wkPage disposes the page's session before it marks it
// crashed; "Page crashed" if no call was in flight), and the browser process crashing reads the same (the
// "Cannot find parent object browser@…" of a crash under a new page aside), as does a test closing its own page. A
// timeout's pending call reads "Test timeout of N ms exceeded." or "Test ended." (e2e/fixtures.ts closing a phone's
// context). So a failed run is the engine's on evidence of a crash inside it, and only when every error it has is such
// a close (an assertion among them: the test's): the page's 'crash' event, which e2e/fixtures.ts notes on the run
// (`page-crash`, its time); or a crash report the macOS runner wrote for a WebKit process within the run
// (.github/scripts/mac-runner.sh copies them), by its captureTime: its name and header say when it was written, 17-74 s
// later in the hunt's; a report only where one worker ran (e2e-report.ts: with two, it may be the other's). A timed-out
// run, only for a crash before its timeout fired, and with no close among its errors (a crash of its own page fails
// its pending call at once) only for its own page's note. A test whose runs crashed twice or more is not waved off: it
// may be what crashes WebKit, the phones' engine.

/** The browser, or Playwright's link to it, failing in words of its own (the flake hunt's macOS WebKit). */
const CRASH = /Cannot find parent object browser@|Browser closed|browser has disconnected/;
/** A pending call ending with its page, context or browser gone: a crash, or a close (the words alone prove neither). */
const CLOSED = /Target page, context or browser has been closed|Target closed|Target crashed|Page crashed|page closed|context closed|Test ended\./i;
const TIMEOUT = /Test timeout of (\d+)ms exceeded/;
/** (a report is captured ~0.1 s after the crash; the test's call may fail and the test end before it) */
const SLACK_MS = 1000;
/** How long after a crash macOS may still be writing its report (17-74 s in the hunt's). */
const REPORT_LAG_MS = 90_000;

/** A crash report's process: a WebKit content (page) process, the browser or another of its processes, or a jetsam
 *  (memory) kill; `at` its capture time (ms), `what` its exception and top WebKit frame. */
export type Crash = { at: number; kind: 'page' | 'browser' | 'memory'; what: string };
/** A failed run of a test, from Playwright's JSON report (errors cleaned of colour codes). */
export type Run = { status: string; startTime?: string; duration?: number; errors: readonly string[]; annotations?: readonly { type: string; description?: string }[] };
/** The parts of a crash report's JSON read here. */
type Ips = {
  captureTime?: string;
  procName?: string;
  exception?: { type?: string; signal?: string };
  faultingThread?: number;
  threads?: { frames?: { symbol?: string; imageIndex?: number }[] }[];
  usedImages?: { name?: string }[];
};

/** A macOS crash report's "2026-12-31 19:40:31.4779 +0000" in ms. */
const ipsTime = (s: unknown): number | undefined => {
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(\.\d+)? ([+-]\d\d)(\d\d)$/.exec(String(s ?? '').trim());
  return m ? Date.parse(`${m[1]}T${m[2]}${(m[3] ?? '').slice(0, 4)}${m[4]}:${m[5]}`) : undefined;
};

/** A macOS crash report (.ips: a JSON header line, then the report's JSON): what crashed, when, and where. */
export function parseCrashReport(text: string): Crash | undefined {
  let head: Record<string, unknown>, body: Ips;
  try {
    const nl = text.indexOf('\n');
    head = JSON.parse(text.slice(0, nl));
    body = JSON.parse(text.slice(nl + 1));
  } catch {
    return undefined;
  }
  const name = String(head.app_name ?? head.name ?? body.procName ?? '');
  const kind = head.bug_type === '298' || /jetsam/i.test(name) ? 'memory' : /WebContent/.test(name) ? 'page' : 'browser';
  // (a jetsam event has no capture time; another report's header says when it was written, 17-74 s late: never a time)
  const at = kind === 'memory' ? ipsTime(head.timestamp) : ipsTime(body.captureTime);
  if (at === undefined) return undefined;
  const images = body.usedImages ?? [];
  const frames = body.threads?.[body.faultingThread ?? 0]?.frames ?? [];
  const top = frames.find((f) => /^(WebKit|WebCore|JavaScriptCore)$/.test(images[f.imageIndex ?? -1]?.name ?? '') && f.symbol && !/^WTFCrash/.test(f.symbol))?.symbol;
  const exc = [body.exception?.type, body.exception?.signal].filter(Boolean).join(' ');
  return { at, kind, what: `${exc}${top ? ` in ${top.replace(/^([^[(]+)\(.*$/, '$1').slice(0, 90)}` : ''}` };
}

/** 'page' or 'browser' when the engine crashing failed this run, else undefined (the test's).
 *  @internal (exported for the tests) */
export function engineFailure(run: Run, reports: readonly Crash[]): 'page' | 'browser' | undefined {
  const timeout = run.errors.map((e) => TIMEOUT.exec(e)).find(Boolean);
  const rest = run.errors.filter((e) => !TIMEOUT.test(e));
  if (!run.errors.length || !rest.every((e) => CRASH.test(e) || CLOSED.test(e))) return undefined;
  if (rest.some((e) => CRASH.test(e))) return 'browser';
  const start = Date.parse(run.startTime ?? '');
  if (Number.isNaN(start)) return undefined;
  // (a timeout: the crash came before it fired; else within the run)
  const end = timeout ? start + Number(timeout[1]) : start + (run.duration ?? 0) + SLACK_MS;
  const noted = (run.annotations ?? []).filter((a) => a.type === 'page-crash').map((a) => ({ at: Date.parse(a.description ?? ''), kind: 'page' as const }));
  const engine = reports.filter((r): r is Crash & { kind: 'page' | 'browser' } => r.kind !== 'memory');
  const first = [...noted, ...(rest.length ? engine : [])].filter((c) => c.at >= start && c.at <= end).sort((a, b) => a.at - b.at)[0];
  return first?.kind;
}

/** How long (ms, 0: not) a crash report may still be on its way that would make this failed run the engine's: it reads
 *  like a crash, has no evidence yet, and ended within REPORT_LAG_MS of `now` (.github/scripts/mac-runner.sh waits). */
export function awaitsReport(run: Run, reports: readonly Crash[], now: number): number {
  const start = Date.parse(run.startTime ?? '');
  if (Number.isNaN(start) || engineFailure(run, reports) || !engineFailure(run, [{ at: start, kind: 'browser', what: '' }])) return 0;
  return Math.max(0, start + (run.duration ?? 0) + REPORT_LAG_MS - now);
}

/** A failed test's verdict from its failed runs: the engine's ('page', 'browser') when its one failed run was, 'again'
 *  when each of its several failed runs was (not waved off: the test may be what crashes it), else the test's. */
export function engineTest(runs: readonly Run[], reports: readonly Crash[]): 'page' | 'browser' | 'again' | undefined {
  const kinds = runs.map((r) => engineFailure(r, reports));
  if (!kinds.length || kinds.some((k) => !k)) return undefined;
  return kinds.length > 1 ? 'again' : kinds[0];
}
