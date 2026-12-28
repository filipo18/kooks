import { clamp, DEG, rotationMatrix, smoothstep, type Mat3 } from '../math.ts';
import { replay, type Recording } from '../recording.ts';
import { emptySample } from '../water.ts';
import { STEP, type World } from '../world.ts';
import { RideWatch, type Ending } from './rideWatch.ts';

export type MoveName = 'bottom turn' | 'top turn' | 'cutback' | 'floater' | 'barrel' | 'air';

/**
 * Every limit there is, so the judging can be tuned in one place. Heights are shares of the wave's own height, and
 * distances from the break are in wave heights too. Directions are the way the board travels over the wave: 0 along it,
 * away from the break, 90 degrees straight up the face, -90 straight down, 180 back towards the break.
 */
export const LIMITS = {
  /** A turn begins when the direction changes this fast, degrees/s. It is over once it has been slower than this share of its fastest for this long, s. */
  turn: { begins: 45, ends: 0.4, pause: 0.1 },
  /** Turns through less than the first are worth nothing. From the second on they are as big as they get. Degrees. */
  swing: [40, 120],
  /** The slowest and the fastest turn that count, by how fast they turn on average, degrees/s. */
  rate: [40, 160],
  /** Slower than this over the wave there is no telling which way the board goes, m/s. */
  still: 1.2,
  /** Bottom turns happen below the first, top turns above the second. */
  low: 0.5,
  high: 0.5,
  /** A turn that ends this far round goes back to the break, and has to be at least this big. Degrees. */
  back: [100, 60],
  /** On top of broken water: above this, this white or this close to the break, for this long, s. Full marks for the second. */
  floater: { above: 0.65, white: 0.35, near: 0, lasts: [0.45, 1.6] },
  /** Under the lip: this deep inside, for this long, s. Popping out for a moment doesn't end it. */
  barrel: { inside: 0.5, lasts: [0.4, 2.5], gap: 0.25 },
  /** Clear of the water by this much, m, for this long, s, and going up from where it left by this much, m. */
  air: { clear: [0.3, 1.3], lasts: 0.3, rise: 0.1, landed: 0.35, hop: 0.05 },
  /** Metres a second. At the first a move is worth half as much as at the second. */
  speed: [5, 9.5],
  /** Full marks up to the first, and hardly any past the second. */
  near: [2, 7],
} as const;

/** What a perfect one of each is worth. */
const WORTH: Record<MoveName, number> = { 'bottom turn': 0.35, 'top turn': 1, cutback: 1.05, floater: 0.8, barrel: 1.8, air: 1.6 };
/** The best move counts in full, the next one this much of its worth, and so on. The same move again is also worth less each time. */
const NEXT = 0.8;
const REPEAT = 0.75;
/** Seconds of good riding close to the break until a clean line is worth the second number. */
const LINE = [25, 0.4];
/** Moves worth this much together are scored 6.3 out of 10. */
const GOOD = 1.7;
/** Shorter rides than this have no score, s. */
const SHORTEST = 2;
/** How quickly the direction follows the board, 1/s. It evens out the shaking. */
const FOLLOWS = 14;
/** Head of the rider: this far along the line from the middle of the board to the hips. */
const HEAD_AT = 1.55;

export interface Move {
  name: MoveName;
  /** When it was done, s on their feet. */
  at: number;
  /** Of the board through the water it was on, m/s, and how far from the break, in wave heights. */
  speed: number;
  clear: number;
  /** How far it turned, degrees. For an air, how far the board spun. */
  turned: number;
  /** For how long, s. */
  lasted: number;
  /** For an air, how far clear of the water, m. */
  height: number;
  worth: number;
}

export interface Ride {
  /** Out of 10, or null if there was no ride to speak of. */
  score: number | null;
  /** All that counted, in the order they were done. */
  moves: Move[];
  /** The move a fall took away. */
  lost: Move | null;
  seconds: number;
  ending: Ending | null;
}

const wrap = (angle: number) => angle - 360 * Math.round(angle / 360);
/** 0 to 1 between two limits. */
const share = ([lo, hi]: readonly number[], v: number) => clamp((v - lo) / (hi - lo), 0, 1);
/** 1 close to the break, 0 far from it. */
const nearness = (clear: number) => 1 - smoothstep(LIMITS.near[0], LIMITS.near[1], clear);

/** Adds up what a move was like while it goes on. The moments that matter most count for more. */
class Tally {
  time = 0;
  private weight = 0;
  private sums = { speed: 0, clear: 0, height: 0 };

  add(at: Spot, weight: number): void {
    this.time += STEP;
    this.weight += weight;
    for (const key of ['speed', 'clear', 'height'] as const) this.sums[key] += weight * at[key];
  }

  mean(key: keyof Spot): number {
    return this.weight > 0 ? this.sums[key] / this.weight : 0;
  }
}

/** Where the board is on the wave and how fast it goes. Distance from the break and height are in wave heights. */
interface Spot {
  speed: number;
  clear: number;
  height: number;
}

interface Turn {
  pumpOnly: boolean;
  way: 1 | -1;
  /** Direction at its start and now, degrees. */
  from: number;
  to: number;
  /** How fast it turned at its fastest, degrees/s. */
  peak: number;
  /** Seconds it has hardly turned at all. */
  slow: number;
  tally: Tally;
}

interface Flight {
  tally: Tally;
  from: number;
  top: number;
  clear: number;
  nose: number;
  spin: number;
}

/**
 * Watches a ride and names what the board did on the wave. It reads the motion of the board and rider. A change of rail
 * made entirely by pumping earns no turn. Call look() after every step.
 */
export class Judge {
  moves: Move[] = [];
  /** The verdict, once the ride is over. */
  ride: Ride | null = null;
  /** Every ride judged so far. */
  readonly rides: Ride[] = [];
  /** Good riding close to the break, s. */
  private line = 0;
  private restarts = -1;
  /** Seconds on their feet. */
  seconds = 0;

  /** Which way the board goes over the wave, degrees, and how fast that changes. Null when there is no telling. */
  private direction: number | null = null;
  private rate = 0;
  private turn: Turn | null = null;
  private flight: Flight | null = null;
  /** An air only counts once the rider has stood on the water again for a moment. A hop starts that moment again. */
  private landing: { move: Move; left: number } | null = null;
  private floating: Tally | null = null;
  private barrel: { tally: Tally; outside: number } | null = null;

  private readonly spot: Spot = { speed: 0, clear: 0, height: 0 };
  private readonly sample = emptySample();
  private readonly rot: Mat3 = new Float64Array(9);

  look(world: World, ending: Ending | null): void {
    const { wave, boardPos: p, boardVel: v, riderPos: hips, telemetry, time, mode } = world;
    if (world.restarts !== this.restarts) this.start(world);
    if (!wave || this.ride) return;
    if (ending) {
      // Sinking for lack of speed is no fall. Nor is the end of a wave that was ridden to its close.
      this.finish(ending, mode === 'crashed' && ending !== 'closed out');
      return;
    }
    if (mode !== 'riding') return;
    this.seconds += STEP;

    const { spot } = this;
    spot.speed = telemetry.speed;
    spot.clear = wave.peelSpeed(time) > 0 ? ((p[2] - wave.breakZ(time)) * wave.side) / wave.height : 0;
    spot.height = p[1] / wave.height;
    if (spot.clear > 0) this.line += STEP * (0.4 + 0.6 * share(LIMITS.speed, spot.speed)) * nearness(spot.clear);

    const head = (i: number) => p[i] + HEAD_AT * (hips[i] - p[i]);
    const covered = wave.barrelAt(head(0), head(1), head(2), time);
    this.hide(covered);
    if (telemetry.airborne) {
      this.floating = null;
      this.fly(world);
      return;
    }
    if (this.flight) this.land(p[0] - wave.crestX(time) > -0.5 * wave.height);
    if (this.landing && (this.landing.left -= STEP) <= 0) {
      this.moves.push(this.landing.move);
      this.landing = null;
    }

    wave.sample(p[0], p[1], p[2], time, this.sample);
    const [nx, ny] = this.sample.normal;
    const up = (nx * v[1] - ny * (v[0] - wave.speed)) / (Math.hypot(nx, ny) || 1);
    const along = v[2] * wave.side;
    const moving = Math.hypot(up, along) > LIMITS.still;
    const pumpOnly = world.edge === 0 && !!world.surfer?.onPumpLine;
    this.steer(moving ? Math.atan2(up, along) / DEG : null, pumpOnly);
    const { floater } = LIMITS;
    const onTop = moving && spot.height > floater.above && covered < LIMITS.barrel.inside && Math.abs(up) < along
      && (spot.clear < floater.near || wave.foamAt(p[0], p[1], p[2], time) > floater.white);
    this.float(onTop);
  }

  /** What the ride would score if it ended now, on their feet. */
  get soFar(): number {
    return this.ride?.score ?? outOfTen(this.moves, this.line);
  }

  private start(world: World): void {
    if (this.restarts >= 0) this.finish(null, false);
    this.restarts = world.restarts;
    this.seconds = this.line = this.rate = 0;
    this.moves = [];
    this.ride = this.direction = this.turn = this.flight = this.landing = this.floating = this.barrel = null;
  }

  private steer(now: number | null, pumpOnly: boolean): void {
    if (now === null || this.direction === null) {
      this.endTurn();
      this.direction = now;
      this.rate = 0;
      return;
    }
    const change = wrap(now - this.direction) * Math.min(1, FOLLOWS * STEP);
    this.direction += change;
    this.rate += (change / STEP - this.rate) * Math.min(1, FOLLOWS * STEP);
    const { rate, direction } = this;
    const { begins, ends, pause } = LIMITS.turn;
    if (this.turn) {
      const { turn } = this;
      turn.pumpOnly &&= pumpOnly;
      turn.to = direction;
      turn.tally.add(this.spot, Math.abs(rate));
      turn.peak = Math.max(turn.peak, rate * turn.way);
      turn.slow = rate * turn.way < ends * turn.peak ? turn.slow + STEP : 0;
      if (turn.slow > pause || rate * turn.way < -begins) this.endTurn();
    }
    if (!this.turn && Math.abs(rate) > begins) this.turn = { pumpOnly, way: rate > 0 ? 1 : -1, from: direction, to: direction, peak: 0, slow: 0, tally: new Tally() };
  }

  /** The turn is over. It counts if it was big and quick enough, in a place where it has a name. */
  private endTurn(): void {
    const { turn } = this;
    this.turn = null;
    if (!turn || turn.pumpOnly) return;
    const { swing, rate, low, high, back } = LIMITS;
    const turned = Math.abs(turn.to - turn.from);
    const quick = turned / turn.tally.time;
    if (turned < swing[0] || quick < rate[0]) return;
    // Counted from straight along the wave, however many times the board has gone round.
    const from = wrap(turn.from);
    const to = from + turn.to - turn.from;
    const height = turn.tally.mean('height');
    const name = Math.abs(from) < 90 && Math.abs(to) > back[0] && turned > back[1] ? 'cutback'
      : turn.way > 0 && height < low ? 'bottom turn'
      : turn.way < 0 && height > high ? 'top turn' : null;
    if (name) this.moves.push(this.move(name, turn.tally, (0.25 + 0.75 * share(swing, turned)) * (0.5 + 0.5 * share(rate, quick)), { turned }));
  }

  private fly({ boardPos: p, boardRot, telemetry }: World): void {
    rotationMatrix(boardRot, this.rot);
    const nose = Math.atan2(this.rot[2], this.rot[0]) / DEG;
    const flight = (this.flight ??= { tally: new Tally(), from: p[1], top: p[1], clear: 0, nose, spin: 0 });
    flight.tally.add(this.spot, 1);
    flight.top = Math.max(flight.top, p[1]);
    flight.clear = Math.max(flight.clear, telemetry.clearance);
    flight.spin += wrap(nose - flight.nose);
    flight.nose = nose;
  }

  private land(onTheWave: boolean): void {
    const { tally, from, top, clear, spin } = this.flight!;
    const { air } = LIMITS;
    this.flight = null;
    if (this.landing && clear > air.hop) this.landing.left = air.landed;
    // A bounce is over before the turn it happened in.
    if (tally.time < air.lasts) return;
    this.landing = null;
    this.turn = this.direction = null;
    this.rate = 0;
    if (!onTheWave || clear < air.clear[0] || top - from < air.rise) return;
    const turned = Math.abs(spin);
    const move = this.move('air', tally, 0.5 + 0.5 * share(air.clear, clear) + 0.4 * share([90, 360], turned), { turned, height: clear });
    this.landing = { move, left: air.landed };
  }

  private float(onTop: boolean): void {
    if (onTop) (this.floating ??= new Tally()).add(this.spot, 1);
    else if (this.floating) {
      const tally = this.floating;
      const { lasts } = LIMITS.floater;
      this.floating = null;
      if (tally.time > lasts[0]) this.moves.push(this.move('floater', tally, 0.4 + 0.6 * share(lasts, tally.time)));
    }
  }

  private hide(covered: number): void {
    const { inside, gap, lasts } = LIMITS.barrel;
    if (covered > inside) {
      this.barrel ??= { tally: new Tally(), outside: 0 };
      this.barrel.outside = 0;
      this.barrel.tally.add(this.spot, 1);
    } else if (this.barrel && (this.barrel.outside += STEP) > gap) {
      const { tally } = this.barrel;
      this.barrel = null;
      if (tally.time > lasts[0]) this.moves.push(this.move('barrel', tally, 0.35 + 0.65 * share(lasts, tally.time)));
    }
  }

  /** size is how much of a move it was, 0 to 1. */
  private move(name: MoveName, tally: Tally, size: number, more: Partial<Move> = {}): Move {
    const [speed, clear] = [tally.mean('speed'), tally.mean('clear')];
    // A cutback begins far out. Coming back from there is the point of it.
    const far = name === 'cutback' ? 0.45 : 0.3;
    const worth = WORTH[name] * size * (0.5 + 0.5 * share(LIMITS.speed, speed)) * (far + (1 - far) * nearness(clear));
    return { name, at: this.seconds, speed, clear, turned: 0, lasted: tally.time, height: 0, ...more, worth };
  }

  /** The ride is over. Without an ending the rider has gone for another one, standing up. */
  finish(ending: Ending | null, fell: boolean): void {
    if (this.ride || (this.seconds === 0 && !ending)) return;
    if (!fell) this.endTurn();
    const moves = [...this.moves];
    const lost = fell ? (moves.pop() ?? null) : null;
    const score = this.seconds < SHORTEST ? null : outOfTen(moves, this.line);
    this.ride = { score, moves, lost, seconds: this.seconds, ending };
    this.rides.push(this.ride);
  }
}

/** A few big moves beat many small ones: each counts for less than the one before it, and less again if it was done before. */
function outOfTen(moves: readonly Move[], line: number): number {
  const done = new Map<MoveName, number>();
  let total = LINE[1] * Math.min(1, line / LINE[0]);
  [...moves].sort((a, b) => b.worth - a.worth).forEach(({ name, worth }, i) => {
    const before = done.get(name) ?? 0;
    done.set(name, before + 1);
    total += worth * NEXT ** i * REPEAT ** before;
  });
  return Math.round(100 * (1 - Math.exp(-total / GOOD))) / 10;
}

/** Rides a recording again and judges every ride in it, just as it was judged at the time. */
export function scoreRecording(recording: Recording): Ride[] {
  const [watch, judge] = [new RideWatch(), new Judge()];
  replay(recording, (world) => {
    watch.look(world, STEP);
    judge.look(world, watch.ending);
  });
  judge.finish(null, false);
  return judge.rides;
}
