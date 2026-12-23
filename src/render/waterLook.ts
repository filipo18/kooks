import { Color, Matrix4, Vector3, type DirectionalLight, type Object3D, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import type { BreakId } from '../sim/surf/breaks.ts';
import type { Mirror } from './mirror.ts';
import type { Motion } from './motion.ts';
import type { Sky } from './sky.ts';
import { surfTiles } from './surfTiles.ts';

/** What all water needs to be drawn, a surfed wave and open sea alike. They read the same numbers. */
export class WaterLook {
  readonly uniforms;
  private readonly sun: DirectionalLight;

  constructor(renderer: WebGLRenderer, sky: Sky, motion: Motion, mirror: Mirror, sun: DirectionalLight) {
    const tiles = surfTiles(renderer);
    this.sun = sun;
    this.uniforms = {
      ...sky.uniforms, ...motion.uniforms, ...mirror.uniforms, rippleTile: { value: tiles.ripple }, foamTile: { value: tiles.foam }, heapTile: { value: tiles.heap },
      time: { value: 0 }, eye: { value: new Vector3() }, boardAt: { value: new Vector3() }, fine: { value: 1 },
      absorb: { value: new Color(0.80, 0.12, 0.135) }, scatter: { value: new Color(0.8, 1, 0.85) }, glowSize: { value: 1.25 },
      shadowMap: { value: null as Texture | null }, shadowPlace: { value: new Matrix4() }, shadows: { value: 0 }, onBoard: { value: new Matrix4() }, boardSize: { value: new Vector3() },
    };
  }

  /** The colour and clearness of the water at this break. */
  go(_place: BreakId | null): void {}

  /** The last things water needs before a picture: where it is seen from, where the board is, and the shadow map. */
  look(camera: PerspectiveCamera, board: Object3D, time: number): void {
    const { uniforms, sun } = this;
    camera.updateMatrixWorld();
    uniforms.eye.value.copy(camera.position);
    board.updateMatrixWorld();
    uniforms.boardAt.value.copy(board.position);
    uniforms.onBoard.value.copy(board.matrixWorld).invert();
    uniforms.time.value = time;
    const map = sun.shadow.map?.depthTexture ?? null;
    uniforms.shadowMap.value = map;
    uniforms.shadows.value = map ? 1 : 0;
    // The same matrix object three.js fills in while it draws the shadow, just before the water.
    uniforms.shadowPlace.value = sun.shadow.matrix;
  }
}
