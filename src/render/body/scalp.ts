import { MathUtils, Vector3 } from 'three';
import type { BodyFile } from './bodyFile.ts';
import { BASE_END, BODY_END, BREAK_END, TIE } from './ponytail.ts';

const smooth = MathUtils.smoothstep;

/** Index the head triangles by the direction from the middle of the skull. */
function scalp({ joints, full }: BodyFile) {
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
    const ear = (1 - smooth(Math.abs(p.x + 0.008), 0.01, 0.043)) * (1 - smooth(p.y, -0.024, 0.004));
    p.z = Math.sign(p.z) * MathUtils.lerp(Math.abs(p.z), Math.min(0.075, Math.abs(p.z)), ear);
    return p.add(centre);
  };
}

/** A flat sweep from the hairline, parting off centre and gathering over the crown. */
export function sweep(body: BodyFile) {
  const surface = scalp(body);
  const tied = body.rider === 'maya';
  const tie = new Vector3(...TIE).sub(body.joints.scalp).normalize();
  const axis = new Vector3(1, 0, 0);
  const end = tied ? tie : new Vector3(-1, 0.22, 0.35).normalize();
  return (l: number, path: Vector3[]) => {
    const knots = body.hair.knots;
    // A golden angle keeps even the sparse set of cards spread over the head.
    const a = l * 2.399963;
    const x = Math.cos(a), z = Math.sin(a);
    const front = smooth(x, 0.2, 0.91);
    const clump = Math.sin(a * 31 + Math.sin(17 * a) + 1.8 * Math.cos(9 * a));
    const edge = -0.68 + 0.52 * smooth(x, -0.78, -0.12) + 0.32 * smooth(x, 0.28, 0.54)
      + 0.18 * smooth(x, 0.59, 0.94) + (tied ? 0 : (0.11 + 0.09 * smooth(Math.abs(z), 0.26, 0.67)) * smooth(x, 0.3, 0.8))
      + 0.031 * Math.sin(15 * a) + 0.021 * Math.sin(29 * a) + 0.05 * Math.sin(2.71 * l);
    const root = new Vector3(x * Math.cos(edge), Math.sin(edge), z * Math.cos(edge));
    const arc = Math.acos(root.dot(end));
    const tangent = end.clone().addScaledVector(root, -root.dot(end)).normalize();
    const layer = l < BASE_END ? 0.0019 : l < BODY_END ? 0.0039 : 0.005;
    const lift = layer + 0.0024 * clump + 0.0007 * Math.sin(l * 43);
    const length = l < BASE_END ? 1 : 0.79 + 0.19 * Math.sin(5.1 * l);
    const part = tied ? -0.56 + 0.17 * Math.tanh(13 * (z + 0.22)) : 0.68;
    for (let k = 0; k < knots; k++) {
      const u = k / (knots - 1);
      const t = u * (0.63 + 0.37 * u) * length;
      const ray = root.clone().multiplyScalar(Math.cos(t * arc)).addScaledVector(tangent, Math.sin(t * arc));
      const curl = 0.073 * Math.sin(a * 16 + 6 * t) + 0.051 * clump;
      ray.applyAxisAngle(axis, (part * front + curl) * Math.sin(4.2 * t) * (1 - smooth(t, 0.52, 1)));
      const rise = (lift + (l >= BREAK_END ? 0.001 : 0)) * smooth(t, 0, 0.19);
      path[l * knots + k] = surface(ray, rise);
    }
    return 0.82 + 0.1 * clump + 0.06 * Math.sin(11 * a);
  };
}
