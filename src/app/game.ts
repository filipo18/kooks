import { blendPose, emptyPose, readPose } from '../render/pose.ts';
import type { Controls } from '../sim/controls.ts';
import { applySetting, record, recordedSteps, startRecording, type Recording, type Setting } from '../sim/recording.ts';
import { Judge, type Ride } from '../sim/surf/score.ts';
import type { Timed } from '../sim/surf/surfer.ts';
import { breakOf } from '../sim/surf/breaks.ts';
import { geared, type BoardId, type RiderId } from '../sim/surf/gear.ts';
import { defaultTuning, TUNING, type Tuning } from '../sim/tuning.ts';
import { STEP, World, type Assists, type Switches } from '../sim/world.ts';
import { intact, RideWatch } from '../sim/surf/rideWatch.ts';
import { Hints } from './hints.ts';
import { Rhythm } from './rhythm.ts';
import type { Drill } from './season/practice.ts';
import type { Run } from './season/run.ts';
import type { Goal } from './season/sessions.ts';
import { Stepper } from './stepper.ts';
import { Visit, type Trip } from './visit.ts';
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
  /** The session being surfed, or null for surfing freely. */
  run: Run | null = null;
  /** What is being practised, or null. Never together with a session. */
  drill: Drill | null = null;
  readonly rhythm = new Rhythm();
  /** The last wave of the session or the practice has been ridden and read. Nothing moves until the next setOut(). */
  finished = false;
  /** Called with every goal of the session the moment it is met, and with every ride the moment it is over. */
  onGoals: (goals: Goal[]) => void = () => {};
  onRide: (ride: Ride) => void = () => {};
  /** Called with every pump or air as it is made, and when a practice has worked often enough. */
  onPush: (timed: Timed) => void = () => {};
  onPractised: (drill: Drill) => void = () => {};
  /** Time the last frame spent on physics, ms, and how many steps it ran. */
  physicsTime = 0;
  physicsSteps = 0;
  /** How many waves of the session had a score when this ride began. */
  private scored = 0;
  private before = emptyPose();
  private now = emptyPose();

  constructor(tuning: Tuning, assists: Assists) {
    this.tuning = tuning;
    this.assists = assists;
    [this.world, this.recording] = this.begin();
  }

  /** Which break this is, or null for the open beach. */
  get place() {
    return breakOf(this.seed);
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

  /** The first wave somewhere, with nothing ridden yet. With a run or a drill it ends some time, and otherwise it goes on for ever. */
  setOut(trip: Trip = { place: null }, run: Run | null = null, drill: Drill | null = null): void {
    // Whatever was being ridden is left without a word: it belongs to nothing any more.
    this.judge = new Judge();
    this.visit = new Visit(undefined, trip);
    this.run = run;
    this.drill = drill;
    this.finished = false;
    // A practice says what to do by itself.
    this.hints.on = !drill;
    this.newRide();
    this.waves.forget();
  }

  /** Who rides, and on what. Settings changed by hand go back to normal. It takes a new ride to notice. */
  equip(rider: RiderId, board: BoardId): void {
    Object.assign(this.tuning, geared(defaultTuning(), rider, board));
  }

  /** The same wave from the start, with the settings as they are now. */
  newRide(): void {
    this.leave();
    if (this.run?.over || this.drill?.done) {
      this.finished = true;
      return;
    }
    [this.world, this.recording] = this.begin(this.world.restarts + 1);
    this.stepper.reset();
    this.drill?.begin();
    this.scored = this.run?.scores.length ?? 0;
  }

  /** The same wave again in a session. In a heat a wave only counts once, or the best one could be ridden for both scores. */
  private rideAgain(run: Run): void {
    this.leave();
    if (run.session.rival && run.scores.length > this.scored) this.nextWave();
    else this.newRide();
  }

  /** The next wave of the set. The recording keeps its seed, so the ride can still be repeated. */
  nextWave(): void {
    this.leave();
    if (!this.run?.over) this.visit.moveOn();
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
    for (const ride of this.judge.rides.slice(before)) {
      this.visit.rode(ride.seconds, ride.score, ride.ending !== null);
      this.meet(this.run?.rode(ride, this.side));
      this.onRide(ride);
    }
  }

  private get side(): 1 | -1 {
    return this.world.wave?.side ?? 1;
  }

  private meet(goals: Goal[] = []): void {
    if (goals.length) this.onGoals(goals);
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
      if (this.finished) break;
      if (controls.next) {
        this.nextWave();
        break;
      }
      // R in a session is a wave used up like any other, and goes the same way as in the world itself.
      if (this.run && controls.restart) {
        this.rideAgain(this.run);
        break;
      }
      if (this.drill && controls.restart) {
        this.newRide();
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
      if (this.run && !this.judge.ride) this.meet(this.run.look(this.judge.seconds, this.judge.moves, this.side));
      const timed = this.rhythm.look(this.world);
      if (timed) this.onPush(timed);
      if (this.drill?.look(timed, this.judge.moves)) this.onPractised(this.drill);
      this.hints.look(this.world, controls, this.judge, timed);
      [this.before, this.now] = [this.now, this.before];
      readPose(this.world, this.now);
    }
    if (this.world.wave) this.waves.prepare(this.visit.peek(this.judge.ride ? 0 : this.judge.seconds));
    this.physicsTime = performance.now() - start;
    this.physicsSteps = steps;
    blendPose(this.before, this.now, this.stepper.blend, this.pose);
  }
}
