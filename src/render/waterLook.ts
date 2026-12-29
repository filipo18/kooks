import { Color, Matrix4, Vector3, type DirectionalLight, type Object3D, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import type { BreakId } from '../sim/surf/breaks.ts';
import type { Mirror } from './mirror.ts';
import type { Motion } from './motion.ts';
import type { Sky } from './sky.ts';
import { surfTiles } from './surfTiles.ts';

const water = {
  nursery: { absorb: [0.64, 0.145, 0.13], scatter: [1.32, 1.42, 1.5], glow: 1.25, chop: 0.48, foam: [1, 0.98, 0.96] },
  point: { absorb: [0.76, 0.115, 0.10], scatter: [0.66, 1.04, 1.1], glow: 1.26, chop: 0.79, foam: [1, 0.96, 0.90] },
  jetty: { absorb: [0.80, 0.12, 0.135], scatter: [0.8, 1, 0.85], glow: 1.25, chop: 1, foam: [1, 1, 1] },
  shelf: { absorb: [0.93, 0.058, 0.046], scatter: [0.52, 1, 0.88], glow: 1.06, chop: 0.73, foam: [0.94, 1, 1] },
  widow: { absorb: [0.61, 0.18, 0.215], scatter: [0.86, 0.91, 0.78], glow: 1.05, chop: 1.55, foam: [0.91, 0.97, 1] },
  lofoten: { absorb: [1.04, 0.10, 0.063], scatter: [0.46, 1.06, 1.16], glow: 1.33, chop: 0.61, foam: [0.97, 0.99, 1] },
  aurora: { absorb: [0.56, 0.08, 0.052], scatter: [1.24, 1.75, 1.55], glow: 1.65, chop: 0.76, foam: [0.92, 0.98, 1] },
} as const;

/** What all water needs to be drawn, a surfed wave and open sea alike. They read the same numbers. */
export class WaterLook {
  readonly uniforms;
  private readonly sky: Sky;
  private readonly sun: DirectionalLight;

  constructor(renderer: WebGLRenderer, sky: Sky, motion: Motion, mirror: Mirror, sun: DirectionalLight) {
    const tiles = surfTiles(renderer);
    this.sky = sky;
    this.sun = sun;
    this.uniforms = {
      ...sky.uniforms, ...motion.uniforms, ...mirror.uniforms, rippleTile: { value: tiles.ripple }, ribTile: { value: tiles.ribs }, foamTile: { value: tiles.foam }, heapTile: { value: tiles.heap },
      time: { value: 0 }, eye: { value: new Vector3() }, boardAt: { value: new Vector3() }, fine: { value: 1 },
      absorb: { value: new Color(0.80, 0.12, 0.135) }, scatter: { value: new Color(0.8, 1, 0.85) }, glowSize: { value: 1.25 },
      veilReach: { value: 0 }, chopSize: { value: 1 }, foamTint: { value: new Color() }, reef: { value: false }, horizonLift: { value: 0.004 }, spindrift: { value: 1 },
      shadowMap: { value: null as Texture | null }, shadowPlace: { value: new Matrix4() }, shadows: { value: 0 }, onBoard: { value: new Matrix4() }, boardSize: { value: new Vector3() },
    };
  }

  /** The colour and clearness of the water at this break. */
  go(place: BreakId | null): void {
    // Change the reflections and the water in the same frame, once the new panorama is complete.
    const ready = this.sky.ready;
    void ready.then(() => {
      if (ready === this.sky.ready) this.apply(place);
    });
  }

  private apply(place: BreakId | null): void {
    const look = water[place ?? 'jetty'];
    const u = this.uniforms;
    u.absorb.value.fromArray(look.absorb);
    u.scatter.value.fromArray(look.scatter);
    u.glowSize.value = look.glow;
    u.chopSize.value = look.chop;
    u.foamTint.value.fromArray(look.foam);
    u.reef.value = place === 'shelf';
    // Let grazing reflections reach the fishing village and the beach.
    u.horizonLift.value = place === 'lofoten' || place === 'aurora' ? 0 : 0.004;
    u.veilReach.value = place ? 0.62 : 0;
    u.spindrift.value = place === 'widow' ? 3.2 : place === 'nursery' ? 0.3 : 1;
  }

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
