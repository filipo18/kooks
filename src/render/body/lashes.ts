import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { BodyFile } from './bodyFile.ts';

/** Sample the brow ridge at three heights, so each hair can follow the forehead. */
function ridge(body: BodyFile, sign: number) {
  const pos = body.full.attributes.position, indices = body.full.index!.array;
  const eye = body.joints.eyeR;
  const tris: number[][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    if (pos.getX(a) < eye.x - 0.045 || Math.abs(pos.getY(a) - eye.y - 0.019) > 0.026 || pos.getZ(a) * sign < 0) continue;
    tris.push([a, indices[i + 1], indices[i + 2]]);
  }
  const sample = (y: number, z: number) => {
    let x = 0;
    for (const [a, b, c] of tris) {
      const by = pos.getY(b) - pos.getY(a), bz = pos.getZ(b) - pos.getZ(a);
      const cy = pos.getY(c) - pos.getY(a), cz = pos.getZ(c) - pos.getZ(a);
      const dy = y - pos.getY(a), dz = z - pos.getZ(a);
      const det = by * cz - cy * bz;
      if (!det) continue;
      const u = (dy * cz - dz * cy) / det, v = (dz * by - dy * bz) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) x = Math.max(x, pos.getX(a) * (1 - u - v) + pos.getX(b) * u + pos.getX(c) * v);
    }
    return x;
  };
  const last = 32;
  const arch = ({ maya: 0.0048, noa: 0.0045, teo: 0.003, sal: 0.004 })[body.rider];
  const curve = Array.from({ length: last + 1 }, (_, i) => {
    const t = i / last;
    const z = sign * (eye.z - 0.021 + 0.048 * t);
    const y = body.joints.lid.y + 0.011 + arch * Math.sin(t * 3.42 - 0.37) - 0.005 * t ** 7 + 0.00055 * sign;
    return { y, z, bottom: sample(y - 0.004, z), centre: sample(y, z), top: sample(y + 0.004, z) };
  });
  return (t: number, offset: number, lift: number) => {
    const k = Math.min(t, 0.99999) * last, i = Math.floor(k);
    const mix = (key: keyof typeof curve[0]) => curve[i][key] + (curve[i + 1][key] - curve[i][key]) * (k - i);
    const x = mix('centre'), edge = mix(offset < 0 ? 'bottom' : 'top');
    return new Vector3(x + (edge - x) * Math.abs(offset) / 0.004 + lift, mix('y') + offset, mix('z'));
  };
}

/** Curved, tapered hairs. The roots on the lids move with the blink shape. */
export function eyelashes(body: BodyFile) {
  const { position } = body.full.attributes;
  const closing = body.full.morphAttributes.position![0];
  const points: number[] = [], blink: number[] = [], colours: number[] = [], index: number[] = [];
  const long = body.rider === 'maya' || body.rider === 'noa';
  let seed = 193;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const zero = new Vector3();
  const strand = (colour: Color, width: Vector3, path: (t: number) => Vector3, motion: (t: number) => Vector3 = () => zero) => {
    const a = points.length / 3;
    for (const t of [0, 0.53, 1]) {
      const p = path(t), delta = motion(t);
      for (const side of t === 1 ? [0] : [-1, 1]) {
        const w = side * (1 - 0.62 * t);
        points.push(p.x + width.x * w, p.y + width.y * w, p.z + width.z * w);
        blink.push(delta.x, delta.y, delta.z);
        colours.push(colour.r, colour.g, colour.b);
      }
    }
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a + 2, a + 3, a + 4);
  };
  for (const sign of [1, -1]) {
    const arch = ridge(body, sign);
    const base = new Color(({ maya: 0x68422b, teo: 0x341e15, noa: 0x231613, sal: 0x594a41 })[body.rider]);
    for (let k = 0; k < (long ? 300 : 390); k++) {
      const t = 0.02 + 0.88 * random();
      const depth = (random() + random() - 1) * (long ? 0.0048 : 0.006) * (1 - 0.7 * t * t);
      const run = (0.05 + random() * 0.1) * (0.28 + 0.72 * Math.min(1, t * 5));
      const rise = 0.0038 * Math.exp(-t * 6) - 0.43 * depth + (random() - 0.55) * 0.002;
      const colour = base.clone().multiplyScalar(0.45 + 1.18 * random());
      if (body.rider === 'sal' && random() < 0.17) colour.setHex(0xb4a799);
      const width = new Vector3(0, -run * 0.048, rise * sign).setLength(0.000124 + 0.0001 * random());
      strand(colour, width, (f) => arch(t + run * f, depth + f * rise, 0.00045 + 0.00048 * Math.sin(f * 2.5)));
    }
    for (const lower of [false, true]) {
      const start = (sign < 0 ? 22 : 0) + (lower ? 11 : 0);
      const rim = body.lashes.slice(start, start + 11);
      const count = lower ? 42 : 86;
      for (let k = 0; k < count; k++) {
        const t = 0.05 + 0.9 * (k + random()) / count;
        const at = (rim.length - 1) * t;
        const i = Math.floor(at);
        const along = (attribute: typeof position) => new Vector3().fromBufferAttribute(attribute, rim[i])
          .lerp(new Vector3().fromBufferAttribute(attribute, rim[i + 1]), at - i);
        const root = along(position), drop = along(closing);
        const length = (long ? 0.008 : 0.0055) * (lower ? 0.48 : 1) * (0.66 + 0.46 * random()) * Math.sin(Math.PI * t) ** 0.43;
        const dx = (t - 0.24 + 0.18 * (random() - 0.5)) * sign;
        const curl = 0.47 + random() * 0.4;
        const width = new Vector3(0, 0.00009, lower ? 0.00009 : 0.00015);
        strand(new Color(0x291913), width, (f) => new Vector3(root.x + f * length,
          root.y + f * length * (lower ? -0.75 : curl * f - 0.22), root.z + dx * f * length),
        (f) => new Vector3(drop.x, drop.y - f * length * (lower ? 0 : 0.8), drop.z));
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.morphAttributes.position = [new BufferAttribute(new Float32Array(blink), 3)];
  geometry.morphTargetsRelative = true;
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: DoubleSide, transparent: true, opacity: 0.46, depthWrite: false, forceSinglePass: true }));
  mesh.matrixAutoUpdate = false;
  return mesh;
}
