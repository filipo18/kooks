import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { facialHair, shiftsAt } from './facialHair.ts';
import { hairline, scalp } from './scalp.ts';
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
      const t = 0.92 * random();
      const depth = (random() + random() - 1) * (long ? 0.0048 : 0.006) * (1 - 0.7 * t * t);
      const run = (0.05 + random() * 0.1) * (0.28 + 0.72 * Math.min(1, t * 5));
      const rise = 0.0042 * Math.exp(-t * 6) - 0.43 * depth + (random() - 0.55) * 0.0025;
      const bend = 0.00062 * Math.sin(23 * t + sign);
      const colour = base.clone().multiplyScalar(0.45 + 1.18 * random());
      if (body.rider === 'sal' && random() < 0.13) colour.setHex(0x9b9088);
      const width = new Vector3(0, -run * 0.048, rise * sign).setLength(0.000124 + 0.0001 * random());
      strand(colour, width, (f, shape) => arch(t + run * f, depth + f * rise + bend * Math.sin(f * Math.PI), 0.00045 + 0.00048 * Math.sin(f * 2.5), shape));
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
        // Adjacent wet lashes meet in small fans.
        const fan = Math.round(t * 23) / 23 - t;
        const dx = (t - 0.24 + 2.9 * fan + 0.11 * (random() - 0.5)) * sign;
        const curl = 0.47 + random() * 0.4;
        const width = new Vector3(0, lower ? 0.000085 : 0.00017, lower ? 0.000085 : 0.00016);
        strand(new Color(0x291913), width, (f, shape) => {
          const root = rimShapes[shape].clone();
          if (!shape) root.addScaledVector(new Vector3(1, lower ? -0.75 : curl * f - 0.22, dx), f * length);
          if (shape === 1 && !lower) root.y -= f * length * 0.8;
          return root;
        });
      }
    }
  }
  // Lay short hairs on the same triangles as the scalp locks. Vary direction by tuft
  // so a damp curl can cross the hairline, then disappear under its neighbours.
  const { rider } = body;
  const surface = scalp(body);
  const roots = new Color(({ maya: 0x805531, teo: 0x39251d, noa: 0x382221, sal: 0x726660 })[rider]);
  const still = new Vector3();
  const ray = (a: number, h: number) => new Vector3(Math.cos(a) * Math.cos(h), Math.sin(h), Math.sin(a) * Math.cos(h));
  function tuft(angle: number, latitude: number, across: number, up: number, coverage: number, stray: boolean) {
    const curl = (random() - 0.5) * (rider === 'noa' ? 0.21 : 0.11);
    const count = 4 + random() * (stray ? 5 : 12);
    for (let i = 0; i < count; i++) {
      const a = angle + (random() - 0.5) * 0.078;
      const h = latitude + (random() - 0.5) * 0.13;
      const length = 0.35 + random() * 0.79;
      const colour = roots.clone().multiplyScalar(0.45 + 1.1 * random());
      if (rider === 'sal' && random() < 0.16) colour.setHex(0x9a8d7e);
      const bend = curl + 0.055 * (random() - 0.5);
      const path = (t: number) => {
        const direction = ray(a + length * across * t + bend * Math.sin(t * 3), h + length * up * t + 0.027 * Math.sin(t * 4));
        return surface(direction, 0.00028 + 0.0012 * Math.sin(2.7 * t));
      };
      const start = path(0), tip = path(1);
      const width = tip.clone().sub(start).cross(ray(a, h)).setLength(0.00017 + 0.0001 * random());
      strand(colour, width, (t, shape) => shape ? still : t === 0 ? start : t === 1 ? tip : path(t), coverage);
    }
  }
  const alongBrow = 154;
  for (let l = 0; l < alongBrow + 38; l++) {
    const sign = l % 2 ? 1 : -1;
    const temple = l >= alongBrow;
    const angle = sign * (temple ? 1.09 + 0.14 * random() : 1.46 * (l + random()) / alongBrow);
    const latitude = hairline(angle, rider) + (temple ? -0.14 * random() : 0.092 - 0.125 * random());
    const across = temple ? sign * 0.08 : angle * 0.064 + (rider === 'sal' ? 0.083 : -0.042);
    const stray = random() < 0.12;
    const up = temple ? (stray ? -0.2 : 0.1) : stray ? -0.054 : 0.18;
    tuft(angle, latitude, across, up, stray ? 0.31 : 0.48, stray);
  }
  if (rider === 'maya' || rider === 'sal') {
    // Short, damp hairs lead back over the ear, then turn up into the nape.
    for (let l = 0; l < 116; l++) {
      const sign = l % 2 ? 1 : -1;
      const a = 1.32 + random() * 1.14;
      const h = hairline(sign * a, rider) + random() * 0.23 - 0.03;
      const stray = random() < 0.18;
      tuft(sign * a, h, sign * (0.19 + random() * 0.09), stray ? -0.05 : 0.055 + 0.12 * (a - 1.32), 0.62, stray);
    }
  }
  if (rider === 'teo') {
    for (let l = 0; l < 48; l++) {
      const sign = l % 2 ? 1 : -1;
      tuft(sign * (1.18 + 0.16 * random()), -0.285 + 0.36 * random(), 0.008 * sign, -0.13, 0.68, false);
    }
  }
  // Share the lashes' coverage and expression shapes so short whiskers soften into the jaw.
  for (const { root, end, out, width, shifts } of facialHair(body)) {
    const across = end.clone().sub(root).cross(out).setLength(width);
    const tint = rider === 'sal' ? (random() < 0.46 ? 0x7f6e5d : 0x43332a) : random() < 0.15 ? 0x60402a : 0x321f18;
    const colour = new Color(tint).multiplyScalar(0.59 + random());
    const arch = 0.19 * root.distanceTo(end);
    strand(colour, across, (t, shape) => shape ? shifts[shape - 1]
      : root.clone().lerp(end, t).addScaledVector(out, arch * Math.sin(t * Math.PI)));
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
