import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { facialHair, shiftsAt } from './facialHair.ts';
import { ESCAPES, FLY_END, LOCKS, TIE } from './ponytail.ts';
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
    let shifts = body.full.morphAttributes.position!.map(() => new Vector3());
    for (const [a, b, c] of tris) {
      const by = pos.getY(b) - pos.getY(a), bz = pos.getZ(b) - pos.getZ(a);
      const cy = pos.getY(c) - pos.getY(a), cz = pos.getZ(c) - pos.getZ(a);
      const dy = y - pos.getY(a), dz = z - pos.getZ(a);
      const det = by * cz - cy * bz;
      if (!det) continue;
      const u = (dy * cz - dz * cy) / det, v = (dz * by - dy * bz) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const front = pos.getX(a) * (1 - u - v) + pos.getX(b) * u + pos.getX(c) * v;
      if (front > x) {
        x = front;
        shifts = shiftsAt(body.full, a, b, c, u, v);
      }
    }
    return [new Vector3(x, y, z), ...shifts];
  };
  const last = 32;
  const arch = ({ maya: 0.0048, noa: 0.0045, teo: 0.003, sal: 0.004 })[body.rider];
  const curve = Array.from({ length: last + 1 }, (_, i) => {
    const t = i / last;
    const z = sign * (eye.z - 0.021 + 0.048 * t);
    const y = body.joints.lid.y + 0.011 + arch * Math.sin(t * 3.42 - 0.37) - 0.005 * t ** 7 + 0.00055 * sign;
    return { bottom: sample(y - 0.004, z), centre: sample(y, z), top: sample(y + 0.004, z) };
  });
  return (t: number, offset: number, lift: number, shape: number) => {
    const k = Math.min(t, 0.99999) * last, i = Math.floor(k);
    const mix = (key: keyof typeof curve[0]) => curve[i][key][shape].clone().lerp(curve[i + 1][key][shape], k - i);
    const p = mix('centre').lerp(mix(offset < 0 ? 'bottom' : 'top'), Math.abs(offset) / 0.004);
    if (!shape) p.x += lift;
    return p;
  };
}

/** Curved, tapered hairs. The roots on the lids move with the blink shape. */
export function eyelashes(body: BodyFile) {
  const { position } = body.full.attributes;
  const shapes = body.full.morphAttributes.position!.map((): number[] => []);
  const points: number[] = [], colours: number[] = [], index: number[] = [];
  const long = body.rider === 'maya' || body.rider === 'noa';
  let seed = 193;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const strand = (colour: Color, width: Vector3, path: (t: number, shape: number) => Vector3, coverage = 1) => {
    const a = points.length / 3;
    for (const t of [0, 0.53, 1]) {
      const p = path(t, 0), shifts = shapes.map((_, i) => path(t, i + 1));
      for (const side of t === 1 ? [0] : [-1, 1]) {
        const w = side * (1 - 0.62 * t);
        points.push(p.x + width.x * w, p.y + width.y * w, p.z + width.z * w);
        shifts.forEach((d, i) => shapes[i].push(d.x, d.y, d.z));
        colours.push(colour.r, colour.g, colour.b, coverage);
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
      strand(colour, width, (f, shape) => arch(t + run * f, depth + f * rise, 0.00045 + 0.00048 * Math.sin(f * 2.5), shape));
    }
    for (const lower of [false, true]) {
      const start = (sign < 0 ? 22 : 0) + (lower ? 11 : 0);
      const rim = body.lashes.slice(start, start + 11);
      const count = lower ? 42 : 142;
      for (let k = 0; k < count; k++) {
        const t = 0.05 + 0.9 * (k + random()) / count;
        const at = (rim.length - 1) * t;
        const i = Math.floor(at);
        const along = (attribute: typeof position) => new Vector3().fromBufferAttribute(attribute, rim[i])
          .lerp(new Vector3().fromBufferAttribute(attribute, rim[i + 1]), at - i);
        const rimShapes = [position, ...body.full.morphAttributes.position!].map(along);
        const length = (long ? 0.008 : 0.0055) * (lower ? 0.48 : 1) * (0.66 + 0.46 * random()) * Math.sin(Math.PI * t) ** 0.43;
        const dx = (t - 0.24 + 0.18 * (random() - 0.5)) * sign;
        const curl = 0.47 + random() * 0.4;
        const width = new Vector3(0, lower ? 0.00009 : 0.00022, lower ? 0.00009 : 0.0002);
        strand(new Color(0x291913), width, (f, shape) => {
          const root = rimShapes[shape].clone();
          if (!shape) root.addScaledVector(new Vector3(1, lower ? -0.75 : curl * f - 0.22, dx), f * length);
          if (shape === 1 && !lower) root.y -= f * length * 0.8;
          return root;
        });
      }
    }
  }
  // Fine hairs start just below the last row of locks and curl back into them.
  const { hair, joints, rider } = body;
  const roots = new Color(({ maya: 0x805531, teo: 0x39251d, noa: 0x382221, sal: 0x736359 })[rider]);
  const still = new Vector3();
  const end = rider === 'maya' ? LOCKS - ESCAPES : LOCKS;
  for (let l = FLY_END; l < end; l++) {
    const root = new Vector3().fromArray(hair.places, l * hair.knots * 3);
    if (root.x < joints.eyeR.x - 0.049) continue;
    const out = root.clone().sub(joints.scalp).normalize();
    const back = rider === 'maya' ? new Vector3(...TIE).sub(root) : new Vector3(-0.65, 1, 0.25);
    const up = back.projectOnPlane(out).normalize();
    if (rider === 'maya' || rider === 'sal') up.applyAxisAngle(out, rider === 'maya' ? -0.37 : 0.44);
    const side = new Vector3().crossVectors(up, out);
    for (let i = 0; i < 26; i++) {
      const length = 0.01 + 0.014 * random();
      const arc = (random() - 0.5) * (rider === 'noa' ? 0.013 : 0.0045);
      const start = root.clone().addScaledVector(side, (random() - 0.5) * 0.012).addScaledVector(up, 0.003 - 0.012 * random() ** 1.7);
      const width = side.clone().multiplyScalar(0.000083 + 0.000092 * random());
      strand(roots, width, (t, shape) => shape ? still : start.clone().addScaledVector(up, length * t)
        .addScaledVector(side, arc * Math.sin(t * 3.1)).addScaledVector(out, 0.0014 * Math.sin(t * 2.7) - 0.00032), rider === 'teo' ? 0.22 : 0.72);
    }
  }
  // Share the lashes' coverage and expression shapes so short whiskers soften into the jaw.
  for (const { root, end, out, width, shifts } of facialHair(body)) {
    const across = end.clone().sub(root).cross(out).setLength(width);
    const tint = rider === 'sal' ? (random() < 0.46 ? 0x9c8872 : 0x43332a) : 0x362319;
    const colour = new Color(tint).multiplyScalar(0.59 + random());
    strand(colour, across, (t, shape) => shape ? shifts[shape - 1] : root.clone().lerp(end, t));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.morphAttributes.position = shapes.map(shape => new BufferAttribute(new Float32Array(shape), 3));
  geometry.morphTargetsRelative = true;
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: DoubleSide, transparent: true, opacity: 0.46, depthWrite: false, forceSinglePass: true }));
  mesh.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = min(outgoingLight, diffuseColor.rgb * 1.6);
      #if NUM_POINT_LIGHTS > 0
        outgoingLight = mix(outgoingLight, diffuseColor.rgb * vec3(0.13, 0.17, 0.24), 0.94);
      #endif
      #include <opaque_fragment>`);
  };
  mesh.matrixAutoUpdate = false;
  return mesh;
}
