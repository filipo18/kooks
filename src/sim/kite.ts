import type { Controls } from './controls.ts';
import { approach, clamp, cross, DEG, dot, length, smoothstep, type Vec3 } from './math.ts';
import type { Tuning } from './tuning.ts';

const AIR_DENSITY = 1.225;
const GRAVITY = 9.81;

/** Points on a curve, joined by straight lines. */
type Curve = readonly (readonly [number, number])[];
function read(curve: Curve, at: number): number {
  let i = 1;
  while (i < curve.length - 1 && curve[i][0] < at) i++;
  const [[x0, y0], [x1, y1]] = [curve[i - 1], curve[i]];
  return y0 + (y1 - y0) * clamp((at - x0) / (x1 - x0), 0, 1);
}

/** The tips of the arch stand up in the wind and stop it sliding sideways. Share of the size. */
const TIPS = 0.3;
const TIP_GRIP = 2;
/** Weight of the cloth, the tubes and the air inside: this much, plus this much for each square metre, kg. */
const BASE_MASS = 1.2;
const MASS_PER_AREA = 0.28;
const weight = (tuning: Tuning): number => BASE_MASS + MASS_PER_AREA * tuning.kiteArea;

/**
 * Lift and drag for each square metre of a surf kite laid flat, by the angle of the wind to the kite in degrees.
 * Set so that a kite flying steadily has the lift and glide measured on tow tests of five 10 m2 kites (Hummel and
 * others, 2019): lift 0.22 and glide 3.0 with the bar out, 0.45 and 4.1 half way, 0.68 and 7.3 all the way in.
 * Past 11 degrees the lift stays flat and the drag doubles, as in wind tunnel tests (Poland and others, 2026).
 */
const LIFT: Curve = [[-180, 0], [-90, 0], [-6, 0], [11, 0.75], [24, 0.72], [45, 0.65], [90, 0], [135, -0.5], [180, 0]];
const DRAG: Curve = [
  [-180, 0.3], [-90, 1], [-20, 0.15], [-6, 0.08], [-1, 0.073], [4.2, 0.11], [7.3, 0.1], [9.4, 0.093], [11, 0.1], [12.5, 0.18],
  [18, 0.2], [24, 0.33], [45, 0.75], [90, 1.1], [180, 0.3],
];
/** The measured lift with the bar out, and how much more there is with it all the way in. */
const LIFT_OUT = 0.22;
const LIFT_MORE = 0.46;
/** The wind, m/s, the size, m2, and the rider, kg, that the start setting of the bar is for. */
const USUAL_WIND = 9.3;
const USUAL_AREA = 12;
const USUAL_RIDER = 75;
/** With more wind, a bigger kite or less weight a rider starts with the bar further out, and the other way round further in. */
function startBar(tuning: Tuning): number {
  const more = (tuning.kiteLift * tuning.kiteArea * tuning.windSpeed ** 2) / (USUAL_AREA * USUAL_WIND ** 2 * (tuning.riderMass / USUAL_RIDER));
  return clamp(((LIFT_OUT + (LIFT_MORE * tuning.startPower) / 100) / more - LIFT_OUT) / LIFT_MORE, 0, 1);
}
/** Lift gained per radian while the air holds on. */
const LIFT_SLOPE = 2.5;
/** How the bar tips the kite, in degrees, from all the way out to all the way in. */
const TIP: Curve = [[0, -19.4], [0.5, -9.5], [0.8, -2.2], [1, 1.6]];
/** How well the kite turns with the bar at each place, as a share of its best (Elfert and others, 2024). */
const TURNS: Curve = [[0, 0.05], [0.3, 0.42], [0.6, 0.75], [0.8, 0.92], [1, 1]];
/** Seconds the kite takes to answer the bar, all the way out and all the way in. */
const ANSWER_OUT = 0.65;
const ANSWER_IN = 0.36;
/** The kite is stalling from the first angle, and has stalled by the second. */
const STALL_FROM = 11.5 * DEG;
const STALL_BY = 16 * DEG;
/** How fast a steering key moves the bar over, 1/s. */
const STEER_RAMP = 7;
/** The kite drags more while the bar twists it. */
const TWIST_DRAG = 0.04;
/** How hard slack lines pull as they come tight, m/s2. The arms and the lines give with it. */
const SLACK_PULL = 6;

/** Parking: how fast the kite is brought back to its place, 1/s, and the quickest it is moved, m/s. */
const PARK_GAIN = 0.55;
const PARK_SPEED = 6;
const PARK_TURN = 3;
/** With the kite moving slower than this through the air the lines are light, m/s, and parking flies it lower and quicker for more pull. */
const LIGHT_FROM = 10;
const LIGHT_OVER = 3;
const FLOWN_TO = 55 * DEG;
const LIGHT_SPEED = 10;
/** With the board too slow to plane, parking works the kite down and up between these places. A kite on the move pulls much harder. */
const PLANES_FROM = 4.5;
const SLOW_OVER = 1;
const WORKED_FROM = 22 * DEG;
const WORKED_TO = 55 * DEG;
const WORK_SPEED = 12;
/** Parking never holds the kite further over than this. */
const PARK_LOWEST = 62 * DEG;
/** Seconds ahead the kite is looked for when the steering key comes up, so it stays where it was going. */
const PARK_AHEAD = 0.5;
/** Turning round with an arrow and the edge key, parking brings the kite over to this place, */
const CROSS_TO = 46 * DEG;
/** with its nose this far round from up as the rider passes straight downwind, and this much further for each radian they turn. */
const LEAD = 70 * DEG;
const LEAD_PACE = 1.45;
const LEAD_FROM = -55 * DEG;
const LEAD_TO = 85 * DEG;
const LEAD_TURN = 6;
/** On a fast board parking brings a lower kite back up to that place: from this speed, and all the way by this much more, m/s. */
const RAISES_FROM = 8;
const RAISES_OVER = 2;
/** How fast a held arrow moves the bar over with parking on, 1/s. */
const PLAYER_RAMP = 0.3;
/** Held against the edge with the knees bent, the way riders send the kite up to jump, it moves the bar this fast. */
const SEND_RAMP = 1.5;
/** Sent up against the edge without a jump, it stops this far short of overhead. */
const SHORT_OF_TOP = 25 * DEG;
/** Then the kite dives at most this steeply and this far over, */
const DIVE_MOST = 45 * DEG;
const DIVES_TO = 60 * DEG;
/** flattening out over the last stretch before that, going by where the kite will be this soon, s, */
const DIVE_EASE = 45 * DEG;
const DIVE_AHEAD = 0.3;
/** and with the rider in the air it isn't dived at all, but kept climbing this steeply, */
const AIR_DIVE = -20 * DEG;
/** and comes out of the dive over this long, s, to fly level this high, m, or climb at most this steeply when it is lower. */
const FLARE = 1.3;
const LEVEL_AT = 5;
const CLIMB_MOST = 0.7;
const DIVE_TURN = 3;
/** The rider lets the bar out this fast at most, and pulls it in this fast, 1/s. */
const EASE_OUT = 4;
const EASE_BACK = 0.25;

/** The kite counts as in the water when its middle is this low, m. */
const WET_HEIGHT = 0.6;
/** Standing on a tip, it is clear of the water from here, m. */
const OFF_WATER = 1.4;
/** It floats for this long, s, with only this share of it catching the wind. */
const FLOATS_FOR = 0.5;
const FLOATING = 0.1;
/** Then it rolls onto a tip, this fast, rad/s, and this share of it stands up in the wind. */
const ROLLS = 4;
const STANDS_UP = 0.5;
/** Its middle rides this high while it creeps along the water to the edge of the wind, m. */
const RIDES_AT = 0.9;
/** This far round it turns up and climbs, with its nose this many times further up than out. */
const CREEPS_TO = 55 * DEG;
const CLIMBS = 2;
/** Once clear of the water it opens up to the wind at this rate, 1/s. */
const OPENS = 1 / 1.5;
/** A kite further round than this goes to the side it is on. Nearer the middle it goes the way the rider is heading. */
const SIDE_FROM = 35 * DEG;
/** The rider keeps the bar this far out until the kite is this high, m, and then parks it here. */
const RELAUNCH_BAR = 0.1;
const RELAUNCH_HEIGHT = 9;
const RELAUNCHED_TO = 45 * DEG;
/** How hard the water holds a floating kite, and the tip of one standing up, N per m/s. */
const WATER_DRAG = 60;
const TIP_DRAG = 5;

/** The rider can't tell where less wind than this comes from, m/s. */
const LEAST_WIND = 1.5;

/** The wind blows towards +z. */
export const windAt = (tuning: Tuning): Vec3 => [0, 0, tuning.windSpeed];

/** What the kite's assists know of the rider: how far the arms have let the bar out, the way they are turning round, and if they are in the air. */
export interface RiderOnKite {
  given: number;
  turning: number;
  aloft: number;
}

/** A kite on lines. The world solves the pull together with the rider and the board. */
export class Kite {
  readonly position: Vec3 = [0, 0, 0];
  readonly velocity: Vec3 = [0, 0, 0];
  /** The way the front of the kite points. */
  readonly nose: Vec3 = [0, 0, 0];
  /** From the rider to the kite. */
  readonly along: Vec3 = [0, 1, 0];
  /** Where the player left the bar, 0 all the way out to 1 all the way in. */
  power = 0;
  /** The bar as it is, with recovery's help. */
  bar = 0;
  /** -1 left, 1 right, as the rider sees it facing the kite. */
  steering = 0;
  /** The way the player is steering, without parking's help. */
  sent = 0;
  /** How far the kite has answered the steering. */
  twist = 0;
  /** Where parking holds the kite: the angle from straight up, right positive, seen looking downwind. */
  place = 0;
  /** Working the kite: on its way down, or back up. */
  private diving = true;
  /** 1 with the air flowing smoothly over the kite, 0 in a stall. */
  hold = 1;
  /** Seconds it has been in the water, or 0 when flying. */
  wet = 0;
  relaunching = false;
  /** Share of the kite that catches the wind. */
  private open = 1;
  /** The edge of the wind a kite in the water is making for: -1 left, 1 right. */
  private relaunches = 1;
  flying = true;

  /** Angle between the kite and the wind it feels, and the speed of that wind. */
  angle = 0;
  airspeed = 0;
  slack = 0;

  /** The wind, turned by how fast the rider goes across it. */
  private readonly felt: Vec3 = [0, 0, 1];
  private readonly right: Vec3 = [0, 0, 0];
  private readonly wind: Vec3 = [0, 0, 0];
  private readonly force: Vec3 = [0, 0, 0];
  /** Resistance along the nose, to the right, and along the lines, N per m/s. */
  private readonly resist: Vec3 = [0, 0, 0];
  private readonly free: Vec3 = [0, 0, 0];
  private readonly before: Vec3 = [0, 0, 0];
  private mass = 0;
  private turn = 0;
  /** How fast it goes round the sky, clockwise, rad/s. */
  private sweep = 0;
  private wasSteering = false;
  /** The side the kite is being brought over to at the pace of the rider's turn, or 0. */
  crossing = 0;
  /** 1 with the rider in the air. Parking then brings the kite overhead, to hold them up. */
  private aloft = 0;
  /** The rider bends their knees and holds the edge against the way they send the kite, as they do to jump. */
  sending = false;
  /** 1 from the moment the knees push off for that jump. Take-off comes later, and a kite already diving by then flips the rider. */
  private springing = 0;
  /** After such a jump parking brings the kite forward again, to the side it was sent from, or the rider would be left with no pull ahead. */
  private landsTo = 0;

  /** Starts parked at the edge of the wind, 45 degrees up and a little ahead. */
  put(harness: Vec3, going: Vec3, tuning: Tuning): void {
    const { position, velocity, nose, along } = this;
    const up = 45 * DEG;
    const over = 57 * DEG;
    along[0] = Math.cos(up) * Math.cos(over);
    along[1] = Math.sin(up);
    along[2] = Math.cos(up) * Math.sin(over);
    const wind = windAt(tuning);
    for (let i = 0; i < 3; i++) {
      position[i] = harness[i] + along[i] * tuning.lineLength;
      velocity[i] = going[i];
      nose[i] = going[i] - wind[i];
    }
    this.mass = weight(tuning);
    this.face(going, wind);
    this.square();
    this.power = startBar(tuning);
    this.bar = 0;
    this.steering = this.twist = this.sent = 0;
    this.place = this.clock();
    this.hold = 1;
    this.wet = 0;
    this.open = 1;
    this.relaunching = false;
    this.flying = true;
    this.wasSteering = false;
    this.crossing = 0;
    this.sending = false;
    this.landsTo = 0;
    this.diving = true;
    this.slack = this.sweep = 0;
  }

  /**
   * How far the kite is over from straight up, right positive, to a rider facing downwind. Riding fast turns the
   * wind they feel towards the tail, and the whole sky the kite can reach turns with it, so facing turns too.
   * `soon` looks that many seconds ahead.
   */
  clock(soon = 0): number {
    const { along, felt } = this;
    const now = Math.atan2(along[2] * felt[0] - along[0] * felt[2], along[1] * Math.hypot(felt[0], felt[2]));
    return now + soon * this.sweep;
  }

  /** How far round from straight downwind the kite is, along the water, right positive. */
  private around(): number {
    const { along, felt } = this;
    return Math.atan2(along[2] * felt[0] - along[0] * felt[2], along[0] * felt[0] + along[2] * felt[2]);
  }

  private face(going: Vec3, wind: Vec3): void {
    const speed = length(wind) || 1;
    const along = dot(going, wind) / speed;
    // Running downwind takes most of the wind away. Less than this and there is no telling where it comes from.
    const left = Math.max(LEAST_WIND, speed - along);
    for (let i = 0; i < 3; i++) this.felt[i] = i === 1 ? 0 : ((along + left) * wind[i]) / speed - going[i];
  }

  /** The way across the sky that takes the clock forward. */
  private clockwise(): Vec3 {
    const way = cross(this.felt, this.along);
    const size = length(way) || 1;
    return [way[0] / size, way[1] / size, way[2] / size];
  }

  /** Keeps the nose square to the lines, and works out which way is right. */
  private square(): void {
    const { nose, along, right } = this;
    const lean = dot(nose, along);
    for (let i = 0; i < 3; i++) nose[i] -= lean * along[i];
    const size = length(nose);
    if (size < 1e-6) nose.splice(0, 3, 0, along[2], -along[1]);
    else for (let i = 0; i < 3; i++) nose[i] /= size;
    right.splice(0, 3, ...cross(along, nose));
  }

  /** The player's keys, and the two assists, which only move the same bar. */
  control(controls: Controls, parking: boolean, recovery: boolean, rider: RiderOnKite, going: Vec3, tuning: Tuning, dt: number): void {
    this.power = clamp(this.power + clamp(controls.power, -1, 1) * tuning.barSpeed * dt, 0, 1);
    this.aloft = rider.aloft;
    this.face(going, windAt(tuning));
    const { velocity: v } = this;
    this.sweep = dot([v[0] - going[0], v[1] - going[1], v[2] - going[2]], this.clockwise()) / tuning.lineLength;
    let wanted = clamp(controls.steer, -1, 1);
    this.sent = Math.sign(wanted);
    const { sent } = this;
    const { turning } = rider;
    const staysAcross = sent === 0 && this.crossing === turning;
    const wasCrossing = this.crossing !== 0;
    this.crossing = parking && turning !== 0 && !this.relaunching && (sent === turning || staysAcross) ? turning : 0;
    // Round or given up, the kite belongs on the side the rider is heading for.
    if (wasCrossing && this.crossing === 0) this.place = (going[0] > 0 ? -1 : 1) * CROSS_TO;
    const helped = parking && !this.relaunching;
    if (controls.edge * sent < 0 && controls.crouch) this.sending = true;
    else if (sent === 0 || controls.edge * sent > 0) this.sending = false;
    this.springing = this.sending && !controls.crouch ? 1 : 0;
    if (this.sending && this.aloft > 0.5) this.landsTo = -sent;
    else if (sent !== 0 && !this.sending) this.landsTo = 0;
    const steered = sent !== 0 && this.crossing === 0;
    if (this.crossing !== 0) {
      wanted = this.lead(going, tuning);
    } else if (this.relaunching && parking) {
      this.place = this.relaunches * PARK_LOWEST;
      wanted = this.park(going, tuning);
    } else if (sent === 0 && this.flying) {
      if (this.wasSteering) this.place = this.landsTo !== 0 ? this.landsTo * CROSS_TO : this.clock(PARK_AHEAD);
      this.place = clamp(this.place, -PARK_LOWEST, PARK_LOWEST);
      if (parking) wanted = this.park(going, tuning);
    } else if (helped && controls.edge * sent < 0 && !this.sending && sent * going[0] > 0) {
      // Against the edge and with straight knees nothing is ready to jump, and past overhead the kite would pull the rider over backwards.
      this.place = -sent * SHORT_OF_TOP;
      wanted = this.park(going, tuning);
    } else if (helped && sent * this.clock() > DIVES_TO) {
      this.place = sent * PARK_LOWEST;
      wanted = this.park(going, tuning);
    } else if (helped) wanted = this.dive(sent, tuning);
    this.wasSteering = steered;
    const further = wanted * this.steering >= 0 && Math.abs(wanted) > Math.abs(this.steering);
    this.steering = approach(this.steering, wanted, (parking && steered && further && wanted * sent > 0 ? (this.sending ? SEND_RAMP : PLAYER_RAMP) : STEER_RAMP) * dt);

    const stalling = this.angle > STALL_FROM;
    const most = this.relaunching ? RELAUNCH_BAR : 1;
    const eased = recovery && stalling ? 0 : Math.min(this.power - (recovery && sent === 0 && controls.power <= 0 ? rider.given : 0), most);
    this.bar = approach(this.bar, eased, (eased < this.bar ? EASE_OUT : EASE_BACK) * dt);
  }

  /** How light the lines feel, 0 to 1. */
  private light(): number {
    return clamp((LIGHT_FROM - this.airspeed) / LIGHT_OVER, 0, 1);
  }

  /** How a pilot would steer to bring the kite to its place and hold it there. */
  private park(going: Vec3, tuning: Tuning): number {
    const wind = windAt(tuning);
    const round = this.clockwise();
    const light = this.light();
    const over = Math.abs(this.place);
    const side = Math.sign(this.place) || 1;
    const now = side * this.clock();
    if (now < WORKED_FROM + 5 * DEG) this.diving = true;
    if (now > WORKED_TO - 5 * DEG) this.diving = false;
    const slow = this.relaunching ? 0 : clamp((PLANES_FROM - length(going)) / SLOW_OVER, 0, 1);
    const fast = clamp((length(going) - RAISES_FROM) / RAISES_OVER, 0, 1);
    const parked = over + light * Math.max(0, FLOWN_TO - over) - fast * Math.max(0, over - CROSS_TO);
    const place = side * (parked + slow * ((this.diving ? WORKED_TO : WORKED_FROM) - parked)) * (1 - this.aloft);
    const quickest = PARK_SPEED + Math.max(light * (LIGHT_SPEED - PARK_SPEED), slow * (WORK_SPEED - PARK_SPEED));
    const speed = clamp(PARK_GAIN * tuning.lineLength * (place - this.clock()), -quickest, quickest);
    // Point into the wind a kite moving with the rider feels, tipped towards the way it has to go.
    const aim: Vec3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) aim[i] = speed * round[i] + going[i] - wind[i];
    return this.point(aim, tuning);
  }

  /** How far the nose has gone round from pointing up, the way the key turns it. */
  private rounded(way: number): number {
    return Math.atan2(-way * this.right[1], this.nose[1]);
  }

  /** The steering that turns the nose at this rate, rad/s, or as near as it gets. */
  private steer(rate: number, tuning: Tuning): number {
    return clamp(rate / (this.turning(tuning) * Math.max(4, this.airspeed)), -1, 1);
  }

  /** The arrow steers all the way round into a dive. There the kite is held instead of looping, and levelled out above the water. */
  private dive(way: number, tuning: Tuning): number {
    const speed = Math.max(4, this.airspeed);
    const steepest = DIVE_MOST * clamp((DIVES_TO - way * this.clock(DIVE_AHEAD)) / DIVE_EASE, -0.5, 1);
    const sinking = clamp((this.position[1] - LEVEL_AT) / (FLARE * speed), -CLIMB_MOST, Math.sin(steepest + Math.max(this.aloft, this.springing) * (AIR_DIVE - steepest)));
    const answer = ANSWER_OUT + (ANSWER_IN - ANSWER_OUT) * this.bar;
    const soon = this.rounded(way) + answer * this.turning(tuning) * speed * this.twist * way;
    return way * this.steer(DIVE_TURN * (90 * DEG + Math.asin(sinking) - soon), tuning);
  }

  /** Turns the kite over with the board: its nose stays ahead of the way the rider is going. */
  private lead(going: Vec3, tuning: Tuning): number {
    const way = this.crossing;
    const heading = way * Math.atan2(-going[0], going[2]);
    const nose = clamp(LEAD_PACE * heading + LEAD, LEAD_FROM, LEAD_TO);
    return way * this.steer(LEAD_TURN * (nose - this.rounded(way)), tuning);
  }

  /** Steers the nose round to `aim`. */
  private point(aim: Vec3, tuning: Tuning): number {
    const off = Math.atan2(dot(aim, this.right), dot(aim, this.nose));
    return this.steer(PARK_TURN * off, tuning);
  }

  /** How far the kite turns for each metre it flies, with full steering and the bar where it is, rad. */
  private turning(tuning: Tuning): number {
    return tuning.kiteTurning * read(TURNS, this.bar) * (0.4 + 0.6 * this.hold);
  }

  /** Works out the wind's push, and how the kite would move if the lines weren't there. `depth` is how far its middle is under water. */
  fly(harness: Vec3, tuning: Tuning, depth: number, dt: number): void {
    const { position, velocity: v, nose, along, right, force, resist, free, before } = this;
    let distance = 0;
    for (let i = 0; i < 3; i++) {
      along[i] = position[i] - harness[i];
      distance += along[i] ** 2;
      before[i] = v[i];
    }
    this.mass = weight(tuning);
    distance = Math.sqrt(distance) || 1;
    for (let i = 0; i < 3; i++) along[i] /= distance;
    this.slack = tuning.lineLength - distance;
    this.square();

    const wind = windAt(tuning);
    const u = this.wind;
    for (let i = 0; i < 3; i++) u[i] = wind[i] - v[i];
    const onto = -dot(u, nose);
    const through = dot(u, along);
    const across = dot(u, right);
    const flow = Math.hypot(onto, through);
    const speed = Math.hypot(flow, across);
    this.airspeed = speed;

    this.touchWater(depth, dt);
    const creeping = this.wet > FLOATS_FOR && this.flying;

    const angle = Math.atan2(through, onto) + read(TIP, this.bar) * DEG;
    this.angle = angle;
    this.hold = this.wet > 0 ? (creeping ? 1 : 0) : 1 - smoothstep(STALL_FROM, STALL_BY, angle);
    const lift = this.flying ? read(LIFT, angle / DEG) * tuning.kiteLift : 0;
    const drag = this.flying ? read(DRAG, angle / DEG) + TWIST_DRAG * this.twist ** 2 : 0.5;

    const way = this.relaunches;
    const out: Vec3 = [-way * along[2], 0, way * along[0]];
    const atEdge = way * this.around() > CREEPS_TO;
    const rolled = creeping ? clamp(atEdge ? 1 : dot(out, nose), 0, 1) : 0;
    this.open = this.wet > 0 ? FLOATING + (STANDS_UP - FLOATING) * rolled ** 2 : approach(this.open, 1, OPENS * dt);
    const area = this.open;
    const q = 0.5 * AIR_DENSITY * tuning.kiteArea * area;
    const tips = 0.5 * AIR_DENSITY * tuning.kiteArea * TIPS * TIP_GRIP * speed * area;
    const push = q * lift * flow;
    const slow = q * drag * speed;
    for (let i = 0; i < 3; i++) {
      force[i] = push * (through * nose[i] + onto * along[i]) + slow * u[i] + tips * across * right[i];
    }
    resist[0] = slow;
    resist[1] = slow + tips;
    resist[2] = slow + (this.flying ? q * LIFT_SLOPE * tuning.kiteLift * flow * this.hold : 0);
    if (this.wet > 0) {
      const dips = (creeping ? TIP_DRAG : WATER_DRAG) * clamp((OFF_WATER + depth) / (OFF_WATER - WET_HEIGHT), 0, 1);
      for (let i = 0; i < 3; i++) {
        force[i] -= dips * v[i];
        resist[i] += dips;
      }
      // The tubes are full of air, so it floats.
      force[1] += this.mass * GRAVITY * clamp(1 + (depth + WET_HEIGHT) / 0.4, 0, 4);
    }

    const down = [0, -this.mass * GRAVITY, 0];
    free.splice(0, 3, v[0], v[1], v[2]);
    for (let b = 0; b < 3; b++) {
      const axis = b === 0 ? nose : b === 1 ? right : along;
      let sum = 0;
      for (let i = 0; i < 3; i++) sum += (force[i] + down[i]) * axis[i];
      const gain = (sum * dt) / (this.mass + resist[b] * dt);
      for (let i = 0; i < 3; i++) free[i] += gain * axis[i];
    }

    // The bar twists the kite, and the faster it flies the quicker that turns it.
    const answer = ANSWER_OUT + (ANSWER_IN - ANSWER_OUT) * this.bar;
    this.twist += (this.steering - this.twist) * (1 - Math.exp(-dt / answer));
    this.turn = this.wet > 0 ? 0 : this.turning(tuning) * this.twist * Math.max(1, onto) * dt;
    if (creeping) {
      out[1] = atEdge ? CLIMBS : clamp(RIDES_AT + depth, -0.3, 0.3);
      const off = Math.atan2(dot(out, right), dot(out, nose));
      this.turn = clamp(off, -ROLLS * dt, ROLLS * dt);
    }
  }

  /** A kite in the water floats for a moment, creeps to the edge of the wind on one tip, and climbs off again there. */
  private touchWater(depth: number, dt: number): void {
    const under = depth > -WET_HEIGHT;
    if (this.relaunching && -depth > RELAUNCH_HEIGHT) {
      this.relaunching = false;
      this.place = this.relaunches * RELAUNCHED_TO;
    }
    if (this.wet > 0) {
      this.wet += dt;
      if (depth > -OFF_WATER || !this.flying) return;
      this.wet = 0;
      this.relaunching = true;
    } else if (under) {
      this.wet = dt;
      this.relaunching = false;
      this.relaunches = Math.abs(this.around()) > SIDE_FROM ? Math.sign(this.around()) : Math.sign(this.felt[0]) || 1;
    }
  }

  /** How fast the lines let the kite and the rider move apart: a little under zero when tight, as a circle curves inwards. */
  apart(riderVel: ArrayLike<number>, length: number, dt: number): number {
    const { slack } = this;
    if (slack > 0) {
      const perStep = SLACK_PULL * dt;
      return Math.sqrt(perStep ** 2 + 2 * SLACK_PULL * slack) - perStep;
    }
    const distance = length - slack;
    let moved = -(this.leaving(riderVel) ** 2);
    for (let i = 0; i < 3; i++) moved += (this.free[i] - riderVel[i]) ** 2;
    return Math.max(-3, (length ** 2 - distance ** 2 - dt * dt * moved) / (2 * dt * distance));
  }

  /** How fast the kite would leave a rider moving like this. */
  leaving(riderVel: ArrayLike<number>): number {
    const { along, free } = this;
    return along[0] * (free[0] - riderVel[0]) + along[1] * (free[1] - riderVel[1]) + along[2] * (free[2] - riderVel[2]);
  }

  /** How much a pull of 1 N s along the lines changes the kite's speed. */
  give(dt: number): number {
    return 1 / (this.mass + this.resist[2] * dt);
  }

  /** Moves the kite, held back by `impulse` along the lines. Returns the work the wind and the water did on it, J. */
  move(impulse: number, dt: number): number {
    const { position, velocity: v, before, free, along, nose, right, force, resist } = this;
    const held = impulse * this.give(dt);
    for (let i = 0; i < 3; i++) {
      v[i] = free[i] - held * along[i];
      position[i] += v[i] * dt;
    }
    let work = 0;
    for (let b = 0; b < 3; b++) {
      const axis = b === 0 ? nose : b === 1 ? right : along;
      let change = 0;
      let middle = 0;
      let push = 0;
      for (let i = 0; i < 3; i++) {
        change += axis[i] * (v[i] - before[i]);
        middle += axis[i] * 0.5 * (v[i] + before[i]);
        push += axis[i] * force[i];
      }
      work += (push - resist[b] * change) * middle * dt;
    }
    for (let i = 0; i < 3; i++) nose[i] += this.turn * right[i];
    return work;
  }

  /** Work the lines did on the kite, J. */
  lineWork(impulse: number): number {
    const { along, velocity: v, before } = this;
    let middle = 0;
    for (let i = 0; i < 3; i++) middle += along[i] * 0.5 * (v[i] + before[i]);
    return -impulse * middle;
  }

  energy(): number {
    return this.mass * (0.5 * dot(this.velocity, this.velocity) + GRAVITY * this.position[1]);
  }

  /** The bar is gone: the kite loses its power and flutters down. */
  letGo(): void {
    this.flying = false;
    this.power = this.bar = this.steering = this.sent = 0;
  }
}
