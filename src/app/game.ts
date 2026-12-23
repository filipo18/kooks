import { blendPose, emptyPose, readPose } from '../render/pose.ts';
import type { Controls } from '../sim/controls.ts';
import { applySetting, record, recordedSteps, startRecording, type Recording, type Setting } from '../sim/recording.ts';
import { makeWave, type SurfWave } from '../sim/surf/wave.ts';
import { TUNING, type Tuning } from '../sim/tuning.ts';
import { STEP, World, type Assists, type Switches } from '../sim/world.ts';
import { intact, RideWatch } from '../sim/surf/rideWatch.ts';
import { Stepper } from './stepper.ts';

/** These shape the board or the rope, or change how a ride begins, so changing one starts a new ride. */
export const needsNewRide = (key: Setting) => key === 'surf' || key === 'paddle' || key === 'kite' || key in TUNING && (TUNING[key as keyof Tuning].group === 'Board' || ['ropeLength', 'lineLength'].includes(key));

/** Runs the physics at its own fixed pace and hands out blended pictures of it. */
export class Game {
  world: World;
  recording: Recording;
  readonly tuning: Tuning;
  readonly assists: Assists;
  readonly switches: Switches = { surf: true, kite: false, waves: false, paddle: false };
  readonly stepper = new Stepper(STEP);
  readonly pose = emptyPose();
  readonly watch = new RideWatch();
  /** Which wave this is. 0 is a friendly one, and every visit starts on it. */
  seed = 0;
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

  /** The wave of this visit's current seed, kept because making one takes about 50 ms. A new one is made while the picture cuts. */
  private made: { seed: number; wave: SurfWave } | null = null;

  private wave(): SurfWave {
    if (this.made?.seed !== this.seed) this.made = { seed: this.seed, wave: makeWave(this.seed) };
    return this.made.wave;
  }

  private begin(restarts = 0): [World, Recording] {
    const { seed } = this;
    // The world keeps its own copies, so a recording can tell what changed and when.
    const world = new World({ tuning: { ...this.tuning }, assists: this.assists, switches: this.switches, seed, wave: this.switches.surf ? this.wave() : null });
    // Counts as a restart, so the camera and wake start over too.
    world.restarts = restarts;
    readPose(world, this.now);
    readPose(world, this.before);
    readPose(world, this.pose);
    return [world, startRecording(this.tuning, this.assists, seed, this.switches)];
  }

  /** The same wave from the start, with the settings as they are now. */
  newRide(): void {
    [this.world, this.recording] = this.begin(this.world.restarts + 1);
    this.stepper.reset();
  }

  /** Another wave, picked by chance. The recording keeps its seed, so the ride can still be repeated. */
  nextWave(): void {
    this.seed = 1 + Math.floor(Math.random() * (2 ** 31 - 1));
    this.newRide();
  }

  /** Returns whether it started a new ride. */
  change(key: Setting, value: number): boolean {
    if (key in this.assists) this.assists[key as keyof Assists] = value > 0;
    else if (key === 'surf' || key === 'kite' || key === 'waves' || key === 'paddle') this.switches[key] = value > 0;
    else this.tuning[key as keyof Tuning] = value;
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
      const controls = { ...read() };
      if (controls.next) {
        this.nextWave();
        break;
      }
      // Going again by itself is a press of R like any other, so it is in the recording.
      controls.restart ||= this.watch.again;
      record(this.recording, controls);
      this.world.step(controls);
      if (!intact(this.world)) {
        this.newRide();
        break;
      }
      this.watch.look(this.world, STEP);
      [this.before, this.now] = [this.now, this.before];
      readPose(this.world, this.now);
    }
    this.physicsTime = performance.now() - start;
    this.physicsSteps = steps;
    blendPose(this.before, this.now, this.stepper.blend, this.pose);
  }
}
