import { Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { STANCE_CENTRE } from '../sim/world.ts';
import { lieDown } from './paddler.ts';
import type { Pose } from './pose.ts';
import { FOREARM, joint, RiderFigure, SHIN, THIGH, UP, UPPER_ARM } from './rider.ts';

/** How far ahead of and behind the middle of the stance the feet are, m. */
const FRONT_FOOT = 0.31;
const BACK_FOOT = -0.37;
/** How far the chest is open towards the nose with no turn, and how much a full turn adds or takes, rad. */
const OPEN = 0.65;
const LEADS = 0.75;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/**
 * The same mannequin, standing like a surfer. Feet and the middle of the body come from the physics. The hips sit
 * lower than that middle and the chest leans out over the toes, as they do on someone with bent knees. How low,
 * and which way the shoulders point, comes from the legs, the push in them, the edge and the turn.
 */
export class SurferFigure extends RiderFigure {
  /** Eased numbers: how low, how far the shoulders lead a turn, how far over, and the way the head points, rad. */
  private low = 0.3;
  private lead = 0;
  private over = 0;
  private gaze = 0;
  private restarts = -1;

  constructor() {
    super();
    // Hair, so you can see which way they look.
    const hair = new Mesh(new SphereGeometry(0.123, 18, 12, 0, 2 * Math.PI, 0, 1.75), new MeshStandardMaterial({ color: '#3a2417', roughness: 0.9 }));
    hair.rotation.z = 0.62;
    hair.position.set(-0.012, 0.006, 0);
    hair.castShadow = true;
    const nose = new Mesh(new SphereGeometry(0.022, 8, 6), this.skin);
    nose.position.set(0.116, -0.012, 0);
    this.head.add(hair, nose);
  }

  override update(pose: Pose, originX: number, tow: Vector3, dt: number): void {
    if (pose.mode !== 'riding' && pose.mode !== 'paddling') {
      this.sunk.multiplyScalar(Math.exp(-6 * dt));
      this.head.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), new Vector3(1, 0, 0).applyQuaternion(new Quaternion(...pose.bodyRot)));
      super.update(pose, originX, tow, dt);
      return;
    }
    this.time += dt;
    const turn = new Matrix4().makeRotationFromQuaternion(new Quaternion(...pose.boardRot));
    const nose = new Vector3().setFromMatrixColumn(turn, 0);
    const top = new Vector3().setFromMatrixColumn(turn, 1);
    const side = new Vector3().setFromMatrixColumn(turn, 2);
    const at = (p: ArrayLike<number>) => new Vector3(p[0] - originX, p[1], p[2]);
    const board = at(pose.boardPos);
    const middle = at(pose.riderPos);
    const feet = [FRONT_FOOT, BACK_FOOT].map((x) => board.clone().addScaledVector(nose, STANCE_CENTRE + x).addScaledVector(top, 0.1));
    const between = feet[0].clone().add(feet[1]).multiplyScalar(0.5);
    const legs = middle.clone().sub(between);
    const reach = legs.length();
    const body = legs.divideScalar(Math.max(0.1, reach));

    const fresh = pose.restarts !== this.restarts;
    this.restarts = pose.restarts;
    const ease = (now: number, wanted: number, quick: number) => (fresh ? wanted : now + (wanted - now) * (1 - Math.exp(-quick * dt)));
    // Short legs and a heavy push both bend the knees.
    this.low = ease(this.low, clamp((0.96 - reach) / 0.5 + 0.35 * clamp(pose.load - 1, -0.6, 1.4), 0, 1), 9);
    this.lead = ease(this.lead, clamp(0.65 * pose.edge + 0.22 * pose.turnRate, -1, 1), 7);
    this.over = ease(this.over, clamp(pose.lean / 0.8, -1, 1), 8);
    const { low, lead, over } = this;
    const deep = Math.abs(over);

    const hips = middle.clone()
      .addScaledVector(body, -(0.2 + 0.12 * low))
      .addScaledVector(side, -(0.06 + 0.13 * low))
      .addScaledVector(nose, -0.05 - 0.04 * low);
    this.sunk.subVectors(hips, middle);

    // Shoulders turn before the board does: away from the nose into a turn to the toes, past it into one to the heels.
    const open = OPEN - LEADS * lead;
    const facing = side.clone().multiplyScalar(Math.cos(open)).addScaledVector(nose, Math.sin(open)).normalize();
    // The chest ends up over the toes and above the middle of the body, and shoulders stay more level than the legs.
    const spine = middle.clone().addScaledVector(body, 0.2).addScaledVector(side, 0.05 + 0.12 * low).sub(hips).normalize()
      .addScaledVector(UP, 0.35).addScaledVector(facing, 0.42 * low).addScaledVector(nose, 0.12 + 0.16 * low + 0.5 * pose.pressure[0]).normalize();
    const tilt = new Vector3(...pose.bodyTilt);
    if (tilt.lengthSq() > 1e-8) spine.applyAxisAngle(tilt.clone().normalize(), tilt.length());
    facing.addScaledVector(spine, -facing.dot(spine)).normalize();
    const back = new Vector3().crossVectors(facing, spine).normalize();
    const chest = hips.clone().addScaledVector(spine, 0.4);

    // The head looks along the way they go, and into a turn before it comes.
    const { boardVel: v } = pose;
    const going = Math.hypot(v[0], v[2]) > 1 ? Math.atan2(v[2], v[0]) : Math.atan2(nose.z, nose.x);
    const chestWay = Math.atan2(facing.z, facing.x);
    const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
    this.gaze = ease(this.gaze, clamp(wrap(going + 0.55 * lead + 0.25 * pose.turnRate - chestWay), -1.35, 1.35), 8);
    const look = new Vector3(Math.cos(chestWay + this.gaze), -0.12, Math.sin(chestWay + this.gaze)).normalize();
    this.head.position.copy(hips).addScaledVector(spine, 0.67).addScaledVector(look, 0.05);
    const crown = UP.clone().addScaledVector(spine, 0.8);
    const ear = new Vector3().crossVectors(look, crown).normalize();
    this.head.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(look, new Vector3().crossVectors(ear, look), ear));

    // Front arm out ahead and low, back arm out behind. In a turn the inside hand goes down to the water.
    const sway = 0.02 * Math.sin(this.time * 2.3);
    const inside = side.clone().multiplyScalar(Math.sign(over)).setY(0);
    const toes = Math.max(0, over);
    const heels = Math.max(0, -over);
    const hands = [
      chest.clone().addScaledVector(back, -0.6).addScaledVector(facing, 0.26 - 0.06 * low).addScaledVector(UP, -0.06 - 0.06 * low + sway + 0.16 * toes - 0.12 * heels)
        .addScaledVector(inside, 0.05 * toes + 0.2 * heels),
      chest.clone().addScaledVector(back, 0.58).addScaledVector(facing, 0.12).addScaledVector(UP, 0.02 - sway - 0.38 * toes + 0.2 * heels)
        .addScaledVector(inside, 0.2 * toes - 0.1 * heels),
    ];
    hands.forEach((hand, i) => hand.addScaledVector(UP, 0.3 * pose.flail + 0.12 * pose.flail * Math.sin(this.time * 11 + 2 * i)));

    const line = nose.clone();
    const knees = [
      side.clone().multiplyScalar(0.75).addScaledVector(nose, 0.75),
      // The back knee tucks in towards the front one.
      side.clone().multiplyScalar(0.8).addScaledVector(nose, 0.45 + 0.3 * low),
    ];
    const toe = [side.clone().multiplyScalar(0.8).addScaledVector(nose, 0.6), side.clone().addScaledVector(nose, 0.08)];
    (['F', 'B'] as const).forEach((name, i) => {
      const out = i === 0 ? -1 : 1;
      const hip = hips.clone().addScaledVector(line, -out * 0.09).addScaledVector(spine, -0.02);
      const knee = joint(hip, feet[i], THIGH, SHIN, knees[i], new Vector3());
      this.stretch(`thigh${name}`, hip, knee);
      this.stretch(`shin${name}`, knee, feet[i]);
      toe[i].normalize();
      this.stretch(`foot${name}`, feet[i].clone().addScaledVector(toe[i], -0.07), feet[i].clone().addScaledVector(toe[i], 0.13));
      const shoulder = chest.clone().addScaledVector(back, out * 0.185);
      const elbow = joint(shoulder, hands[i], UPPER_ARM, FOREARM, UP.clone().negate().addScaledVector(facing, -0.5 - 0.4 * deep), new Vector3());
      this.stretch(`upper${name}`, shoulder, elbow);
      this.stretch(`fore${name}`, elbow, hands[i]);
    });
    this.stretch('waist', hips.clone().addScaledVector(spine, -0.02), hips.clone().addScaledVector(spine, 0.16));
    this.stretch('neck', hips.clone().addScaledVector(spine, 0.44), this.head.position);
    this.stretch('torso', hips.clone().addScaledVector(spine, 0.2), hips.clone().addScaledVector(spine, 0.42));
    if (pose.mode === 'paddling') lieDown(this, pose, originX);
  }
}
