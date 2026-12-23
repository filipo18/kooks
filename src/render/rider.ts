import { CapsuleGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { smoothstep } from '../sim/math.ts';
import { ARMS_REACH, DRAWN_LOWER, FOOT_SPREAD, HELD_AT, STANCE_CENTRE } from '../sim/world.ts';
import { lieDown } from './paddler.ts';
import type { Pose } from './pose.ts';

export const UP = new Vector3(0, 1, 0);
export const THIGH = 0.49;
export const SHIN = 0.49;
export const UPPER_ARM = 0.29;
export const FOREARM = 0.29;
/** How long the hands take to leave the handle, s. */
const LET_GO = 0.3;

/** Where a knee or elbow goes, given both ends, the two lengths and the way it bends. */
export function joint(from: Vector3, to: Vector3, a: number, b: number, bend: Vector3, out: Vector3): Vector3 {
  const line = to.clone().sub(from);
  const distance = Math.max(0.05, line.length());
  line.divideScalar(distance);
  const along = Math.min(distance, (distance * distance + a * a - b * b) / (2 * distance));
  const off = Math.sqrt(Math.max(0, a * a - along * along));
  const side = bend.clone().addScaledVector(line, -bend.dot(line));
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
  return out.copy(from).addScaledVector(line, along).addScaledVector(side.normalize(), off);
}

/** A plain mannequin. Its feet and hips come from the physics, and the rest is worked out from those. */
export class RiderFigure {
  readonly group = new Group();
  readonly limbs: Record<string, Mesh> = {};
  readonly head: Mesh;
  private readonly suit = new MeshStandardMaterial({ color: '#e4572e', roughness: 0.7 });
  protected readonly dark = new MeshStandardMaterial({ color: '#1d2b33', roughness: 0.8 });
  protected readonly skin = new MeshStandardMaterial({ color: '#c98f6b', roughness: 0.8 });
  protected time = 0;
  /** How far from the physics' own middle of the body the hips are drawn, m. */
  protected readonly sunk = new Vector3();
  /** Where the hands hold the rope, in picture space. */
  readonly handle = new Vector3();
  /** Where the hands were, from the hips, when they last held it, and how long ago that is, s. */
  private readonly held = [new Vector3(), new Vector3()];
  private freeFor = Infinity;

  constructor() {
    const limb = (name: string, radius: number, material: MeshStandardMaterial) => {
      const mesh = new Mesh(new CapsuleGeometry(radius, 1, 4, 10), material);
      mesh.castShadow = true;
      this.limbs[name] = mesh;
      this.group.add(mesh);
    };
    for (const side of ['F', 'B']) {
      limb(`thigh${side}`, 0.078, this.dark);
      limb(`shin${side}`, 0.056, this.dark);
      limb(`foot${side}`, 0.042, this.skin);
      limb(`upper${side}`, 0.047, this.suit);
      limb(`fore${side}`, 0.038, this.skin);
    }
    limb('torso', 0.142, this.suit);
    limb('waist', 0.125, this.dark);
    limb('neck', 0.052, this.skin);
    this.head = new Mesh(new SphereGeometry(0.115, 18, 14), this.skin);
    this.head.castShadow = true;
    this.group.add(this.head);
  }

  readonly stretch = (name: string, a: Vector3, b: Vector3): void => {
    const mesh = this.limbs[name];
    const line = b.clone().sub(a);
    const size = Math.max(0.01, line.length());
    mesh.position.copy(a).addScaledVector(line, 0.5);
    mesh.quaternion.setFromUnitVectors(UP, line.divideScalar(size));
    mesh.scale.y = size;
  };

  update(pose: Pose, originX: number, tow: Vector3, dt: number): void {
    this.time += dt;
    const at = (p: ArrayLike<number>) => new Vector3(p[0] - originX, p[1], p[2]);
    const hips = at(pose.riderPos).add(this.sunk);
    const feet = [new Vector3(), new Vector3()];
    const knees = [new Vector3(), new Vector3()];
    const hands = [new Vector3(), new Vector3()];
    const facing = new Vector3();
    const spine = new Vector3();
    const toes = new Vector3();
    const bend = [new Vector3(), new Vector3()];

    if (pose.mode === 'riding' || pose.mode === 'paddling') {
      const turn = new Matrix4().makeRotationFromQuaternion(new Quaternion(...pose.boardRot));
      const nose = new Vector3().setFromMatrixColumn(turn, 0);
      const top = new Vector3().setFromMatrixColumn(turn, 1);
      const side = new Vector3().setFromMatrixColumn(turn, 2);
      const board = at(pose.boardPos);
      feet.forEach((foot, i) => {
        const x = STANCE_CENTRE + (i === 0 ? 1 : -1) * FOOT_SPREAD * 0.85;
        foot.copy(board).addScaledVector(nose, x).addScaledVector(top, 0.1);
      });
      const legs = hips.clone().sub(feet[0].clone().add(feet[1]).multiplyScalar(0.5));
      const crouch = Math.min(1, Math.max(0, (0.86 - legs.length()) / 0.4));
      toes.copy(side);
      const pull = tow.clone().sub(hips).setY(0).normalize();
      // Upright shoulders over leaning legs, folding forward in a crouch.
      facing.copy(side).multiplyScalar(0.55).add(pull.clone().multiplyScalar(pose.roped ? 0.9 : 0.45)).setY(0).normalize();
      spine.copy(legs).normalize().multiplyScalar(0.55).addScaledVector(UP, 0.55).addScaledVector(facing, 0.1 + 0.55 * crouch).normalize();
      const tilt = new Vector3(...pose.bodyTilt);
      spine.applyAxisAngle(tilt.clone().normalize(), tilt.length());
      bend[0].copy(side).addScaledVector(nose, 0.55);
      bend[1].copy(side).addScaledVector(nose, 0.05);
    } else {
      const turn = new Quaternion(...pose.bodyRot);
      const local = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(turn);
      const kick = pose.mode === 'swimming' ? 0.14 * Math.sin(this.time * 4) : 0.12 * Math.sin(this.time * 11);
      feet[0].copy(hips).add(local(0.12 + kick, -0.86, 0.2));
      feet[1].copy(hips).add(local(-0.1 - kick, -0.84, -0.2));
      facing.copy(local(1, 0, 0));
      spine.copy(local(0.05, 1, 0)).normalize();
      toes.copy(facing);
      bend[0].copy(facing);
      bend[1].copy(facing);
    }

    const shoulderLine = new Vector3().crossVectors(facing, spine).normalize();
    const chest = hips.clone().addScaledVector(spine, 0.4);
    const neck = hips.clone().addScaledVector(spine, 0.5);
    this.head.position.copy(hips).addScaledVector(spine, 0.7).addScaledVector(facing, 0.03);

    const holding = pose.mode === 'riding' && pose.roped;
    this.handle.copy(hips).addScaledVector(spine, HELD_AT).add(tow.clone().sub(hips).normalize().multiplyScalar(0.5));
    // Drawn all the way in, it is held just in front of the hip.
    this.handle.lerp(hips.clone().addScaledVector(spine, HELD_AT - DRAWN_LOWER).addScaledVector(facing, 0.19), pose.armsIn / ARMS_REACH);
    this.freeFor = holding ? 0 : this.freeFor + dt;
    hands.forEach((hand, i) => {
      const out = i === 0 ? -1 : 1;
      if (holding) {
        hand.copy(this.handle).addScaledVector(shoulderLine, out * 0.13);
        this.held[i].subVectors(hand, hips);
      } else {
        const wave = pose.mode === 'crashed' ? 0.3 * Math.sin(this.time * 13 + i * 2) : 0.06 * Math.sin(this.time * 3 + i);
        hand.copy(chest).addScaledVector(shoulderLine, out * 0.55).addScaledVector(spine, 0.02 + wave + 0.35 * pose.flail).addScaledVector(facing, 0.15);
        hand.lerp(hips.clone().add(this.held[i]), 1 - smoothstep(0, LET_GO, this.freeFor));
      }
    });

    (['F', 'B'] as const).forEach((name, i) => {
      const out = i === 0 ? 1 : -1;
      const legLine = feet[0].clone().sub(feet[1]).normalize();
      const hip = hips.clone().addScaledVector(legLine, out * 0.09).addScaledVector(spine, -0.03);
      joint(hip, feet[i], THIGH, SHIN, bend[i], knees[i]);
      this.stretch(`thigh${name}`, hip, knees[i]);
      this.stretch(`shin${name}`, knees[i], feet[i]);
      this.stretch(`foot${name}`, feet[i].clone().addScaledVector(toes, -0.07), feet[i].clone().addScaledVector(toes, 0.13));
      const shoulder = chest.clone().addScaledVector(shoulderLine, (i === 0 ? -1 : 1) * 0.185);
      const elbow = joint(shoulder, hands[i], UPPER_ARM, FOREARM, spine.clone().negate().addScaledVector(shoulderLine, (i === 0 ? -1 : 1) * 0.5), new Vector3());
      this.stretch(`upper${name}`, shoulder, elbow);
      this.stretch(`fore${name}`, elbow, hands[i]);
    });
    this.stretch('waist', hips.clone().addScaledVector(spine, -0.02), hips.clone().addScaledVector(spine, 0.16));
    this.stretch('neck', hips.clone().addScaledVector(spine, 0.44), this.head.position);
    this.stretch('torso', hips.clone().addScaledVector(spine, 0.2), neck.addScaledVector(spine, -0.08));
    if (pose.mode === 'paddling') lieDown(this, pose, originX);
  }
}
