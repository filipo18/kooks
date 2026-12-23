import { Matrix4, Quaternion, Vector3, type Mesh, type PerspectiveCamera } from 'three';
import { smoothstep } from '../sim/math.ts';
import type { Pose } from './pose.ts';

/** What there is to move: limbs that run between two points, and a head. */
interface Figure {
  readonly limbs: Record<string, Mesh>;
  readonly head: Mesh;
  stretch(name: string, a: Vector3, b: Vector3): void;
}

/** A lying body in the board's own space, m: along to the nose, up from its middle, and out to the right. */
const HIPS = [-0.12, 0.16, 0];
const CHEST = [0.29, 0.21, 0];
const NECK = [0.4, 0.25, 0];
const HEAD = [0.56, 0.37, 0];
const KNEE = [-0.56, 0.11, 0.1];
const ANKLE = [-1, 0.1, 0.08];
const TOES = [-1.18, 0.13, 0.08];
const SHOULDER = [0.3, 0.2, 0.19];
/** Hands resting on the deck by the chest, and the middle and the reach of a stroke. */
const REST = [0.16, 0.08, 0.2];
const STROKE = [0.36, 0.02, 0.33];
const STROKE_LONG = 0.42;
const STROKE_HIGH = 0.24;

/** Lays a figure that has already been drawn standing down on the board, less and less so as the rider gets up. */
export function lieDown({ limbs, head, stretch }: Figure, pose: Pose, originX: number): void {
  const lying = 1 - smoothstep(0.1, 1, pose.rise);
  const board = new Matrix4().makeRotationFromQuaternion(new Quaternion(...pose.boardRot)).setPosition(pose.boardPos[0] - originX, pose.boardPos[1], pose.boardPos[2]);
  const at = ([x, y, z]: number[], side = 1) => new Vector3(x, y, z * side).applyMatrix4(board);
  const put = (name: string, a: Vector3, b: Vector3) => {
    // From where the limb is in the standing figure, so the two meet whatever the stance looks like.
    const { position, quaternion, scale } = limbs[name];
    const half = new Vector3(0, scale.y / 2, 0).applyQuaternion(quaternion);
    stretch(name, position.clone().sub(half).lerp(a, lying), position.clone().add(half).lerp(b, lying));
  };
  // The front foot of a standing rider is the left one.
  for (const [name, side] of [['F', -1], ['B', 1]] as const) {
    put(`thigh${name}`, at(HIPS, side), at(KNEE, side));
    put(`shin${name}`, at(KNEE, side), at(ANKLE, side));
    put(`foot${name}`, at(ANKLE, side), at(TOES, side));
    const turn = 2 * Math.PI * (pose.stroke + (side > 0 ? 0.5 : 0));
    // Forward through the air, back through the water.
    const pull = [STROKE[0] + STROKE_LONG * Math.cos(turn), STROKE[1] + STROKE_HIGH * Math.sin(turn), STROKE[2]];
    const hand = REST.map((n, i) => n + (pull[i] - n) * pose.effort);
    const elbow = hand.map((n, i) => (n + SHOULDER[i]) / 2);
    elbow[1] += 0.09;
    elbow[2] += 0.07;
    put(`upper${name}`, at(SHOULDER, side), at(elbow, side));
    put(`fore${name}`, at(elbow, side), at(hand, side));
  }
  put('waist', at(HIPS), at(CHEST).lerp(at(HIPS), 0.6));
  put('torso', at(CHEST).lerp(at(HIPS), 0.5), at(CHEST));
  put('neck', at(NECK), at(HEAD));
  head.position.lerp(at(HEAD), lying);
}

/** How far the camera is from a waiting rider, m: towards the beach, up, and out along the wave behind them. */
const OUT = 1.6;
const UP = 1.7;
const BACK = 6.5;
/** How fast it goes over to the riding camera once the rider is up, 1/s. */
const HAND_OVER = 2.5;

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
