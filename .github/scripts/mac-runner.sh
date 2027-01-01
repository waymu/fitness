#!/usr/bin/env bash
# The macOS runner a WebKit shard ran on, after its tests (e2e-flake-hunt.yml, e2e-webkit.yml): the machine (GitHub's
# arm64 VMs ran the same ~950 tests in 30 min or 88: which machines), its memory since boot (a fresh VM a job, so the
# job's: swap used, pageouts and swapouts say whether the 7 GB ran short) and the crash reports written during the job
# (WebKit's processes, or a JetsamEvent: the kernel killing for memory), copied to <dir>/crash for the artifact and for
# the Report step after it (app/scripts/e2e-report.ts CRASH_REPORTS: a test failing under one is the environment's). One
# line to the log and the step summary. macOS writes a report 17-74 s after its crash: with the run's report, while a
# failure that reads like a crash may still get one (e2e-report.ts PENDING: it ended under 90 s ago, nothing in its time
# yet), it looks again every 5 s, 100 s at most; a shard with no such failure waits not at all.
#   mac-runner.sh <dir> <since-file> [report.json]
#   (from app/; <since-file>: a file from the job's start, reports newer than it; report.json: Playwright's)
set -uo pipefail
dir=$1 since=$2 json=${3:-}
mkdir -p "$dir/crash"
hw="$(sysctl -n hw.model 2>/dev/null) $(sysctl -n machdep.cpu.brand_string 2>/dev/null), $(sysctl -n hw.ncpu 2>/dev/null) CPUs, $(( $(sysctl -n hw.memsize 2>/dev/null || echo 0) / 1073741824 )) GB"
swap=$(sysctl -n vm.swapusage 2>/dev/null | sed -E 's/.*used = ([0-9.]+M).*/\1/')
pg() { vm_stat 2>/dev/null | awk -v k="$1" -F: '$1 == k { gsub(/[ .]/, "", $2); print $2 }'; }
copy() {
  reports=$(find "$HOME/Library/Logs/DiagnosticReports" /Library/Logs/DiagnosticReports -type f -newer "$since" 2>/dev/null \
    | grep -iE 'webkit|minibrowser|pw_run|playwright|jetsam' | head -20)
  n=0
  while IFS= read -r f; do [ -n "$f" ] && cp "$f" "$dir/crash/" && n=$((n + 1)); done <<< "$reports"
}
copy
if [ -n "$json" ] && [ -f "$json" ]; then
  for _ in $(seq 20); do
    w=$(CRASH_REPORTS="$dir/crash" PENDING=1 node scripts/e2e-report.ts "$json" 2>/dev/null) || w=
    case "$w" in ''|*[!0-9]*) break ;; esac
    echo "a failure that reads like a crash has no report yet: looking again in 5 s (up to ${w} s more)"
    sleep 5
    copy
  done
fi
names=
[ -z "$reports" ] || names=$(printf '%s\n' "$reports" | sed -E 's|.*/||; s/-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}(\.[0-9]{3})?//' | sort | uniq -c | awk '{ printf "%s%s×%s", (NR > 1 ? ", " : ""), $2, $1 }')
line="Runner: $hw; swap used ${swap:-?}, pageouts $(pg Pageouts), swapouts $(pg Swapouts); crash reports $n${names:+ ($names)}"
echo "$line"
echo "$line" > "$dir/runner.txt"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || printf '\n%s\n' "$line" >> "$GITHUB_STEP_SUMMARY"
exit 0
