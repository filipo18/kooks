import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace } from 'three';

/** Repeatable noise, so every visit looks the same. */
function noise(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/**
 * A square of small waves that repeats without a seam. Built from sine waves that each fit the
 * square a whole number of times.
 */
function ripples(size: number, waves: number, low: number, high: number, seed: number): Float32Array {
  const next = noise(seed);
  const field = new Float32Array(size * size);
  for (let w = 0; w < waves; w++) {
    const reach = low + (high - low) * next() ** 1.6;
    // Mostly one way, as wind makes them, with some scatter.
    const heading = 0.5 + (next() - 0.5) * 2.2;
    const kx = Math.round(reach * Math.cos(heading));
    const ky = Math.round(reach * Math.sin(heading));
    if (kx === 0 && ky === 0) continue;
    const height = 1 / Math.hypot(kx, ky) ** 0.9;
    const phase = next() * Math.PI * 2;
    const [sx, cx, sy, cy] = [0, 0, 0, 0].map(() => new Float32Array(size));
    for (let i = 0; i < size; i++) {
      const at = (i / size) * Math.PI * 2;
      sx[i] = Math.sin(kx * at + phase);
      cx[i] = Math.cos(kx * at + phase);
      sy[i] = Math.sin(ky * at);
      cy[i] = Math.cos(ky * at);
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) field[y * size + x] += height * (sx[x] * cy[y] + cx[x] * sy[y]);
    }
  }
  let most = 0;
  for (const v of field) most = Math.max(most, Math.abs(v));
  for (let i = 0; i < field.length; i++) field[i] /= most;
  return field;
}

function texture(data: Uint8Array, size: number, colour: boolean): DataTexture {
  const t = new DataTexture(data, size, size, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (colour) t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** The close-up water: colour with light crests and flecks, and the bumps that catch the sun. */
export function waterTextures(size = 512) {
  const field = ripples(size, 46, 2, 26, 11);
  const flecks = ripples(size, 34, 14, 60, 23);
  const colour = new Uint8Array(size * size * 4);
  const bumps = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => field[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const h = field[i];
      const crest = Math.max(0, h) ** 1.5;
      const fleck = h > 0.18 && flecks[i] > 0.42 ? Math.min(1, (flecks[i] - 0.42) * 5) * 0.75 : 0;
      const mix = (deep: number, light: number) => {
        const base = deep + (light - deep) * Math.min(1, 0.22 + 0.55 * (h * 0.5 + 0.5) + 0.5 * crest);
        return Math.round(base + (238 - base) * fleck);
      };
      colour.set([mix(4, 46), mix(58, 150), mix(84, 160), 255], i * 4);
      const dx = (at(x - 1, y) - at(x + 1, y)) * 9;
      const dy = (at(x, y - 1) - at(x, y + 1)) * 9;
      const size3 = Math.hypot(dx, dy, 1);
      bumps.set([(dx / size3) * 127 + 128, (dy / size3) * 127 + 128, (1 / size3) * 127 + 128, 255], i * 4);
    }
  }
  return { colour: texture(colour, size, true), bumps: texture(bumps, size, false) };
}

/** Large soft patches, as gusts and clouds make, so the repeat in the close-up water doesn't show. */
export function patchTexture(size = 128): DataTexture {
  const field = ripples(size, 18, 1, 6, 5);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < field.length; i++) {
    const v = Math.round(255 * Math.min(1, Math.max(0, 0.5 + 0.8 * field[i])));
    data.set([v, v, v, 255], i * 4);
  }
  return texture(data, size, true);
}

/** White froth on a clear background, for the wake. */
export function foamTexture(size = 256): DataTexture {
  const a = ripples(size, 40, 3, 22, 31);
  const b = ripples(size, 40, 8, 48, 37);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < a.length; i++) {
    const v = Math.min(1, Math.max(0, 0.55 + 1.1 * a[i] + 1.3 * b[i]));
    data.set([255, 255, 255, Math.round(255 * v)], i * 4);
  }
  return texture(data, size, true);
}

function canvas(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  draw(el.getContext('2d')!);
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export const SKY = { top: '#2f7fb5', middle: '#8fc3d8', horizon: '#dcebe6' };

export const skyTexture = () =>
  canvas(4, 512, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, SKY.top);
    g.addColorStop(0.36, SKY.middle);
    g.addColorStop(0.5, SKY.horizon);
    g.addColorStop(0.52, '#4f8a96');
    g.addColorStop(1, '#0d4a5e');
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 512);
  });

export const dropTexture = () =>
  canvas(32, 32, (c) => {
    const g = c.createRadialGradient(16, 16, 2, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.75)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);
  });
