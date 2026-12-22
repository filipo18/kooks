import { PerspectiveCamera, Vector3 } from 'three';
import { SWELL_COUNT, waveHeight } from '../sim/waves.ts';
import type { Pose } from './pose.ts';

/** The lens stays this far above the water, m. */
const DRY = 0.5;

/** Follows behind the rider. Speed widens the view and pulls the camera low and back. */
export class ChaseCamera {
  readonly camera = new PerspectiveCamera(60, 1, 0.1, 900);
  /** Turns off tilting and shaking for people who ask their computer for less motion. */
  calm = false;
  private readonly position: [number, number, number] = [0, 2, 0];
  private readonly target: [number, number, number] = [0, 1, 0];
  private heading = 0;
  private tilt = 0;
  private shake = 0;
  private fresh = true;

  /** Jump straight to the rider on the next frame. */
  cut(): void {
    this.fresh = true;
  }

  update(pose: Pose, dt: number, originX: number): void {
    const speed = Math.hypot(pose.boardVel[0], pose.boardVel[2]);
    const riding = pose.mode === 'riding';
    // Look mostly where the rider is going, partly down the line of the tow.
    if (riding && speed > 1.5) {
      const going = Math.atan2(pose.boardVel[2], Math.abs(pose.boardVel[0]) < 0.5 ? 0.5 : pose.boardVel[0]);
      const wanted = Math.max(-1.1, Math.min(1.1, going)) * 0.62;
      this.heading += (wanted - this.heading) * (1 - Math.exp(-2.4 * dt));
    }
    const quick = Math.min(1, speed / 14);
    const back = 4.6 + 1.5 * quick;
    const height = 1.75 - 0.25 * quick;
    const [cos, sin] = [Math.cos(this.heading), Math.sin(this.heading)];
    // The whole view goes up and down with the swell, but not with the chop, and never tips. That keeps the horizon still.
    const swell = 0.5 * waveHeight(pose.sea, pose.riderPos[0], pose.riderPos[2], SWELL_COUNT)
      + 0.5 * waveHeight(pose.sea, this.position[0], this.position[2], SWELL_COUNT);
    const focus = [pose.riderPos[0], Math.max(0.2, pose.riderPos[1] - swell), pose.riderPos[2]];
    const goal = [focus[0] - cos * back, height + 0.35 * Math.max(0, focus[1] - 0.85), focus[2] - sin * back];
    const look = [focus[0] + cos * 5, 0.75 + 0.45 * Math.max(0, focus[1] - 0.85), focus[2] + sin * 5];

    if (this.fresh) {
      this.fresh = false;
      this.heading = this.tilt = this.shake = 0;
      this.position.splice(0, 3, focus[0] - back, height, focus[2]);
      this.target.splice(0, 3, focus[0] + 5, 0.75, focus[2]);
    } else {
      // Carried along with the rider, so following smoothly doesn't mean falling behind.
      const carry = [pose.boardVel[0] * dt, 0, pose.boardVel[2] * dt];
      const ease = 1 - Math.exp(-(riding ? 6 : 2.5) * dt);
      for (let i = 0; i < 3; i++) {
        this.position[i] += carry[i] + (goal[i] - this.position[i] - carry[i]) * ease;
        this.target[i] += carry[i] + (look[i] - this.target[i] - carry[i]) * ease;
      }
    }

    const { camera } = this;
    this.shake = Math.max(this.shake * Math.exp(-7 * dt), Math.min(1, Math.max(0, pose.splash / 1000 - 6) / 14));
    const jolt = this.calm ? 0 : this.shake * 0.05;
    camera.position.set(
      this.position[0] - originX + (Math.random() - 0.5) * jolt,
      Math.max(DRY + waveHeight(pose.sea, this.position[0], this.position[2]), swell + this.position[1] + (Math.random() - 0.5) * jolt),
      this.position[2] + (Math.random() - 0.5) * jolt,
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(new Vector3(this.target[0] - originX, swell + this.target[1], this.target[2]));
    this.tilt += ((this.calm || !riding ? 0 : pose.lean * 0.12) - this.tilt) * (1 - Math.exp(-4 * dt));
    camera.rotateZ(-this.tilt);
    const width = this.calm ? 60 : 55 + 17 * quick;
    if (Math.abs(camera.fov - width) > 0.02) {
      camera.fov += (width - camera.fov) * (1 - Math.exp(-3 * dt));
      camera.updateProjectionMatrix();
    }
  }
}
