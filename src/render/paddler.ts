import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { smoothstep } from '../sim/math.ts';
import { emptyStance, mixStances, type Stance } from './body/stance.ts';
import type { Pose } from './pose.ts';
import type { Ground } from './rider.ts';

/** A lying body in the board's own space, m: along to the nose, up from its middle, and out to the right. */
const HIPS = [-0.2, 0.15, 0];
const ANKLE = [-1.092, 0.135, 0.1];
/** Hands resting on the deck by the chest, and the middle and the reach of a stroke. */
const REST = [0.12, 0.07, 0.24];
const STROKE = [0.42, 0.02, 0.35];
const STROKE_LONG = 0.4;
const STROKE_HIGH = 0.22;
/** Hands and hips on the way up, with the arms straight and the knees coming in under the body. */
const PUSH_HANDS = [0.2, 0.085, 0.23];
const PUSH_HIPS = [-0.34, 0.42, 0];
/** How far up the rider is when the push is at its highest. */
const PUSHED = 0.42;

const flat = emptyStance();
const push = emptyStance();

/** Lays a pose that is already standing down on the board, less and less so as the rider gets up. */
export function lying(pose: Pose, { nose, top, side, board }: Ground, out: Stance): void {
  const { rise } = pose;
  const at = ([x, y, z]: readonly number[], away = 1) => board.clone().addScaledVector(nose, x).addScaledVector(top, y).addScaledVector(side, z * away);
  const way = (x: number, y: number, z = 0) => new Vector3().addScaledVector(nose, x).addScaledVector(top, y).addScaledVector(side, z).normalize();

  flat.hips.copy(at(HIPS));
  flat.hipsUp.copy(way(1, 0.02));
  flat.hipsFacing.copy(way(0.02, -1));
  // The back is arched, so the chest and head are off the board. Each stroke rolls the shoulders a little.
  const beat = 2 * Math.PI * pose.stroke;
  const roll = 0.22 * pose.effort * Math.sin(beat);
  flat.chestUp.copy(way(1, 0.4 + 0.05 * pose.effort));
  flat.chestFacing.copy(way(0.4, -1, roll));
  flat.look.copy(way(1, 0.02, 0.12 * roll));
  flat.crown.copy(way(-0.15, 1, 0.3 * roll));
  ([0, 1] as const).forEach((i) => {
    const away = i === 0 ? -1 : 1;
    flat.feet[i].copy(at(ANKLE, away)).addScaledVector(top, 0.02 * pose.effort * Math.sin(2 * beat + i * Math.PI));
    flat.toes[i].copy(way(-1, 0.12, 0.05 * away));
    flat.insteps[i].copy(way(-0.12, -1));
    flat.knees[i].copy(way(0.1, -1, 0.2 * away));
    flat.toeBend[i] = 0;
    const turn = beat + (i === 1 ? Math.PI : 0);
    // Forward through the air, back through the water.
    const pull = [STROKE[0] + STROKE_LONG * Math.cos(turn), STROKE[1] + STROKE_HIGH * Math.sin(turn), STROKE[2]];
    flat.hands[i].copy(at(REST.map((n, k) => n + (pull[k] - n) * pose.effort), away));
    // Fingers point ahead as the hand reaches and goes in, and down while it pulls.
    const down = pose.effort * Math.max(0, -Math.sin(turn));
    const reaching = pose.effort * Math.max(0, Math.cos(turn));
    flat.fingers[i].copy(way(1 - 0.8 * down, -1.2 * down - 0.25 * reaching, 0.12 * away));
    flat.palms[i].copy(way(-1.2 * down, -1 + 0.6 * down));
    flat.grip[i] = 0.06;
    flat.elbows[i].copy(way(-0.35, 0.8, 0.75 * away));
  });

  if (rise <= 0.02) {
    mixStances(flat, flat, 1, out);
    return;
  }
  // Up in one move: push the chest off the deck, bring the feet in under the hips, then stand.
  mixStances(flat, out, 0.55, push);
  push.hips.copy(at(PUSH_HIPS));
  push.hipsUp.copy(way(1, 0.25));
  push.hipsFacing.copy(way(0.25, -1, 0.35));
  push.chestUp.copy(way(1, 0.65));
  push.chestFacing.copy(way(0.65, -1, 0.15));
  push.look.copy(way(1, 0.05));
  push.crown.copy(way(0, 1));
  ([0, 1] as const).forEach((i) => {
    const away = i === 0 ? -1 : 1;
    // Draw the feet over the tail kick before coming down onto the pad.
    push.feet[i].addScaledVector(top, i === 0 ? 0.14 : 0.135);
    push.hands[i].copy(at(PUSH_HANDS, away));
    push.fingers[i].copy(way(1, 0.05, 0.15 * away));
    push.palms[i].copy(way(0, -1));
    push.grip[i] = 0;
    push.elbows[i].copy(way(-0.8, 0.3, 0.4 * away));
    push.knees[i].copy(way(0.6, -0.5, 0.6 * away));
  });
  if (rise < PUSHED) mixStances(flat, push, smoothstep(0, PUSHED, rise), out);
  else mixStances(push, out, smoothstep(PUSHED, 1, rise), out);
}

/** How far the camera is from a waiting rider, m: towards the beach, up, and out along the wave behind them. */
const OUT = 1.6;
const UP = 1.7;
const BACK = 6.5;
/** How fast it goes over to the riding camera once the rider is up, 1/s. */
const HAND_OVER = 0.8;

/** While the rider waits and paddles, the camera shows them from the side, with the wave coming up behind them. */
export class PaddleCamera {
  private share = 0;
  private readonly look = new Matrix4();

  /** Call after the riding camera has moved. This one is laid over it, and fades. */
  update(camera: PerspectiveCamera, pose: Pose, dt: number, originX: number, fresh: boolean): void {
    if (pose.mode === 'paddling' && (fresh || this.share > 0)) this.share = 1;
    else this.share = fresh ? 0 : Math.max(0, this.share - HAND_OVER * dt);
    if (!pose.wave || this.share === 0) return;
    const { wave, boardPos: p } = pose;
    // Aims between the rider and the wave, so both are in the picture until it arrives.
    const behind = Math.min(9, Math.max(0, p[0] - wave.crestX(pose.time)));
    const from = new Vector3(p[0] - originX + OUT, Math.max(p[1], 0) + UP, p[2] - wave.side * BACK);
    const to = new Vector3(p[0] - originX - 0.32 * behind, Math.max(p[1], 0) + 0.5, p[2] + wave.side * 1.5);
    const turn = new Quaternion().setFromRotationMatrix(this.look.lookAt(from, to, new Vector3(0, 1, 0)));
    const share = smoothstep(0, 1, this.share);
    camera.position.lerp(from, share);
    camera.quaternion.slerp(turn, share);
  }
}
