// Playwright's JSON report (playwright-results.json, or `playwright test --list --reporter=json`), read one way by the
// e2e scripts (docs/ops/testing.md "CI"): each test with its file, describe path and runs, and its key, the test's id
// across runs (e2e/timings.json, flaky.json, the shards' test lists).
import { execFileSync } from 'node:child_process';

type Annotation = { type: string; description?: string };
type PwResult = { status: string; parallelIndex?: number; startTime?: string; duration?: number; error?: { message?: string }; errors?: { message?: string }[]; annotations?: Annotation[] };
type Spec = { title: string; file: string; line: number; tests: { projectName: string; results?: PwResult[]; annotations?: Annotation[] }[] };
type Suite = { title: string; specs?: Spec[]; suites?: Suite[] };
export type PwReport = { suites?: Suite[]; errors?: { message?: string; location?: { file: string; line: number } }[]; stats?: { duration?: number } };
export type PwTest = { project: string; file: string; line: number; titles: string[]; results: PwResult[]; annotations: Annotation[] };

/** Every test of a report (a spec once per project): its file (under e2e/), line, describe path and title, runs. */
export function eachTest(report: PwReport): PwTest[] {
  const out: PwTest[] = [];
  const walk = (s: Suite, path: string[]) => {
    for (const sp of s.specs ?? [])
      for (const t of sp.tests)
        out.push({ project: t.projectName, file: sp.file, line: sp.line, titles: [...path, sp.title], results: t.results ?? [], annotations: t.annotations ?? [] });
    // (a file's own suite is titled by its path: not a describe)
    for (const c of s.suites ?? []) walk(c, c.title && !c.title.endsWith('.ts') ? [...path, c.title] : path);
  };
  for (const s of report.suites ?? []) walk(s, []);
  return out;
}

/** A test's id across runs: file › describe… › title. */
export const testKey = (file: string, titles: string[]) => [file, ...titles].join(' › ');
/** A line of a `--test-list` / `--test-list-invert` file: a test (by its key) or a whole file, in one project. */
export const listLine = (project: string, keyOrFile: string) => `[${project}] › ${keyOrFile}`;

/** `playwright test --list --reporter=json <args>`'s report (its stdout; anything printed before the JSON skipped). */
export function listTests(args: string[]): PwReport {
  const json = execFileSync('npx', ['playwright', 'test', '--list', '--reporter=json', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
  return JSON.parse(json.slice(json.indexOf('{'))) as PwReport;
}
