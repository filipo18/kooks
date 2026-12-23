import { BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial } from 'three';
import { SKY } from './textures.ts';

const AWAY = 640;

/** Smooth hills along the shore, 0 to 1. */
const hills = (round: number, seed: number) =>
  0.5 + 0.22 * Math.sin(round * 3 + seed) + 0.16 * Math.sin(round * 7.3 + seed * 2.1) + 0.08 * Math.sin(round * 17.9 + seed * 3.7) + 0.04 * Math.sin(round * 41 + seed);

/**
 * Land far off: hazy hills, a line of trees and a strip of sand. It lies all along the beach side and ends in a point
 * past the far end of the wave, then open sea. So at a glance you know which way the beach is and which way you ride.
 */
export function shore(): Mesh {
  const steps = 220;
  const position: number[] = [];
  const colour: number[] = [];
  const index: number[] = [];
  const haze = new Color(SKY.horizon);
  const paint = (hex: string, hazy: number) => new Color(hex).lerp(haze, hazy);
  // Bottom and top height in metres at this distance, from the back to the front.
  const bands = [
    { colour: paint('#5f8796', 0.45), low: () => 0, high: (a: number) => 80 * hills(a, 1) ** 1.6 + 8, wide: 1.98, away: AWAY },
    { colour: paint('#3d6a5a', 0.32), low: () => 0, high: (a: number) => 20 * hills(a * 2.3, 4) + 6, wide: 1.9, away: AWAY - 8 },
    { colour: paint('#e2cfa2', 0.18), low: () => -1, high: () => 4.2, wide: 1.84, away: AWAY - 16 },
  ];
  for (const band of bands) {
    const first = position.length / 3;
    for (let i = 0; i <= steps; i++) {
      const round = (i / steps) * 2 - 1;
      const angle = round * band.wide;
      // Thins out towards both ends.
      const taper = Math.max(0, 1 - Math.abs(round) ** 9);
      const [x, z] = [Math.cos(angle) * band.away, Math.sin(angle) * band.away];
      position.push(x, band.low(), z, x, band.high(angle) * taper, z);
      for (let k = 0; k < 2; k++) colour.push(band.colour.r, band.colour.g, band.colour.b);
      if (i) {
        const at = first + i * 2;
        index.push(at - 2, at - 1, at, at, at - 1, at + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, fog: false, side: 2, depthWrite: false }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
