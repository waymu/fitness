// flake-why.ts --still-open: which of an open ops issue's old reasons a run with shards GitHub gave no machine can't
// have settled (the WebKit tier's and the flake hunt's `file` jobs keep those, and only those, red).
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stillOpen } from './flake-why.ts';

const UNTESTED = ['money-app.spec.ts', 'camp.spec.ts', 'e2e/todo.spec.ts'];

describe('stillOpen', () => {
  it('drops a failure whose specs all ran, keeps one with a spec in a shard that never ran', () => {
    expect(stillOpen('1 test failed: live-sync', UNTESTED)).toBe('');
    expect(stillOpen('1 test failed: money-app', UNTESTED)).toBe('1 test failed: money-app');
    expect(stillOpen('2 tests failed: live-sync, todo', UNTESTED)).toBe('2 tests failed: live-sync, todo');
  });
  it('keeps what it can’t tell: a list cut short, a cut title, a failure naming no spec, tier_broken and the rest', () => {
    expect(stillOpen('6 tests failed: guest, gymbot, players, pond +2 more', UNTESTED)).toBe('6 tests failed: guest, gymbot, players, pond +2 more');
    expect(stillOpen('9 tests failed: a, b +more', UNTESTED)).toBe('9 tests failed: a, b +more');
    expect(stillOpen('1 test failed: live-sync', UNTESTED, true)).toBe('1 test failed: live-sync');
    expect(stillOpen('1 test failed', UNTESTED)).toBe('1 test failed');
    expect(stillOpen('1 test failed: live-sync; tier_broken: 1 of 5 shards gave no verdict', UNTESTED)).toBe('tier_broken: 1 of 5 shards gave no verdict');
    expect(stillOpen('hunt_broken: 1 of 5 shards gave no verdict (the hunt: failure); out_of_time: 1 of 5 shards stopped at 110 min, 40 tests not run', [])).toBe(
      'hunt_broken: 1 of 5 shards gave no verdict (the hunt: failure); out_of_time: 1 of 5 shards stopped at 110 min, 40 tests not run'
    );
  });
  it('nothing untested, nothing before: nothing stands', () => {
    expect(stillOpen('', UNTESTED)).toBe('');
    expect(stillOpen('3 tests failed: a, b, c', [])).toBe('');
  });
});

describe('the CLI', () => {
  const cli = (args: string[], input: string, env: Record<string, string> = {}) =>
    spawnSync('node', [join(import.meta.dirname, 'flake-why.ts'), ...args], { input, encoding: 'utf8', env: { ...process.env, ...env } }).stdout.trim();
  it('names the failed places as before', () => {
    expect(cli([], 'e2e/kk-sync.spec.ts:40\ne2e/guest.spec.ts:9\n')).toBe('2 tests failed: kk-sync, guest');
  });
  it('--still-open reads UNTESTED a line each, CUT=1 keeps all', () => {
    expect(cli(['--still-open'], '1 test failed: money-app; 1 test failed: look', { UNTESTED: 'money-app.spec.ts\ncamp.spec.ts' })).toBe('1 test failed: money-app');
    expect(cli(['--still-open'], '1 test failed: look', { UNTESTED: '' })).toBe('');
    expect(cli(['--still-open'], '1 test failed: look', { UNTESTED: '', CUT: '1' })).toBe('1 test failed: look');
  });
});
