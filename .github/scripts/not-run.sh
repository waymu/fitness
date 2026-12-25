#!/usr/bin/env bash
# What the shards GitHub's macOS pool gave no machine held (e2e-flake-hunt.yml, e2e-webkit.yml `file`), from the run's
# plan (build's `plan` artifact: scripts/e2e-shards.ts plan, its summary line in plan.txt): the verdict says what wasn't
# tested, and keeps red only what may lie there (app/scripts/flake-why.ts --still-open).
#   not-run.sh <plan dir> files <n>…   their spec files, one a line
#   not-run.sh <plan dir> md <n>…      a line each for the issue's body: "- shard 4: 325 tests in 41 specs: bugs, calendar, …"
set -euo pipefail
dir=$1 what=$2
shift 2
for n in "$@"; do
  if [ ! -f "$dir/$n.txt" ]; then
    [ "$what" != md ] || echo "- shard $n: no plan to say"
    continue
  fi
  specs=$(awk -F' › ' 'NF > 1 { print $2 }' "$dir/$n.txt" | sort -u)
  if [ "$what" = files ]; then
    printf '%s\n' "$specs"
    continue
  fi
  # ("1636 tests in 5 shards (timed): 335 tests ~1976 s, 326 tests ~1976 s, …": the shard's)
  tests=$(sed -E 's/^[^)]*\): //' "$dir/plan.txt" 2>/dev/null | tr ',' '\n' | sed -n "${n}p" | grep -oE '[0-9]+ tests') || tests='? tests'
  echo "- shard $n: $tests in $(printf '%s\n' "$specs" | grep -c .) specs: $(printf '%s\n' "$specs" | sed 's/\.spec\.ts$//' | paste -sd, - | sed 's/,/, /g')"
done
