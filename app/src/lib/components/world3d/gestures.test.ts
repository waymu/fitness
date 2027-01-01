import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHARGE_MS, HOLD_MS, attachGestures, type Cam, type Hold } from './gestures.ts';
import { TAP_MS } from '#lib/touch.ts';

// The island's finger as a state machine (node: an EventTarget for the scene and for the window, pointer events as
// plain events with the fields gestures.ts reads).
let win: EventTarget, el: EventTarget, now = 0, log: string[], off: () => void;
const cam: Cam = {
  pan: () => void log.push('pan'), zoom: () => void log.push('zoom'), fling: () => {}, touching: () => {},
  view: () => ({ camZ: 0, zoom: 1 }), go: () => {}
};
function ev(type: string, f: Record<string, unknown>): Event {
  const e = new Event(type, { cancelable: true });
  for (const [k, v] of Object.entries({ pointerType: 'touch', button: 0, timeStamp: now, target: null, ...f })) Object.defineProperty(e, k, { value: v });
  return e;
}
const down = (x: number, y: number, id = 1) => el.dispatchEvent(ev('pointerdown', { pointerId: id, clientX: x, clientY: y }));
const move = (x: number, y: number, id = 1) => win.dispatchEvent(ev('pointermove', { pointerId: id, clientX: x, clientY: y }));
const up = (x: number, y: number, id = 1) => win.dispatchEvent(ev('pointerup', { pointerId: id, clientX: x, clientY: y }));
/** A click after the lift: whether it got through (not swallowed). */
const click = () => el.dispatchEvent(ev('click', {}));
const wait = (ms: number) => ((now += ms), vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  win = new EventTarget();
  el = new EventTarget();
  vi.stubGlobal('window', win);
  vi.stubGlobal('Element', class {});
  log = [];
  const hold = (x: number): Hold | null => (x < 100 ? { charge: () => void log.push('charge'), fire: () => void log.push('fire') } : null);
  off = attachGestures(el as HTMLElement, cam, { enabled: () => true, top: () => 0, hold });
});
afterEach(() => {
  off();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a still hold (the snowball throw)', () => {
  it('fires at HOLD_MS after its charge, a jitter under the slop kept; no scroll, its click swallowed', () => {
    down(50, 50);
    wait(CHARGE_MS - 1);
    expect(log).toEqual([]);
    wait(1);
    expect(log).toEqual(['charge']);
    move(54, 53);
    wait(HOLD_MS - CHARGE_MS);
    expect(log).toEqual(['charge', 'fire']);
    // a drift after it never scrolls
    move(80, 120);
    up(80, 120);
    expect(log).toEqual(['charge', 'fire']);
    expect(click()).toBe(false);
  });

  it('a quick tap goes on as a tap, no charge flashed', () => {
    down(50, 50);
    wait(120);
    up(50, 50);
    wait(1000);
    expect(log).toEqual([]);
    expect(click()).toBe(true);
  });

  it('a scroll past the slop clears it', () => {
    down(50, 50);
    wait(200);
    move(50, 59);
    wait(1000);
    expect(log).toEqual(['charge']);
    move(50, 80);
    expect(log.at(-1)).toBe('pan');
  });

  it('a second finger clears it (a pinch)', () => {
    down(50, 50);
    wait(60);
    down(200, 200, 2);
    wait(1000);
    expect(log).toEqual([]);
  });

  it('a lift before HOLD_MS clears it', () => {
    down(50, 50);
    wait(300);
    up(50, 50);
    wait(1000);
    expect(log).toEqual(['charge']);
    expect(click()).toBe(true);
  });

  it('nothing where nothing holds: a long press there is nothing, as ever', () => {
    down(150, 50);
    wait(HOLD_MS + 200);
    up(150, 50);
    expect(log).toEqual([]);
    expect(click()).toBe(false);
  });
});

describe('a tap’s length', () => {
  it('a still press is a tap below TAP_MS; at TAP_MS its click is swallowed', () => {
    down(150, 50);
    wait(TAP_MS - 1);
    up(150, 50);
    expect(click()).toBe(true);
    down(150, 50);
    wait(TAP_MS);
    up(150, 50);
    expect(click()).toBe(false);
  });
});
