import { Color, Mesh, MeshStandardMaterial, PlaneGeometry, Vector2 } from 'three';
import { patchTexture, waterTextures } from './textures.ts';

const SIZE = 1400;
/** Metres covered by one repeat of the close-up texture, and of the large patches. */
const CLOSE = 11;
const PATCH = 173;

/** Flat water that follows the rider while its texture stays put in the world. */
export class WaterSurface {
  readonly mesh: Mesh;
  private readonly material: MeshStandardMaterial;

  constructor() {
    const { colour, bumps } = waterTextures();
    const patches = patchTexture();
    colour.repeat.setScalar(SIZE / CLOSE);
    bumps.repeat.setScalar(SIZE / CLOSE);
    patches.repeat.setScalar(SIZE / PATCH);
    this.material = new MeshStandardMaterial({
      map: colour, normalMap: bumps, normalScale: new Vector2(0.55, 0.55), roughness: 0.32, metalness: 0,
      emissive: new Color('#0e5a63'), emissiveMap: patches, emissiveIntensity: 0.55, envMapIntensity: 0.9,
      // A planing board presses a hollow into the water. The water here is flat, so it is drawn slightly
      // further away than it is, which keeps it from covering the deck.
      polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 9000,
    });
    this.mesh = new Mesh(new PlaneGeometry(SIZE, SIZE), this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
  }

  /** x and z are the world position under the camera, and originX is where the picture's zero is. */
  follow(x: number, z: number, originX: number): void {
    this.mesh.position.set(x - originX, 0, z);
    const shift = (metres: number, size: number) => (((metres / size) % 1) + 1) % 1;
    for (const map of [this.material.map!, this.material.normalMap!]) map.offset.set(shift(x, CLOSE), shift(-z, CLOSE));
    this.material.emissiveMap!.offset.set(shift(x, PATCH), shift(-z, PATCH));
  }
}
