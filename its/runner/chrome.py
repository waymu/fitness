#!/usr/bin/env python3
"""The one Chrome this program drives, and the two jobs that need it.

Two users, one browser: the Turnstile solver that mints a session, and the
申込する/確認 leg that files an application. They are serialised by `hold()`, because
`_kill_stray_chrome()` reaps by `pgrep -f remote-debugging-port` and that matches a
filing browser as readily as a solving one — a timed-out solve would otherwise SIGKILL
a browser between 申込する and 確認, with no way to learn which side of the commit it
died on. Under the lock, anything `pgrep` finds really is an orphan.

**Turnstile** detects Playwright's bundled Chromium and a HeadlessChrome UA; pydoll
driving real Chrome over CDP passes, and a minimised window still passes. `Widget` reads
the challenge's state through CDP (the checkbox, 検証中, 成功, 検証に失敗しました, …: the
section's note) and the solve clicks the checkbox only once it is drawn, where it is
drawn: with a real pointer through the X server where it can (`click_method`: Actions'
xvfb and xdotool), else CDP mouse events. On Linux (Actions) Chrome runs headed under
xvfb, not minimised (xvfb has no window manager to minimise to). See its/SITE.md §6.

`last_solve` records how the latest solve went (seconds, clicks, attempts, the widget's
last state, a failure's code), for the runner's reports.

**`submit()`** files the emailed leg: the site refuses curl's POST (its/SITE.md §5), so
Chrome is the only committer. **It presses 確認**, past which a real reservation exists, so:

  - `allow_commit` is a **callable**, re-consulted immediately before the commit —
    filling a form takes tens of seconds and the gate can close inside that window;
  - every field is written back and *read back*. A `<select>` given a value not among
    its options keeps its old one silently, so an unverified mismatch would file a
    blank 都道府県 or 生年月日 against somebody's insurance record;
  - 申込内容確認画面 must be on screen before 確認 is looked for.

A timeout does **not** reap the browser — it may have landed after 確認 was accepted,
and SIGKILL cannot un-file an application, so the outcome is unknown and the mailbox is
the authority. Field values are never logged; they are 資格認証のキー.

pydoll is imported inside the functions that need it, never at module scope: it is the
one dependency, and a booking that already holds a room and has had its mail sent must
not be lost to its absence.

    python3 chrome.py                    # solve, cache the calendar URL
    python3 chrome.py --probe [kinds]    # its-probe.yml: trials (PROBES), codes on stdout
"""
import asyncio
import contextlib
import json
import os
import random
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from datetime import datetime

from config import (
    BROWSER_CONFIRM_TIMEOUT, CALENDAR_URL_CACHE, CAPTCHA_TIMEOUT, USER_AGENT_CACHE,
    TURNSTILE_ATTEMPTS, TURNSTILE_POLL_SEC, TURNSTILE_TOKEN_SEC, TURNSTILE_RELOAD_PAUSE, SOLVE_PAUSES, LEG_PAUSES,
    TURNSTILE_SETTLE_SEC, TURNSTILE_RECLICK_SEC, TURNSTILE_CLICKS, TURNSTILE_SUCCESS_GRACE_SEC,
    CHROME_WAIT_SEC, EVIDENCE_TIMEOUT,
)
import book_hotels as bh
from book_hotels import log

_CONFIRM_TEXT = '申込内容確認'

_LINUX = sys.platform.startswith('linux')

# The latest solve's outcome: {'secs': float, 'spot': 'centre' (the checkbox clicked) | None, 'cls': a failure's code
# or None, 'tries': page loads, 'clicks', 'state': the widget's last}. Written by `get_calendar_url`, read by main.py's
# URL monitor for the reports. `cls`: the last page load's `outcome()` code, `timeout` (CAPTCHA_TIMEOUT),
# `chrome_<exception>`, `no_calendar` (solved, but 次へ led elsewhere), `unsolved` (none of those).
last_solve = {'secs': None, 'spot': None, 'cls': None, 'tries': 0, 'clicks': 0, 'state': None}

# The latest filing leg: whether 申込する was pressed (a timeout after it is `submit_unknown`, before it nothing was
# sent: `leg_timeout`).
last_leg = {'applied': False}

# Every fixed wait on a page goes through this, and the solve's timing reads `_clock`; the tests replace both (no
# real sleeps: a scripted widget on a fake clock).
_pause = asyncio.sleep
_clock = time.monotonic


# ── one Chrome at a time ─────────────────────────────────────────────
# Long enough to sit through a solve plus teardown, short enough that a wedged holder
# cannot cost a whole booking (config.CHROME_WAIT_SEC).
DEFAULT_WAIT = CHROME_WAIT_SEC

_lock = threading.Lock()


@contextlib.contextmanager
def hold(timeout=None):
    """Own the browser for the duration of the block.

    Yields True when the lock was taken, False when not — callers decide, because a
    solve can wait for the next cycle while a booking on a hold may have seconds.
    `timeout=None` reads `DEFAULT_WAIT` at call time, so a test can shorten it.
    """
    wait = DEFAULT_WAIT if timeout is None else timeout
    acquired = _lock.acquire(timeout=wait)
    try:
        yield acquired
    finally:
        if acquired:
            _lock.release()


# ── Chrome plumbing ──────────────────────────────────────────────────

def value(result):
    """Unwrap a CDP Runtime.evaluate result to its plain string value."""
    if isinstance(result, dict):
        result = result.get('result', {}).get('result', {}).get('value', '')
    return result if isinstance(result, str) else ''


def spawn(command):
    """pydoll's `process_creator`: Chrome with stdin closed and stdout/stderr **inherited**, i.e. our fd 1/2.

    pydoll's default pipes both and never reads them, so a chatty Chrome fills the 64 KB pipe and blocks on its next
    write: a wedged solve, or a wedged browser between 申込する and 確認. Inherited, its output lands where ours does:
    the private log on a `--remote` run (logs.setup() pointed fd 1/2 there), never the public Actions log; a local run
    has none of that and sends it to /dev/null as pydoll did."""
    import logs
    out = None if logs.private_fds() else subprocess.DEVNULL
    return subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=out, stderr=out)


# The probe's launch variants (`--probe cdp+gl`): `gl` WebGL on SwiftShader (a GPU-less runner has none: "WebGL1
# blocklisted"), `sandbox` without --no-sandbox, `en` an English locale, `warp` through Cloudflare WARP's local proxy
# (its-probe.yml `warp`), `wm` a window manager in the X display first (fluxbox: xvfb alone has none, so no window is
# ever active), `focus` CDP's focus emulation on the page.
VARIANTS = {
    'gl': ('--enable-unsafe-swiftshader', '--use-angle=swiftshader'),
    'sandbox': (),
    'en': (),
    'warp': ('--proxy-server=socks5://127.0.0.1:40000',),
    'wm': (),
    'focus': (),
}


def launch(variants=()):
    """A real, non-headless Chrome — Turnstile rejects headless, and so may /apply.
    On Linux the display is xvfb's (the workflow runs us under `xvfb-run`). Its output goes through `spawn`, set as
    the browser's process manager's `process_creator` (pydoll 2.22's hook: Chrome() doesn't take one itself).
    `variants`: the probe's (VARIANTS)."""
    from pydoll.browser.chromium.chrome import Chrome
    from pydoll.browser.managers import BrowserProcessManager
    from pydoll.browser.options import ChromiumOptions

    options = ChromiumOptions()
    options.headless = False
    if 'sandbox' not in variants:
        options.add_argument('--no-sandbox')
    options.add_argument('--lang=en-US' if 'en' in variants else '--lang=ja-JP')
    options.add_argument('--window-size=1280,1600')
    for v in variants:
        for flag in VARIANTS.get(v, ()):
            options.add_argument(flag)
    browser = Chrome(options=options)
    browser._browser_process_manager = BrowserProcessManager(process_creator=spawn)
    return browser


async def minimise(tab):
    """Hide the window without going headless — minimised still renders, and passes.
    Not on Linux: under xvfb nobody sees it, and the measured passes were not minimised. Not on Actions at all (the
    probe's macOS runner): a minimised or hidden macOS window draws no frames and drops CDP clicks (measured 12-25)."""
    if _LINUX or os.environ.get('GITHUB_ACTIONS') == 'true':
        return
    try:
        win = await tab._connection_handler.execute_command(
            {'method': 'Browser.getWindowForTarget', 'params': {}})
        window_id = win.get('result', win).get('windowId')
        if window_id:
            await tab._connection_handler.execute_command({
                'method': 'Browser.setWindowBounds',
                'params': {'windowId': window_id,
                           'bounds': {'windowState': 'minimized'}},
            })
    except Exception:
        pass   # cosmetic only; never worth losing a hold over


async def html(tab):
    return value(await tab.execute_script('return document.documentElement.outerHTML'))


async def evidence(tab, label, step):
    """Save the page as it is now, HTML and a screenshot, to the private debug dir (book_hotels.DEBUG_DIR, in the
    state dir: on the applicant's pages it shows 記号/番号/カナ氏名/生年月日, so it is as credential-bearing as a dump).
    For a failed solve and for any failure after 申込する. Each half bounded by EVIDENCE_TIMEOUT (a hung Chrome must not
    hold up the leg further); never raises."""
    try:
        os.makedirs(bh.DEBUG_DIR, exist_ok=True)
        safe = re.sub(r'[^\w.\-]+', '_', label).strip('_') or 'page'
        stem = os.path.join(bh.DEBUG_DIR, f"{datetime.now().strftime('%Y%m%d_%H%M%S')}_{bh._dump_seq()}_{safe}_{step}")
    except Exception as e:
        log(f'Could not save evidence: {e!r}')
        return None
    saved = []
    try:
        page = await asyncio.wait_for(html(tab), EVIDENCE_TIMEOUT)
        with open(stem + '.html', 'w', encoding='utf-8') as f:
            f.write(page)
        saved.append('html')
    except Exception as e:
        log(f'Evidence: no HTML ({type(e).__name__})')
    try:
        await asyncio.wait_for(tab.take_screenshot(path=stem + '.png'), EVIDENCE_TIMEOUT)
        saved.append('png')
    except Exception as e:
        log(f'Evidence: no screenshot ({type(e).__name__})')
    if saved:
        log(f"Evidence saved: {os.path.basename(stem)} ({', '.join(saved)})")
        bh._prune_debug_dir()
    return stem


async def _click(tab, predicate):
    """Click the first input/button matching a JS predicate on `e`."""
    return value(await tab.execute_script("""
        const b = [...document.querySelectorAll('input,button')].find(e => %s);
        if (!b) return 'missing';
        b.click();
        return 'clicked';
    """ % predicate))


def _kill_stray_chrome():
    """Kill Chrome processes left behind by an abandoned solve — a cancelled
    `async with Chrome(...)` cannot always finish pydoll's teardown, and each orphan
    keeps a profile and a few hundred MB. Only safe under `hold()`: the match is on
    launch flags an application-filing browser carries too."""
    try:
        out = subprocess.run(['pgrep', '-f', 'remote-debugging-port'],
                             capture_output=True, text=True, timeout=10).stdout
        for pid in [int(p) for p in out.split() if p.isdigit()]:
            try:
                os.kill(pid, signal.SIGKILL)
                log(f'Killed stray Chrome pid {pid}')
            except (ProcessLookupError, PermissionError):
                pass
    except Exception as e:
        log(f'Could not reap stray Chrome: {e}')


# ── Turnstile ────────────────────────────────────────────────────────

async def _save_user_agent(tab):
    """Record Chrome's UA alongside the session token it minted, so curl's replays and
    the browser that solved the CAPTCHA cannot disagree."""
    try:
        ua = value(await tab.execute_script('return navigator.userAgent'))
        ua = (ua.splitlines() or [''])[0].strip()
        if not ua or 'Headless' in ua:
            log(f'Not recording user agent: {ua or "(empty)"}')
            return
        with open(USER_AGENT_CACHE + '.tmp', 'w') as f:
            f.write(ua + '\n')
        os.replace(USER_AGENT_CACHE + '.tmp', USER_AGENT_CACHE)
        log(f'Recorded Chrome user agent: {ua}')
    except Exception as e:
        log(f'Could not record user agent: {e}')


# The widget, as measured (its/SITE.md §6): `.cf-turnstile` holds a closed shadow root with Cloudflare's cross-origin
# iframe, an out-of-process frame with its own CDP target. Inside it the body's closed shadow root holds one block per
# state under an `aria-live` container, one drawn at a time: the checkbox (label > input[type=checkbox]), 検証中,
# 成功しました, 検証に失敗しました, 確認期限が切れました, an error (#challenge-error-text). Ids and classes are random per
# build, so a block is known by its checkbox or its words (the page asks for ja; en in case it stops asking), never by
# a class. `Widget` reads all of it with CDP's DOM domain (pierce: closed shadow roots too) and box models: no script
# runs in Cloudflare's frame.
_CF_HOST = 'challenges.cloudflare.com'
_WORDS = (('verifying', ('検証中', 'verifying')), ('success', ('成功', 'success')),
          ('failed', ('失敗', 'fail')), ('expired', ('期限', 'expired', 'タイムアウト', 'timed out')))
# Blocks drawn at once (mid-transition): a result wins over the checkbox, the checkbox over the spinner.
_PRECEDENCE = ('success', 'failed', 'expired', 'error', 'checkbox', 'verifying')
# A drawn result that ends a page load: the next attempt reloads for a fresh challenge.
_DEAD = ('failed', 'expired', 'error')
# Elements that make a frame without the aria-live container `unknown` (its markup changed), not `loading` (an empty
# body, its shadow root not filled yet).
_CONTENT = ('DIV', 'INPUT', 'LABEL', 'SPAN', 'P', 'A', 'BUTTON', 'IMG', 'CANVAS', 'svg')
# The widget's own geometry, for a frame whose inside can't be read: the checkbox's square 21 px in, centred
# vertically, in a 300 px box centred in `.cf-turnstile` (the pre-12-25 click, the probe's `legacy`).
_WIDGET_W = 300
_CHECKBOX_IN = 21
# A frame whose inside stays out of reach this long is clicked blind (the square's spot in its box).
BLIND_AFTER_SEC = 6
# `last_solve['spot']` after a solve that clicked: the contract's lastSpot keeps its old words (the Worker refuses
# others), and the checkbox clicked wherever it is drawn is the old `centre`.
SPOT = 'centre'

# How the checkbox is clicked: `x11`, a real pointer through the X server (xdotool, under the workflow's xvfb), or
# `cdp`, CDP mouse events. ITS_TURNSTILE_CLICK overrides; the default is x11 where it can run.
CLICKS = ('x11', 'cdp')


def click_method():
    forced = os.environ.get('ITS_TURNSTILE_CLICK', '').strip()
    if forced in CLICKS:
        return forced
    return 'x11' if _LINUX and os.environ.get('DISPLAY') and shutil.which('xdotool') else 'cdp'


# ── the widget's DOM (CDP nodes: dicts) ──

def _kids(n):
    """A node's children: its shadow roots (closed ones too, with pierce), a same-process frame's document, its
    children."""
    doc = [n['contentDocument']] if n.get('contentDocument') else []
    return (n.get('shadowRoots') or []) + doc + (n.get('children') or [])


def _attrs(n):
    a = n.get('attributes') or []
    return dict(zip(a[::2], a[1::2]))


def _find(n, pred):
    """Every node under `n` (itself included) matching `pred`, in document order."""
    out, stack = [], [n]
    while stack:
        x = stack.pop()
        if pred(x):
            out.append(x)
        stack.extend(reversed(_kids(x)))
    return out


def _text(n):
    return ''.join(x.get('nodeValue') or '' for x in _find(n, lambda x: x.get('nodeType') == 3))


def _is_checkbox(n):
    return n.get('nodeName') == 'INPUT' and _attrs(n).get('type') == 'checkbox'


def _is_cf_frame(n):
    return n.get('nodeName') == 'IFRAME' and _CF_HOST in _attrs(n).get('src', '')


def _is_container(n):
    return 'cf-turnstile' in _attrs(n).get('class', '').split()


async def classify(root, drawn):
    """The widget's state from its frame's document (`root`, pierced) and `drawn(node)`, awaited: the node's border box
    `(x, y, w, h)` in the frame, None when not drawn. `(state, box)`, `box` the checkbox input's while it is drawn.
    States: `loading` (no blocks yet), `blank` (nothing known drawn), `unknown` (no aria-live container though the
    frame has content: the markup changed), else the drawn block's kind (_PRECEDENCE)."""
    live = _find(root, lambda n: n.get('nodeName') == 'DIV' and 'aria-live' in _attrs(n))
    if not live:
        return ('unknown' if _find(root, lambda n: n.get('nodeName') in _CONTENT) else 'loading'), None
    shown, box = [], None
    for block in _kids(live[0]):
        if block.get('nodeType') != 1 or not await drawn(block):
            continue
        cb = next(iter(_find(block, _is_checkbox)), None)
        cb_box = await drawn(cb) if cb else None
        if cb_box:
            shown.append('checkbox')
            box = cb_box
            continue
        words = _text(block).lower()
        kind = next((k for k, ws in _WORDS if any(w in words for w in ws)), None)
        if kind is None and _find(block, lambda n: _attrs(n).get('id') == 'challenge-error-text'):
            kind = 'error'
        if kind:
            shown.append(kind)
    state = next((k for k in _PRECEDENCE if k in shown), 'blank')
    return state, (box if state == 'checkbox' else None)


def outline(root, limit=80):
    """The frame's document as short lines (the probe's private log): each element's tag, its telling attributes
    (aria-live, role, type, a non-random id, the inline display) and text; the logo's svg left out."""
    lines, stack = [], [(root, 0)]
    while stack and len(lines) < limit:
        n, depth = stack.pop()
        a = _attrs(n)
        if n.get('nodeType') == 3:
            t = (n.get('nodeValue') or '').strip()
            if t:
                lines.append('  ' * depth + repr(t[:40]))
            continue
        bits = [n.get('nodeName', '?')] + [f'{k}={a[k]!r}' for k in ('aria-live', 'role', 'type') if k in a]
        if a.get('id') and not a['id'].startswith('_'):
            bits.append(f"id={a['id']!r}")
        if 'display' in a.get('style', ''):
            bits.append(re.sub(r'\s+', ' ', a['style'])[:40])
        if n.get('shadowRootType'):
            bits.append(f"shadow={n['shadowRootType']}")
        lines.append('  ' * depth + ' '.join(bits))
        if n.get('nodeName') != 'svg':
            stack.extend((c, depth + 1) for c in reversed(_kids(n)))
    return lines


def checkbox_point(frame, box):
    """The page point at the checkbox's square: the input's left end, `box` its border box in the frame at `frame`
    (the iframe's content box on the page)."""
    x, y, _w, h = box
    return frame[0] + x + h / 2, frame[1] + y + h / 2


def blind_point(frame):
    """Where the checkbox is when the frame's inside can't be read: the square in the 300 px box (left-aligned in a
    wider frame)."""
    x, y, w, h = frame
    return x + min(_CHECKBOX_IN, w / 2), y + h / 2


class Widget:
    """The captcha page's Turnstile, read through CDP: the iframe from the page's DOM, its inside from the frame's own
    session (attached once per frame: a reload makes a new one). A read is a few local CDP calls."""

    def __init__(self, tab, browser):
        self.tab, self.browser = tab, browser
        self.frame_id = self.session = None
        self.frame = None       # the iframe's content box on the page (x, y, w, h), once seen
        self.blind_since = None # since when the frame's inside can't be reached
        self.root = None        # the frame's document at the last read (the probe's outline)

    async def _cmd(self, method, params=None, session=None, browser=False):
        cmd = {'method': method, 'params': params or {}}
        if session:
            cmd['sessionId'] = session
        handler = self.browser._connection_handler if (session or browser) else self.tab._connection_handler
        r = await handler.execute_command(cmd, timeout=10)
        if not isinstance(r, dict) or 'error' in r:
            raise RuntimeError(f"{method}: {((r or {}).get('error') or {}).get('message', 'no answer')}")
        return r.get('result') or {}

    async def _quad(self, node_id, session=None, which='border'):
        try:
            q = (await self._cmd('DOM.getBoxModel', {'nodeId': node_id}, session))['model'][which]
        except (RuntimeError, KeyError, TypeError):
            return None
        w, h = q[4] - q[0], q[5] - q[1]
        return (q[0], q[1], w, h) if w > 0 and h > 0 else None

    async def _attach(self, frame_id):
        """The challenge frame's session: by its frame id (an out-of-process frame's target id), else the one target
        loading Cloudflare's challenge. None while Chrome hasn't made the frame's target yet."""
        if frame_id and frame_id == self.frame_id:
            return self.session
        ids = [frame_id] if frame_id else []
        try:
            targets = (await self._cmd('Target.getTargets', browser=True)).get('targetInfos') or []
            ids += [t['targetId'] for t in reversed(targets)
                    if t.get('type') == 'iframe' and _CF_HOST in (t.get('url') or '') and t['targetId'] not in ids]
        except RuntimeError:
            pass
        for target in ids:
            if target == self.frame_id:
                return self.session
            try:
                self.session = (await self._cmd('Target.attachToTarget', {
                    'targetId': target, 'flatten': True}, browser=True))['sessionId']
            except (RuntimeError, KeyError):
                continue
            self.frame_id = target
            return self.session
        return None

    async def read(self):
        """`(state, point)`: `no_widget` (no `.cf-turnstile`), `no_frame` (no challenge iframe yet), or the frame's
        state (`classify`; `loading` while its inside can't be reached, `unknown` once that lasts BLIND_AFTER_SEC);
        `point` the page point to click: the checkbox's square while it is drawn, the blind spot while `unknown`."""
        page = (await self._cmd('DOM.getDocument', {'depth': -1, 'pierce': True}))['root']
        iframe = next(iter(_find(page, _is_cf_frame)), None)
        if iframe is None:
            return ('no_frame' if _find(page, _is_container) else 'no_widget'), None
        self.frame = await self._quad(iframe['nodeId'], which='content') or self.frame
        if iframe.get('contentDocument'):          # a same-process frame (no site isolation): read in place
            root, session = iframe['contentDocument'], None
        else:
            session = await self._attach(iframe.get('frameId'))
            if session is None:
                self.blind_since = self.blind_since or _clock()
                if _clock() - self.blind_since < BLIND_AFTER_SEC or not self.frame:
                    return 'loading', None
                return 'unknown', blind_point(self.frame)
            root = (await self._cmd('DOM.getDocument', {'depth': -1, 'pierce': True}, session))['root']
        self.blind_since = None
        self.root = root
        state, box = await classify(root, lambda n: self._quad(n['nodeId'], session))
        if not self.frame:
            return state, None
        if state == 'checkbox' and box:
            return state, checkbox_point(self.frame, box)
        return state, (blind_point(self.frame) if state == 'unknown' else None)


async def _token(tab):
    """The widget's response token, or '': the page's Turnstile API, else the form field it fills."""
    return value(await tab.execute_script(
        "try { const t = window.turnstile && turnstile.getResponse(); if (t) return t; } catch (e) {} "
        "return document.querySelector('input[name=\"cf-turnstile-response\"]')?.value || ''"))


# ── the click ──
# A person's click: the pointer travels to the square in a few small moves along a slight curve, rests, presses,
# holds, releases. Each wait goes through `_pause` (the tests' no-op).
MOVE_ACK_SEC = 0.3


def _path(start, end, steps):
    """Points from `start` to `end` along a quadratic curve bowed to one side, `end` last."""
    (x0, y0), (x1, y1) = start, end
    bow = random.uniform(-0.25, 0.25)
    cx, cy = (x0 + x1) / 2 + bow * (y1 - y0), (y0 + y1) / 2 - bow * (x1 - x0)
    pts = []
    for i in range(1, steps + 1):
        t = i / steps
        pts.append(((1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1,
                    (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1))
    return pts


def _start_near(point):
    """Where the pointer comes from: below and left of the target, as from the page's 次へ."""
    return point[0] - random.uniform(80, 220), point[1] + random.uniform(60, 160)


async def click_cdp(tab, point):
    """The click through CDP. A move is acknowledged only when the page draws its next frame, and an idle page draws
    none (each would wait Chrome's 5 s): a move waits MOVE_ACK_SEC, then the next goes (Chrome keeps their order).
    The press and the release are acknowledged at once."""
    from pydoll.commands.input_commands import InputCommands
    from pydoll.exceptions import CommandExecutionTimeout
    from pydoll.protocol.input.types import MouseEventType, MouseButton

    async def send(kind, x, y, wait):
        extra = {'button': MouseButton.LEFT, 'click_count': 1} if kind != MouseEventType.MOUSE_MOVED else {}
        try:
            await tab._connection_handler.execute_command(InputCommands.dispatch_mouse_event(
                type=kind, x=int(round(x)), y=int(round(y)), **extra), timeout=wait)
            return True
        except CommandExecutionTimeout:
            return False

    unacked = 0
    for x, y in _path(_start_near(point), point, random.randint(6, 10)):
        unacked += not await send(MouseEventType.MOUSE_MOVED, x, y, MOVE_ACK_SEC)
        await _pause(random.uniform(0.012, 0.03))
    if unacked:
        log(f'  {unacked} pointer move(s) not acknowledged in {MOVE_ACK_SEC}s (an idle page)')
    await _pause(random.uniform(0.08, 0.25))
    await send(MouseEventType.MOUSE_PRESSED, *point, 10)
    await _pause(random.uniform(0.06, 0.14))
    await send(MouseEventType.MOUSE_RELEASED, *point, 10)


def _xdotool(*args):
    subprocess.run(['xdotool', *[str(a) for a in args]], capture_output=True, timeout=5, check=True)


async def _screen_origin(tab):
    """The viewport's top-left on the X screen. Measured: the pointer moved over the page (inside the window, below
    the widget) and a listener reads where the page saw it; else the window's position plus the browser's toolbar."""
    await tab.execute_script("window.__itsAt = null; addEventListener('mousemove', "
                             "e => { window.__itsAt = [e.screenX - e.clientX, e.screenY - e.clientY]; }, "
                             "{capture: true, once: true});")
    geo = json.loads(value(await tab.execute_script(
        'return JSON.stringify([screenX, screenY, outerWidth - innerWidth, outerHeight - innerHeight, innerHeight])'))
        or '[0, 0, 0, 0, 600]')
    sx, sy, dw, dh, ih = geo
    guess = (sx + dw / 2, sy + dh)
    for dx in (0, 7):
        _xdotool('mousemove', int(guess[0] + 40 + dx), int(guess[1] + ih - 40))
        await _pause(0.15)
        seen = json.loads(value(await tab.execute_script('return JSON.stringify(window.__itsAt)')) or 'null')
        if seen:
            return seen[0], seen[1]
    log('X11: the page saw no pointer move; using the window geometry')
    return guess


async def click_x11(tab, point):
    ox, oy = await _screen_origin(tab)
    target = (point[0] + ox, point[1] + oy)
    for x, y in _path(_start_near(target), target, random.randint(10, 16)):
        _xdotool('mousemove', int(round(x)), int(round(y)))
        await _pause(random.uniform(0.012, 0.03))
    await _pause(random.uniform(0.08, 0.25))
    _xdotool('mousedown', 1)
    await _pause(random.uniform(0.06, 0.14))
    _xdotool('mouseup', 1)


async def click(tab, point, how):
    """Click the page point `point` by `how`; an X11 click that fails (no display, xdotool gone) is made through CDP."""
    if how == 'x11':
        try:
            return await click_x11(tab, point)
        except (OSError, subprocess.SubprocessError, ValueError) as e:
            log(f'X11 click failed ({type(e).__name__}: {e}); clicking through CDP')
    await click_cdp(tab, point)


# ── one page load, then the solve ──

def outcome(states, clicks, after=()):
    """A failed page load's code (lastError's `cls`, `solve_failed`'s detail, the public line), from the widget's
    states (oldest first), the clicks and the states seen after the first: `rejected` (検証に失敗しました), `expired`,
    `widget_error`, `no_token` (成功しました drawn, no token read: the token's field changed), `no_widget`, `no_frame`,
    `looped` (clicked, 検証中, the checkbox again: Turnstile's silent refusal), `click_ignored` (clicked, the checkbox
    stayed), `not_ready` (never offered a checkbox), `verify_stuck` (検証中 to the end), else `unsolved`."""
    last = states[-1] if states else 'no_widget'
    named = {'failed': 'rejected', 'expired': 'expired', 'error': 'widget_error', 'success': 'no_token',
             'no_widget': 'no_widget', 'no_frame': 'no_frame'}
    if last in named:
        return named[last]
    if clicks and last in ('checkbox', 'unknown'):
        return 'looped' if 'verifying' in after else 'click_ignored'
    if not clicks and 'checkbox' not in states:
        return 'not_ready'
    if last == 'verifying':
        return 'verify_stuck'
    return 'unsolved'


async def attempt(tab, widget, how, on=None, budget=None, max_clicks=None):
    """One page load's challenge: watch the widget, click the checkbox once it has been drawn a person's moment (again
    if it comes back), stop at a token or a drawn failure. `(token, code, clicks, states)`; `on(kind, **fields)`
    (awaited if a coroutine) hears each state (`state`) and click (`click`), with the seconds since the load's start
    (the probe's public lines)."""
    start = _clock()
    deadline = start + (TURNSTILE_TOKEN_SEC if budget is None else budget)
    limit = TURNSTILE_CLICKS if max_clicks is None else max_clicks
    states, after, clicks, drawn_at, clicked_at, success_at, unread = [], [], 0, None, None, None, 0
    settle = random.uniform(*TURNSTILE_SETTLE_SEC)

    async def tell(kind, **f):
        r = on(kind, **f) if on else None
        if asyncio.iscoroutine(r):
            await r

    while True:
        token = await _token(tab)
        if token:
            return token, 'solved', clicks, states
        now = _clock()
        if now >= deadline:
            break
        try:
            state, point = await widget.read()
        except Exception as e:
            unread += 1
            if unread == 1:
                log(f'  widget: unreadable ({type(e).__name__}: {e})')
            state, point = 'unknown', widget.frame and blind_point(widget.frame)
        if not states or states[-1] != state:
            states.append(state)
            if clicks:
                after.append(state)
            log(f'  widget: {state} ({now - start:.1f}s)')
            await tell('state', state=state, at_s=round(now - start, 1))
        if state in _DEAD:
            break
        if state == 'success':
            success_at = success_at or now
            if now - success_at > TURNSTILE_SUCCESS_GRACE_SEC:
                break
        elif point and state in ('checkbox', 'unknown'):
            drawn_at = drawn_at or now
            wait = TURNSTILE_RECLICK_SEC if clicked_at is not None else settle
            since = now - (clicked_at if clicked_at is not None else drawn_at)
            if since >= wait and clicks < limit:
                log(f'  clicking the {"checkbox" if state == "checkbox" else "blind spot"} at '
                    f'({point[0]:.0f}, {point[1]:.0f}) via {how}')
                await click(tab, point, how)
                clicks += 1
                clicked_at = _clock()
                await tell('click', at_s=round(clicked_at - start, 1))
        else:
            drawn_at = None
        await _pause(TURNSTILE_POLL_SEC)
    return None, outcome(states, clicks, after), clicks, states


async def solve_turnstile(tab, browser):
    """Solve Cloudflare Turnstile on the captcha page: the token, or None. `last_solve` gets the clicks, the attempts,
    the widget's last state and a failure's code (`outcome`)."""
    widget = Widget(tab, browser)
    how = click_method()
    for n in range(1, TURNSTILE_ATTEMPTS + 1):
        log(f'═══ Turnstile attempt {n}/{TURNSTILE_ATTEMPTS} ({how}) ═══')
        token, code, clicks, states = await attempt(tab, widget, how)
        last_solve.update(tries=n, clicks=last_solve['clicks'] + clicks, state=states[-1] if states else None)
        if token:
            # Length only: this is Cloudflare's single-use response token.
            log(f'Turnstile token obtained ({len(token)} chars; states {">".join(states) or "-"}, clicks {clicks})')
            last_solve['spot'] = SPOT if clicks else None
            return token
        last_solve['cls'] = code
        log(f'Attempt {n}: {code} (states {">".join(states) or "-"}, clicks {clicks})')
        if n < TURNSTILE_ATTEMPTS:
            log('Reloading page for fresh Turnstile challenge...')
            await tab.refresh()
            await _pause(TURNSTILE_RELOAD_PAUSE)
    log('Failed to solve Turnstile after all attempts')
    return None


async def get_calendar_url():
    """Solve the CAPTCHA and cache a fresh calendar URL, under a hard deadline.

    The solve occupies the one thread that can re-mint a session, so an untimed Chrome
    hang would stop all booking behind a healthy-looking process. Serialised against
    the application-filing browser. None on failure or timeout, with `last_solve['cls']` saying which.
    """
    last_solve.update(secs=None, spot=None, cls=None, tries=0, clicks=0, state=None)
    with hold() as owned:
        if not owned:
            log('Chrome is busy filing an application; deferring this solve')
            return None
        t0 = time.monotonic()
        try:
            url = await asyncio.wait_for(_solve_and_cache(), timeout=CAPTCHA_TIMEOUT)
            if not url:
                last_solve['cls'] = last_solve['cls'] or 'unsolved'
            return url
        except asyncio.TimeoutError:
            log(f'TIMEOUT: solve exceeded {CAPTCHA_TIMEOUT}s, abandoning this attempt')
            last_solve['cls'] = 'timeout'
            _kill_stray_chrome()
            return None
        except Exception as e:
            log(f'Solve failed: {e!r}')
            last_solve['cls'] = chrome_cls(e)
            return None
        finally:
            last_solve['secs'] = round(time.monotonic() - t0, 1)


def chrome_cls(e):
    """A failure's code from Chrome's (or pydoll's) exception: `chrome_<class>`, lower-cased."""
    return ('chrome_' + re.sub(r'[^a-z0-9_]', '', type(e).__name__.lower()))[:40]


async def _solve_and_cache():
    """Navigate ITS, solve Turnstile, click 次へ, and cache the calendar URL. A failure (or the timeout cancelling it)
    leaves the page's evidence in the debug dir."""
    log('Starting Chrome browser via pydoll...')
    async with launch() as browser:
        tab = await browser.start()
        try:
            return await _solve_on(tab, browser)
        except asyncio.CancelledError:
            await evidence(tab, 'solve', 'timeout')
            raise
        except Exception as e:
            await evidence(tab, 'solve', chrome_cls(e))
            raise


async def _to_captcha(tab):
    """The home page, then カレンダーから探す: the captcha page (the solve's and the probe's way in)."""
    pause_home, pause_captcha, _ = SOLVE_PAUSES
    await minimise(tab)

    log('Navigating to ITS homepage...')
    await tab.go_to(bh.BASE + '/', timeout=30)
    await _pause(pause_home)

    await _save_user_agent(tab)

    log('Looking for カレンダーから探す link...')
    await tab.execute_script("""
        for (const a of document.querySelectorAll('a')) {
            if (a.textContent.includes('カレンダーから探す')) { a.click(); return true; }
        }
        return false;
    """)
    await _pause(pause_captcha)

    url = await tab.current_url
    log(f'On captcha page: {url}')
    if 'calendar_apply' not in url:
        log(f'WARNING: unexpected URL (expected calendar_apply): {url}')


async def _solve_on(tab, browser):
    pause_next = SOLVE_PAUSES[2]
    await _to_captcha(tab)

    if not await solve_turnstile(tab, browser):
        log('FAILED to solve Turnstile')
        last_solve['cls'] = last_solve['cls'] or 'unsolved'
        await evidence(tab, 'solve', last_solve['cls'])
        return None

    log('Turnstile solved! Submitting form...')
    await tab.execute_script("""
        const btn = document.querySelector('input[value="次へ"]');
        if (btn) { btn.disabled = false; btn.form.submit(); }
    """)
    await _pause(pause_next)

    calendar_url = await tab.current_url
    log(f'Calendar URL obtained — {calendar_url}')

    # A non-calendar URL still answers 200, so caching one makes the session
    # look healthy forever and no re-solve ever fires.
    if 'calendar_select' not in (calendar_url or ''):
        log(f'FAILED: not a calendar URL, not caching: {calendar_url}')
        last_solve['cls'] = 'no_calendar'
        await evidence(tab, 'solve', 'no_calendar')
        return None

    await _save_cookies(tab)
    with open(CALENDAR_URL_CACHE + '.tmp', 'w') as f:
        f.write(calendar_url + '\n')
    os.replace(CALENDAR_URL_CACHE + '.tmp', CALENDAR_URL_CACHE)
    log(f'Saved to {CALENDAR_URL_CACHE}')
    return calendar_url




def cookie_jar_text(cookies):
    """CDP cookies (the site's) as a Netscape cookie file curl reads (-b)."""
    lines = ['# Netscape HTTP Cookie File']
    for k in cookies:
        domain = k.get('domain', '')
        if not domain.endswith('its-kenpo.or.jp'):
            continue
        lines.append('\t'.join([('#HttpOnly_' if k.get('httpOnly') else '') + domain,
                                'TRUE' if domain.startswith('.') else 'FALSE', k.get('path', '/'),
                                'TRUE' if k.get('secure') else 'FALSE',
                                str(int(k['expires'])) if k.get('expires', -1) > 0 else '0',
                                k.get('name', ''), k.get('value', '')]))
    return '\n'.join(lines) + '\n'


async def _save_cookies(tab):
    """The site's cookies, for curl (bh.CALENDAR_COOKIES): written before the URL, so a scanner that reads the new URL
    finds its cookies."""
    try:
        text = cookie_jar_text(await tab.get_cookies())
        with open(bh.CALENDAR_COOKIES + '.tmp', 'w') as f:
            f.write(text)
        os.replace(bh.CALENDAR_COOKIES + '.tmp', bh.CALENDAR_COOKIES)
        log(f'Saved the site\'s cookies ({text.count(chr(10)) - 1}) to {bh.CALENDAR_COOKIES}')
    except Exception as e:
        log(f'Could not save the cookies: {e!r}')


# ── the 申込する / 確認 leg ───────────────────────────────────────────

def submit(link, values, log, tag, allow_commit):
    """Fill the emailed applicant form, press 申込する, then 確認.

    `values` is `map_fields`' post body without the hidden fields — the DOM already has
    `_method` and `authenticity_token`, and overwriting them with copies from a
    different page load is how a browser submit fails for a reason that looks like the
    bug it works around. Returns `(status, detail)` in `confirm_from_email`'s
    vocabulary, `detail` a code for every outcome but `confirmed` (the 申込受付番号) and a
    gate's deferral (its reason): `hold_expired`, `room_taken`, `link_used`,
    `fill_rejected`, `no_apply_button`, `no_confirm_screen`, `no_confirm_button`,
    `no_completion`, `submit_unknown` (the budget ran out after 申込する: the mailbox is the
    authority), `leg_timeout` (ran out before it: nothing sent), `browser_busy`,
    `chrome_<exception>`. Any failure after 申込する leaves the page's evidence (HTML and a
    screenshot) in the debug dir.
    """
    budget = BROWSER_CONFIRM_TIMEOUT
    last_leg['applied'] = False

    with hold(timeout=max(1, budget)) as owned:
        if not owned:
            log(f'{tag}   Chrome is busy re-minting a session; '
                f'not waiting any longer with a hold running')
            return 'failed', 'browser_busy'
        try:
            return asyncio.run(
                asyncio.wait_for(_run(link, values, log, tag, allow_commit),
                                 timeout=budget))
        except asyncio.TimeoutError:
            if not last_leg['applied']:
                log(f'{tag}   Browser submit exceeded {budget:.0f}s before 申込する: nothing was sent')
                return 'failed', 'leg_timeout'
            log(f'{tag}   Browser submit exceeded {budget:.0f}s: outcome UNKNOWN. '
                f'Check the mailbox for a 申込完了メール before retrying.')
            return 'failed', 'submit_unknown'
        except Exception as e:
            log(f'{tag}   Browser submit failed: {e!r}')
            return 'failed', chrome_cls(e)


async def _run(link, values, log, tag, allow_commit):
    import confirm_booking

    async with launch() as browser:
        tab = await browser.start()

        async def after_apply(code, why):
            """A failure past 申込する: say so, keep the page."""
            log(f'{tag}   {why}')
            await evidence(tab, f'leg_{tag}', code)
            return 'failed', code
        try:
            return await _leg(tab, link, values, log, tag, allow_commit, after_apply, confirm_booking)
        except asyncio.CancelledError:
            if last_leg['applied']:
                await evidence(tab, f'leg_{tag}', 'submit_unknown')
            raise
        except Exception as e:
            if last_leg['applied']:
                await evidence(tab, f'leg_{tag}', chrome_cls(e))
            raise
        finally:
            try:
                await browser.stop()
            except Exception:
                pass


async def _leg(tab, link, values, log, tag, allow_commit, after_apply, confirm_booking):
    pause_load, pause_apply, pause_confirm = LEG_PAUSES
    await minimise(tab)
    await tab.go_to(link, timeout=30)
    await _pause(pause_load)

    page = await html(tab)
    if confirm_booking._EXPIRED_TEXT in page:
        log(f'{tag}   The hold expired before the browser reached the form')
        return 'failed', 'hold_expired'
    if bh._NO_ROOMS_TEXT in page:
        return 'failed', 'room_taken'

    # Write every value back and read it back out — see the module note.
    report = value(await tab.execute_script("""
        const V = %s;
        const bad = [];
        let ok = 0;
        for (const [name, v] of Object.entries(V)) {
            const el = document.getElementsByName(name)[0];
            if (!el) { bad.push(name + ':missing'); continue; }
            el.value = v;
            el.dispatchEvent(new Event('input',  {bubbles: true}));
            el.dispatchEvent(new Event('change', {bubbles: true}));
            if (el.value === v) { ok++; } else { bad.push(name + ':rejected'); }
        }
        return JSON.stringify({ok: ok, bad: bad});
    """ % json.dumps(values, ensure_ascii=False)))
    try:
        filled = json.loads(report or '{}')
    except ValueError:
        filled = {}
    bad = filled.get('bad') or []
    # Every field missing means this is not the applicant form at all — a
    # consumed link renders something else, and calling that "could not fill"
    # sends the operator hunting for a form-mapping bug that is not there.
    if values and all(b.endswith(':missing') for b in bad) \
            and len(bad) == len(values):
        log(f'{tag}   The emailed link no longer shows the applicant form '
            f'(no such fields on the page) — it was probably already used')
        return 'failed', 'link_used'
    # Field *names* only. The values are 資格認証のキー.
    log(f'{tag}   Browser filled {filled.get("ok", 0)}/{len(values)} fields'
        + (f', not accepted: {", ".join(bad)}' if bad else ''))
    if bad or filled.get('ok') != len(values):
        log(f'{tag}   Not submitting a form the page did not accept in full')
        return 'deferred', 'fill_rejected'

    if await _click(tab, "(e.value || e.textContent || '').includes('申込する')") \
            != 'clicked':
        log(f'{tag}   No 申込する control on the page')
        return 'failed', 'no_apply_button'
    last_leg['applied'] = True
    await _pause(pause_apply)

    page = await html(tab)
    if _CONFIRM_TEXT not in page:
        if bh._NO_ROOMS_TEXT in page:
            return await after_apply('room_taken', '申込する: the room was taken meanwhile')
        return await after_apply('no_confirm_screen', '申込する did not reach 申込内容確認画面 even in Chrome')

    # Re-checked here, on the screen before the commit, because filling the
    # form took time and the free-cancellation gate can have closed.
    allowed, why = allow_commit()
    if not allowed:
        log(f'{tag}   Gate closed before 確認 in the browser: {why}')
        return 'deferred', why

    log(f'{tag}   確認 (browser): filing the application')
    if await _click(tab, "['確認', '確定'].includes("
                         "(e.value || e.textContent || '').trim())") != 'clicked':
        return await after_apply('no_confirm_button', 'No 確認 control on 申込内容確認画面')
    await _pause(pause_confirm)

    page = await html(tab)
    receipt = confirm_booking.parse_receipt(page)
    if receipt or '申込完了' in page:
        return 'confirmed', receipt
    return await after_apply('no_completion', 'Browser 確認 did not produce a completion page: outcome '
                                              'unknown, check the mailbox for a 申込完了メール')


# ── the probe (its-probe.yml) ──

# A trial: `watch` (no click), `legacy` (the pre-12-25 click: at once, the container's centred spot, no pointer
# travel), `cdp` and `x11` (the solver's page load with that click); `+variant` launches Chrome so (VARIANTS; `utc`:
# Chrome's clock zone UTC, not Tokyo).
PROBES = ('watch', 'legacy', 'cdp', 'x11')
PROBE_TRIAL_SEC = 25


async def _legacy_click(tab):
    """The pre-12-25 solver's click: pressed and released at once at the checkbox of a 300 px box centred in the
    container, no pointer travel."""
    from pydoll.commands.input_commands import InputCommands
    from pydoll.protocol.input.types import MouseEventType, MouseButton

    b = json.loads(value(await tab.execute_script(
        "const r = document.querySelector('.cf-turnstile')?.getBoundingClientRect(); "
        "return JSON.stringify(r ? [r.x, r.y, r.width, r.height] : null)")) or 'null')
    if not b:
        return False
    x, y, w, h = b
    point = (int(x + max(0.0, w / 2 - _WIDGET_W / 2) + 22), int(y + h / 2))
    for kind in (MouseEventType.MOUSE_PRESSED, MouseEventType.MOUSE_RELEASED):
        await tab._connection_handler.execute_command(InputCommands.dispatch_mouse_event(
            type=kind, x=point[0], y=point[1], button=MouseButton.LEFT, click_count=1))
        await _pause(0.1)
    return True


_ENV_JS = """
    const c = document.createElement('canvas'), gl = c.getContext('webgl');
    const d = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return JSON.stringify({webgl: gl ? (d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'yes') : null,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lang: navigator.language, webdriver: navigator.webdriver,
        focus: document.hasFocus(), visible: document.visibilityState,
        screen: [screen.width, screen.height], inner: [innerWidth, innerHeight], outer: [outerWidth, outerHeight],
        cores: navigator.hardwareConcurrency, ua: navigator.userAgent});
"""


async def _probe_trial(n, spec):
    import logs
    kind, *variants = spec.split('+')
    how = '_'.join([kind] + variants)

    async def on(event, **f):
        logs.public(f'probe_{event}', trial=n, how=how, **f)
        if event == 'state':
            if widget.root is not None:
                log('  frame:\n' + '\n'.join(outline(widget.root)))
            await evidence(tab, f'probe{n}_{how}', f.get('state') or 'state')

    t0 = time.monotonic()
    async with launch(variants) as browser:
        tab = await browser.start()
        if 'focus' in variants:
            for method, params in (('Page.bringToFront', {}), ('Emulation.setFocusEmulationEnabled', {'enabled': True})):
                await tab._connection_handler.execute_command({'method': method, 'params': params})
        await _to_captcha(tab)
        env = json.loads(value(await tab.execute_script(_ENV_JS)) or '{}')
        log(f'Probe {n} ({how}) environment: {env}')
        logs.public('probe_env', trial=n, how=how, webgl=int(bool(env.get('webgl'))), webdriver=int(bool(env.get('webdriver'))),
                    focus=int(bool(env.get('focus'))))
        widget = Widget(tab, browser)
        legacy = kind == 'legacy' and await _legacy_click(tab)
        if legacy:
            logs.public('probe_click', trial=n, how=how, at_s=0.0)
        token, code, clicks, states = await attempt(
            tab, widget, kind if kind in CLICKS else 'cdp', on=on, budget=PROBE_TRIAL_SEC,
            max_clicks=TURNSTILE_CLICKS if kind in CLICKS else 0)
        logs.public('probe_trial', trial=n, how=how, outcome=code, clicks=clicks + int(bool(legacy)),
                    secs=round(time.monotonic() - t0, 1))
        log(f'Probe {n} ({how}): {code}, states {">".join(states) or "-"}' + (f', token {len(token)} chars' if token else ''))
        await evidence(tab, f'probe{n}_{how}', 'end')


def probe_specs(args):
    """The trials asked for: `kind[+variant…]` (PROBES, VARIANTS, `utc`), comma- or space-separated; others dropped."""
    out = []
    for spec in (s for a in args for s in a.split(',')):
        kind, *variants = spec.strip().split('+')
        if kind in PROBES and all(v in VARIANTS or v == 'utc' for v in variants):
            out.append('+'.join([kind] + variants))
    return out


def probe(plan):
    """Diagnose Turnstile from where the runner runs: each trial a fresh Chrome on the captcha page (its-probe.yml;
    its/README.md "Investigating"). Public: each state and click with its second, each trial's outcome (codes and
    numbers); everything else to the private log, the evidence (HTML, screenshots) to the debug dir."""
    import logs
    from config import STATE_DIR
    logs.setup(os.path.join(STATE_DIR, 'its_booking.log'))
    logs.public('probe_start', n=len(plan), how=click_method())
    for n, spec in enumerate(plan, 1):
        tz = os.environ.get('TZ')
        if 'utc' in spec.split('+'):
            os.environ['TZ'] = 'UTC'            # Chrome's own clock zone (it reads TZ at start)
        wm = None
        if 'wm' in spec.split('+') and shutil.which('fluxbox'):
            wm = subprocess.Popen(['fluxbox'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            time.sleep(2)
        try:
            asyncio.run(asyncio.wait_for(_probe_trial(n, spec), PROBE_TRIAL_SEC + 60))
        except Exception as e:
            log(f'Probe {n} ({spec}) failed: {e!r}')
            logs.public('probe_trial', trial=n, how=spec.replace('+', '_'),
                        outcome='timeout' if isinstance(e, asyncio.TimeoutError) else chrome_cls(e))
        finally:
            if tz is None:
                os.environ.pop('TZ', None)
            else:
                os.environ['TZ'] = tz
            if wm:
                wm.terminate()
        with hold():
            _kill_stray_chrome()


def _handover_key():
    """A key only this run's jobs can derive (the `its` environment's runner token): the probe's session handover."""
    import hashlib
    return hashlib.sha256(f"its-probe-relay|{os.environ['GITHUB_RUN_ID']}|{os.environ['ITS_RUNNER_TOKEN']}".encode()).digest()


def _seal(key, nonce, data):
    import hashlib
    import hmac
    stream = b''.join(hashlib.sha256(key + nonce + i.to_bytes(4, 'big')).digest() for i in range(len(data) // 32 + 1))
    return bytes(a ^ b for a, b in zip(data, stream)), hmac.new(key, nonce + data, 'sha256').digest()


def probe_session():
    """its-probe.yml `relay`, on the solving runner: one real solve (get_calendar_url), its calendar URL sealed to this
    run's key and written to $GITHUB_OUTPUT `session` for the other runner's `probe_reuse`. Public: codes only."""
    import logs
    from config import STATE_DIR
    logs.setup(os.path.join(STATE_DIR, 'its_booking.log'))
    url = asyncio.run(get_calendar_url())
    logs.public('probe_session', ok=int(bool(url)), secs=last_solve['secs'], cls=last_solve['cls'], clicks=last_solve['clicks'])
    if url:
        ua = jar = ''
        with contextlib.suppress(OSError):
            ua = open(USER_AGENT_CACHE).read().strip()
        with contextlib.suppress(OSError):
            jar = open(bh.CALENDAR_COOKIES).read()
        nonce = os.urandom(16)
        body, tag = _seal(_handover_key(), nonce, f'{url}\n{ua}\n{jar}'.encode())
        with open(os.environ['GITHUB_OUTPUT'], 'a') as f:
            f.write(f'session={(nonce + tag + body).hex()}\n')
        _reuse(url, ua, 'local', jar)   # here first: the address that solved


def _reuse(url, ua, where, jar_text=''):
    """The session through the runner's own URL check and a scanner's first calendar read (next month), here; the
    first GET's status and where a 302 went (`to_*` codes), and with the solving Chrome's cookies (`jar_status`).
    Public: codes only."""
    from datetime import date, timedelta
    import logs
    import main
    if ua:   # the solving Chrome's UA, as the runner's curl replays it (USER_AGENT_CACHE)
        with open(USER_AGENT_CACHE, 'w') as f:
            f.write(ua + '\n')
    with open(CALENDAR_URL_CACHE, 'w') as f:
        f.write(url + '\n')
    if jar_text:   # its cookies where the URL check and seed_jar read them, as main.take_session leaves them
        with open(bh.CALENDAR_COOKIES, 'w') as f:
            f.write(jar_text)
    jar_status = None
    if jar_text:
        with bh.session_jar('reuse') as (jar, c):
            with open(jar, 'w') as f:
                f.write(jar_text)
            jar_status = c('GET', url, retry=False)[0]
    with bh.session_jar('reuse') as (jar, c):
        status, _body, loc = c('GET', url, retry=False)
    path = (loc or '').split('?')[0]
    to = ('none' if not loc else 'session_dead' if bh._is_session_dead(status, loc) else
          'to_calendar_apply' if path.endswith('/calendar_apply') else 'to_top' if path.rstrip('/').endswith('.jp') or path == '/'
          else 'to_other')
    _, check = main.check_cached_url()
    first = (date.today().replace(day=1) + timedelta(days=40)).replace(day=1).isoformat()
    with bh.session_jar('reuse') as (jar, c):
        opened, _auth, _s = bh._open_calendar_session(c, jar, url, first, '[reuse]', 'reuse', check_availability=False)
    logs.public('probe_reuse', how=where, ok=int(bool(check)), outcome=opened, status=status, why=to, jar_status=jar_status)


PROBE_GAP_SEC = 4      # between the dry run's requests (not inside the booking chain: steps 3-6 go back to back)
PROBE_MONTHS = 3


def _dry_run(url, ua, jar, where='remote'):
    """its-probe.yml `dryrun`: read-only on the live site, with the production functions and the handed-over session.
    Each of the next PROBE_MONTHS months through calendar_select: its cells read two ways (calendar_cells, any shape;
    _date_css_class, the scanner's), the coverage, the classes, the bookable dates. Then the soonest open date at any
    facility: _open_calendar_session, _select_date (the hotel list), and book_one_hotel(dry_run=True) on its first
    facility, which stops before step 7 (the hold). Public: counts and codes; the dates, classes and names private."""
    import logs
    from datetime import timedelta
    for path, text in ((bh.CALENDAR_COOKIES, jar), (bh.USER_AGENT_CACHE, ua + '\n' if ua else ''),
                       (CALENDAR_URL_CACHE, url + '\n')):
        if text:
            with open(path, 'w') as f:
                f.write(text)
    today = bh.tokyo_today()
    firsts, m = [], today.replace(day=1)
    for _ in range(PROBE_MONTHS):
        firsts.append(m.isoformat())
        m = (m + timedelta(days=32)).replace(day=1)
    open_dates, classes = [], {}
    with bh.session_jar('dryrun') as (jar_file, c):
        bh.seed_jar(jar_file)
        st, body, _loc = c('GET', url, retry=False)
        csrf, s_param = bh.ex(body, bh._CSRF_RE), bh.ex(body, bh._S_RE)
        if st != 200 or not s_param:
            logs.public('probe_dryrun', how=where, outcome='no_calendar', status=st)
            return
        for n, first in enumerate(firsts):
            time.sleep(PROBE_GAP_SEC)
            st, b, _ = bh._calendar_select(c, csrf, s_param, first, url)
            cells = {d: k for d, k in bh.calendar_cells(b).items() if d[:7] == first[:7]}
            read = {d: bh._date_css_class(b, d) for d in cells}
            match = sum(1 for d in cells if read[d] and read[d] == cells[d])
            hist = {}
            for d in cells:
                key = 'c_' + bh.cell_category(read[d] or cells[d])
                hist[key] = hist.get(key, 0) + 1
            bookable = sorted(d for d in cells if d >= today.isoformat() and bh.is_available(read[d]))
            open_dates += bookable
            classes.update(read)
            log(f'Dry run month {first[:7]}: status {st}, rendered {bh._month_rendered(st, b)}, {len(cells)} cells, '
                f'{match} read alike, classes {sorted(set(cells.values()))}, bookable {bookable}; '
                f'unread by the scanner: {[d for d in cells if cells[d] and not read[d]][:5]}')
            logs.public('probe_month', how=where, n=n, status=st, rendered=int(bh._month_rendered(st, b)),
                        cells=len(cells), read=sum(1 for d in cells if read[d]), match=match,
                        bookable=len(bookable), **hist)
        if not open_dates:
            logs.public('probe_dryrun', how=where, outcome='nothing_open', reached='none')
            return
        date = open_dates[0]
        tag, label = '[dryrun]', 'dryrun'
        time.sleep(PROBE_GAP_SEC)
        opened, auth, s_param = bh._open_calendar_session(c, jar_file, url, date, tag, label)
        if opened != 'ok':
            logs.public('probe_dryrun', how=where, outcome=f'open_{opened}', reached='step1')
            return
        time.sleep(PROBE_GAP_SEC)
        picked, hotels, auth = bh._select_date(c, date, auth, s_param, tag, label)
        log(f'Dry run {date}: hotel list {picked}: {[name for _, name in hotels]}')
        if picked != 'ok' or not hotels:
            logs.public('probe_dryrun', how=where, outcome=f'select_{picked}', reached='step2', hotels=len(hotels))
            return
        hotel_id, hotel = hotels[0]
        time.sleep(PROBE_GAP_SEC)
        reached = ['step2']
        result = bh.book_one_hotel(tag, c, date, s_param, auth, hotel_id, hotel, guests=bh.NUM_GUESTS,
                                   dry_run=True, reached=reached)
        steps = [r for r in reached if r.startswith('step')]
        rooms = next((int(r[6:]) for r in reached if r.startswith('rooms_')), 0)
        log(f'Dry run {date} at {hotel} (cell class {classes.get(date)!r}): {result!r}, reached {reached}')
        logs.public('probe_dryrun', how=where, outcome='stopped_before_hold' if result == 'dry_run'
                    else 'retry' if result == 'retry' else 'failed', reached=steps[-1], hotels=len(hotels), n=rooms,
                    tcls=bh.cell_category(classes.get(date, '')))


def probe_reuse(sealed):
    """its-probe.yml `relay`, on another runner (another address): the handed-over session read here (`_reuse`)."""
    import hmac
    import logs
    from config import STATE_DIR
    logs.setup(os.path.join(STATE_DIR, 'its_booking.log'))
    blob = bytes.fromhex(sealed)
    nonce, tag, body = blob[:16], blob[16:48], blob[48:]
    key = _handover_key()
    plain = _seal(key, nonce, body)[0]
    if not hmac.compare_digest(tag, _seal(key, nonce, plain)[1]):
        logs.public('probe_reuse', outcome='bad_seal')
        return
    url, ua, jar = (plain.decode().split('\n', 2) + ['', ''])[:3]
    _reuse(url, ua, 'remote', jar)
    if os.environ.get('ITS_PROBE_DRYRUN') == '1':
        _dry_run(url, ua, jar)


if __name__ == '__main__':
    if '--probe-session' in sys.argv:
        probe_session()
    elif '--probe-reuse' in sys.argv:
        probe_reuse(os.environ.get('SESSION', ''))
    elif '--probe' in sys.argv:
        probe(probe_specs(sys.argv[sys.argv.index('--probe') + 1:])
              or ['watch', 'legacy', 'cdp', 'x11', 'x11', 'cdp', 'legacy', 'watch'])
    else:
        asyncio.run(get_calendar_url())
