// The flake hunt's and the WebKit tier's reasons for their ops issues (.github/workflows/e2e-flake-hunt.yml and
// e2e-webkit.yml `file`):
//   flake-why.ts                the failed tests' places on stdin, one a line ("e2e/kk-sync.spec.ts:40"), as "4 tests
//                               failed: kk-sync, highfive-star, players, guest +2 more" on stdout
//                               (src/lib/jobs/specNames.ts); the places themselves stay in the issue's body
//   flake-why.ts --still-open   the open issue's reasons on stdin (its title's, no_machine's taken out), the spec files
//                               no shard ran tonight in UNTESTED (one a line; GitHub gave their shards no machine): the
//                               reasons tonight couldn't have settled, `; ` apart, nothing when it settled them all
//                               (stillOpen); CUT=1: the title was cut at its 120 characters
import { readFileSync } from 'node:fs';
import { specName, testsLine } from '../src/lib/jobs/specNames.ts';

/** The old reasons (`prev`: "1 test failed: money-app; tier_broken: 1 of 5 shards gave no verdict") a run with some
 *  shards never run can't have settled: a failure line whose specs all ran (none in `untested`, the unrun shards' spec
 *  files) is settled, they passed or failed anew; every other reason stands, as does a failure line naming none of its
 *  specs or cut short ("+3 more", or `cut`: the title cut at its length), as the specs it hides may not have run. */
export function stillOpen(prev: string, untested: readonly string[], cut = false): string {
  const unrun = new Set(untested.map(specName).filter((n): n is string => n !== null));
  return prev
    .split(';')
    .map((p) => p.trim())
    .filter((p) => {
      const names = /^\d+ tests? failed: (.+)$/.exec(p)?.[1];
      if (!names || cut || /\+(\d+ )?more$/.test(names)) return p !== '';
      return names.split(',').some((n) => unrun.has(n.trim()));
    })
    .join('; ');
}

if (import.meta.main) {
  const input = readFileSync(0, 'utf8');
  console.log(process.argv[2] === '--still-open' ? stillOpen(input.trim(), (process.env.UNTESTED ?? '').split('\n'), process.env.CUT === '1') : testsLine(input.split('\n')));
}
