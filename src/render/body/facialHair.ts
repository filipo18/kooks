import { MathUtils, Vector3, type BufferGeometry } from 'three';
import type { BodyFile } from './bodyFile.ts';

interface Tuft { root: Vector3; end: Vector3; out: Vector3; width: number; shifts: Vector3[] }

/** Keep the same place in a triangle as the face moves under a hair. */
export function shiftsAt(full: BufferGeometry, a: number, b: number, c: number, u: number, v: number) {
  const temp = new Vector3();
  return full.morphAttributes.position!.map(shape => new Vector3().fromBufferAttribute(shape, a).multiplyScalar(1 - u - v)
    .addScaledVector(temp.fromBufferAttribute(shape, b), u).addScaledVector(temp.fromBufferAttribute(shape, c), v));
}

/** Short tufts rooted on the face triangles, growing down and out from the jaw. */
export function facialHair({ full, joints, rider }: BodyFile): Tuft[] {
  const tufts: Tuft[] = [];
  if (rider !== 'teo' && rider !== 'sal') return tufts;
  const { position, normal } = full.attributes;
  const { lip, corner, eyeR } = joints;
  const short = rider === 'sal';
  const smooth = MathUtils.smoothstep;
  let seed = 41;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const index = full.index!;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2);
    a.fromBufferAttribute(position, ia);
    if (a.x < 0.045 || a.y > eyeR.y || a.y < lip.y - 0.069) continue;
    b.fromBufferAttribute(position, ib).sub(a);
    c.fromBufferAttribute(position, ic).sub(a);
    const area = new Vector3().crossVectors(b, c).length() * 0.5;
    const count = Math.floor(area * (short ? 235000 : 410000) + random());
    for (let j = 0; j < count; j++) {
      const t = Math.sqrt(random()), u = random() * t;
      const p = a.clone().addScaledVector(b, u).addScaledVector(c, t - u);
      const z = Math.abs(p.z), side = Math.sign(p.z);
      const y = p.y - MathUtils.lerp(lip.y, corner.y, Math.min(1, (z / corner.z) ** 2));
      const lipHair = z < 0.029 && y > 0.008 - 0.003 * (z / 0.025) ** 2 && y < 0.019 - 0.008 * (z / 0.025) ** 2;
      if (p.x < 0.068 || p.x > lip.x + 0.005 || z > 0.073 || y < -0.056) continue;
      const cheek = 0.047 * smooth(z, 0.011, 0.075) - 0.018;
      const fringe = 0.015 - 0.012 * Math.abs(z - 0.028) / 0.028;
      const beard = Math.max(1 - smooth(y - cheek, -0.004, 0.014),
        smooth(z, 0.022, 0.03) * (1 - smooth(y, 0, fringe + 0.005)),
        smooth(z, 0.058, 0.07) * (1 - smooth(p.x, 0.084, 0.1)) * (1 - smooth(y, 0.047, 0.063)));
      const density = (lipHair ? 1 : beard) * smooth(p.x, 0.068, 0.09) * smooth(y, -0.056, -0.038);
      if (random() >= density) continue;
      const n = new Vector3().fromBufferAttribute(normal, ia).multiplyScalar(1 - t)
        .addScaledVector(new Vector3().fromBufferAttribute(normal, ib), u)
        .addScaledVector(new Vector3().fromBufferAttribute(normal, ic), t - u).normalize();
      if (n.x < -0.25 || n.y > 0.45 || n.z * side < -0.15) continue;
      // Damp beard hair groups into small tufts. The longest ones break the jaw silhouette.
      const jaw = 1 - smooth(y, -0.03, -0.008);
      const tuft = Math.sin(415 * z + 260 * y + 1.8 * Math.sin(311 * p.x));
      const length = (short ? 0.0016 : lipHair ? 0.0054 : 0.0068 + 0.004 * jaw)
        * (0.56 + random() ** 2 * 0.88 + 0.14 * tuft) * (0.38 + density * 0.62);
      const direction = new Vector3(random() * 0.55 - 0.42, -1, side * (lipHair ? 0.93 : 0.23 * Math.sin(111 * z) + 0.32 * tuft) + 0.58 * (random() - 0.5));
      direction.addScaledVector(n, (short ? 0.8 : 0.4 + 0.23 * jaw) + random() * 0.52 - direction.dot(n)).normalize();
      const width = (short ? 0.00016 : 0.00031) * (0.7 + 0.6 * random());
      tufts.push({ shifts: shiftsAt(full, ia, ib, ic, u, t - u), root: p, end: p.clone().addScaledVector(direction, length), out: n, width });
    }
  }
  return tufts;
}
