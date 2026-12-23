import { Vector3, type PerspectiveCamera } from 'three';
import type { Pose } from './pose.ts';

/** How far behind the rider, towards the beach, and above, m. */
const BACK = 6.2;
const OUT = 3.2;
const UP = 1.9;

/** Follows a surfer from behind and a little towards the beach, so both the top and the bottom of the wave show. */
export class SurfCamera {
  private readonly position = new Vector3();
  private readonly target = new Vector3();

  update(camera: PerspectiveCamera, pose: Pose, dt: number, originX: number, fresh: boolean): void {
    const wave = pose.wave!;
    const { riderPos: r, boardVel: v } = pose;
    const crest = wave.crestX(pose.time);
    // Part of the way with the rider up and down the face, so moving on the wave can be seen.
    const x = crest + 1.5 + 0.75 * (r[0] - crest - 1.5);
    const goal = new Vector3(x + OUT, 0.55 * r[1] + UP, r[2] - wave.side * BACK);
    const look = new Vector3(x + 0.12 * (v[0] - wave.speed), 0.6 * r[1] + 0.35, r[2] + wave.side * 5);
    const ease = fresh ? 1 : 1 - Math.exp(-5 * dt);
    if (!fresh) {
      const carry = new Vector3(v[0] * dt, 0, v[2] * dt);
      this.position.add(carry);
      this.target.add(carry);
    }
    this.position.lerp(goal, ease);
    this.target.lerp(look, ease);
    camera.position.set(this.position.x - originX, this.position.y, this.position.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.target.x - originX, this.target.y, this.target.z);
    const wanted = 62 + 8 * Math.min(1, pose.speed / 14);
    if (Math.abs(camera.fov - wanted) > 0.05) {
      camera.fov = wanted;
      camera.updateProjectionMatrix();
    }
  }
}
