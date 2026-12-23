import { Vector3, type PerspectiveCamera } from 'three';
import type { Pose } from './pose.ts';
import type { SurfSheet } from './surfSheet.ts';

/** How far from the rider, how high above still water on a 2 m wave, and how far round towards the beach from straight behind, rad. */
const FAR = 7.8;
const UP = 2.9;
const ROUND = 0.9;
/** How far round it goes when the rider heads back to the break, and the speeds along the wave where that starts and ends, m/s. */
const ROUND_BACK = 1.45;
const DOWN_THE_LINE = 2;
const BACK_TO_BREAK = -2;
/** Looks this far past the rider along the wave, m, and past the other way when they head back to the break. */
const PAST = 2.8;
const PAST_BACK = -2;
/** With the break this far behind it starts to look back and move out to keep it in the picture, and by here it has, m. */
const BREAK_NEAR = 4;
const BREAK_FAR = 13;
/** A break further off than this is left alone. */
const BREAK_GONE = 40;
const LOOKS_BACK = 1.8;
const MOVES_OUT = 1.6;
/** Kept above the water, m. */
const DRY = 0.9;
/** How tall the view is, and the least it may be across in a narrow window, degrees. */
const VIEW = 56;
const LEAST_ACROSS = 58;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/**
 * Follows a surfer from behind, above, and out towards the beach, so the wall ahead, the top and the bottom of the
 * wave all show. It moves with the wave and turns only with the slow drift of the ride, never with the board, so a
 * tap on a key doesn't swing the view. The horizon stays level.
 */
export class SurfCamera {
  /** The place it follows: metres ahead of the crest, height, and z. */
  private ahead = 0;
  private height = 0;
  private z = 0;
  /** Speed along the wave, slowly, m/s, and how far round the camera is, rad. */
  private along = 0;
  private round = ROUND;
  private roundSpeed = 0;
  /** How far the break has been left behind, 0 to 1. */
  private away = 0;
  /** Its own height, m. */
  private up = UP;
  /** How much of the rider the wave hides, 0 to 1. */
  covered = 0;

  update(camera: PerspectiveCamera, pose: Pose, sheet: SurfSheet, dt: number, originX: number, fresh: boolean): void {
    const wave = pose.wave!;
    const { time, riderPos: r, boardVel: v } = pose;
    const crest = wave.crestX(time);
    const ease = (now: number, wanted: number, quick: number) => (fresh ? wanted : now + (wanted - now) * (1 - Math.exp(-quick * dt)));

    // Only part of the way up and down the face with the rider, so moving on the wave shows. All the way off it.
    const front = r[0] - crest;
    const onFace = clamp(front, -1.5, 6);
    if (!fresh) this.ahead += (v[0] - wave.speed) * (front === onFace ? 0.6 : 1) * dt;
    this.ahead = ease(this.ahead, 1.6 + 0.6 * (onFace - 1.6) + (front - onFace), 3.5);
    this.height = ease(this.height, 0.45 * clamp(r[1], 0, 6), 3);
    this.z = fresh ? r[2] : this.z + v[2] * dt;
    this.z = ease(this.z, r[2], 5);

    // Someone paddling, or falling, isn't turning back.
    const up = pose.mode === 'riding';
    this.along = ease(this.along, up ? v[2] * wave.side : DOWN_THE_LINE, 2.2);
    const back = clamp((DOWN_THE_LINE - this.along) / (DOWN_THE_LINE - BACK_TO_BREAK), 0, 1);
    const wanted = ROUND + (ROUND_BACK - ROUND) * back * back * (3 - 2 * back);
    if (fresh) [this.round, this.roundSpeed] = [ROUND, 0];
    else {
      // A soft spring, so turning starts and ends gently.
      const steps = Math.max(1, Math.ceil(dt * 120));
      for (let i = 0; i < steps; i++) {
        this.roundSpeed += (6 * (wanted - this.round) - 4.9 * this.roundSpeed) * (dt / steps);
        this.round += this.roundSpeed * (dt / steps);
      }
    }

    const lead = (r[2] - wave.breakZ(time)) * wave.side;
    this.away = ease(this.away, lead > BREAK_GONE ? 0 : clamp((lead - BREAK_NEAR) / (BREAK_FAR - BREAK_NEAR), 0, 1), 0.9);

    // A narrow window sees less to the sides, so the view grows and the camera backs off.
    const across = Math.tan((LEAST_ACROSS * Math.PI) / 360);
    const tall = Math.tan((VIEW * Math.PI) / 360);
    const view = Math.min(1.05, Math.max(tall, across / camera.aspect));
    const size = clamp(wave.height / 2, 0.75, 1.4);
    const far = (FAR * (0.6 + 0.4 * size) + MOVES_OUT * this.away) * Math.max(1, Math.min(1.5, across / camera.aspect / view));

    const [sin, cos] = [Math.sin(this.round), Math.cos(this.round)];
    const x = this.ahead + far * sin;
    const z = this.z - wave.side * far * cos;
    this.up = ease(this.up, Math.max(UP * size + 0.4 * this.height, sheet.top(x, z, time) + DRY + 0.3), 4);
    const y = Math.max(this.up, sheet.top(x, z, time) + DRY);

    // Looks past the rider down the line, and towards the break once the rider turns back.
    const past = PAST_BACK + (PAST - PAST_BACK) * clamp((ROUND_BACK - this.round) / (ROUND_BACK - ROUND), 0, 1) - LOOKS_BACK * this.away;
    camera.position.set(crest + x - originX, y, z);
    camera.up.set(0, 1, 0);
    camera.lookAt(crest + this.ahead - 0.4 - originX, 0.8 + 0.8 * this.height, this.z + wave.side * past);
    const degrees = (Math.atan(view) * 360) / Math.PI;
    if (Math.abs(camera.fov - degrees) > 0.05) {
      camera.fov = degrees;
      camera.updateProjectionMatrix();
    }

    // Is there water between the camera and the rider? A falling lip is thin, so the wave says itself who is under it.
    let wet = wave.barrelAt(r[0], r[1], r[2], time) > 0.12;
    for (let i = 1; i <= 8 && !wet; i++) {
      const t = 0.08 + (0.85 * i) / 8;
      wet = sheet.nearest(front + (x - front) * t, r[1] + 0.3 + (y - r[1] - 0.3) * t, r[2] + (z - r[2]) * t, time).depth > 0;
    }
    this.covered = ease(this.covered, wet ? 1 : 0, 7);
  }

  /** Lifts the camera clear of the wave, wherever another camera may have moved it. */
  keepDry(camera: PerspectiveCamera, pose: Pose, sheet: SurfSheet, originX: number): void {
    const { x, z } = camera.position;
    camera.position.y = Math.max(camera.position.y, sheet.top(x + originX - sheet.wave.crestX(pose.time), z, pose.time) + DRY);
  }

  /** The rider as the camera sees them, for clearing the water in front of them. */
  sees(camera: PerspectiveCamera, pose: Pose, originX: number): Vector3 {
    camera.updateMatrixWorld();
    return new Vector3(pose.riderPos[0] - originX, pose.riderPos[1] + 0.1, pose.riderPos[2]).applyMatrix4(camera.matrixWorldInverse);
  }
}
