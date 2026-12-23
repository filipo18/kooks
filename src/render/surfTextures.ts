import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three';

/** Everything drawn on the water repeats within this many metres, so far from the start the numbers stay exact. */
export const REPEAT = 51.2;

/** Repeatable noise, so every visit looks the same. */
function noise(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** For each spot: how close it is to the line between its two nearest dots. 1 on the line, 0 in the middle of a cell. */
function cells(size: number, count: number, width: number, bend: Float32Array, bent: number, seed: number): Float32Array {
  const next = noise(seed);
  const dots = Float32Array.from({ length: count * count * 2 }, next);
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = y * size + x;
      const u = (x / size) * count + bent * bend[at];
      const v = (y / size) * count + bent * bend[((y + (size >> 1)) % size) * size + ((x + (size >> 2)) % size)];
      const [cx, cy] = [Math.floor(u), Math.floor(v)];
      let [first, second] = [9, 9];
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const dot = (((cy + j + count) % count) * count + ((cx + i + count) % count)) * 2;
          const away = Math.hypot(cx + i + dots[dot] - u, cy + j + dots[dot + 1] - v);
          if (away < first) [first, second] = [away, first];
          else if (away < second) second = away;
        }
      }
      out[at] = Math.max(0, 1 - (second - first) / width);
    }
  }
  return out;
}

/** Smooth lumps that repeat without a seam, about -1 to 1. */
function lumps(size: number, count: number, seed: number): Float32Array {
  const next = noise(seed);
  const out = new Float32Array(size * size);
  let share = 0.62;
  for (let c = count; c <= size / 4 && share > 0.03; c *= 2, share *= 0.56) {
    const grid = Float32Array.from({ length: c * c }, () => next() * 2 - 1);
    for (let y = 0; y < size; y++) {
      const v = (y / size) * c;
      const j = Math.floor(v);
      const fy = (v - j) ** 2 * (3 - 2 * (v - j));
      for (let x = 0; x < size; x++) {
        const u = (x / size) * c;
        const i = Math.floor(u);
        const fx = (u - i) ** 2 * (3 - 2 * (u - i));
        const g = (a: number, b: number) => grid[(b % c) * c + (a % c)];
        const top = g(i, j) + (g(i + 1, j) - g(i, j)) * fx;
        const low = g(i, j + 1) + (g(i + 1, j + 1) - g(i, j + 1)) * fx;
        out[y * size + x] += share * (top + (low - top) * fy);
      }
    }
  }
  return out;
}

/**
 * One picture that all the water is made of: a net of foam lines, smooth lumps, and the two slopes of small ripples.
 * Red, green, then blue and alpha with 0.5 for level.
 */
export function surfTexture(size = 512): DataTexture {
  const bend = lumps(size, 6, 7);
  const wide = cells(size, 9, 0.2, bend, 0.9, 19);
  const small = cells(size, 24, 0.3, bend, 1.3, 43);
  const lump = lumps(size, 8, 3);
  const data = new Uint8Array(size * size * 4);
  const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = y * size + x;
      const net = Math.max(wide[at] ** 1.3, 0.6 * small[at] * (0.6 + 0.6 * lump[at]));
      const sx = lump[y * size + ((x + 1) % size)] - lump[y * size + ((x + size - 1) % size)];
      const sy = lump[((y + 1) % size) * size + x] - lump[((y + size - 1) % size) * size + x];
      data.set([byte(net * (0.75 + 0.6 * bend[at])), byte(0.5 + 0.7 * lump[at]), byte(0.5 + 4.5 * sx), byte(0.5 + 4.5 * sy)], at * 4);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
