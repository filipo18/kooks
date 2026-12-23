import { dot, length, type Quat, type Vec3 } from '../math.ts';
import { emptySample } from '../water.ts';
import type { SurfWave } from './wave.ts';

/** Where the ride begins, as a share of the wave's height. */
const START_HEIGHT = 0.6;
/** How much faster than the break the ride begins, m/s. */
const START_LEAD = 3;
/** How fast it begins along a wave that doesn't break, m/s. */
const START_ALONG = 6;
/** How far the board starts from flat on the water, 0, to level across, 1. */
const START_BANK = Number(globalThis.process?.env.SB ?? 1.2);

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
  const peel = wave.peelSpeed(time);
  const along = peel > 0 ? peel + START_LEAD : START_ALONG;
  // Keeping up with the wave and staying on its face, which moves too.
  const velocity: Vec3 = [wave.speed, ((peel - along) * wave.side * up[2]) / up[1], along * wave.side];
  // The board points the way the water comes at it.
  const f: Vec3 = [velocity[0] - sample.velocity[0], velocity[1] - sample.velocity[1], velocity[2] - sample.velocity[2]];
  const through = dot(f, up);
  for (let i = 0; i < 3; i++) f[i] -= through * up[i];
  const size = length(f);
  for (let i = 0; i < 3; i++) f[i] /= size;
  // On a steep face it starts on its uphill edge, nearly level, as it is on any steady line.
  const steady: Vec3 = [-f[1] * f[0], 1 - f[1] * f[1], -f[1] * f[2]];
  const flat = length(steady);
  for (let i = 0; i < 3; i++) up[i] += START_BANK * (steady[i] / flat - up[i]);
  const tall = length(up);
  for (let i = 0; i < 3; i++) up[i] /= tall;
  const r: Vec3 = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  const w = Math.sqrt(1 + f[0] + up[1] + r[2]) / 2;
  const boardRot: Quat = [(up[2] - r[1]) / (4 * w), (r[0] - f[2]) / (4 * w), (f[1] - up[0]) / (4 * w), w];
  return { boardPos: [crest + ahead, y + 0.02, z], boardRot, velocity, up, forward: f };
}
