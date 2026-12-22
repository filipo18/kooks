import { blendPose, emptyPose, readPose } from '../render/pose.ts';
import type { Controls } from '../sim/controls.ts';
import { applySetting, record, recordedSteps, startRecording, type Recording, type Setting } from '../sim/recording.ts';
import { TUNING, type Tuning } from '../sim/tuning.ts';
import { STEP, World, type Assists } from '../sim/world.ts';
import { Stepper } from './stepper.ts';

/** These shape the board or the rope, so changing one starts a new ride. */
export const needsNewRide = (key: Setting) => key in TUNING && (TUNING[key as keyof Tuning].group === 'Board' || key === 'ropeLength');

/** Runs the physics at its own fixed pace and hands out blended pictures of it. */
export class Game {
  world: World;
  recording: Recording;
  readonly tuning: Tuning;
  readonly assists: Assists;
  readonly stepper = new Stepper(STEP);
  readonly pose = emptyPose();
  /** Time the last frame spent on physics, ms, and how many steps it ran. */
  physicsTime = 0;
  physicsSteps = 0;
  private before = emptyPose();
  private now = emptyPose();

  constructor(tuning: Tuning, assists: Assists) {
    this.tuning = tuning;
    this.assists = assists;
    [this.world, this.recording] = this.begin();
  }

  private begin(): [World, Recording] {
    // The world keeps its own copies, so a recording can tell what changed and when.
    const world = new World({ tuning: { ...this.tuning }, assists: this.assists });
    readPose(world, this.now);
    readPose(world, this.before);
    readPose(world, this.pose);
    return [world, startRecording(this.tuning, this.assists)];
  }

  newRide(): void {
    [this.world, this.recording] = this.begin();
    // Counts as a restart, so the camera and wake start over too.
    this.world.restarts = ++this.rides;
    readPose(this.world, this.now);
    readPose(this.world, this.before);
    this.stepper.reset();
  }
  private rides = 1000;

  /** Returns whether it started a new ride. */
  change(key: Setting, value: number): boolean {
    if (key === 'steadyCarving' || key === 'softLanding') this.assists[key] = value > 0;
    else this.tuning[key] = value;
    if (needsNewRide(key)) {
      this.newRide();
      return true;
    }
    this.recording.changes.push([recordedSteps(this.recording), key, value]);
    applySetting(this.world, key, value);
    return false;
  }

  frame(seconds: number, read: () => Controls): void {
    const steps = this.stepper.advance(seconds);
    const start = performance.now();
    for (let i = 0; i < steps; i++) {
      const controls = read();
      record(this.recording, controls);
      this.world.step(controls);
      [this.before, this.now] = [this.now, this.before];
      readPose(this.world, this.now);
    }
    this.physicsTime = performance.now() - start;
    this.physicsSteps = steps;
    blendPose(this.before, this.now, this.stepper.blend, this.pose);
  }
}
