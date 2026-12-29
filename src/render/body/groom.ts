import { MathUtils, Vector3 } from 'three';
import type { BodyFile } from './bodyFile.ts';
import { BASE_END, BREAK_END, FLY_END, TAIL_LOCKS } from './ponytail.ts';
import { sweep } from './scalp.ts';

const smooth = MathUtils.smoothstep;
export const TEMPLE_END = FLY_END + 7;
export const BUNCHES = 9;

/** Comb neighbouring guides into wet locks before cutting the cards. */
export function groom(body: BodyFile) {
  const { hair: { knots, places }, joints, rider } = body;
  const comb = rider === 'maya' || rider === 'sal' ? sweep(body) : undefined;
  const tones = new Float32Array(places.length / (3 * knots)).fill(1);
  const path = Array.from({ length: places.length / 3 }, (_, i) => new Vector3().fromArray(places, i * 3));
  const centre = joints.scalp;
  const tied = rider === 'maya';
  const axis = new Vector3(1, 0, 0);
  // Walk back to keep the guides at the start untouched until their neighbours use them.
  for (let l = path.length / knots - 1; l >= 0; l--) {
    const start = l * knots;
    const root = path[start];
    if (tied && l < TAIL_LOCKS) {
      // The first locks carry most of the weight. Thinner ones peel off near the ends.
      const group = l % BUNCHES;
      const guide = group * knots;
      for (let k = 0; k < knots; k++) {
        const t = k / (knots - 1);
        const point = path[start + k];
        point.lerp(path[guide + k], 0.9 - (l < 65 ? 0.07 : 0.47) * t ** 3);
        point.y -= t * t * (0.038 + 0.056 * Math.sin(2.4 * group));
        const fray = smooth(t, 0.48, 1);
        point.z += 0.056 * fray * Math.sin(5.4 * t + group);
        point.x += 0.036 * fray * Math.cos(8.7 * t + group);
      }
      continue;
    }
    // A few shorter locks stick to the forehead instead of reaching the tie.
    if (tied && l >= FLY_END && l < TEMPLE_END) {
      const row = l - FLY_END;
      const side = row < 5 ? 1 : -1;
      const spread = Math.sin(row * 2.4);
      for (let k = 0; k < knots; k++) {
        const t = k / (knots - 1);
        const y = 0.073 - t * ((side > 0 ? 0.073 : 0.037) + 0.011 * spread);
        const z = (side > 0 ? 0.04 : 0.045) + 0.03 * t - 0.009 * Math.sin(6.28 * t + 0.4 * spread) + 0.002 * spread;
        const x = 0.04 - 3.8 * (y - 0.018) ** 2 - 7.5 * z * z - 0.006 * t;
        path[start + k].set(joints.eyeR.x + x, joints.eyeR.y + y, side * z);
      }
      continue;
    }
    if (l >= FLY_END) continue;
    if (comb) {
      tones[l] = comb(l, path);
      continue;
    }
    const phase = root.z * 183 + root.x * 47;
    const crest = smooth(root.y - centre.y, -0.02, 0.05);
    const loose = l >= BREAK_END;
    const lift = l < BASE_END ? 0.002 : loose ? 0.013 : 0.007;
    for (let k = 1; k < knots; k++) {
      const t = k / (knots - 1);
      const p = path[start + k].sub(centre);
      const bend = Math.sin(t * 2.3);
      if (rider === 'noa') {
        p.y -= crest * bend * lift * 0.66;
        p.x -= bend * crest * 0.005;
      } else {
        const front = smooth(p.x, -0.048, 0.054);
        const wave = Math.sin(phase + 4.2 * t);
        p.applyAxisAngle(axis, front * crest * Math.sin(t * 4.7) * (0.085 + 0.058 * wave));
        p.setLength(p.length() - bend * (0.47 + 0.53 * crest) * (lift + 0.003 * wave));
      }
      p.add(centre);
    }
  }
  return { path, tones };
}
