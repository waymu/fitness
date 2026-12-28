// A map's engine on its component (docs/design.md "Maps"; a trip's 日程 map, a trail's map, トレイル's 地図, 保存した場所's
// map), the lifecycle every one shares: what it shows (`mode`: the stub under mapStub(), loading till its style and a
// first tile are in), whether a tile has come, the engine once made (its chunk loaded: mapLoader; `make` given the
// engine's hooks for those two), `loading` for MapStatus, start() in the component's mount (once: the specs' view on
// window[name]) and destroy() with it. Call in a component's init. Each component keeps its props' sync to the engine.
import { mapStub } from '#lib/ui-state/testMode.ts';
import { mapLoader } from './cached.ts';
import type { EngineMode } from './gl.ts';
import type { MapMode } from './types.ts';

export class MapHost<M, E extends { destroy(): void }> {
  mode = $state<MapMode>(mapStub() ? 'stub' : 'loading');
  tiled = $state(false);
  engine = $state.raw<E | null>(null);
  #loader: ReturnType<typeof mapLoader>;
  #stop: (() => void) | null = null;

  /** `make`: the engine from its chunk, `on` its hooks for its mode and its first tile (null: no element to draw in yet). */
  constructor(load: () => Promise<M>, make: (chunk: M, on: { mode(m: EngineMode): void; tile(): void }) => E | null) {
    const on = { mode: (m: EngineMode) => void (this.mode = m), tile: () => void (this.tiled = true) };
    this.#loader = mapLoader(load, (chunk) => void (this.engine = make(chunk, on) ?? this.engine), { set: (m) => (this.mode = m), failed: () => this.mode === 'failed' });
  }

  /** MapStatus's loading note: the map on its way, or drawn with no tile yet. */
  get loading(): boolean {
    return this.mode === 'loading' || (this.mode === 'ready' && !this.tiled);
  }

  /** Load the engine and make the map (MapStatus's retry). */
  readonly draw = (): void => this.#loader.draw();

  /** Drawn now (not the stub), again once back online after a failure; `view` the specs' window[name]. Once. */
  start(name: string, view: unknown): void {
    this.#stop ??= this.#loader.start(this.mode === 'stub', name, view);
  }

  /** The view gone: nothing more drawn, the engine let go. */
  destroy(): void {
    this.#stop?.();
    this.engine?.destroy();
    this.engine = null;
  }
}
