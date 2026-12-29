import { MathUtils, Vector3 } from 'three';
import type { BodyFile } from './bodyFile.ts';
import { BASE_END, BODY_END, BREAK_END, FLY_END, TAIL_LOCKS } from './ponytail.ts';
import { scalp, sweep } from './scalp.ts';

const smooth = MathUtils.smoothstep;
export const TEMPLE_END = FLY_END + 7;
export const BUNCHES = 9;

/** Comb neighbouring guides into wet locks before cutting the cards. */
export function groom(body: BodyFile) {
  const { hair: { knots, places }, joints, rider } = body;
  const surface = scalp(body);
  const comb = rider === 'maya' || rider === 'sal' ? sweep(body, surface) : undefined;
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
      tones[l] = 0.82 + 0.31 * Math.sin(2.4 * group);
      for (let k = 0; k < knots; k++) {
        const t = k / (knots - 1);
        const point = path[start + k];
        point.lerp(path[guide + k], 0.9 - (l < 65 ? 0.07 : 0.47) * t ** 3);
        point.y -= t * t * (0.038 + 0.056 * Math.sin(2.4 * group));
        const fray = smooth(t, 0.48, 1);
        point.z += 0.056 * fray * Math.sin(5.4 * t + group);
        point.z += 0.009 * Math.sin(11 * t + group) * Math.sin(Math.PI * t);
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
        const z = (side > 0 ? 0.04 : 0.045) + 0.03 * t - 0.003 * Math.sin(4.1 * t + spread) + 0.002 * spread;
        const x = 0.04 - 3.8 * (y - 0.018) ** 2 - 7.5 * z * z - 0.006 * t;
        const ray = new Vector3(x + 0.074, y - 0.023, side * z).normalize();
        path[start + k] = surface(ray, 0.0019 + 0.00085 * Math.sin(7 * t + 0.6 * spread));
      }
      continue;
    }
    if (l >= FLY_END) continue;
    if (comb) {
      tones[l] = comb(l, path);
      continue;
    }
    // Place the extra portrait coils where the longer underlayer shows at the back.
    if (rider === 'noa' && l >= BODY_END && l < BREAK_END && l % 3 !== 0) {
      const angle = 1.64 + 3 * ((l * 0.618034) % 1);
      const y = (l - BODY_END) / (BREAK_END - BODY_END) * 1.5 - 0.12;
      const out = new Vector3(Math.cos(angle), y, Math.sin(angle)).normalize();
      const side = new Vector3(-out.z, 0, out.x).normalize();
      const up = side.clone().cross(out);
      const base = surface(out.clone(), 0);
      const radius = 0.0048 + 0.0016 * Math.sin(3.9 * l);
      for (let k = 0; k < knots; k++) {
        const t = k / (knots - 1);
        const turn = t * 9.7 + l;
        const lift = (0.022 + 0.004 * Math.cos(9 * angle)) * Math.sin(t * 2.4);
        path[start + k] = base.clone().addScaledVector(out, lift).addScaledVector(side, radius * Math.cos(turn))
          .addScaledVector(up, radius * Math.sin(turn) - 0.01 * t);
      }
      continue;
    }
    const phase = root.z * 183 + root.x * 47;
    const temple = smooth(root.x - centre.x, 0.003, 0.024) * (1 - smooth(root.y - centre.y, -0.01, 0.024));
    tones[l] = 0.91 + 0.18 * Math.sin(phase);
    const crest = smooth(root.y - centre.y, -0.02, 0.05);
    const pressed = smooth(Math.abs(root.z), 0.01, 0.065);
    const loose = l >= BREAK_END;
    const lift = l < BASE_END ? 0.002 : loose ? 0.013 : 0.007;
    for (let k = 1; k < knots; k++) {
      const t = k / (knots - 1);
      const p = path[start + k].sub(centre);
      const bend = Math.sin(t * 2.3);
      if (rider === 'noa') {
        p.y -= crest * bend * lift * (0.74 + 0.43 * Math.sin(phase));
        p.z *= 1 - 0.07 * temple * bend;
        p.x -= bend * crest * 0.005;
        // Keep the inner coils below the overhanging wisps.
        if (l < BODY_END) {
          const press = l < BASE_END ? 0.0045 + 0.003 * crest : 0.0035;
          p.setLength(p.length() - press * bend);
        }
      } else {
        const front = smooth(p.x, -0.048, 0.054);
        const wave = Math.sin(phase + 4.2 * t);
        p.applyAxisAngle(axis, front * crest * Math.sin(t * 4.7) * (0.085 + 0.058 * wave));
        // Flatten the swept side, leave a wave above the part and tuck the ends behind the ear.
        const radius = p.length() - bend * (0.44 + 0.56 * crest) * (lift + 0.006 + 0.006 * pressed + 0.005 * wave);
        const ear = smooth(p.x, -0.028, 0.005) * (1 - smooth(p.y, -0.011, 0.008));
        const floor = surface(p.clone().normalize(), 0.004 * bend).distanceTo(centre);
        p.setLength(Math.max(floor, radius) * (1 - 0.19 * ear));
        const nape = smooth(-p.x, 0.04, 0.077) * smooth(-p.y, 0.042, 0.083);
        p.x += 0.012 * nape;
        p.y += 0.005 * nape;
      }
      p.add(centre);
    }
  }
  return { path, tones, surface };
}
