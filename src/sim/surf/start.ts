import { DEG, type Quat, type Vec3 } from '../math.ts';
import { emptySample } from '../water.ts';
import type { SurfWave } from './wave.ts';

/** Where the ride begins, as a share of the wave's height, and how far the board points along the wave. */
const START_HEIGHT = 0.6;
const START_HEADING = 58 * DEG;

export interface SurfStart {
  boardPos: Vec3;
  boardRot: Quat;
  velocity: Vec3;
  /** The way out of the water under the board. */
  up: Vec3;
  forward: Vec3;
}

/** Already standing on the face, keeping up with the wave and heading along it. */
export function startOnFace(wave: SurfWave, time: number): SurfStart {
  const sample = emptySample();
  const crest = wave.crestX(time);
  const z = 0;
  let [ahead, y] = [0, 0];
  // Down the face from the top until it is low enough.
  for (ahead = 0.2; ahead < 20; ahead += 0.02) {
    let [low, high] = [-1, wave.height * 1.5];
    for (let i = 0; i < 24; i++) {
      y = (low + high) / 2;
      wave.sample(crest + ahead, y, z, time, sample);
      if (sample.depth > 0) low = y;
      else high = y;
    }
    if (y <= START_HEIGHT * wave.height) break;
  }
  const up: Vec3 = [...sample.normal];
  const heading = [Math.cos(START_HEADING), 0, Math.sin(START_HEADING) * wave.side];
  const lift = -(heading[0] * up[0] + heading[2] * up[2]) / up[1];
  const size = Math.hypot(1, lift);
  const f: Vec3 = [heading[0] / size, lift / size, heading[2] / size];
  const r: Vec3 = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  const w = Math.sqrt(1 + f[0] + up[1] + r[2]) / 2;
  const boardRot: Quat = [(up[2] - r[1]) / (4 * w), (r[0] - f[2]) / (4 * w), (f[1] - up[0]) / (4 * w), w];
  const speed = wave.speed / f[0];
  return { boardPos: [crest + ahead, y + 0.02, z], boardRot, velocity: [f[0] * speed, f[1] * speed, f[2] * speed], up, forward: f };
}
