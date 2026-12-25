// The critters on the 3D island never pop (the user: "they'll suddenly flash in and flash out. They should fade in,
// and fade out, and swim away fast with a wiggle if escaping. They should also nudge the ball when being baited";
// docs/design.md "Fishing"): a fish's shadow and a bug fade in where they come (an opacity ramp and a slight scale-up,
// world3d/things.ts) and out where they go; they move smoothly (no jump between frames, glide.ts); my cast's fish turns
// to the float and each nibble is its nose touching it; scared, it darts off fast and fades as it goes. The game's state
// says where each model is (__world3d.where: its spot, its fade, its scale), sampled every frame in the page.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { castIn, float, is3d, w3 } from './island.ts';

test.use({ viewport: { width: 393, height: 852 } });

type Sample = { t: number; x: number; z: number; fade: number; scale: number; hidden: boolean } | null;
type Fx3 = { log(): { kind: string; t: number; size?: number }[] };

/** The id of the first model `prefix`N there is (polled). */
async function modelId(page: Page, prefix: string): Promise<string> {
  const find = () => w3(page, new Function('w', `for (let n = 0; n < 400; n++) if (w.where('${prefix}' + n)) return '${prefix}' + n; return null;`) as (w: unknown) => string | null);
  await expect.poll(find, { timeout: 30_000, message: `a model ${prefix}N` }).not.toBeNull();
  return (await find())!;
}

/** The first model `prefix`N's spot, fade and scale every frame from the frame it comes for `ms` after, sampled in the
 *  page from its start (called before the page opens; the returned function waits for the samples). Not from after
 *  is3d's loaded(): the island's models can be in before it (the KTX2 textures read back), a fish ~0.77 faded in by
 *  then on a busy runner; a poll from the test found it late too. */
async function sampleFirst(page: Page, prefix: string, ms: number): Promise<() => Promise<Sample[]>> {
  await page.addInitScript(([prefix, ms]) => {
    type W = { where(id: string): { x: number; z: number; fade: number; scale: number; hidden: boolean } | null; stats(): { frames: number; at: number } };
    const g = window as unknown as { __world3d?: W; __first?: { out: unknown[]; done: boolean; error?: string } };
    const box = (g.__first = { out: [] as unknown[], done: false } as { out: unknown[]; done: boolean; error?: string });
    const start = performance.now();
    let id: string | null = null, t0 = 0, drawn = -1;
    const frame = () => {
      const w = g.__world3d;
      if (!id) {
        for (let n = 0; w && n < 400 && !id; n++) if (w.where(prefix + n)) id = prefix + n;
        if (!id) return performance.now() - start > 60_000 ? ((box.error = `no model ${prefix}N`), (box.done = true)) : void requestAnimationFrame(frame);
        t0 = w!.stats().at;
      }
      // (the engine's frame time, not this callback's: a busy runner's ticks put them a tick apart, a speed off by it)
      const p = w!.where(id), st = w!.stats(), n = st.frames;
      if (n !== drawn) box.out.push(p && { t: st.at - t0, x: p.x, z: p.z, fade: p.fade, scale: p.scale, hidden: p.hidden });
      drawn = n;
      if (st.at - t0 < ms) requestAnimationFrame(frame);
      else box.done = true;
    };
    requestAnimationFrame(frame);
  }, [prefix, ms] as const);
  return async () => {
    await page.waitForFunction(() => (window as unknown as { __first?: { done: boolean } }).__first?.done, null, { timeout: 90_000 });
    const box = await page.evaluate(() => (window as unknown as { __first: { out: Sample[]; error?: string } }).__first);
    if (box.error) throw new Error(box.error);
    return box.out;
  };
}

/** `id`'s state now (its spot, fade and scale; null: not there): polled for an end state, never a frame count. */
const whereOf = (page: Page, id: string) => w3(page, new Function('w', `return w.where('${id}');`) as (w: unknown) => { fade: number; scale: number } | null);

/** A ramp: from under `lo` to over `hi` (or back), through at least `n` frames between. */
const ramps = (fades: number[], n = 3) => fades.filter((f) => f > 0.05 && f < 0.95).length >= n;

test('a fish shadow fades in where it comes and swims smoothly: never a jump between frames', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: frame-by-frame smoothness, and drawn under software GL the ambience runs at 2 frames a second' } }, async ({ page }) => {
  const first = await sampleFirst(page, 'fish-sea-', 4000);
  await page.goto(`?demo&visitor=none&critter=fish&date=${PINNED_DATE}`);
  expect(await is3d(page)).toBe(true);
  const s = await first();
  const shown = s.filter((p): p is NonNullable<Sample> => !!p && !p.hidden);
  // faded in: from (nearly) nothing to whole, a slight scale-up with it (the ramp's frames and its rate:
  // world3d/things.fade.test.ts; frame by frame here it hung on the page's cadence: a loaded Mac's few frames ended the
  // window mid-fade, review T3-15)
  expect(shown[0].fade).toBeLessThan(0.75);
  // (the scale-up in step with the fade, things.ts 85% at nothing: under 0.75 faded in is under 0.97 scaled; 0.95 asked
  // for under 0.67, so a first frame a loaded runner showed 0.69 in, within the fade's own allowance, failed it)
  expect(shown[0].scale).toBeLessThan(0.97);
  const id = await modelId(page, 'fish-sea-');
  await expect.poll(() => whereOf(page, id), { timeout: 15_000 }).toMatchObject({ fade: 1, scale: expect.closeTo(1, 2) });
  // it swims (moved; its glides' smoothness at any frame rate: island/critterPath.test.ts)
  expect(Math.hypot(shown.at(-1)!.x - shown[0].x, shown.at(-1)!.z - shown[0].z)).toBeGreaterThan(2);
});

// A fish's model stands by its nose, its middle in its water: the water's height is its middle's. A sea fish off the
// back beach beside the clifftop, facing the cliff (its nose over the clifftop's stream tier, 40.7 up), was drawn in
// the sky till its first swim, then dropped to the sea in one frame (the user's world, 2026-11-16). The hook's dice
// seeded `c32` (critters.svelte.ts `&dice=`): its fish comes at one spot off the back beach by the left-hand cliff,
// facing it, and holds it (ambient life off's `swim=still`).
test("a sea fish facing the cliff stays in the sea: every frame from its first under the sea's surface", { tag: '@logic' }, async ({ page }) => {
  await page.addInitScript(() => {
    type W = { where(id: string): { x: number; y: number; z: number } | null; water(x: number, z: number): [number, number]; stats(): { frames: number; at: number }; go(z: number, k: number, x: number): void; client(x: number, z: number): [number, number]; view(): { camZ: number } };
    const g = window as unknown as { __world3d?: W; __ys: [number, number][]; __done?: boolean };
    g.__ys = [];
    let drawn = -1, t0 = 0, moved = false;
    // every frame drawn from its first for 3 s (past its first swims; the engine's frame time): its height, and the
    // water's at its nose (where its model stands); __done once done. Stepped by its own rAF from the page's start, not
    // by the test's waitForFunction: that starts once the goto's load has fired, which WebKit holds for the dynamic
    // imports in flight, and where that was late (a slow runner) the hook's fish came with the camera not yet moved, at
    // another spot (the tier's 'its nose over the clifftop', -0.3: the sea's, run 51560964813)
    const step = () => {
      const w = g.__world3d, p = w?.where('fish-sea-1'), st = w?.stats();
      // (the camera on the back beach's left end from the first frame: the hook's fish comes in view)
      if (w && st && st.frames > 0 && !moved) {
        moved = true;
        let best: [number, number] | null = null;
        for (let z = 900; z <= 1700; z += 20) {
          w.go(z, 1.8, -60);
          const d = Math.abs(w.client(-60, 1560)[1] - innerHeight * 0.55);
          if (!best || d < best[1]) best = [w.view().camZ, d];
        }
        w.go(best![0], 1.8, -60);
      }
      if (p && st && (p.x || p.z) && st.frames !== drawn) {
        g.__ys.push([p.y, w!.water(p.x, -p.z)[0]]);
        t0 ||= st.at;
        drawn = st.frames;
      }
      if (t0 && st!.at - t0 >= 3000) g.__done = true;
      else requestAnimationFrame(step);
    };
    step();
  });
  await page.goto(`?demo&visitor=none&critter=fish&coast=back&dice=c32&date=${PINNED_DATE}`);
  await page.waitForFunction(() => (window as unknown as { __done?: boolean }).__done, null, { timeout: 30_000 });
  expect(await is3d(page)).toBe(true);
  const ys = await page.evaluate(() => (window as unknown as { __ys: [number, number][] }).__ys);
  const sea = await page.evaluate(() => (window as unknown as { __world3d: { water(x: number, z: number): [number, number] } }).__world3d.water(0, 2000)[0]);
  // (the case: its nose over the clifftop's water)
  expect(ys[0][1], 'its nose over the clifftop').toBeGreaterThan(sea + 20);
  // every frame in the sea: under its surface, 2.5 under it or over the seabed
  for (const [y] of ys) {
    expect(y).toBeLessThanOrEqual(sea);
    expect(y).toBeGreaterThan(sea - 2.6);
  }
});

// The same in fresh water: a river's and a pond's fish in theirs, at the water's height at its middle every frame, its
// nose over a bank or not (it jumped ~3.5 u as its nose crossed one).
for (const water of ['river', 'pond'] as const)
  test(`a ${water} fish at its water's height, read at its middle, every frame`, { tag: '@logic' }, async ({ page }) => {
    await page.addInitScript(() => {
      type W = { where(id: string): { x: number; y: number; z: number } | null; water(x: number, z: number): [number, number]; stats(): { frames: number; at: number } };
      const g = window as unknown as { __world3d?: W; __fish?: { fish(): { id: string; x: number; z: number }[] }; __ys: [number, number][]; __step(): boolean };
      g.__ys = [];
      let drawn = -1, t0 = 0;
      g.__step = () => {
        const w = g.__world3d, f = g.__fish?.fish()[0], p = f && w?.where(f.id), st = w?.stats();
        // (its height, and the water's at its middle)
        if (f && p && st && (p.x || p.z) && st.frames !== drawn) {
          g.__ys.push([p.y, w!.water(f.x, f.z)[0]]);
          t0 ||= st.at;
          drawn = st.frames;
        }
        return !!t0 && st!.at - t0 >= 4000;
      };
    });
    await page.goto(`?demo&visitor=none&critter=${water}&date=${PINNED_DATE}`);
    await page.waitForFunction(() => (window as unknown as { __step(): boolean }).__step(), null, { polling: 'raf', timeout: 30_000 });
    expect(await is3d(page)).toBe(true);
    const ys = await page.evaluate(() => (window as unknown as { __ys: [number, number][] }).__ys);
    expect(ys.length).toBeGreaterThan(5);
    for (const [y, top] of ys) {
      expect(y).toBeLessThanOrEqual(top + 0.01);
      expect(y).toBeGreaterThan(top - 2.6);
    }
  });

/** The fishing flow up to my float waiting on the water, the fish swimming up to it (fishing3d.spec's start). */
async function castAtFish(page: Page): Promise<string> {
  // (till a shadow notices the float: the one shadow wanders, and on a loaded runner it had swum out of NOTICE_U before
  // the float landed, so it waited 15 s for a bite that never came, 1 in 3 in the macOS hunt, 12-10. What these tests
  // watch begins at the notice, so a cast nothing noticed is cast again, from a fresh island)
  for (let i = 0; ; i++) {
    await page.goto(`?demo&visitor=none&critter=fish&date=${PINNED_DATE}`);
    expect(await is3d(page)).toBe(true);
    const id = await modelId(page, 'fish-sea-');
    // my villager on the beach by the shadow (NH casts from where it stands), and a tap by it
    await castIn(page, 'sea');
    await expect.poll(() => float(page), { timeout: 5000 }).toBe('wait');
    const noticed = () => page.evaluate(() => !!(window as unknown as { __fish: { line(): { fish: string | null } | null } }).__fish.line()?.fish);
    if (await expect.poll(noticed, { timeout: 8000 }).toBe(true).then(() => true, () => i === 2)) return id;
  }
}

test('baited: the fish turns to the float, and each nibble is its nose touching it (backed off between)', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: a nibble (the nose at the float for ~250 ms) sampled frame by frame, which a software-GL frame of 0.5–1 s can’t show' } }, async ({ page }) => {
  test.setTimeout(120_000);
  // (a fish may bite without a nibble, as in NH: then once more)
  for (let i = 0; ; i++) if ((await baited(page)) || i === 3) break;
});

/** One cast's nibbles checked; false when the fish bit with none. */
async function baited(page: Page): Promise<boolean> {
  const id = await castAtFish(page);
  // every frame till the bite: the nose (the model's spot: the shadow's head) to the float, and the nibbles' times
  const s = await page.evaluate((id) => new Promise<{ t: number; d: number }[]>((ok) => {
    const w = (window as unknown as { __world3d: { where(id: string): { x: number; z: number; hidden: boolean } | null; stats(): { frames: number } } }).__world3d;
    const out: { t: number; d: number }[] = [];
    let drawn = -1;
    const frame = () => {
      const f = w.where(id), b = w.where('bobber'), n = w.stats().frames, fresh = n !== drawn;
      drawn = n;
      if (fresh && f && b && !f.hidden && !b.hidden) out.push({ t: performance.now(), d: Math.hypot(f.x - b.x, f.z - b.z) });
      const l = (window as unknown as { __fish: { line(): { under: boolean } | null } }).__fish.line();
      if (!l || l.under) ok(out);
      else requestAnimationFrame(frame);
    };
    frame();
  }), id);
  const nibbles = await page.evaluate(() => (window as unknown as { __fx3: Fx3 }).__fx3.log().filter((e) => e.kind === 'ripple' && e.size === 0.7).map((e) => e.t));
  if (!nibbles.length) return false;
  // (each nibble's nose on the float a quarter into its NIBBLE_MS: island/critterMotion3d.nibble.test.ts, a function of
  // time; read here from drawn frames it hung on the page's cadence, review T3-15)
  // and between them backed off a little (not glued to it), never far (it stays with the float)
  const settled = s.filter((p) => p.t > nibbles[0] + 450 && nibbles.every((n) => p.t < n - 30 || p.t > n + 450)).map((p) => p.d);
  if (settled.length) {
    expect(Math.max(...settled)).toBeGreaterThan(1.5);
    expect(Math.max(...settled)).toBeLessThan(6);
  }
  return true;
}

test('a missed bite: the fish darts away fast with a wiggle, fading as it goes', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: frame-by-frame smoothness, and drawn under software GL the ambience runs at 2 frames a second' } }, async ({ page }) => {
  test.setTimeout(90_000); // (castAtFish: up to three casts)
  const id = await castAtFish(page);
  // no tap: once the bite's window is over it's scared off (the float back up, waiting: NH). Every frame from the first
  // after the bite, watched in the page from before it (a poll here for the bite, then a look a round trip later, came
  // after its window on a loaded runner: no bite frame left to start from)
  const { bit, s } = await page.evaluate(([id, ms]) => new Promise<{ bit: boolean; s: Sample[] }>((ok) => {
    const w = (window as unknown as { __world3d: { where(id: string): { x: number; z: number; fade: number; scale: number; hidden: boolean } | null; stats(): { frames: number } } }).__world3d;
    const under = () => !!(window as unknown as { __fish: { line(): { under: boolean } | null } }).__fish.line()?.under;
    const out: Sample[] = [], t0 = performance.now();
    let drawn = -1, bit = false, off = 0;
    const frame = () => {
      const n = w.stats().frames, now = performance.now();
      if (!off && under()) bit = true;
      else if (bit) off ||= now;
      if (off && n !== drawn) {
        const p = w.where(id);
        out.push(p && { t: now - off, x: p.x, z: p.z, fade: p.fade, scale: p.scale, hidden: p.hidden });
      }
      drawn = n;
      if (off ? now - off < ms : now - t0 < 15_000) requestAnimationFrame(frame);
      else ok({ bit, s: out });
    };
    frame();
  }), [id, 3400] as const);
  expect(bit, 'a bite').toBe(true);
  const seen = s.filter((p): p is NonNullable<Sample> => !!p);
  // whole as it darts off; it fades out over frames (not gone in one), and is gone in the end
  expect(seen[0].fade).toBeGreaterThan(0.6);
  expect(ramps(seen.map((p) => p.fade))).toBe(true);
  await expect.poll(async () => (await whereOf(page, id))?.fade ?? 0, { timeout: 15_000 }).toBe(0);
  // away: half its run (40 u) at least while it's seen. How fast (over 30 u/s while it fades) and how smoothly (never a
  // jump between frames), at the game's frame rates: island/critterMotion3d.test.ts. Read here off drawn frames, the
  // speed hung on the page's cadence (the fade steps at most 90 ms a frame, the dart keeps time: a loaded runner's slow
  // frames stretched the seen part past it, 23 u/s at 3 a second)
  const left = seen.filter((p) => p.fade > 0), [a, b] = [left[0], left.at(-1)!];
  expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(20);
});

test('a bug fades in where it comes, moves smoothly, and fades out where it goes (never popped)', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: frame-by-frame smoothness, and drawn under software GL the ambience runs at 2 frames a second' } }, async ({ page }) => {
  const first = await sampleFirst(page, 'bug-', 2500);
  await page.goto('?demo&visitor=none&critter=common-butterfly&date=2026-05-04T11:00');
  expect(await is3d(page)).toBe(true);
  const s = await first();
  const id = await modelId(page, 'bug-');
  const shown = s.filter((p): p is NonNullable<Sample> => !!p && !p.hidden);
  // (as the fish's: the ramp and the moves at any frame rate in things.fade.test.ts and critterPath.test.ts, T3-15)
  expect(shown[0].fade).toBeLessThan(0.75);
  expect(shown[0].scale).toBeLessThan(0.97); // (in step with its fade, as the fish's)
  await expect.poll(() => whereOf(page, id), { timeout: 15_000 }).toMatchObject({ fade: 1 });
  // netted (a tap on it where it's drawn): gone from the island, its model faded out
  const [bx, by] = await w3(page, new Function('w', `return w.modelAt('${id}');`) as (w: unknown) => number[]);
  await page.mouse.click(bx, by);
  // (its fade out over frames is things.fade.test.ts's: here its frames depend on the page's cadence and on where it
  // flies, one gone out of view finishing at once, fadeStep `away`: red in the gate's Linux WebKit, 7f427139f)
  await expect.poll(async () => (await whereOf(page, id))?.fade ?? 0, { timeout: 15_000 }).toBe(0);
});
