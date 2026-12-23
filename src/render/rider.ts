import { Bone, Group, Matrix4, Quaternion, Skeleton as Bones, SkinnedMesh, Vector3, type WebGLRenderer } from 'three';
import { clamp, smoothstep } from '../sim/math.ts';
import { ARMS_REACH, DRAWN_LOWER, FOOT_SPREAD, HELD_AT, STANCE_CENTRE } from '../sim/world.ts';
import { BONES } from './body/bones.ts';
import { Hair } from './body/hair.ts';
import { theBody } from './body/bodyFile.ts';
import { settle } from './body/settle.ts';
import { joint, Skeleton } from './body/skeleton.ts';
import { suitMaterial } from './body/skin.ts';
import { copyStance, emptyStance, mixStances, type Stance } from './body/stance.ts';
import { Sway } from './body/sway.ts';
import { Leash } from './leash.ts';
import { lying } from './paddler.ts';
import type { RiderId } from '../sim/surf/gear.ts';
import type { Pose } from './pose.ts';

export const UP = new Vector3(0, 1, 0);
const HEAD = BONES.indexOf('head');
/** From the middle of the board up to the deck under the feet, m. */
const DECK = 0.024;
/** How long one kind of pose takes to become another, s. */
const CHANGE = 0.35;
/** The rider's arms, back and head swing this many times a second, and how calmly. */
const ARMS = [2.6, 0.55] as const;
const BACK = [2.2, 0.6] as const;
/** The share of a jolt that the arms feel, and the most of it, m/s2. */
const JOLT = 0.2;
const MOST_JOLT = 25;

/** The board's own directions, where the rider stands on it, and the rider's middle, in picture space. */
export interface Ground {
  nose: Vector3;
  top: Vector3;
  side: Vector3;
  board: Vector3;
  middle: Vector3;
}

export function groundOf(pose: Pose, originX: number): Ground {
  const turn = new Matrix4().makeRotationFromQuaternion(new Quaternion(...pose.boardRot));
  const at = (p: ArrayLike<number>) => new Vector3(p[0] - originX, p[1], p[2]);
  const column = (i: number) => new Vector3().setFromMatrixColumn(turn, i);
  return { nose: column(0), top: column(1), side: column(2), board: at(pose.boardPos), middle: at(pose.riderPos) };
}

/**
 * The rider: a whole body on a skeleton. The feet and the middle of the body come from the physics, and the rest is
 * worked out from those. This one holds a tow handle or hangs from a kite.
 */
export class RiderFigure {
  readonly group = new Group();
  /** Where the hands hold the rope, in picture space. */
  readonly handle = new Vector3();
  protected skeleton: Skeleton | null = null;
  protected time = 0;
  /** Time since the last picture, s. */
  protected took = 0;
  /** True for the first picture after a restart. */
  protected fresh = true;
  protected wasStanding = false;
  private readonly bones = BONES.map(() => new Bone());
  private readonly bends = { value: new Float32Array(BONES.length) };
  private mesh: SkinnedMesh | null = null;
  private hair: Hair | null = null;
  private leash: Leash | null = null;
  private readonly now = emptyStance();
  private readonly before = emptyStance();
  private readonly drawn = emptyStance();
  private changed = 1;
  private mode: Pose['mode'] = 'riding';
  private restarts = -1;
  private readonly hands = [new Sway(...ARMS), new Sway(...ARMS)];
  private readonly feet = [new Sway(3, 0.6), new Sway(3, 0.6)];
  private readonly back = new Sway(...BACK);
  private readonly velocity = new Vector3();
  private readonly last = new Vector3();

  constructor(renderer: WebGLRenderer, leashed = false) {
    void theBody().then((body) => {
      this.skeleton = new Skeleton(body.joints);
      this.mesh = new SkinnedMesh(body.full, suitMaterial(renderer, body, this.bends));
      this.mesh.bind(new Bones(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
      // It is drawn wherever its bones are, which three can't tell from the mesh.
      this.mesh.frustumCulled = false;
      this.mesh.castShadow = this.mesh.receiveShadow = true;
      this.hair = new Hair(body);
      this.group.add(this.mesh, this.hair.mesh);
      if (leashed) this.group.add((this.leash = new Leash(body)).group);
    });
  }

  /** Becomes this surfer. */
  wear(_rider: RiderId): void {}

  /** Draws fewer triangles, for computers that can't keep up. */
  plain(on: boolean): void {
    void theBody().then((body) => {
      if (!this.mesh) return;
      this.mesh.geometry = on ? body.simple : body.full;
      this.hair?.plain(on);
    });
  }

  update(pose: Pose, originX: number, tow: Vector3, dt: number): void {
    this.time += dt;
    this.took = dt;
    this.fresh = pose.restarts !== this.restarts;
    this.restarts = pose.restarts;
    const ground = groundOf(pose, originX);
    const holding = pose.mode === 'riding' && pose.roped;
    this.holdAt(pose, ground, tow);
    const { skeleton, now, before, drawn } = this;
    if (!skeleton) return;

    // Poses are kept from the middle of the body, so one can turn into another while everything moves.
    if (this.fresh) this.changed = 1;
    else if (pose.mode !== this.mode && !(pose.mode === 'riding' && this.mode === 'paddling')) {
      copyStance(drawn, before);
      this.changed = 0;
    }
    this.mode = pose.mode;
    this.changed = Math.min(1, this.changed + dt / CHANGE);

    const standing = pose.mode === 'riding' || (pose.mode === 'paddling' && pose.rise > 0.02);
    if (pose.mode === 'crashed' || pose.mode === 'swimming') this.loose(pose, ground, now);
    else {
      if (standing) this.stand(pose, ground, tow, now, skeleton);
      if (pose.mode === 'paddling') lying(pose, ground, now);
    }
    this.wasStanding = standing;
    const back = ground.middle.clone().negate();
    copyStance(now, now, back);
    if (this.changed < 1) mixStances(before, now, smoothstep(0, 1, this.changed), now);
    copyStance(now, drawn);

    this.swing(pose, dt, holding);
    copyStance(drawn, now, ground.middle);
    skeleton.solve(now);
    skeleton.move(this.bones, this.bends.value);
    this.hair?.follow(this.bones[HEAD].matrixWorld, ground.middle, pose.riderPos, this.fresh, dt);
    this.leash?.follow(skeleton, ground, pose, this.fresh, dt);
    if (holding) {
      const grip = (s: 'L' | 'R') => skeleton.at(`hand${s}`, `finger31${s}`).addScaledVector(now.palms[s === 'L' ? 0 : 1], skeleton.held[1]);
      this.handle.copy(grip('L')).add(grip('R')).multiplyScalar(0.5);
    }
  }

  /** Arms and back have weight of their own: they come after the rest of the body, and settle. */
  private swing(pose: Pose, dt: number, holding: boolean): void {
    const { drawn, hands, feet, back, velocity, last } = this;
    if (this.fresh) for (const sway of [...hands, ...feet, back]) sway.cut();
    const middle = new Vector3(...pose.riderPos);
    const jolt = new Vector3();
    if (!this.fresh && dt > 1e-4) {
      const speed = middle.clone().sub(last).divideScalar(dt);
      jolt.copy(velocity).sub(speed).divideScalar(Math.max(dt, 1 / 60)).clampLength(0, MOST_JOLT).multiplyScalar(JOLT);
      velocity.lerp(speed, 1 - Math.exp(-dt / 0.05));
    } else if (this.fresh) velocity.set(...pose.boardVel);
    last.copy(middle);
    const loose = pose.mode === 'crashed' || pose.mode === 'swimming';
    drawn.chestUp.copy(back.follow(drawn.chestUp, dt)).normalize();
    drawn.hands.forEach((hand, i) => {
      if (holding) hands[i].cut();
      hand.copy(hands[i].follow(hand, dt, jolt));
    });
    drawn.feet.forEach((foot, i) => {
      if (!loose) feet[i].cut();
      foot.copy(feet[i].follow(foot, dt, jolt));
    });
  }

  /** Where the rope or the kite's bar is held. */
  private holdAt(pose: Pose, { side, middle }: Ground, tow: Vector3): void {
    const pull = tow.clone().sub(middle).normalize();
    const facing = side.clone().multiplyScalar(0.55).addScaledVector(pull, 0.9).setY(0).normalize();
    this.handle.copy(middle).addScaledVector(UP, HELD_AT * 0.9).addScaledVector(pull, 0.5);
    // Drawn all the way in, it is held just in front of the hip.
    this.handle.lerp(middle.clone().addScaledVector(UP, HELD_AT - DRAWN_LOWER).addScaledVector(facing, 0.22), pose.armsIn / ARMS_REACH);
  }

  protected footing(along: number, _x: number, _z: number): number {
    return DECK + 0.03 * along * along;
  }

  /** Puts a foot flat on the deck. `along` is from the middle of the board. `lift` raises the heel, rad. */
  protected plant(stance: Stance, i: 0 | 1, { nose, top, side, board }: Ground, along: number, toes: Vector3, lift: number, skeleton: Skeleton): void {
    const right = new Vector3().crossVectors(toes, top).normalize();
    const flat = new Vector3().crossVectors(top, right).normalize();
    const { toesL, footL } = skeleton.joints;
    const ball = Math.hypot(toesL.x - footL.x, toesL.z - footL.z);
    const offset = ball - skeleton.arch;
    const height = this.footing(along, along + flat.dot(nose) * offset, flat.dot(side) * offset);
    const deck = board.clone().addScaledVector(nose, along).addScaledVector(top, height);
    // The foot turns about its ball, which stays down.
    const pivot = deck.clone().addScaledVector(flat, offset).addScaledVector(top, toesL.y);
    const point = flat.clone().multiplyScalar(Math.cos(lift)).addScaledVector(top, -Math.sin(lift));
    const instep = new Vector3().crossVectors(right, point).normalize();
    stance.toes[i].copy(point);
    stance.insteps[i].copy(instep);
    stance.feet[i].copy(pivot).addScaledVector(point, -ball).addScaledVector(instep, skeleton.ankle - toesL.y);
    stance.toeBend[i] = lift;
  }

  /** Closes a hand round something at `point`, with the fingers coming from the wrist along `way`. */
  protected hold(stance: Stance, i: 0 | 1, point: Vector3, way: Vector3, palm: Vector3, skeleton: Skeleton): void {
    const across = palm.clone().addScaledVector(way, -palm.dot(way)).normalize();
    stance.hands[i].copy(point).addScaledVector(way, -skeleton.held[0]).addScaledVector(across, -skeleton.held[1]);
    stance.fingers[i].copy(way);
    stance.palms[i].copy(across);
    stance.grip[i] = 1;
  }

  /** The pose of someone standing on the board. */
  protected stand(pose: Pose, ground: Ground, tow: Vector3, out: Stance, skeleton: Skeleton): void {
    const { nose, top, side, board, middle } = ground;
    const spread = FOOT_SPREAD * 0.85;
    this.plant(out, 0, ground, STANCE_CENTRE + spread, side.clone().addScaledVector(nose, 0.35), 0, skeleton);
    this.plant(out, 1, ground, STANCE_CENTRE - spread, side.clone().addScaledVector(nose, -0.05), 0, skeleton);
    const legs = middle.clone().sub(board).addScaledVector(nose, -STANCE_CENTRE);
    const low = clamp((0.95 - legs.length()) / 0.45, 0, 1);
    const pull = tow.clone().sub(middle).setY(0).normalize();
    // Upright shoulders over leaning legs, folding forward in a crouch.
    const facing = side.clone().multiplyScalar(0.55).addScaledVector(pull, pose.roped ? 0.9 : 0.45).normalize();
    const body = legs.clone().normalize();
    const spine = body.clone().multiplyScalar(0.5).addScaledVector(UP, 0.55).addScaledVector(facing, 0.08 + 0.6 * low).normalize();
    const tilt = new Vector3(...pose.bodyTilt);
    if (tilt.lengthSq() > 1e-8) spine.applyAxisAngle(tilt.clone().normalize(), tilt.length());
    out.chestUp.copy(spine);
    out.chestFacing.copy(facing).addScaledVector(spine, -facing.dot(spine)).normalize();
    out.hipsUp.copy(spine).add(body).normalize();
    out.hipsFacing.copy(side).addScaledVector(facing, 0.8).normalize();
    out.look.copy(pose.roped ? pull : nose).addScaledVector(facing, 0.25).normalize().setY(-0.08).normalize();
    out.crown.copy(UP).addScaledVector(spine, 0.6).normalize();
    out.knees[0].copy(side).addScaledVector(nose, 0.45).addScaledVector(top, 0.2);
    out.knees[1].copy(side).addScaledVector(nose, 0.1).addScaledVector(top, 0.2);

    const right = new Vector3().crossVectors(out.chestFacing, spine).normalize();
    const holding = pose.mode === 'riding' && pose.roped;
    ([0, 1] as const).forEach((i) => {
      const away = i === 0 ? -1 : 1;
      out.elbows[i].copy(UP).multiplyScalar(-1).addScaledVector(right, away * 0.75).addScaledVector(out.chestFacing, -0.35).normalize();
      if (holding) {
        const way = tow.clone().sub(middle).normalize().addScaledVector(UP, -0.12).normalize();
        // The bar is square to the rope.
        const bar = new Vector3().crossVectors(way, UP).normalize();
        this.hold(out, i, this.handle.clone().addScaledVector(bar, away * 0.105), way, UP.clone().negate().addScaledVector(way, -0.15), skeleton);
      } else {
        const beat = 0.06 * Math.sin(this.time * 3 + i) + 0.3 * pose.flail;
        out.hands[i].copy(out.hips).addScaledVector(spine, 0.36 + beat).addScaledVector(right, away * 0.52).addScaledVector(out.chestFacing, 0.2);
        const shoulder = out.hips.clone().addScaledVector(spine, 0.46).addScaledVector(right, 0.2 * away);
        this.easyHand(out, i, shoulder, UP.clone().negate().addScaledVector(right, 0.2 * away).normalize(), 0.15, skeleton);
      }
    });
    settle(out, middle, skeleton, holding);
  }

  /** An open hand that carries on from the forearm, a little up from it. `shoulder` is where the arm hangs from. */
  protected easyHand(stance: Stance, i: 0 | 1, shoulder: Vector3, palm: Vector3, lift: number, skeleton: Skeleton): void {
    const elbow = joint(shoulder, stance.hands[i], skeleton.upper, skeleton.fore, stance.elbows[i]);
    this.openHand(stance, i, stance.hands[i].clone().sub(elbow).normalize().addScaledVector(palm, -lift), palm);
  }

  /** An open hand, palm down, with the fingers along `way`. */
  protected openHand(stance: Stance, i: 0 | 1, way: Vector3, palm: Vector3 = UP.clone().negate()): void {
    stance.fingers[i].copy(way).normalize();
    stance.palms[i].copy(palm).addScaledVector(stance.fingers[i], -palm.dot(stance.fingers[i])).normalize();
    stance.grip[i] = 0;
  }

  /** The pose of someone in the water, falling or swimming. */
  private loose(pose: Pose, { middle }: Ground, out: Stance): void {
    const turn = new Quaternion(...pose.bodyRot);
    const way = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(turn);
    const swims = pose.mode === 'swimming';
    const t = this.time;
    out.hips.copy(middle).add(way(-0.03, -0.12, 0));
    out.hipsUp.copy(way(0.08, 1, 0)).normalize();
    out.hipsFacing.copy(way(1, 0, 0));
    out.chestUp.copy(way(swims ? 0.18 : 0.3, 1, 0)).normalize();
    out.chestFacing.copy(way(1, -0.2, 0)).normalize();
    out.look.copy(way(1, swims ? 0.05 : -0.35, 0)).normalize();
    out.crown.copy(way(0.2, 1, 0)).normalize();
    ([0, 1] as const).forEach((i) => {
      const away = i === 0 ? -1 : 1;
      // Swimmers tread water: hands sweep out and in just under the surface, and the legs circle.
      const beat = swims ? t * 4.2 + i * Math.PI : t * 9 + i * 2.1;
      const [s, c] = [Math.sin(beat), Math.cos(beat)];
      if (swims) {
        const sweep = Math.sin(t * 3.1);
        out.hands[i].copy(middle).add(way(0.34 + 0.06 * sweep, 0.22 + 0.03 * Math.cos(t * 3.1), away * (0.42 + 0.14 * sweep)));
        this.openHand(out, i, way(0.7, -0.1, away * 0.8), way(0, -1, away * 0.35 * Math.cos(t * 3.1)));
        out.feet[i].copy(middle).add(way(-0.12 + 0.16 * c, -0.72 + 0.08 * s, away * (0.2 + 0.07 * s)));
        out.toes[i].copy(way(0.7, -0.7, away * 0.2)).normalize();
      } else {
        out.hands[i].copy(middle).add(way(0.16 + 0.12 * c, 0.42 + 0.16 * s, away * (0.55 + 0.05 * c)));
        this.openHand(out, i, way(0.3 + 0.3 * c, 0.4 + 0.4 * s, away), way(0.4, -1, 0));
        out.feet[i].copy(middle).add(way(-0.06 - 0.14 * away + 0.12 * s, -0.8 + 0.08 * c, away * 0.22));
        out.toes[i].copy(way(0.5, -0.85, 0)).normalize();
      }
      out.insteps[i].copy(way(0.85, 0.5, 0)).addScaledVector(out.toes[i], -way(0.85, 0.5, 0).dot(out.toes[i])).normalize();
      out.toeBend[i] = -0.15;
      out.knees[i].copy(way(1, 0.1, away * 0.35)).normalize();
      out.elbows[i].copy(way(-0.5, -0.6, away * 0.7)).normalize();
      out.grip[i] = 0.12;
    });
  }
}
