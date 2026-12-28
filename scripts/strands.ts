import { writeFileSync } from 'node:fs';
import { HEIGHT, TILE, TILES } from '../src/render/body/ponytail.ts';

/** Draw individual fibres from the bottom layer up. Store depth, direction across
 * the lock, pigment and coverage. The distance from the root is the row. */
export function drawStrands() {
  let seed = 891;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const pixels = new Uint8ClampedArray(TILE * TILES * HEIGHT * 4);
  // Dense roots, two body locks, broken ends, wisps, a single, coils and whiskers.
  for (const [tile, count] of [218, 91, 67, 34, 15, 1, 90, 5].entries()) {
    const coil = tile === 6;
    const single = count === 1;
    for (let i = 0; i < count; i++) {
      const centre = single ? 0 : (random() - 0.5) * 0.81;
      const group = Math.round(centre * 9);
      const phase = random() * 6.28;
      const start = single ? 0 : random() ** 2 * (tile === 0 ? 0.072 : 0.23);
      const end = single ? 1 : 0.998 - random() ** 2 * 0.27 - 0.16 * Math.abs(centre);
      const light = 48 + random() * 174 + 24 * Math.cos(group * 7.8);
      const depth = 60 + 180 * (i + 1) / count - 65 * Math.abs(centre);
      const width = single ? 13 : tile === 7 ? 3.9 : 0.55 + random() * 0.54;
      const curve = (t: number) => {
        const bent = Math.sin((coil ? 15 : 5) * t + phase);
        const bunch = Math.sin(group * 2.4 + (coil ? 11 : 4) * t);
        return TILE * (0.5 + centre * (0.94 - 0.27 * t * t)
          + (coil ? 0.07 : 0.022) * bunch + (0.02 + t * (coil ? 0.095 : 0.042)) * bent);
      };
      for (let y = Math.ceil(start * HEIGHT); y < end * HEIGHT; y++) {
        const t = y / HEIGHT;
        const x = curve(t);
        const slope = (curve(t + 0.002) - curve(t - 0.002)) / (0.004 * TILE);
        const taper = Math.min(1, (end - t) * 8, (t - start) * 26);
        for (let u = Math.max(0, Math.floor(x - width)); u <= Math.min(TILE - 1, x + width); u++) {
          const d = (u - x) / width;
          const alpha = Math.min(1, 1.65 * (1 - Math.abs(d))) * taper;
          if (alpha <= 0) continue;
          const o = 4 * (y * TILE * TILES + tile * TILE + u);
          // Premultiply so the gaps don't leave dark fringes in smaller mip levels.
          pixels[o] = pixels[o] * (1 - alpha) + alpha * (depth - 30 * d * d);
          pixels[o + 1] = pixels[o + 1] * (1 - alpha) + alpha * Math.max(0, Math.min(255, 128 + 71 * slope));
          pixels[o + 2] = pixels[o + 2] * (1 - alpha) + alpha * light;
          pixels[o + 3] = pixels[o + 3] * (1 - alpha) + alpha * 255;
        }
      }
    }
  }
  writeFileSync(new URL('../src/render/body/strands.rgba', import.meta.url), pixels);
}
