// balloon3d.ts: shot down, the balloon and the present on its string go at once, at the island's next frame (never a
// fade, never a fall of their own: the present that falls is SceneTaps'). critters.spec's "gone at once", timed here by
// the frames: the e2e's 300 ms on the macOS VM's wall clock measured the VM (the flake hunt, 12-19 and 12-24).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Texture, type Object3D } from 'three';
vi.mock('./props3d.ts', () => ({ islandProp: async () => null }));
vi.mock('./cards.ts', () => ({ softDisc: () => new Texture() }));
import { createBalloon3 } from './balloon3d.ts';
import { popFlight, setFlight } from '#lib/world/balloonFlight.ts';

describe('balloon3d.ts', () => {
  afterEach(() => setFlight(null));

  it('a popped balloon is gone at its next frame: its models, string and shadow (the root), and the e2e state', () => {
    const added: Object3D[] = [];
    const b = createBalloon3((o) => (added.push(o), () => {}), () => 3, () => {});
    setFlight({ x0: 0, x1: 400, z: 300, y: 200, ms: 22_000, ph: 0 });
    const t0 = performance.now();
    b.frame(t0 + 16);
    b.frame(t0 + 32);
    expect(b.shown()).toBe(true);
    expect(b.state()).toMatchObject({ model: 'balloon/0' });
    popFlight();
    b.frame(t0 + 48); // (one frame's step after the tap)
    expect(b.shown()).toBe(false);
    expect(added[0].visible).toBe(false);
    expect(b.state()).toBeNull();
    b.frame(t0 + 1000);
    expect(b.state()).toBeNull();
    b.dispose();
  });
});
