import type { Quat, Vec3 } from '../sim/math.ts';
import type { SurfWave } from '../sim/surf/wave.ts';
import { blendWaves, emptyWaves, type WaveList } from '../sim/waves.ts';
import type { Mode, World } from '../sim/world.ts';

/** A copy of everything the picture needs from one physics step. */
export interface Pose {
  mode: Mode;
  boardPos: Vec3;
  boardRot: Quat;
  boardVel: Vec3;
  riderPos: Vec3;
  /** Only meaningful once the rider has come off. */
  bodyRot: Quat;
  /** How far a pull has tipped the rider's upper body, about the level axes, radians. */
  bodyTilt: Vec3;
  towX: number;
  pressure: [number, number];
  roped: boolean;
  /** How far the tow handle is drawn in, m. */
  armsIn: number;
  kite: boolean;
  waves: boolean;
  sea: WaveList;
  /** The wave being surfed, and the moment to draw it at. The wave itself never changes during a ride. */
  wave: SurfWave | null;
  time: number;
  kitePos: Vec3;
  kiteNose: Vec3;
  /** 0 with the bar all the way out, 1 all the way in. */
  bar: number;
  steering: number;
  /** Spare kite line, m. */
  slack: number;
  speed: number;
  slide: number;
  lean: number;
  bank: number;
  /** How hard the player asks for an edge, -1 to 1, and how fast the board turns, rad/s. Right is positive. */
  edge: number;
  /** Weight transfer from the tail (-1) to the nose (1). */
  trim: number;
  /** How far the rider asks the legs to fold, before the water pushes back. */
  bend: number;
  /** Push off the lip before the board clears the water. */
  launch: number;
  turnRate: number;
  /** How hard the legs push, as a share of the rider's weight. */
  load: number;
  tension: number;
  splash: number;
  grip: number;
  clearance: number;
  flail: number;
  restarts: number;
  /** Lying on the board: how hard the arms paddle, where they are, in turns, and how far the rider has got up, 0 to 1. */
  effort: number;
  stroke: number;
  rise: number;
}

export const emptyPose = (): Pose => ({
  mode: 'riding', boardPos: [0, 0, 0], boardRot: [0, 0, 0, 1], boardVel: [0, 0, 0], riderPos: [0, 0, 0],
  bodyRot: [0, 0, 0, 1], bodyTilt: [0, 0, 0], towX: 0, pressure: [0, 0], roped: true, armsIn: 0, kite: false, waves: false, sea: emptyWaves(), wave: null, time: 0,
  kitePos: [0, 0, 0], kiteNose: [1, 0, 0], bar: 0, steering: 0, slack: 0, speed: 0, slide: 0, lean: 0, bank: 0,
  edge: 0, trim: 0, bend: 0, launch: 0, turnRate: 0, load: 1, tension: 0, splash: 0, grip: 0, clearance: 0, flail: 0, restarts: 0, effort: 0, stroke: 0, rise: 1,
});

export function readPose(world: World, out: Pose): void {
  const { telemetry: t } = world;
  out.mode = world.mode;
  for (let i = 0; i < 3; i++) {
    out.boardPos[i] = world.boardPos[i];
    out.boardVel[i] = world.boardVel[i];
    out.riderPos[i] = world.riderPos[i];
    out.bodyTilt[i] = world.bodyTilt[i];
  }
  for (let i = 0; i < 4; i++) {
    out.boardRot[i] = world.boardRot[i];
    out.bodyRot[i] = world.tumble ? world.tumble.rotation[i] : i === 3 ? 1 : 0;
  }
  out.towX = world.towX;
  out.pressure[0] = world.pressure[0];
  out.pressure[1] = world.pressure[1];
  out.roped = world.roped;
  out.armsIn = world.armsIn;
  const { kite } = world;
  out.kite = kite !== null;
  if (kite) {
    for (let i = 0; i < 3; i++) {
      out.kitePos[i] = kite.position[i];
      out.kiteNose[i] = kite.nose[i];
    }
    out.bar = kite.bar;
    out.steering = kite.steering;
    out.slack = Math.max(0, kite.slack);
  }
  out.wave = world.wave;
  out.time = world.time;
  out.waves = world.switches.waves;
  blendWaves(world.sea.waves, world.sea.waves, 1, out.sea);
  out.speed = t.speed;
  out.slide = t.slide;
  out.lean = t.lean;
  out.bank = t.bank;
  out.edge = world.edge;
  out.trim = world.trim;
  // The surf solver also shortens its 0.87 m standing target between pumps.
  // A pump has its own timing in the picture.
  out.bend = world.surfer && !world.surfer.onPumpLine ? (0.87 - world.legTarget) / world.tuning.surfBend : 0;
  out.launch = world.surfer?.launchEffort ?? 0;
  out.turnRate = t.turnRate;
  out.load = t.legForce / (world.tuning.riderMass * 9.81);
  out.tension = t.tension;
  out.splash = t.splash;
  out.grip = t.grip;
  out.clearance = t.clearance;
  out.flail = t.flail;
  out.restarts = world.restarts;
  out.effort = world.paddler?.effort ?? 0;
  out.stroke = world.paddler?.stroke ?? 0;
  out.rise = world.paddler?.rise ?? 1;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function mixAll(a: number[], b: number[], t: number, out: number[]): void {
  for (let i = 0; i < out.length; i++) out[i] = mix(a[i], b[i], t);
}

function turn(a: Quat, b: Quat, t: number, out: Quat): void {
  const flip = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  let size = 0;
  for (let i = 0; i < 4; i++) {
    out[i] = mix(a[i], b[i] * flip, t);
    size += out[i] * out[i];
  }
  size = Math.sqrt(size) || 1;
  for (let i = 0; i < 4; i++) out[i] /= size;
}

/** The picture part way between two steps. Never blends across a restart or a fall. */
export function blendPose(a: Pose, b: Pose, t: number, out: Pose): void {
  const from = a.restarts === b.restarts && a.mode === b.mode ? a : b;
  out.mode = b.mode;
  out.roped = b.roped;
  out.kite = b.kite;
  out.waves = b.waves;
  out.wave = b.wave;
  blendWaves(from.sea, b.sea, t, out.sea);
  out.restarts = b.restarts;
  mixAll(from.boardPos, b.boardPos, t, out.boardPos);
  mixAll(from.boardVel, b.boardVel, t, out.boardVel);
  mixAll(from.riderPos, b.riderPos, t, out.riderPos);
  mixAll(from.bodyTilt, b.bodyTilt, t, out.bodyTilt);
  mixAll(from.pressure, b.pressure, t, out.pressure);
  mixAll(from.kitePos, b.kitePos, t, out.kitePos);
  mixAll(from.kiteNose, b.kiteNose, t, out.kiteNose);
  turn(from.boardRot, b.boardRot, t, out.boardRot);
  turn(from.bodyRot, b.bodyRot, t, out.bodyRot);
  for (const key of ['time', 'towX', 'armsIn', 'speed', 'slide', 'lean', 'bank', 'edge', 'trim', 'bend', 'launch', 'turnRate', 'load', 'tension', 'splash', 'grip', 'clearance', 'flail', 'bar', 'steering', 'slack', 'effort', 'stroke', 'rise'] as const) {
    out[key] = mix(from[key], b[key], t);
  }
}
