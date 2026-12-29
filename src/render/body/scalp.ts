import { MathUtils, Vector3 } from 'three';
import type { BodyFile } from './bodyFile.ts';
import { BASE_END, BODY_END, BREAK_END, TIE } from './ponytail.ts';

const smooth = MathUtils.smoothstep;

/** Index the head triangles by the direction from the middle of the skull. */
export function scalp({ joints, full, rider }: BodyFile) {
  const centre = joints.scalp;
  const point = (i: number) => new Vector3().fromBufferAttribute(full.attributes.position, full.index!.getX(i)).sub(centre);
  const band = (p: Vector3) => Math.floor((p.y / p.length() + 1) * 32);
  const column = (p: Vector3) => Math.floor((p.x / p.length() + 1) * 16);
  const rows = Array.from({ length: 65 * 33 }, (): { ab: Vector3; bc: Vector3; ca: Vector3; normal: Vector3; height: number }[] => []);
  for (let i = 0; i < full.index!.count; i += 3) {
    const a = point(i);
    if (a.y < -0.12) continue;
    const b = point(i + 1), c = point(i + 2);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const height = a.dot(normal);
    if (height <= 0) continue;
    const low = Math.min(band(a), band(b), band(c)), high = Math.max(band(a), band(b), band(c));
    const left = Math.min(column(a), column(b), column(c)), right = Math.max(column(a), column(b), column(c));
    const face = {
      ab: a.clone().cross(b), bc: b.clone().cross(c), ca: c.cross(a), normal, height,
    };
    for (let j = Math.max(0, low - 1); j <= Math.min(64, high + 1); j++) {
      for (let k = Math.max(0, left - 1); k <= Math.min(32, right + 1); k++) rows[j * 33 + k].push(face);
    }
  }
  return (ray: Vector3, lift: number) => {
    let radius = Infinity;
    for (const { ab, bc, ca, normal, height } of rows[band(ray) * 33 + column(ray)]) {
      if (ab.dot(ray) < 0 || bc.dot(ray) < 0 || ca.dot(ray) < 0) continue;
      radius = Math.min(radius, height / normal.dot(ray));
    }
    const p = ray.multiplyScalar((Number.isFinite(radius) ? radius : 0.095) + lift);
    // A ray can meet the rim of the ear before the skull. Tuck those roots
    // under the rim, leaving the full width of the head above it.
    const cheek = rider === 'maya' ? 0.083 : 0.075;
    const ear = (1 - smooth(Math.abs(p.x + 0.008), 0.019, 0.033)) * (1 - smooth(p.y, -0.02, -0.009));
    const limit = cheek - 0.014 * smooth(-p.y, 0.023, 0.063) + lift;
    p.z = Math.sign(p.z) * MathUtils.lerp(Math.abs(p.z), Math.min(limit, Math.abs(p.z)), ear);
    return p.add(centre);
  };
}

/** Latitude above the ears, rising over the temples. The skin bake follows the same outline. */
export function hairline(angle: number, rider: BodyFile['rider']) {
  const x = Math.cos(angle), side = Math.abs(Math.sin(angle));
  const brow = smooth(x, 0.28, 0.54);
  const corners = smooth(x, 0.59, 0.94);
  const recede = rider === 'sal' ? (0.11 + 0.09 * smooth(side, 0.26, 0.67)) * smooth(x, 0.3, 0.8)
    : rider === 'maya' ? 0 : 0.21 * smooth(x, 0.47, 0.91);
  const pulled = rider === 'maya' || rider === 'sal';
  const nape = pulled ? -0.74 + 0.45 * smooth(x, -0.44, -0.18) + 0.13 * smooth(x, 0.09, 0.32)
    : -0.68 + 0.52 * smooth(x, -0.78, -0.12);
  const peak = rider === 'maya' ? 0.059 * Math.sin(6 * angle - 0.7) * corners + 0.052 * smooth(x, 0.62, 0.83) : 0;
  return nape + 0.32 * brow + 0.18 * corners + recede + peak
    + 0.033 * Math.sin(15 * angle) + 0.018 * Math.sin(29 * angle) - 0.041 * Math.cos(7 * angle) * corners;
}

/** Part the front hair to either side, leaving flatter, darker roots between raised locks. */
export function sweep(body: BodyFile, surface: ReturnType<typeof scalp>) {
  const tied = body.rider === 'maya';
  const tie = new Vector3(...TIE);
  const axis = new Vector3(1, 0, 0);
  const end = tied ? tie.clone().sub(body.joints.scalp).normalize() : new Vector3(-1, 0.26, 0.2).normalize();
  return (l: number, path: Vector3[]) => {
    const knots = body.hair.knots;
    // A golden angle keeps even the sparse set of cards spread over the head.
    const a = l * 2.399963;
    const x = Math.cos(a), z = Math.sin(a);
    const front = smooth(x, 0.36, 0.91);
    const phase = a * 24 + 1.8 * Math.cos(9 * a) + Math.sin(5 * a);
    const clump = Math.sin(phase);
    const edge = hairline(a, body.rider) + 0.058 * Math.sin(2.71 * l) + (l < BASE_END ? 0.065 : 0.015);
    const root = new Vector3(x * Math.cos(edge), Math.sin(edge), z * Math.cos(edge));
    const arc = Math.acos(root.dot(end));
    const tangent = end.clone().addScaledVector(root, -root.dot(end)).normalize();
    const part = Math.tanh(16 * (z + (tied ? 0.23 : -0.35)));
    const divide = front * (1 - part * part);
    const layer = l < BODY_END ? 0.0054 : 0.0065;
    const lift = l < BASE_END ? 0.0035 : layer * (0.83 + 0.32 * clump + 0.17 * Math.sin(l * 43)) * (1 - 0.38 * divide);
    const length = l < BASE_END ? 1 : 0.75 + 0.24 * Math.sin(5.1 * l);
    const turn = front * ((tied ? -0.33 : 0.39) + (l < BASE_END ? 0.012 : 0.117) * part);
    for (let k = 0; k < knots; k++) {
      const u = k / (knots - 1);
      const t = u * (0.49 + 0.51 * u) * length;
      const ray = root.clone().multiplyScalar(Math.cos(t * arc)).addScaledVector(tangent, Math.sin(t * arc));
      const curl = 0.067 * Math.sin(a * 12 + 6 * t) + 0.041 * clump + 0.05 * Math.sin(11 * t + l);
      ray.applyAxisAngle(axis, (turn + (l < BASE_END ? 0.25 : 1) * curl) * Math.sin(4.2 * t) * (1 - smooth(t, 0.52, 1)));
      if (!tied) {
        // Let the tips cross at the back instead of ending at a single point.
        const spread = smooth(t, 0.59, 1);
        ray.y -= (0.32 * x + 0.24 + 0.1 * Math.sin(l)) * spread;
        ray.z -= (0.24 * z + 0.17 + 0.12 * Math.cos(l)) * spread;
        ray.normalize();
      }
      // A straight segment cuts inside the arc of the skull, especially over
      // the crown where the knots are furthest apart. Allow for that sag.
      const step = arc * length * (0.49 + 1.02 * u) / (knots - 1);
      const sag = 0.1 * (1 - Math.cos(step * 0.5));
      const ripple = l < BASE_END ? 0 : 0.0016 * Math.sin(10 * t + phase);
      const rise = (lift + sag + ripple + (l >= BREAK_END ? 0.0025 : 0)) * smooth(t, 0, 0.25);
      const p = surface(ray, rise);
      if (tied) {
        // Gather a bundle the width of the band. Keep the centre of it inside the elastic.
        const gather = smooth(t, 0.74, 1);
        p.lerp(tie, gather);
        p.y += 0.018 * gather * x;
        p.z += 0.018 * gather * z;
      }
      path[l * knots + k] = p;
    }
    return (0.88 + 0.21 * clump + 0.14 * Math.sin(8 * a)) * (1 - 0.36 * divide);
  };
}
