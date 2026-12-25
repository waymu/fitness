#!/usr/bin/env python3
"""The solver: its-runner.yml's `solver` job, on Windows, beside the run job's Linux runner.

Since 2026-12-18 Turnstile refuses the Linux runner's Chrome whatever it does, and passes a Windows runner's
(its/SITE.md §6); a session works from another address once its cookies go with it. So this job mints sessions with
chrome.py's own solve and leaves each at the Worker (POST /runner/session: the URL, the UA, the cookie jar), where the
run's runner takes it (main.py `take_session`, ITS_SOLVE=remote). It solves:

- when the runner asks (the Worker's `want`: its report says `solving`, and no session came lately),
- and, once the runner has asked, ahead of a session's ~60-min life (REFRESH_SEC after the latest),

never sooner than a failed solve's backoff (RETRY_SEC: each solve is two pages on the site, SITE.md §2). It ends at its
deadline or when the Worker says stop (the bot stopped, the run ended or lost its lease). It takes no hold and holds no
lease. The public log gets codes and numbers only; the private log (the session's URL in it) stays on the job.

    python solver.py <deadline epoch>        # GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, ITS_RUNNER_TOKEN
"""
import asyncio
import os
import sys
import time

import book_hotels as bh
import logs
import remote

POLL_SEC = 15
REFRESH_SEC = 25 * 60
RETRY_SEC = (60, 120, 300)


def solve_once():
    """chrome.py's solve: `(url, ua, jar)` (url None on a failure), and chrome.last_solve."""
    import chrome
    url = asyncio.run(chrome.get_calendar_url())

    def read(path):
        try:
            with open(path) as f:
                return f.read()
        except OSError:
            return ''
    return url, read(bh.USER_AGENT_CACHE).strip(), read(bh.CALENDAR_COOKIES), chrome.last_solve


def run(client, run_id, deadline, solve=solve_once, clock=time.time, sleep=time.sleep, public=logs.public):
    """The loop (above). Returns the reason it ended: `stop`, `deadline`."""
    asked = False          # the runner has asked once: from then on, refresh ahead of expiry
    fails, next_try = 0, 0.0
    while clock() < deadline:
        reply = remote.get_session(client, run_id)
        if reply is not None:
            if reply['stop']:
                return 'stop'
            asked = asked or reply['want']
            s = reply['session']
            stale = s is None or clock() * 1000 - s['at'] >= REFRESH_SEC * 1000
            if (reply['want'] or (asked and stale)) and clock() >= next_try:
                t0 = clock()
                url, ua, jar, info = solve()
                kept = bool(url) and remote.put_session(client, run_id, url, ua, jar)
                if kept:
                    fails, next_try = 0, 0.0
                else:
                    fails += 1
                    next_try = clock() + RETRY_SEC[min(fails, len(RETRY_SEC)) - 1]
                public('solver_solve', ok=int(kept), secs=round(clock() - t0, 1), clicks=info.get('clicks'),
                       tries=info.get('tries'), cls=None if kept else (info.get('cls') or ('worker' if url else 'unsolved')))
        sleep(POLL_SEC)
    return 'deadline'


def main(argv=None):
    from config import STATE_DIR
    argv = sys.argv[1:] if argv is None else argv
    try:
        deadline = float(argv[0])
    except (IndexError, ValueError):
        print('usage: solver.py <deadline epoch>', file=sys.stderr)
        return 2
    env = os.environ
    token = env.get('ITS_RUNNER_TOKEN', '')
    if not token:
        print('solver: no ITS_RUNNER_TOKEN', file=sys.stderr)
        return 2
    logs.setup(os.path.join(STATE_DIR, 'its_booking.log'))
    logs.mask([token])
    run_id = f"{env.get('GITHUB_RUN_ID', 'local')}-{env.get('GITHUB_RUN_ATTEMPT', '1')}"
    client = remote.Client(env.get('ITS_WORKER_URL') or remote.DEFAULT_URL, token)
    logs.public('solver_start', left_min=round((deadline - time.time()) / 60, 1))
    why = run(client, run_id, deadline)
    logs.public('solver_end', why=why)
    return 0


if __name__ == '__main__':
    sys.exit(main())
