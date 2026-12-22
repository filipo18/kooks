import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, Shape, ExtrudeGeometry } from 'three';
import type { BoardShape } from '../sim/boardShape.ts';

const RING = [
  // Across (share of half width) and up (share of thickness, 0 at the bottom).
  [0, 0], [0.62, 0.02], [0.92, 0.16], [1, 0.45], [0.9, 0.78], [0.6, 0.96], [0, 1], [-0.6, 0.96], [-0.9, 0.78],
  [-1, 0.45], [-0.92, 0.16], [-0.62, 0.02],
];

/** A surfboard drawn from the same shape the physics uses. */
export function boardMesh(shape: BoardShape, length: number): Group {
  const stations = 36;
  const positions: number[] = [];
  const colours: number[] = [];
  const index: number[] = [];
  const cream = new Color('#f3efe4');
  const stripe = new Color('#e4572e');
  const bottom = new Color('#17414d');
  for (let i = 0; i <= stations; i++) {
    const s = -1 + (2 * i) / stations;
    const half = Math.max(0.004, shape.halfWidth(s));
    const thick = shape.thickness * (1 - 0.55 * s ** 4);
    const base = shape.bottomHeight(s);
    RING.forEach(([across, up]) => {
      positions.push((s * length) / 2, base + up * thick, across * half);
      const colour = up < 0.3 ? bottom : s > 0.42 && s < 0.6 ? stripe : cream;
      colours.push(colour.r, colour.g, colour.b);
    });
  }
  const n = RING.length;
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j;
      const b = i * n + ((j + 1) % n);
      index.push(a, a + n, b, b, a + n, b + n);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const group = new Group();
  const hull = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.35 }));
  hull.castShadow = true;
  group.add(hull);

  const outline = new Shape();
  outline.moveTo(0.06, 0);
  outline.quadraticCurveTo(0.02, -0.08, -0.07, -0.11);
  outline.quadraticCurveTo(-0.03, -0.05, -0.05, 0);
  const finGeometry = new ExtrudeGeometry(outline, { depth: 0.006, bevelEnabled: false });
  const finMaterial = new MeshStandardMaterial({ color: '#17414d', roughness: 0.4 });
  for (const point of shape.fins) {
    const fin = new Mesh(finGeometry, finMaterial);
    fin.position.set(point.position[0], point.position[1] + 0.075, point.position[2] - 0.003);
    group.add(fin);
  }
  return group;
}
