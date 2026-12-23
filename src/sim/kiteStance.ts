import { clamp, DEG, length, smoothstep, type Vec3 } from './math.ts';
import type { Kite } from './kite.ts';

const GRAVITY = 9.81;
/** Seconds over which the rider feels the pull change. */
const FEEL = 0.06;
/** The feet always carry at least this share of the rider's weight, as far as leaning goes. */
const LIGHTEST = 0.3;
/** Off the water there is nothing to lean against, so the rider brings the board back under them. */
const AIR_SHARE = 0.8;
/** In the air the legs hang in line with the pull, at most this far over, rad, and this far ahead or behind, m. */
const HANGS_OVER = 33 * DEG;
const HANGS_AHEAD = 0.4;
/** The pull counts as holding up at least this share of their weight. A light one says little about where the legs would hang. */
const LIFTS_LEAST = 0.3;
/** The rider moves hanging legs this much more gently, and lets the pull swing them. */
export const HANGS_LOOSE = 0.3;
/** They start to swing the legs in for the landing this long before touchdown, s, and are set for it by the second. */
const SWINGS_FROM = 0.6;
const SWINGS_BY = 0.35;
/** Legs with nothing under them swing this fast at most, rad/s. */
const LEGS_QUICKEST = 8;
/** With the lines light, the rider sits back ready for a pull like this to come on, N. */
const READY_FOR = 250;
/** What a new ride braces for before the kite pulls, N. */
const EXPECTED_PULL = 170;
/** The furthest a rider leans out to hold the pull, and the furthest they lean to turn. */
const LEAN_MOST = 60 * DEG;
const TURN_MOST = 68 * DEG;
/** The feet press on the raised rail, so the hips go this much further out to keep the legs in line with the push. */
const RAIL_SHARE = 1.18;
/** Seconds the body takes to follow a change in the pull, and the quickest it leans, rad/s. */
const SETTLE = 0.16;
const LEAN_QUICKEST = 1.4;
/** Pulled harder than they can lean against, the arms let the bar out this much at most, this fast, and take it back this fast, 1/s. */
const GIVES_MOST = 0.2;
const GIVES = 0.2;
const TAKES_BACK = 0.05;
/** They take it back once there is this much lean to spare, rad. */
const SPARE = 16 * DEG;
/** The rider is round once they head this far off straight downwind on the new side. */
const ROUND_BY = 45 * DEG;
/** They want at most this many times the lean there is room for. */
const WANTS_MOST = 2;
/** The most the rider flattens the board to lean out further, rad. */
const FLATTEN = 0.15;
/** And this much more for each rad/s they are being tipped in, s. */
const CATCHES = 0.4;
/** Holding a course, the rider learns how much extra lean it takes, 1/s, up to this much. */
const COURSE_LEARNING = 0.5;
const COURSE_HABIT = 14 * DEG;
/** The furthest the hips go back or forward to meet the pull, m. */
const BACK_MOST = 0.42;
const FORWARD_MOST = 0.25;
/** Leaning this much further than the pull holds, rad, the rider starts to let the knees go, and has by this much more. */
const DROPPED_FROM = 25 * DEG;
const DROPPED_OVER = 30 * DEG;
/** How firmly the rider brings the board back to the course they want, 1/s, and the quickest they turn for it, rad/s. */
const COURSE_GAIN = 2;
const COURSE_TURN = 0.45;
/** With no edge key the rider rides across the wind: no higher than the first angle, no lower than the second. */
const HIGHEST = 8 * DEG;
const LOWEST = -18 * DEG;
/** Slower than this, m/s, they bear away this much further to get going again. */
const SLOW_BELOW = 6;
const BEARS_AWAY = 35 * DEG;
/** How fast they come back to that, rad/s. */
const COURSE_EASE = 0.35;
/** With the kite over on the other side they turn this much less far for each degree of it, going by where it will be this soon, s. */
const FOLLOWS = 3;
const LOOKS_AHEAD = 1.5;
/** A steering key held this long, s, means the kite is going across, and a rider with no edge key turns to go with it. */
const SENDING = 0.6;
/** How fast they turn to go with it, rad/s. */
const FOLLOW_EASE = 0.9;
const ACROSS = 90 * DEG;
/** Turning round with the kite and this close to straight downwind, a rider who lets go of the keys goes on round. Further off they turn back. */
const GOES_ON = 40 * DEG;
/** Pulled harder than they can lean against, a rider lets the board run off this quickly, 1/s for each radian too much. */
const GIVE_WAY = 60;
/** A slow board can't be pointed into the wind. Across the wind at the first speed, m/s, and this much higher for each m/s more. */
const POINTS_FROM = 5;
const POINTS_PER_SPEED = 13 * DEG;
/** They feel the board slowing, and act on the speed it will have: seconds to feel it, and how many times that to look ahead. */
const SPEED_FEEL = 1;
const SLOWING = 1;
const POINTS_MOST = 12 * DEG;
const POINTS_LEAST = -70 * DEG;
/** With an edge into the wind the rider carves hard this far below the course they can point, and only holds it once this close. */
const CARVES_BELOW = 60 * DEG;
const HOLDS_WITHIN = 30 * DEG;

/** Faster than this the rider points higher to hold the speed down, m/s, and by this much for each m/s more. */
const FAST = 9;
const HIGHER_PER_SPEED = 9 * DEG;
const HIGHEST_FAST = 32 * DEG;

/**
 * How a rider stands against a kite. They lean so that their weight and the pull together run down through
 * the legs, whichever side the pull comes from. Turning is leaning more or less than that.
 */
export class KiteStance {
  /** The pull as the rider feels it, N. */
  readonly pull: Vec3 = [0, 0, 0];
  /** The course they mean to hold with no edge key, rad from straight downwind. Right is positive, and +x is -90 degrees. */
  course = -ACROSS;
  /** Share of their weight still on the feet. */
  weight = 1;
  /** How far the arms have let the bar out, because the pull is more than the rider can hold. */
  given = 0;
  /** How far the hips sit back from the pull, m. */
  back = 0;
  /** Their speed over the last moment, m/s. */
  private usual = 0;
  private sideways = 0;
  private holding = 0;
  private habit = 0;
  private lastLean = 0;
  /** Seconds the player has been sending the kite over to the other side, and the way the rider turns to go with it. */
  private sending = 0;
  private following = 0;
  /** They let go of the keys far enough round to finish the turn. */
  private finishing = false;
  /** The side the rider is turning round to, until they are round, or 0. */
  turning = 0;
  /** 1 with the board clear of the water, 0 on it. */
  aloft = 0;
  /** Share of their weight the kite holds up. */
  private lifted = 0;
  /** 1 with the feet set for the water, 0 with the legs hanging in line with the pull. */
  ready = 1;
  /** How far over the legs hang, rad. */
  private hangs = 0;
  /** How much further the pull would have them lean than they can, rad. */
  private beyond = 0;

  start(): void {
    this.pull.fill(0);
    this.course = -ACROSS;
    this.beyond = this.sideways = this.holding = this.habit = this.lastLean = this.back = this.given = 0;
    this.weight = this.ready = 1;
    this.aloft = this.lifted = this.hangs = 0;
    this.usual = this.sending = this.following = this.turning = 0;
    this.finishing = false;
  }

  /** Braces for a kite that is about to pull a rider heading for +x. Returns the lean. */
  expect(kite: Kite, mass: number, height: number): number {
    for (let i = 0; i < 3; i++) this.pull[i] = EXPECTED_PULL * kite.along[i];
    this.feel(kite, EXPECTED_PULL, mass, height, 1, 0, 0, 1, 1);
    this.holding = clamp(Math.atan2(-this.sideways, Math.max(LIGHTEST, this.weight)), -LEAN_MOST, LEAN_MOST);
    this.lastLean = this.holding;
    return this.lastLean;
  }

  /** f and r are the level directions the nose and the right rail point. */
  feel(kite: Kite, tension: number, mass: number, height: number, f0: number, f2: number, r0: number, r2: number, dt: number): void {
    const { pull } = this;
    const ease = 1 - Math.exp(-dt / FEEL);
    for (let i = 0; i < 3; i++) pull[i] += (tension * kite.along[i] - pull[i]) * ease;
    const heavy = mass * GRAVITY;
    this.lifted = pull[1] / heavy;
    this.weight = Math.max(0, 1 - this.lifted);
    const standing = Math.max(LIGHTEST, this.weight) * heavy;
    this.sideways = (pull[0] * r0 + pull[2] * r2) / heavy;
    const ready = Math.max(0, READY_FOR - length(pull)) * Math.max(0, kite.along[0] * f0 + kite.along[2] * f2);
    this.back = clamp((height * (pull[0] * f0 + pull[2] * f2 + ready)) / standing, -FORWARD_MOST, BACK_MOST);
    if (this.ready < 1) {
      const lift = Math.max(pull[1], LIFTS_LEAST * heavy);
      this.hangs = clamp(Math.atan2(pull[0] * r0 + pull[2] * r2, lift), -HANGS_OVER, HANGS_OVER);
      const ahead = clamp((height * (pull[0] * f0 + pull[2] * f2)) / lift, -HANGS_AHEAD, HANGS_AHEAD);
      this.back = this.back * this.ready - ahead * (1 - this.ready);
    }
  }

  /** In the air the legs hang in line with the pull, until it is time to swing them round for the landing. */
  land(rise: number, clearance: number, wetness: number): void {
    this.aloft = 1 - wetness;
    const above = Math.max(0, clearance);
    const quick = Math.sqrt(rise * rise + 2 * GRAVITY * (1 - this.lifted) * above) - rise;
    const left = above === 0 ? 0 : quick > 0 ? (2 * above) / quick : Infinity;
    this.ready = 1 - this.aloft * smoothstep(SWINGS_BY, SWINGS_FROM, left);
  }

  /** How quick the rider's balance is. With half their weight on the kite, falling and catching both take longer. */
  get pace(): number {
    return Math.sqrt(clamp(this.weight, LIGHTEST, 1));
  }

  /** How far the rider has been let down: 1 with much less pull than their lean needs, 0 with enough. */
  dropped(lean: number): number {
    const side = Math.sign(lean);
    const pushed = Math.atan2(-this.sideways * side, Math.max(LIGHTEST, this.weight));
    return clamp((side * lean - pushed - DROPPED_FROM) / DROPPED_OVER, 0, 1);
  }

  /** The lean that holds the pull, plus `turning`. There is less room to turn by leaning out even further. */
  lean(turning: number, wetness: number, dt: number): number {
    const pushed = Math.atan2(-this.sideways, Math.max(LIGHTEST, this.weight));
    const spare = LEAN_MOST - Math.abs(pushed * RAIL_SHARE);
    this.beyond = Math.max(0, -spare);
    const give = GIVES_MOST * clamp(1 - spare / SPARE, 0, 1) * wetness;
    this.given = clamp(give, this.given - TAKES_BACK * dt, this.given + GIVES * dt);
    const hold = clamp(pushed * RAIL_SHARE, -LEAN_MOST, LEAN_MOST) * (AIR_SHARE + (1 - AIR_SHARE) * wetness) * this.ready + this.hangs * (1 - this.ready);
    const quickest = LEAN_QUICKEST + (1 - wetness) * (LEGS_QUICKEST - LEAN_QUICKEST);
    this.holding += clamp((hold - this.holding) / SETTLE, -quickest, quickest) * dt;
    const { holding } = this;
    const way = Math.sign(turning);
    const room = Math.max(4 * DEG, TURN_MOST - way * holding);
    // With less weight on the feet it takes more lean to turn as hard.
    const more = Math.atan(Math.tan(holding) + Math.tan(turning) / Math.max(LIGHTEST, this.weight)) - holding;
    const lean = holding + room * Math.tanh(more / room);
    this.lastLean = lean;
    return lean;
  }

  /**
   * Letting the board go flat under a pull squirts it out from under the rider, so they lean out further only slowly.
   * Tipped in by a pull that fades, `tipping` rad/s, they flatten it more to catch themselves.
   */
  keepEdge(steer: number, tipping: number): number {
    const side = Math.sign(this.holding);
    const most = FLATTEN + CATCHES * Math.max(0, -tipping * side);
    return Math.abs(this.holding) > 0.2 && steer * side < -most ? -most * side : steer;
  }

  /**
   * The turning lean the rider wants. `full` is their lean with the key all the way down, right positive.
   * Courses are measured from straight downwind, right positive, so every turn made here goes by way of downwind.
   */
  steer(edge: number, full: number, vx: number, vz: number, kite: Kite, dt: number): number {
    const speed = Math.hypot(vx, vz);
    const heading = Math.atan2(-vx, vz);
    const going = Math.sign(heading) || 1;
    this.usual += ((speed - this.usual) * dt) / SPEED_FEEL;
    const soon = speed + SLOWING * (speed - this.usual);
    const points = clamp(POINTS_PER_SPEED * (soon - POINTS_FROM), POINTS_LEAST, POINTS_MOST);
    /** How far round to one side they can turn. A kite on the other side would pull them back, so they turn as it comes over. */
    const furthest = (way: number, soon: number) => ACROSS + points + Math.min(0, FOLLOWS * way * kite.clock(soon));

    const lean = (course: number, quickest: number) => {
      const off = course - heading;
      const turn = clamp(COURSE_GAIN * off, -quickest, quickest);
      if (Math.abs(off) < 30 * DEG) this.habit = clamp(this.habit + COURSE_LEARNING * off * dt, -COURSE_HABIT, COURSE_HABIT);
      return Math.atan((turn * speed) / GRAVITY) + this.habit;
    };
    this.sending = kite.sent * going < 0 ? this.sending + dt : 0;
    const keyed = Math.abs(edge) > 0.05;
    if (!keyed && this.turning !== 0 && kite.crossing === this.turning && this.turning * heading > -GOES_ON) {
      this.finishing = true;
      this.following = this.turning;
    }
    if (keyed || kite.sent * this.following < 0 || this.following * heading > ACROSS + LOWEST) this.finishing = false;
    if (this.finishing) edge = this.following;
    else if (keyed) this.following = 0;
    else if (this.sending > SENDING) this.following = kite.sent;
    else if (this.following !== 0) {
      const done = this.following * heading > ACROSS + LOWEST;
      if (done || (kite.sent === 0 && this.following * kite.clock(LOOKS_AHEAD) < 0)) this.following = 0;
    }
    const turn = Math.abs(edge) > 0.05 ? edge : kite.sending ? 0 : this.following;
    this.turning = turn !== 0 && Math.sign(turn) * heading < ROUND_BY ? Math.sign(turn) : 0;
    if (this.following !== 0) edge = this.following;
    if (Math.abs(edge) > 0.05) {
      this.course = heading;
      const asked = edge * full;
      const way = Math.sign(edge);
      const most = furthest(way, way === going ? 0 : LOOKS_AHEAD);
      const near = smoothstep(most - CARVES_BELOW, most - HOLDS_WITHIN, way * heading);
      if (near === 0) this.habit *= 1 - 2 * dt;
      return this.within(near === 0 ? asked : asked + (lean(way * most, COURSE_TURN) - asked) * near);
    }
    const shed = clamp(HIGHER_PER_SPEED * (speed - FAST), 0, HIGHEST_FAST);
    const lowest = LOWEST - BEARS_AWAY * clamp(SLOW_BELOW - soon, 0, 1);
    const high = clamp(going * this.course - ACROSS, lowest + shed, Math.max(shed, Math.min(HIGHEST, points)));
    const wanted = going * Math.min(ACROSS + high, furthest(going, LOOKS_AHEAD));
    const following = Math.min(going * wanted, going * heading) < ACROSS + lowest;
    const ease = (following ? FOLLOW_EASE : COURSE_EASE) * dt;
    this.course += clamp(wanted - this.course, -ease, ease);
    if (this.beyond > 0) {
      const off = 1 - Math.exp(-GIVE_WAY * this.beyond * dt);
      this.course += (heading * 0.9 - this.course) * off;
      this.habit -= this.habit * off;
    }
    return this.within(lean(this.course, following ? FOLLOW_EASE : COURSE_TURN));
  }

  /** There is no use wanting to lean out much further than there is room for. It only takes longer to come back. */
  private within(turning: number): number {
    const room = WANTS_MOST * Math.max(4 * DEG, TURN_MOST - Math.sign(turning) * this.holding) * Math.max(LIGHTEST, this.weight);
    return clamp(turning, -room, room);
  }
}
