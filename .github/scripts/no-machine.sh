#!/usr/bin/env bash
# The shards of this run that never ran a test for want of a machine (e2e-webkit.yml, e2e-flake-hunt.yml): a job
# - cancelled with no step run ("The job was not acquired by Runner of type hosted even after multiple attempts": the
#   macOS arm64 pool's capacity, 12-17 10:00's run 50026498669 lost e2e (1) and (5) twice), or
# - failed with its Tests step still pending: the runner vanished before it ("The hosted runner lost communication with
#   the server", 12-18 07:00's 50167861064, e2e (4) in download-artifact at 45 min). A runner that ends its job marks
#   every step completed, the skipped ones too, so a setup step's own failure (Report runs) isn't this, nor a runner
#   lost during the tests (Tests in_progress: they ran, and may have starved it), which stay tier_broken / hunt_broken.
# No test ran on them: not the run's verdict. A shard's jobs are `<job> (n)` and its retries `<job>-again (n)`,
# `<job>-again-2 (n)`.
#   no-machine.sh <job>          the shards none of whose jobs ran a test, one number a line: the file job's no_machine
#   no-machine.sh <job> --retry  the shards to try again now, a JSON list (`unacquired`): every job of theirs so far
#                                ended without a test. Asked as soon as the pass before is queued, beside its shards still
#                                running: it waits till each job so far has started its Tests or ended (GitHub cancels a
#                                job it can't place 15-20 min after queueing it: on 12-21..24 two or three of five got
#                                a machine) and WAVE's jobs (that pass's) are there for the shards in EXPECT (its JSON
#                                list), polling each minute, WAIT_MIN (30) minutes at most: one still queued then is
#                                left to run (ended unrun, the next pass takes it; after the last, no_machine)
# Env: GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT
set -euo pipefail
job=$1
jobs() {
  gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100" |
    jq -s --arg job "$job" '[.[].jobs[] | (.name | capture("^(?<j>[a-z0-9-]+) \\((?<n>[0-9]+)\\)$")) as $m
      | select($m.j == $job or $m.j == $job + "-again" or $m.j == $job + "-again-2")
      | {n: ($m.n | tonumber), w: $m.j,
         settled: (.status == "completed" or any(.steps // [] | .[]; .name == "Tests" and (.status == "in_progress" or .status == "completed"))),
         none: (((.conclusion == "cancelled" or .conclusion == "failure") and (.steps // [] | length) == 0)
           or (.conclusion == "failure" and any(.steps // [] | .[]; .name == "Tests" and .status == "pending")))}]'
}
# the shards each of whose jobs is unrun
unrun='group_by(.n) | map(select(all(.none)) | .[0].n)'
if [ "${2:-}" != --retry ]; then
  jobs | jq -r "$unrun | .[]"
  exit 0
fi
deadline=$((SECONDS + ${WAIT_MIN:-30} * 60)) j=
while :; do
  # (a failed read waits for the next minute's, the last good one kept)
  if r=$(jobs); then
    j=$r
    jq -e --arg wave "${WAVE:-$job}" --argjson want "${EXPECT:-[]}" \
      'all(.[]; .settled) and ([.[] | select(.w == $wave) | .n] as $have | all($want[]; . as $n | $have | index($n)))' <<< "$j" > /dev/null && break
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "after ${WAIT_MIN:-30} min a job is still queued or setting up: left to run" >&2
    break
  fi
  sleep 60
done
[ -n "$j" ] || exit 1
jq -c "$unrun" <<< "$j"
