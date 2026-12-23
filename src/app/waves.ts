import { SurfSheet } from '../render/surfSheet.ts';
import { BreakingWave } from '../sim/surf/breakWave.ts';
import { makeWave, type SurfWave } from '../sim/surf/wave.ts';

/** A wave and what the picture needs to know about it. Together they take 50 ms and more to make. */
export function drawWave(seed: number): SurfSheet {
  const wave = makeWave(seed);
  wave.begin(0);
  return new SurfSheet(wave, 0);
}

/** The memory behind every table of a wave, which can be handed over whole instead of copied. */
export function partsOf(sheet: SurfSheet): ArrayBuffer[] {
  const parts = new Set<ArrayBuffer>();
  const seen = new Set<unknown>();
  const look = (thing: unknown) => {
    if (typeof thing !== 'object' || thing === null || seen.has(thing)) return;
    seen.add(thing);
    if (ArrayBuffer.isView(thing)) parts.add(thing.buffer as ArrayBuffer);
    else Object.values(thing).forEach(look);
  };
  look(sheet);
  return [...parts];
}

/** What arrives from another thread is only the numbers. This makes it a wave again, the same to the last digit. */
export function revive(sheet: SurfSheet): SurfSheet {
  const wave = Object.assign(Object.create(BreakingWave.prototype) as SurfWave, sheet.wave);
  return Object.assign(Object.create(SurfSheet.prototype) as SurfSheet, sheet, { wave });
}

/** Keeps the waves of this visit that are still needed, and has the next one made on another thread. */
export class Waves {
  /** The next wave, for the picture to prepare as well. */
  ready: SurfSheet | null = null;
  private readonly kept = new Map<number, SurfWave>();
  private worker: Worker | null = null;
  private asked: number | null = null;
  private current = 0;

  constructor() {
    if (typeof Worker === 'undefined') return;
    this.worker = new Worker(new URL('./waveWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<{ seed: number; sheet: SurfSheet }>) => {
      // It may have been needed so soon that it was made here.
      if (data.seed !== this.asked || this.kept.has(data.seed)) return;
      this.ready = revive(data.sheet);
      this.kept.set(data.seed, this.ready.wave);
    };
    // Without it the game still works. Each new wave then takes a moment.
    this.worker.onerror = () => (this.worker = null);
  }

  /** The wave of a seed, made on the spot if it has to be. */
  get(seed: number): SurfWave {
    let wave = this.kept.get(seed);
    if (!wave) this.kept.set(seed, (wave = makeWave(seed)));
    this.current = seed;
    this.tidy();
    return wave;
  }

  /** Has this wave ready soon. Asking again for the same one does nothing. */
  prepare(seed: number): void {
    if (seed === this.asked || !this.worker) return;
    this.asked = seed;
    this.ready = null;
    this.tidy();
    if (!this.kept.has(seed)) this.worker.postMessage(seed);
  }

  /** Lets go of waves that won't come back. The first one stays, because the ride behind the start screen comes before it. */
  private tidy(): void {
    for (const seed of this.kept.keys()) if (seed !== 0 && seed !== this.current && seed !== this.asked) this.kept.delete(seed);
  }
}
