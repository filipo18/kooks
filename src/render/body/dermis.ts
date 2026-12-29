import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';

/**
 * Diffuse light on a curved patch of skin. Integrate the cosine over a Gaussian
 * profile in each colour, with a wider spread in red. Rows are inverse radius,
 * from a flat cheek to a 3 mm fold. Columns run from backlit to facing the sun.
 */
function diffusion() {
  const width = 128, height = 32;
  const pixels = new Uint8Array(width * height * 4);
  for (let x = 0; x < width; x++) {
    const theta = Math.acos(2 * x / (width - 1) - 1);
    for (let y = 0; y < height; y++) {
      const curve = y / (height - 1) / 3;
      for (const [channel, sigma] of [2.4, 1.05, 0.55].entries()) {
        let light = 0, total = 0;
        for (let i = -12; i <= 12; i++) {
          const weight = Math.exp(-0.5 * (i / 4) ** 2);
          light += weight * Math.max(0, Math.cos(theta + i / 4 * curve * sigma));
          total += weight;
        }
        pixels[(y * width + x) * 4 + channel] = Math.round(255 * light / total);
      }
    }
  }
  return pixels;
}

/** Shallow pits with a raised rim. Wrap both the pits and their slopes across the tile. */
function pores() {
  const size = 128;
  const at = (x: number, y: number) => (x & 127) + (y & 127) * size;
  let seed = 93;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const height = new Float32Array(size * size);
  for (let i = 0; i < 1170; i++) {
    const x = random() * size, y = random() * size, r = 0.65 + random() * 1.3;
    for (let j = Math.floor(y) - 3; j <= y + 3; j++) for (let k = Math.floor(x) - 3; k <= x + 3; k++) {
      const d = ((j - y) ** 2 + (k - x) ** 2) / (r * r);
      height[at(k, j)] += Math.exp(-d) * (d - 0.87);
    }
  }
  const bytes = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = at(x, y) * 4;
    bytes[i] = 128 + 80 * (height[at(x - 1, y)] - height[at(x + 1, y)]);
    bytes[i + 1] = 128 + 80 * (height[at(x, y - 1)] - height[at(x, y + 1)]);
    bytes[i + 2] = 128 + 125 * height[at(x, y)];
    bytes[i + 3] = 128 + 190 * (random() - 0.5) - 110 * height[at(x, y)];
  }
  return new Uint8Array(bytes.buffer);
}

const spread = diffusion(), grain = pores();

export function skinDetails() {
  const scatter = new DataTexture(spread, 128, 32);
  scatter.magFilter = scatter.minFilter = LinearFilter;
  scatter.needsUpdate = true;
  const detail = new DataTexture(grain, 128, 128);
  detail.wrapS = detail.wrapT = RepeatWrapping;
  detail.magFilter = LinearFilter;
  detail.minFilter = LinearMipmapLinearFilter;
  detail.generateMipmaps = true;
  detail.needsUpdate = true;
  return { scatter, detail };
}
