import { Matrix4, Quaternion, Vector3, type Bone } from 'three';
import { BONES } from './bones.ts';
import type { Stance } from './stance.ts';

type Joints = Record<string, Vector3>;
const SIDES = ['L', 'R'] as const;
/** How much of the turn from hips to chest each bone of the back has done. */
const BACK = { pelvis: 0, spine1: 0.08, spine2: 0.3, spine3: 0.55, spine4: 0.8, chest: 1 } as const;
/** How far each joint of a finger closes round a handle, rad, and how far it is closed at rest. */
const CLOSED = [1.15, 1.45, 0.85];
const LOOSE = [0.14, 0.275, 0.175];
/** The thumb's own three joints. */
const THUMB_CLOSED = [0.35, 0.6, 0.7];
/** An arm or leg is never quite straight. */
const STRAIGHTEST = 0.995;

/** How deep the suit's folds are drawn with nothing bent. */
const SLACK = 0.22;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** The turn that takes x to `axis` and y as near as it can to `pole`. */
function frame(axis: Vector3, pole: Vector3): Quaternion {
  const x = axis.clone().normalize();
  const y = pole.clone().addScaledVector(x, -pole.dot(x));
  if (y.lengthSq() < 1e-6) y.set(-x.y, x.z, x.x).addScaledVector(x, -(-x.y * x.x + x.z * x.y + x.x * x.z));
  y.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)));
}

/** The part of a turn that goes round `axis`. */
function twist(turn: Quaternion, axis: Vector3): Quaternion {
  const along = turn.x * axis.x + turn.y * axis.y + turn.z * axis.z;
  const t = new Quaternion(axis.x * along, axis.y * along, axis.z * along, turn.w);
  return t.lengthSq() < 1e-9 ? t.identity() : t.normalize();
}

/** Where a knee or elbow goes, given both ends, the two lengths and the way it points. */
export function joint(from: Vector3, to: Vector3, a: number, b: number, bend: Vector3): Vector3 {
  const line = to.clone().sub(from);
  const distance = clamp(line.length(), Math.abs(a - b) + 0.02, a + b);
  line.normalize();
  const along = (distance * distance + a * a - b * b) / (2 * distance);
  const off = Math.sqrt(Math.max(0, a * a - along * along));
  const side = bend.clone().addScaledVector(line, -bend.dot(line));
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
  return from.clone().addScaledVector(line, along).addScaledVector(side.normalize(), off);
}

/** Turns a pose into the place of every bone. Knows the body's own lengths, so limbs never stretch. */
/** The furthest the head turns against the chest, radians. */
const NECK = 1.3;

export class Skeleton {
  readonly joints: Joints;
  readonly thigh: number;
  readonly shin: number;
  readonly upper: number;
  readonly fore: number;
  /** Ankle height over the sole, and from the ankle to the middle of the sole along the foot, m. */
  readonly ankle: number;
  readonly arch: number;
  /** From the wrist to what a closed hand holds: along the fingers and out of the palm, m. */
  readonly held = [0.088, 0.03] as const;
  private readonly rest: Record<string, Quaternion> = {};
  private readonly places: Record<string, Vector3> = {};
  private readonly turns: Record<string, Quaternion> = {};
  private readonly palm: Record<string, Vector3> = {};

  constructor(joints: Joints) {
    this.joints = joints;
    const { hipL, kneeL, footL, shoulderL, elbowL, handL, toesL } = joints;
    this.thigh = hipL.distanceTo(kneeL);
    this.shin = kneeL.distanceTo(footL);
    this.upper = shoulderL.distanceTo(elbowL);
    this.fore = elbowL.distanceTo(handL);
    this.ankle = footL.y;
    this.arch = 0.42 * (toesL.x - footL.x);
    for (const s of SIDES) {
      const j = (name: string) => joints[name + s];
      const elbow = j('elbow').clone().sub(j('shoulder').clone().add(j('hand')).multiplyScalar(0.5));
      this.rest[`upper${s}`] = frame(j('elbow').clone().sub(j('shoulder')), elbow).invert();
      this.rest[`fore${s}`] = frame(j('hand').clone().sub(j('elbow')), elbow).invert();
      const forward = new Vector3(1, 0, 0);
      this.rest[`thigh${s}`] = frame(j('knee').clone().sub(j('hip')), forward).invert();
      this.rest[`shin${s}`] = frame(j('foot').clone().sub(j('knee')), forward).invert();
      const along = j('finger31').clone().sub(j('hand'));
      const palm = along.clone().cross(j('finger51').clone().sub(j('finger21'))).normalize().multiplyScalar(s === 'R' ? 1 : -1);
      this.palm[s] = palm;
      this.rest[`hand${s}`] = frame(along, palm).invert();
      this.rest[`foot${s}`] = frame(j('toes').clone().sub(j('foot')).setY(0), new Vector3(0, 1, 0)).invert();
    }
  }

  /** Where the pose puts one of the body's own joints, after `solve`. */
  at(bone: string, joint: string): Vector3 {
    return this.joints[joint].clone().sub(this.joints[HANGS[bone] ?? bone]).applyQuaternion(this.turns[bone]).add(this.places[bone]);
  }

  turn(bone: string): Quaternion {
    return this.turns[bone];
  }

  private put(bone: string, place: Vector3, turn: Quaternion): void {
    this.places[bone] = place;
    this.turns[bone] = turn;
  }

  solve(pose: Stance, deckUp?: Vector3, brace = 0): void {
    const { joints: J, places, rest } = this;
    const freeArms = deckUp !== undefined || brace > 0;
    const standing = new Quaternion();
    const upright = (up: Vector3, facing: Vector3) => {
      const x = facing.clone().addScaledVector(up, -facing.dot(up) / up.lengthSq());
      return frame(x, up);
    };
    const hips = upright(pose.hipsUp, pose.hipsFacing);
    const chest = upright(pose.chestUp, pose.chestFacing);
    const wanted = frame(pose.look, pose.crown);
    // The eyes go the rest of the way.
    const head = chest.clone().slerp(wanted, Math.min(1, NECK / Math.max(0.01, chest.angleTo(wanted))));

    // Up the back from the hips. Each bone turns a little more towards the chest.
    const middle = J.hipL.clone().add(J.hipR).multiplyScalar(0.5);
    let below = middle;
    let place = pose.hips.clone();
    let turn = hips;
    const climb = (bone: string, next: Quaternion) => {
      place = J[bone].clone().sub(below).applyQuaternion(turn).add(place);
      [below, turn] = [J[bone], next];
      this.put(bone, place, next);
    };
    for (const [bone, share] of Object.entries(BACK)) climb(bone, hips.clone().slerp(chest, share));
    climb('neck1', chest.clone().slerp(head, 0.3));
    climb('neck2', chest.clone().slerp(head, 0.65));
    climb('head', head);

    const legs = SIDES.map((s, i) => {
      const hip = J[`hip${s}`].clone().sub(middle).applyQuaternion(hips).add(pose.hips);
      const foot = pose.feet[i].clone();
      const leg = foot.clone().sub(hip);
      const tallest = (this.thigh + this.shin) * STRAIGHTEST;
      if (leg.length() > tallest) foot.copy(hip).addScaledVector(leg.normalize(), tallest);
      const knee = joint(hip, foot, this.thigh, this.shin, pose.knees[i]);
      return { hip, foot, knee };
    });
    SIDES.forEach((s, i) => {
      const out = i === 0 ? -1 : 1;
      const { hip, foot, knee } = legs[i];
      // The shoulder blade follows the arm: up when it is raised, and forward when it reaches.
      const base = J[`clavicle${s}`].clone().sub(J.chest).applyQuaternion(chest).add(places.chest);
      const toShoulder = J[`shoulder${s}`].clone().sub(J[`clavicle${s}`]);
      const reach = pose.hands[i].clone().sub(toShoulder.clone().applyQuaternion(chest).add(base)).applyQuaternion(chest.clone().invert());
      const far = clamp(reach.length() / (this.upper + this.fore), 0, 1);
      reach.normalize();
      const lift = clamp(0.12 + 0.42 * reach.y, -0.06, 0.5) * (0.4 + 0.6 * far) - pose.shoulderDrop;
      const forward = clamp(0.42 * reach.x * far, -0.3, 0.42);
      const blade = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -out * lift)
        .premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -out * -forward)).premultiply(chest);
      this.put(`clavicle${s}`, base, blade);
      const shoulder = toShoulder.applyQuaternion(blade).add(base);

      const hand = pose.hands[i].clone();
      // Allow for the palm and fingertips after the arm has swung past its target.
      if (freeArms) {
        const outside = new Vector3(0, 0, out).applyQuaternion(chest);
        const facing = new Vector3(1, 0, 0).applyQuaternion(chest);
        // The spinning chest can overtake a trailing arm in a fall.
        // Keep the wrist on its own side until the hand catches up.
        if (brace) {
          const side = hand.clone().sub(shoulder).dot(outside);
          hand.addScaledVector(outside, brace * Math.max(0, (i ? 0.09 : 0.26) - side));
          if (i === 0) {
            const high = hand.clone().sub(shoulder).dot(pose.chestUp);
            hand.addScaledVector(pose.chestUp, brace * Math.max(0, 0.04 - high));
          }
          const front = hand.clone().sub(shoulder).dot(facing);
          hand.addScaledVector(facing, brace * Math.max(0, 0.17 - front));
        } else if (deckUp) {
          // On a steep bank, put the palm beyond the knee on the water side.
          const tilt = clamp((-outside.dot(deckUp) - 0.22) / 0.69, 0, 1);
          const clear = hand.clone().sub(knee).dot(pose.chestUp);
          hand.addScaledVector(pose.chestUp, Math.max(0, 0.265 * tilt - clear) * tilt);
          const ahead = hand.clone().sub(shoulder).dot(facing);
          hand.addScaledVector(facing, Math.max(0, 0.04 - ahead));
          const beside = hand.clone().sub(knee).dot(outside);
          const close = clamp(1 - (hand.distanceTo(knee) - 0.16) / 0.32, 0, 1);
          hand.addScaledVector(outside, Math.max(0, 0.285 - beside) * close);
          // A swinging wrist can cross either thigh as the rail changes.
          for (const leg of legs) {
            const thigh = leg.knee.clone().sub(leg.hip);
            const delta = hand.clone().sub(leg.hip);
            delta.addScaledVector(thigh, -clamp(delta.dot(thigh) / thigh.lengthSq(), 0, 1));
            const gap = delta.length();
            if (gap < 0.28) hand.addScaledVector(delta, (0.28 - gap) / Math.max(gap, 0.1));
          }
          const height = hand.clone().sub(foot).dot(deckUp);
          hand.addScaledVector(deckUp, Math.max(0, 0.2 - height));
        }
      }
      const arm = hand.clone().sub(shoulder);
      const length = this.upper + this.fore;
      const longest = length * (freeArms ? (i ? 0.92 : 0.955) : STRAIGHTEST);
      if (freeArms) hand.copy(shoulder).add(arm.clampLength(length * 0.42, longest));
      else if (arm.length() > longest) hand.copy(shoulder).addScaledVector(arm.normalize(), longest);
      // Carry the bend around with a sweeping wrist. Projecting a fixed
      // elbow direction onto a crossing arm can make it flip at the chest.
      let bendArm = pose.elbows[i];
      if (deckUp) {
        const facing = new Vector3(1, 0, 0).applyQuaternion(chest);
        const swing = new Quaternion().setFromUnitVectors(facing, arm.normalize());
        bendArm = bendArm.clone().addScaledVector(facing, -bendArm.dot(facing)).applyQuaternion(swing);
      }
      const elbow = joint(shoulder, hand, this.upper, this.fore, bendArm);
      const poke = elbow.clone().sub(shoulder.clone().add(hand).multiplyScalar(0.5));
      if (poke.length() < 0.02) poke.copy(pose.elbows[i]);
      const upper = frame(elbow.clone().sub(shoulder), poke).multiply(rest[`upper${s}`]);
      const fore = frame(hand.clone().sub(elbow), poke).multiply(rest[`fore${s}`]);
      // Skin by the shoulder only follows part of the arm's twist.
      const restArm = J[`elbow${s}`].clone().sub(J[`shoulder${s}`]).normalize();
      const swung = new Quaternion().setFromUnitVectors(restArm.clone().applyQuaternion(blade), restArm.clone().applyQuaternion(upper)).multiply(blade);
      const top = swung.clone().slerp(upper, 0.45);
      this.put(`shoulderHalf${s}`, shoulder, blade.clone().slerp(top, 0.5));
      this.put(`upper1${s}`, shoulder, top);
      this.put(`upper2${s}`, shoulder, swung.clone().slerp(upper, 0.95));
      this.put(`elbowHalf${s}`, elbow, upper.clone().slerp(fore, 0.5));
      this.put(`fore1${s}`, elbow, fore);

      // The forearm turns with the hand, more the nearer it is to it. A wrist only bends so far.
      const fingers = freeArms ? hand.clone().sub(elbow).normalize().lerp(pose.fingers[i], 0.21) : pose.fingers[i];
      const grip = frame(fingers, pose.palms[i]).multiply(rest[`hand${s}`]);
      const foreWay = J[`hand${s}`].clone().sub(J[`elbow${s}`]).normalize();
      const between = fore.clone().invert().multiply(grip);
      const roll = twist(between, foreWay);
      const bend = roll.clone().invert().premultiply(between);
      const angle = 2 * Math.acos(clamp(Math.abs(bend.w), 0, 1));
      const most = 1.15;
      if (angle > most) grip.copy(fore).multiply(standing.clone().slerp(bend, most / angle)).multiply(roll);
      this.put(`fore2${s}`, elbow, fore.clone().multiply(standing.clone().slerp(roll, 0.6)));
      this.put(`hand${s}`, hand, grip);
      this.curl(s, i, grip, hand, pose.grip[i]);

      const point = knee.clone().sub(hip.clone().add(foot).multiplyScalar(0.5));
      if (point.length() < 0.02) point.copy(pose.knees[i]);
      const thigh = frame(knee.clone().sub(hip), point).multiply(rest[`thigh${s}`]);
      const shin = frame(foot.clone().sub(knee), point).multiply(rest[`shin${s}`]);
      const restThigh = J[`knee${s}`].clone().sub(J[`hip${s}`]).normalize();
      const swungThigh = new Quaternion().setFromUnitVectors(restThigh.clone().applyQuaternion(hips), restThigh.clone().applyQuaternion(thigh)).multiply(hips);
      const topThigh = swungThigh.clone().slerp(thigh, 0.5);
      this.put(`hipHalf${s}`, hip, hips.clone().slerp(topThigh, 0.5));
      this.put(`thigh1${s}`, hip, topThigh);
      this.put(`thigh2${s}`, hip, thigh);
      this.put(`kneeHalf${s}`, knee, thigh.clone().slerp(shin, 0.5));
      this.put(`shin1${s}`, knee, shin);
      const sole = frame(pose.toes[i], pose.insteps[i]).multiply(rest[`foot${s}`]);
      const down = J[`foot${s}`].clone().sub(J[`knee${s}`]).normalize();
      this.put(`shin2${s}`, knee, shin.clone().multiply(standing.clone().slerp(twist(shin.clone().invert().multiply(sole), down), 0.4)));
      this.put(`foot${s}`, foot, sole);
      const ball = J[`toes${s}`].clone().sub(J[`foot${s}`]).applyQuaternion(sole).add(foot);
      this.put(`toes${s}`, ball, sole.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), pose.toeBend[i])));
    });
  }

  private curl(s: 'L' | 'R', i: number, hand: Quaternion, wrist: Vector3, grip: number): void {
    const { joints: J } = this;
    for (let f = 1; f <= 5; f++) {
      let turn = hand;
      let place = J[`finger${f}1${s}`].clone().sub(J[`hand${s}`]).applyQuaternion(hand).add(wrist);
      for (let k = 0; k < 3; k++) {
        const [from, to] = [J[`finger${f}${k + 1}${s}`], J[`finger${f}${k + 2}${s}`]];
        const way = to.clone().sub(from).normalize();
        // The thumb closes across the palm, the others into it.
        const into = f === 1 ? J[`finger31${s}`].clone().sub(from).addScaledVector(this.palm[s], 0.05) : this.palm[s];
        const axis = way.clone().cross(into).normalize();
        const shut = f === 1 ? THUMB_CLOSED[k] : CLOSED[k];
        // The base hand already has a curl and a wide spread. Ease the fingers together
        // while leaving the index straighter than the little finger.
        if (k === 0) {
          const along = J[`finger31${s}`].clone().sub(J[`hand${s}`]).normalize();
          const toward = f === 1 ? along.addScaledVector(this.palm[s], 0.46).normalize() : along;
          const gather = new Quaternion().setFromUnitVectors(way, toward);
          turn = turn.clone().multiply(new Quaternion().slerp(gather, (f === 1 ? 0.43 : f === 2 ? 0.49 : f === 5 ? 0.55 : 0.72) * (1 - grip)));
        }
        const open = f === 1 ? 0.07 : LOOSE[k] * (0.28 + 0.24 * f - 0.055 * i);
        turn = turn.clone().multiply(new Quaternion().setFromAxisAngle(axis, open + (shut - open) * grip - (f === 1 ? 0 : 0.13)));
        this.put(`finger${f}${k + 1}${s}`, place, turn);
        place = to.clone().sub(from).applyQuaternion(turn).add(place);
      }
    }
  }

  /** Moves the drawn bones. They hang from nothing, and carry how far each has moved from the way the body was made. */
  move(bones: Bone[], bends: Float32Array): void {
    const one = new Vector3(1, 1, 1);
    BONES.forEach((name, i) => {
      const from = this.joints[HANGS[name] ?? name].clone().applyQuaternion(this.turns[name]).negate().add(this.places[name]);
      bones[i].matrixWorld.compose(from, this.turns[name], one);
      bones[i].matrix.copy(bones[i].matrixWorld);
      bends[i] = SLACK;
    });
    // Folds go with the angle between what is on either side of a joint.
    const bent = (bone: string, a: string, b: string, most: number) => {
      const angle = this.turns[a].angleTo(this.turns[b]);
      bends[BONES.indexOf(bone)] = SLACK + (1 - SLACK) * Math.min(1, angle / most);
    };
    for (const s of SIDES) {
      bent(`elbowHalf${s}`, `upper2${s}`, `fore1${s}`, 1.8);
      bent(`kneeHalf${s}`, `thigh2${s}`, `shin1${s}`, 1.9);
      bent(`hipHalf${s}`, 'pelvis', `thigh2${s}`, 1.7);
      bent(`shoulderHalf${s}`, `clavicle${s}`, `upper2${s}`, 1.6);
      bent(`fore2${s}`, `fore1${s}`, `hand${s}`, 2.5);
    }
    for (const bone of ['spine1', 'spine2', 'spine3', 'spine4']) bent(bone, 'pelvis', 'chest', 1.3);
  }
}

/** The joint each bone turns in, where they have different names. */
const HANGS: Record<string, string> = {};
for (const s of SIDES) {
  for (const [bone, at] of Object.entries({
    shoulderHalf: 'shoulder', upper1: 'shoulder', upper2: 'shoulder', elbowHalf: 'elbow', fore1: 'elbow', fore2: 'elbow',
    hipHalf: 'hip', thigh1: 'hip', thigh2: 'hip', kneeHalf: 'knee', shin1: 'knee', shin2: 'knee',
  })) HANGS[bone + s] = at + s;
}
