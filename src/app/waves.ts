import { bake } from '../render/surfBake.ts';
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

/** The same, with its light worked out as well. That takes a fifth of a second, so it belongs on another thread. */
export function lightWave(seed: number): SurfSheet {
  const sheet = drawWave(seed);
  sheet.baked = bake({ ...sheet.table, data: sheet.drawn, height: sheet.wave.height }, seed);
  return sheet;
}

/** What arrives from another thread is only the numbers. This makes it a wave again, the same to the last digit. */
export function revive(sheet: SurfSheet, wave?: SurfWave): SurfSheet {
  wave ??= Object.assign(Object.create(BreakingWave.prototype) as SurfWave, sheet.wave);
  return Object.assign(Object.create(SurfSheet.prototype) as SurfSheet, sheet, { wave });
}

/** Keeps the waves of this visit that are still needed, and has the next one made on another thread. */
export class Waves {
  private readonly kept = new Map<number, SurfWave>();
  /** What has come back from the other thread, by seed: the wave as it is drawn, and its light. */
  private readonly drawn = new Map<number, SurfSheet>();
  private readonly waiting = new Set<number>();
  private worker: Worker | null = null;
  private asked: number | null = null;
  private current = 0;

  constructor() {
    if (typeof Worker === 'undefined') return;
    this.worker = new Worker(new URL('./waveWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<{ seed: number; sheet: SurfSheet }>) => this.arrive(data.seed, data.sheet);
    this.worker.onerror = () => {
      // Without it the game still works. Each new wave then takes a moment, and so does its light.
      this.worker = null;
      this.waiting.clear();
      this.ask(this.current);
    };
  }

  /** The wave being surfed and the next one, as far as they are ready, for the picture to prepare as well. */
  get ready(): SurfSheet[] {
    return [this.current, this.asked].flatMap((seed) => (seed === null ? [] : this.drawn.get(seed) ?? []));
  }

  /** The wave of a seed, made on the spot if it has to be. Its light then follows. */
  get(seed: number): SurfWave {
    let wave = this.kept.get(seed);
    if (!wave) this.kept.set(seed, (wave = makeWave(seed)));
    this.current = seed;
    this.tidy();
    this.ask(seed);
    return wave;
  }

  /** Nothing is known yet about what comes after the current wave, as at the start of a visit. */
  forget(): void {
    this.asked = null;
    this.tidy();
  }

  /** Has this wave ready soon. Asking again for the same one does nothing. */
  prepare(seed: number): void {
    if (seed === this.asked || !this.worker) return;
    this.asked = seed;
    this.tidy();
    this.ask(seed);
  }

  private ask(seed: number): void {
    if (this.drawn.has(seed) || this.waiting.has(seed) || typeof Worker === 'undefined') return;
    this.waiting.add(seed);
    if (this.worker) this.worker.postMessage(seed);
    else setTimeout(() => this.arrive(seed, lightWave(seed)));
  }

  private arrive(seed: number, sheet: SurfSheet): void {
    this.waiting.delete(seed);
    if (!this.needs(seed)) return;
    // It may have been needed so soon that it was made here. Then only the picture's part is news.
    const drawn = revive(sheet, this.kept.get(seed));
    this.kept.set(seed, drawn.wave);
    this.drawn.set(seed, drawn);
  }

  /** The first one stays, because the ride behind the start screen comes before it. */
  private needs(seed: number): boolean {
    return seed === 0 || seed === this.current || seed === this.asked;
  }

  /** Lets go of waves that won't come back. */
  private tidy(): void {
    for (const seed of this.kept.keys()) {
      if (this.needs(seed)) continue;
      this.kept.delete(seed);
      this.drawn.delete(seed);
    }
  }
}
