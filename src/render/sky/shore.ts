import type { BreakId } from '../../sim/surf/breaks.ts';

// Only used by makeSky. Paint from the far ridges down to the tide line, in the same linear light as the photo.
type RGB = [number, number, number];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const fade = (t: number) => t * t * (3 - 2 * t);
const ramp = (t: number) => fade(Math.max(0, Math.min(1, t)));
export function hash(x: number, y: number) {
  let n = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

export function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y);
  const a = fade(x - i), b = fade(y - j);
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b);
}

function hills(x: number, y: number) {
  let value = 0;
  for (let scale = 1; scale < 96; scale *= 2.1) value += (noise(x * scale, y * scale) - 0.5) / scale;
  return value;
}

export function shore(sky: Float32Array, wide: number, tall: number, place: BreakId) {
  const island = place === 'shelf', storm = place === 'widow', dunes = place === 'nursery';
  const end = island ? 2.17 : storm ? 2.11 : dunes ? 2.14 : 2.29;
  const row = (up: number) => Math.round(tall * Math.sqrt(Math.max(0, up) * 2 / Math.PI));
  const angles = Array.from({ length: tall }, (_, i) => ((i + 0.5) / tall) ** 2 * Math.PI / 2);
  const across = (turn: number) => Math.round((turn / (2 * Math.PI) + 0.5) * wide);
  const tint = (i: number, j: number, rgb: RGB, light: number, air: number) => {
    const at = (j * wide + i) * 3;
    for (let k = 0; k < 3; k++) sky[at + k] = mix(rgb[k] * light, sky[at + k], air);
  };

  // Each ridge has its own skyline. The nearer spurs catch the low sun on the seaward side.
  for (let layer = 0; layer < 3; layer++) {
    for (let i = across(-end - 0.09); i < across(end); i++) {
      const turn = ((i + 0.5) / wide - 0.5) * 2 * Math.PI;
      const x = Math.abs(turn);
      const left = end - x - layer * 0.066;
      const ridge = hills(turn * (4 + 2 * layer), 11 + layer * 2.8);
      let high = (0.17 + 0.14 * ridge) * ramp(left / 0.64);
      if (island) {
        const peak = Math.exp(-(((x - 1.74 + 0.1 * layer) / 0.22) ** 2));
        high = (0.045 + 0.2 * peak + 0.13 * ridge + 0.024 * hills(39 * turn, 3.8)) * ramp(left / 0.19);
      }
      if (storm) high = (0.21 + 0.13 * ridge + 0.035 * hills(24 * turn, layer + 1.5)) * ramp(left / 0.035);
      if (dunes) high = (0.061 + 0.048 * ridge) * ramp(left / 0.33);
      high *= [1, 0.70, 0.41][layer];
      const air = (dunes ? 0.68 : storm ? 0.36 : 0.38) - layer * (dunes ? 0.11 : 0.13);
      for (let j = 0; j < row(high); j++) {
        const up = angles[j];
        const p = turn + (storm ? 0.12 : 0.45) * up + 0.022 * hills(turn * 16, up * 21);
        const rock = hills(92 * p, 26 * up);
        const fold = hills(p * 18, up * 9 + layer);
        const grain = hash(i, Math.floor(up * 1100));
        const brush = noise(i * 0.42, up * 300) + grain * 0.42;
        const shade = ramp(0.44 + 1.7 * fold + 0.52 * rock);
        const stone = storm || up < (0.016 + 0.013 * rock) * ramp(left / 0.09) || (island && rock + fold > 0.39);
        let colour: RGB = storm ? [0.049, 0.054, 0.067] : stone ? [0.087, 0.074, 0.065] : island ? [0.052, 0.115, 0.036] : [0.154, 0.164, 0.047];
        if (dunes) colour = layer === 2 ? [0.27, 0.25, 0.144] : [0.16, 0.17, 0.118];
        const light = (storm ? 0.28 : 0.51) * (0.43 + 1.3 * shade + brush * 0.54 + rock * 0.35);
        tint(i, j, colour, light, air);
      }
    }
  }

  // A scatter of houses behind the foredune. Roof pitches, sunlit gables and dark window openings.
  if (dunes) for (let n = 0; n < 48; n++) {
    const at = across(1.43 + hash(n, 5) * 0.42);
    const radius = 2 + Math.floor(hash(n, 3) * 4);
    const base = 0.015 + 0.010 * noise(at / 56, 2.8);
    const eave = base + 0.008 + hash(n, 6) * 0.014;
    for (let x = -radius; x <= radius; x++) {
      const roof = eave + 0.003 + (radius - Math.abs(x)) * 0.00052;
      for (let j = row(0.007); j < row(roof); j++) {
        const window = (x + radius) % 4 === 2 && Math.floor((eave - angles[j]) * 550) % 4 < 2;
        const colour: RGB = angles[j] > eave ? [0.19, 0.09, 0.052] : window ? [0.04, 0.05, 0.062] : [0.68, 0.61, 0.48];
        tint(at + x, j, colour, (x > 0 ? 1 : 0.6) * (0.5 + hash(n, 7)), 0.48);
      }
    }
  }

  // Lines of palms in small stands, with the taller trees leaning out over the beach.
  if (island) for (let n = 0; n < 66; n++) {
    const stand = [1.46, 1.65, 1.83, 1.97, 2.025][n % 5];
    const at = across(stand + (hash(n, 1) - 0.5) * 0.09);
    const h = 0.03 + 0.082 * hash(n, 6) ** 3;
    const lean = 22 * hash(n, 9) - 7;
    const air = 0.05 + hash(n, 7) * 0.12;
    for (let j = 0; j < row(h); j++) {
      const i = at - Math.round(lean * (1 - angles[j] / h) ** 1.5);
      tint(i, j, [0.055, 0.039, 0.024], 1, air);
      if (h > 0.075) tint(i + 1, j, [0.16, 0.125, 0.07], 1, air);
    }
    for (let f = 0; f < 14; f++) {
      const reach = (f % 2 ? -1 : 1) * (4 + hash(n, f * 3) * 200 * h);
      const rise = 0.04 * hash(f, n) - 0.007;
      for (let a = 0; a <= 1; a += 0.025) {
        const i = at + Math.round(a * reach);
        const up = h + a * (rise - a * 0.022);
        const thick = (0.002 + 0.007 * hash(i, n)) * Math.sin(Math.PI * a);
        for (let j = row(up - thick); j <= row(up); j++) tint(i, j, [0.036, 0.084, 0.018], 0.4 + hash(f, n), air);
      }
    }
  }

  for (let i = across(-end - 0.09); i < across(end + 0.09); i++) {
    const x = Math.abs(((i + 0.5) / wide - 0.5) * 2 * Math.PI);
    const grain = noise(0.31 * i, 3.3);
    const beach = dunes || island;
    const height = beach ? ((dunes ? 0.017 : 0.006) + (dunes ? 0.011 : 0.004) * noise(i / 27, 2) + 0.001 * grain) * ramp((end - x) / 0.16)
      : 0.046 * (noise(i / 14, 2.3) - 0.31 + 0.28 * grain) * ramp((end + 0.09 - x) / 0.13);
    for (let j = 0; j < row(height); j++) {
      const grass = dunes && angles[j] > height * (0.58 + 0.17 * grain);
      const lit = beach ? 0.58 + 0.12 * noise(i / 23, j / 26) + hash(i, j) * 0.09
        : (storm ? 0.28 : 0.75) * (0.35 + grain * angles[j] / height + hash(i, j) * 0.22);
      const sand: RGB = island ? [0.94, 0.82, 0.62] : [0.66, 0.54, 0.39];
      tint(i, j, grass ? [0.16, 0.15, 0.076] : beach ? sand : storm ? [0.06, 0.07, 0.08] : [0.091, 0.077, 0.062], lit, dunes ? 0.35 : 0.1);
    }
  }
}
