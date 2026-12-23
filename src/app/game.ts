import { blendPose, emptyPose, readPose } from '../render/pose.ts';
import type { Controls } from '../sim/controls.ts';
import { applySetting, record, recordedSteps, startRecording, type Recording, type Setting } from '../sim/recording.ts';
import { Judge } from '../sim/surf/score.ts';
import { TUNING, type Tuning } from '../sim/tuning.ts';
import { STEP, World, type Assists, type Switches } from '../sim/world.ts';
import { intact, RideWatch } from '../sim/surf/rideWatch.ts';
import { Hints } from './hints.ts';
import { Stepper } from './stepper.ts';
import { Visit } from './visit.ts';
import { Waves } from './waves.ts';

/** These shape the board or the rope, or change how a ride begins, so changing one starts a new ride. */
export const needsNewRide = (key: Setting) =>
  ['surf', 'paddle', 'kite', 'ropeLength', 'lineLength', 'finArea', 'surfNoseRocker', 'surfTailRocker'].includes(key) ||
  (key in TUNING && TUNING[key as keyof Tuning].group === 'Board');

/** Runs the physics at its own fixed pace and hands out blended pictures of it. */
export class Game {
  world: World;
  recording: Recording;
  readonly tuning: Tuning;
  readonly assists: Assists;
  readonly switches: Switches = { surf: true, kite: false, waves: false, paddle: false };
  readonly stepper = new Stepper(STEP);
  readonly pose = emptyPose();
  watch = new RideWatch();
  judge = new Judge();
  visit = new Visit();
  readonly waves = new Waves();
  hints = new Hints();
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

  /** Which wave this is. */
  get seed(): number {
    return this.visit.seed;
  }

  private begin(restarts = 0): [World, Recording] {
    const { seed } = this;
    // The world keeps its own copies, so a recording can tell what changed and when.
    const world = new World({ tuning: { ...this.tuning }, assists: this.assists, switches: this.switches, seed, wave: this.switches.surf ? this.waves.get(seed) : null });
    // Counts as a restart, so the camera and wake start over too.
    world.restarts = restarts;
    this.judge = new Judge();
    this.watch = new RideWatch();
    readPose(world, this.now);
    readPose(world, this.before);
    readPose(world, this.pose);
    return [world, startRecording(this.tuning, this.assists, seed, this.switches)];
  }

  /** The first wave of a new visit, with nothing ridden yet. */
  arrive(): void {
    this.leave();
    this.visit = new Visit();
    this.hints.on = true;
    this.newRide();
  }

  /** The same wave from the start, with the settings as they are now. */
  newRide(): void {
    this.leave();
    [this.world, this.recording] = this.begin(this.world.restarts + 1);
    this.stepper.reset();
  }

  /** The next wave of the set. The recording keeps its seed, so the ride can still be repeated. */
  nextWave(): void {
    this.leave();
    this.visit.moveOn();
    this.newRide();
  }

  /** Whoever goes for another wave in the middle of a ride ends it standing. */
  private leave(): void {
    const before = this.judge.rides.length;
    this.judge.finish(null, false);
    this.tell(before);
  }

  /** Tells the visit about every ride that was judged since there were this many. */
  private tell(before: number): void {
    for (const { seconds, score, ending } of this.judge.rides.slice(before)) this.visit.rode(seconds, score, ending !== null);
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
      if (!controls.restart && this.world.wave && (this.watch.again || this.world.restartDue) && this.visit.movesOn) {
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
      const before = this.judge.rides.length;
      this.watch.look(this.world, STEP);
      this.judge.look(this.world, this.watch.ending);
      this.tell(before);
      this.hints.look(this.world, controls, this.judge);
      [this.before, this.now] = [this.now, this.before];
      readPose(this.world, this.now);
    }
    if (this.world.wave) this.waves.prepare(this.visit.peek(this.judge.ride ? 0 : this.judge.seconds));
    this.physicsTime = performance.now() - start;
    this.physicsSteps = steps;
    blendPose(this.before, this.now, this.stepper.blend, this.pose);
  }
}
