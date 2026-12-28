import { buildBoard, RAIL_HEIGHT, surfBoard, type BoardShape } from './boardShape.ts';
import { neutralControls, type Controls } from './controls.ts';
import { Kite, windAt } from './kite.ts';
import { HANGS_LOOSE, KiteStance } from './kiteStance.ts';
import {
  approach, clamp, cross, DEG, dot, integrateRotation, length, rotationMatrix, smoothstep,
  type Mat3, type Quat, type Vec3,
} from './math.ts';
import { choleskyFactor, choleskySolve } from './solver.ts';
import { BODY_INERTIA, createTumble, stepTumble, type Tumble } from './tumble.ts';
import { defaultTuning, type Tuning } from './tuning.ts';
import { Paddler, startLying, type Footing } from './surf/catch.ts';
import { startOnFace } from './surf/start.ts';
import { Surfer } from './surf/surfer.ts';
import { makeWave, type SurfWave } from './surf/wave.ts';
import { emptySample, type Water } from './water.ts';
import { Sea } from './waves.ts';

export const GRAVITY = 9.81;
export const WATER_DENSITY = 1025;
const AIR_DENSITY = 1.225;

export const STEP = 1 / 120;
/** The maths inside one step is split up so a light board can push against heavy water. */
const SUBSTEPS = 4;
const H = STEP / SUBSTEPS;

/** Board velocity, board spin, rider velocity. */
const N = 9;

export const TOW_HEIGHT = 2.5;
export const STANCE_CENTRE = -0.2;
export const FOOT_SPREAD = 0.4;
/** Foot room always kept back for catching a stumble, m. */
const FOOT_RESERVE = 0.2;
/** How firmly the feet keep the board under the hips, front to back. */
const STANCE_GAIN = 3;
const STANCE_CALM = 0.32;
/** How fast the rider learns how far to lean against the pull, 1/s. */
const LEAN_LEARNING = 1.5;
/** Riders whose hips are less than this far back, m, get them back this many times quicker than they let them forward. */
const HIPS_FORWARD = 0.1;
const CATCH_UP = 4;
/** Turning on a slack rope, or one the arms are only just holding, little pulls the rider along as the board slows and its nose drops, so W puts this share less weight forward. */
const TURN_EASE = 0.85;
/** Rolled further than this the board stops holding the rider up, so the feet don't go there. */
const BANK_LIMIT = 1.1;
/** Assisted riders stay upright below the first speed and use their full lean from the second, m/s. */
const LEAN_FROM = 2.2;
const LEAN_FULL = 8;
/** With steady carving off, riders lean further than maxLean by this much, and swing faster, rad/s. */
const FREE_LEAN = 1.2;
/** How much of the lean the rider keeps in the air. */
const AIR_LEAN = 0.5;
/** Share of the body's swing that fits in a twist about the vertical. */
const HIP_SHARE = 1.3;
const FREE_SWING = 3;
/** Above this speed the feet steer more gently, m/s. */
const QUICK_SPEED = 11;
/** Extra push for each m/s the hips drop, and the most that can multiply the effort of standing. */
const CATCH = 0.9;
const CATCH_MOST = 1.6;
/** Leg length upright, and at full stretch in a deep carve. */
const STANDING = 0.87;
const STRETCHED = 1;
/** Against a kite the knees stay bent, to soak up a pull that comes and goes. */
const KITE_STRETCH = 0.2;
/** Against a kite the rider leans further out this much slower than they come back in. Faster leaves the feet light. */
const KITE_LEAN_OUT = 0.4;
/** They stand this much further back, to hold the board on course against the pull, m. */
const KITE_STANCE = 0.1;
/** They balance this much more firmly and with this much less calming, as the kite steadies them too. */
const KITE_BALANCE = 1.4;
const KITE_CALM = 0.7;
/** They learn a lasting lean along the board this much slower, as the pull along it is felt directly. */
const KITE_LEARNING = 0.3;
/** They bend their knees this much slower. Dropping fast would take the last weight off feet that share it with a kite. */
const KITE_CROUCH = 0.4;
/** When the kite drops in the water and the pull they lean against vanishes, the knees give this much, m, this fast, m/s, so the board can come back under them. */
const KITE_SAG = 0.4;
const KITE_SAG_SPEED = 2.5;
/** Weight back on an edge lets the tail out only this far, degrees. The kite pulls a rider with a wider slide over their board. */
const KITE_DRIFT = 13;
/** With at least this much weight on the feet they can push the board sideways as hard as the body can, N. */
const FULL_FOOTING = 450;
const LEG_MIN = 0.38;
const LEG_MAX = 1.06;
/** Legs that have held a turn go on pushing for about this long as the lean comes off, s. A pop out of the turn uses that. */
const LEGS_RELAX = 0.4;
/** While the legs push off, riders letting go of the edge stand up this many times quicker than they lean in, and at most this fast, rad/s. */
const STAND_QUICKER = 1.6;
const STAND_SWING = 5;
/** Straps can hold the board up against a rider flying off, up to this pull. */
const STRAP_PULL = 900;
/** Damping on hip velocity relative to the board (N s/m), and on deck spin (N m s).
 * The same coefficients recover the forces after the implicit step. */
const SURF_LEGS = 1250;
const SURF_FEET = 2200;
/** The bank against the water from which the rail digs in, and where it holds fully, rad. */
const RAIL_DIGS = 15 * DEG;
const RAIL_HOLDS = 35 * DEG;
/** How firmly the feet roll the board to the bank they want, N m per radian, and how they calm it. */
const ANKLE_STIFFNESS = 1600;
const ANKLE_DAMPING = 8;
const ANKLE_PITCH_DAMPING = 12;
const ANKLE_LIMIT = 150;
/** Seconds over which the rider senses movement. */
const REACTION = 0.015;
const LANDING_LIMIT = 6500;
/**
 * The pull starts once the rider has to slow down by the first of these to end up gently at the full length of rope and arms,
 * and is there in full at the second, m/s2. The arms give that way over their reach. While the rope is still slack it stands
 * in for the rope dragging through the water: a rider can come back faster than half a metre of arm can take up.
 */
const SLACK_PULL_FROM = 1;
const SLACK_PULL = 3.4;
/** How far the rider can draw the handle in to the hip from where a steady pull holds it, m. */
export const ARMS_REACH = 0.55;
/** The fastest they can draw it in, m/s, and how long after the pull falls away they start, s. */
const ARMS_SPEED = 1.2;
const ARMS_REACTION = 0.12;
/** The pull their arms hold still against, N. With less than this they start to draw in. */
const ARMS_HOLD = 60;
/** How much weaker a muscle gets as it shortens faster. 4 is the usual measured shape. */
const ARMS_CURVE = 4;
/** The most two fully bent arms hold still, N. Men pull just under 200 N an arm with a square elbow (Das and Wang, 2004). */
const ARMS_STRENGTH = 400;
/** Drawn out this fast, m/s, they hold this much more, as muscles do. */
const ARMS_OUT = 2;
const ARMS_BRAKE = 0.4;
/** They give only while what is left of the room still stops the rider this gently, m/s2. */
const ARMS_SPARE = 4;
/** How far above the hips a pull on the rope takes hold, m. With no water under the feet it tips the body over. */
export const HELD_AT = 0.22;
/** Drawn all the way in, the handle is held this much lower, m. */
export const DRAWN_LOWER = 0.12;
/** The same for a kite, which pulls on a harness. */
const HOOKED_AT = 0.08;
/** Bending at the hips moves the hook at most this far below the hips, or as far above where it was, m: N m per radian of tip, N m s to calm it. */
const HOOK_MOVES = 0.04;
const BEND = 80;
const BEND_CALM = 40;
/** Back on the water the rider stands up again: N m per radian, N m s to calm it. */
const STRAIGHTEN = 140;
const STRAIGHTEN_CALM = 50;
/** The arms do most of that, hauling the handle at most this far below the hips, m. */
const HAUL_LOW = 0.2;
/** The hips push off the board for this much of it, N m, and for more when no rope pulls. */
const HIP_HELP = 2;
const HIP_ALONE = 30;
/** In the air the rider goes along with a pull until they would tip this far within this time, rad and s. */
const LOOSE = 20 * DEG;
const LOOSE_AHEAD = 0.25;
/** Then the arms haul the handle down: N m for each radian past that, and the most they manage, N m. */
const HAUL = 300;
const ARM_STRENGTH = 45;
/** Heading further than this, the hips fold to brake the body too: N m for each radian past it, and the most they manage, N m. */
const FOLD_FROM = 24 * DEG;
const FOLD = 200;
const HIP_STRENGTH = 120;
/** Hanging from a kite they swing their arms and legs to stay upright: N m per radian, N m s, and the share of the body's swing they spend on it. */
const SWING_UPRIGHT = 60;
const SWING_CALM = 30;
const SWING_SHARE = 0.4;
/** Pulled over further than this, the rider can't get back up. */
const PULLED_OVER = 75 * DEG;
/** Every m/s the rope is about to come tight at counts as this much pull, N, to a rider who sees it coming. */
const YANK = 350;
/** A pull ahead sends the legs back behind the rider in the air: this far for each newton over the first, m, up to the last. */
const TRAIL_FROM = 290;
const TRAIL = 0.003;
const TRAIL_MOST = 0.22;
/** That also bends the knees, m for each m, so the board stays as high. */
const TRAIL_KNEES = 0.3;
/** The rider swings the legs no harder than this, m/s2. */
const TRAIL_SWING = 50;
/** They are home this long after the board could touch down, s, or sooner by the second time on a fast board, between these speeds, m/s. */
const FEET_LATE = 0.04;
const FEET_SOONER = 0.07;
const FEET_SLOW = 7.5;
const FEET_FAST = 10;
/** They only start with this much time in the air, s. */
const TRAIL_LEAST = 0.15;
const RESTART_AFTER = 3;
/** Slower than this, a fall is just getting wet, m/s. */
const STOPPING_SPEED = 2.2;
/** The rider lets go of the board once the hips are this close to the water, m. */
const HIPS_SINK = 0.3;
const SETTLE_STEPS = 6 / STEP;
/** Below this speed the rider doesn't try to kick the tail out, m/s. */
const KICK_FROM = 4.5;
/** How much of the lean the rider gives up in a full slide, when there is little grip to lean against. */
const SLIDE_EASE = 0.35;
/** With no rope to hold, weight back in a turn drives it: the rider leans further, by `turnDrive`. On a swell the board has no hold to spare
 * for that. From the first of these they lean less extra, and from the second none: how fast the water rises or falls, m/s, plus its push, in g. */
const ROUGH_FROM = 0.1;
const ROUGH = 0.5;
/** With no rope the rider holds their lean until this much slower, m/s. */
const HOLD_ON = 0.55;
/** A slowing board drops its nose. In a turn with no rope the rider sits back by this much, m, between these speeds, m/s. */
const SIT_BACK = 0.2;
const SIT_BACK_FROM = 7.5;
const SIT_BACK_FULL = 4.5;
/** With the nose this far up the tail is already sinking, and more weight there only drags it under. From the second angle they put none there. */
const NOSE_HIGH = 12 * DEG;
const NOSE_HIGHEST = 20 * DEG;
/** And their hips stay at least this far back in it, m. They get there at this speed, m/s. */
const HIPS_BACK = 0.16;
const HIPS_BACK_SPEED = 0.8;
/** The tail only drifts this far in such a turn, degrees. A wide slide with nothing pulling just stops the board. */
const DRIFT = 20;
/** The hips' height above the water, as a share of leg length, where a rider with no rope starts to come up, and where they have
 * given up half the lean. */
const HIPS_CLEAR = 0.8;
const HIPS_LOW = 0.57;
/** How far ahead a rider feels their hips drop, s. */
const SINK_AHEAD = 0.3;
/** Stamping on the back foot in a turn slower than this, with no rope, spins the board round, m/s. */
const SPIN_BELOW = 5.2;
/** It finishes a turn, so the board must have come round this far first. */
const SPIN_AFTER = 70 * DEG;
/** The hips can't throw the board round while it is banked. They do it fully below the first angle, and not at all from the second. */
const SPIN_FLAT = 15 * DEG;
const SPIN_BANKED = 35 * DEG;
/** How fast the hips spin the board, rad/s, for how long, s, and how firmly, N m for each rad/s short of that. */
const SPIN_RATE = 4.5;
const SPIN_TIME = 0.6;
const SPIN_GAIN = 150;
/** A stamp has to catch the turn within this time, s. */
const STAMP_TIME = 0.35;
/** Riding sideways or backwards, the hips hang back this far from where the board is going, m. Slowing down tips them forward. */
const SPIN_BRACE = 0.12;
/** How fast the hips get there, 1/s. */
const SPIN_CATCH = 6;
/** How far the rider shifts their weight to steer a slide, m for each radian off the angle they want. */
const SLIDE_FEET = 0.6;
/** The rope pulls less in a slide, so the hips come in to this far back, m, where the back foot can still hold them. They get there at this speed, m/s. */
const SLIDE_REACH = 0.36;
const SLIDE_GATHER = 0.8;
/** The rider stops unwinding their body once the board turns with it this fast, rad/s. */
const UNWIND_UNTIL = 0.5;
/** How fast the rider goes into a kick and eases out of it, 1/s. */
const KICK_IN = 15;
const KICK_OUT = 4;
/** How fast air gets dragged down the fins once they slip, and how fast it washes away again, 1/s. */
const AIR_ENTERS = 25;
const AIR_LEAVES = 6;
/** The rider reads the swell from the water this far around them, m, looking at so many spots. Chop evens out over that. */
const LOOK_AROUND = 4;
const LOOKS = Array.from({ length: 12 }, (_, i) => {
  const [far, way] = [LOOK_AROUND * Math.sqrt((i + 0.5) / 12), i * 2.399963];
  return [far * Math.cos(way), far * Math.sin(way)];
});
/** Share of the rise and fall of the chop, and of the swell, that the knees soak up. */
const CHOP_GIVE = 0.8;
const SWELL_GIVE = 0.2;
/** How fast the knees come back to where they were, 1/s, and the most they bend and stretch for the water, m. */
const KNEES_BACK = 1;
const KNEES_BEND = 0.15;
const KNEES_REACH = 0.12;
/** Bend and stretch they always keep back for landings, m, and how fast they give way, m/s. */
const KNEES_SPARE = 0.06;
const KNEES_FASTEST = 2;
/** How much less gap a popping rider waits for in heavy water before pulling the board up, m per g. */
const TUCK_SOONER = 0.3;
/** How fast the rider sits back into a brake and gets up again, 1/s. */
const BRAKE_IN = 5;
const BRAKE_OUT = 2;
/** How high a braking rider holds the nose, degrees, and how much higher for each (m/s)². A fast board drags least
 * with its nose about 9 degrees up, so it has to go well past that. */
const BRAKE_NOSE = 14;
const BRAKE_NOSE_SPEED = 0.04;
/** How far back the hips go to brake, m, and how much further for each m/s, up to the fast speed. */
const BRAKE_HIPS = 0.3;
const BRAKE_HIPS_SPEED = 0.045;
const BRAKE_FAST = 10;
/** Where the hips come back to, m. */
const BRAKE_HIPS_AFTER = 0.15;
/** How fast the rider leans further back while the nose is too low, m/s for each radian. */
const BRAKE_LEARN = 0.5;
/** They stop leaning back, and come forward again, as the feet near this far back, m, at this many radians for each metre.
 * Past that the feet can't catch them. */
const BRAKE_FEET = -0.65;
const BRAKE_FEET_GAIN = 15;
/** Where a braking rider presses, m from the middle of the stance, and how far past the back foot that can go.
 * Past the back foot, the front foot pulls up on its strap. */
const BRAKE_PRESS = -0.55;
const BRAKE_ROOM = 0.3;
/** How far the knees bend to brake, m. */
const BRAKE_SIT = 0.15;
/** With the body fully wound up, the hips let the nose swing this far past straight so the water unwinds it, rad. */
const BRAKE_UNWIND = 0.25;
/** A body wound up more than this by a slide has to unwind before it can brake, as a share of the body's swing. */
const BRAKE_WOUND = 0.4;
/** How much of the lean that brings them home behind the rope they give up while braking. With all of it the brake makes them fall. */
const BRAKE_HOME = 0.5;
/** A swell that lifts or drops the rider faster than this, m/s, makes them stand up out of a brake to stay over the board. */
const BRAKE_SWELL = 0.7;

/** With no edge held, the rider leans at most this far to come back behind the tow. */
const HOME_LEAN = 24 * DEG;
/** Below the first speed the board can't hold them up in it, and from the second they use all of it, m/s. */
const HOME_SLOW = 3.5;
const HOME_FULL = 6;
/** They head for a spot straight behind the tow, this many seconds ahead. */
const HOME_AHEAD = 1;
/** They never cut in steeper than this push can straighten out before the middle, m/s2. */
const HOME_STRAIGHTEN = 1.2;
/** How briskly they turn, rad/s for each radian off. */
const HOME_TURN = 2;
/** They start this long after letting go of the edge, and do it fully from the second time, s. A pause between turns is shorter. */
const HOME_FROM = 0.15;
const HOME_BY = 0.6;
/** With less pull than this they lean less, down to not at all on a slack rope, N. Much lower and they rock, as leaning in eases the pull. W in a turn eases off below it too. */
const HOME_PULL = 150;

/** Lumps of the rider's body, as a fraction of the way from the feet (0) to the hips (1) and beyond. */
const BODY = [
  { at: 0.25, volume: 0.012, drag: 0.05 },
  { at: 0.7, volume: 0.014, drag: 0.08 },
  { at: 1.1, volume: 0.036, drag: 0.16 },
  { at: 1.5, volume: 0.015, drag: 0.07 },
];
const BODY_RADIUS = 0.14;
const HEAD_AT = 1.55;
/** A board that skims on its edge throws the water aside, so on a wave the shins above it are spared this share of the drag. */
const SHELTER = 0.85;

/** Swimming is what happens when a rider stops: the board sinks, they slip off it and tread water. */
/** Paddling is lying on the board in front of a wave, until the rider is on their feet. */
export type Mode = 'riding' | 'paddling' | 'crashed' | 'swimming';
export type CrashCause = 'fell in' | 'flipped' | 'hard landing' | 'overstretched' | 'pulled over' | 'nose dive';

export interface Assists {
  steadyCarving: boolean;
  softLanding: boolean;
  kiteParking: boolean;
  stallRecovery: boolean;
}

/** Things the player turns on and off. */
export interface Switches {
  /** Surfing a wave, with no rope and no kite. Decided when the ride begins. */
  surf: boolean;
  kite: boolean;
  waves: boolean;
  /** Start a surf ride lying in front of the wave, and paddle into it. */
  paddle?: boolean;
}

export interface WorldOptions {
  tuning?: Tuning;
  assists?: Partial<Assists>;
  switches?: Partial<Switches>;
  water?: Water;
  /** Decides which waves turn up. */
  seed?: number;
  /** The wave to surf, in place of making the one the seed gives, which takes a while. */
  wave?: SurfWave | null;
  /** Hull samples along and across the board. */
  stations?: number;
  across?: number;
  /** Legs that only spring and damp, with no balance. For energy tests. */
  passiveLegs?: boolean;
  /** Keep riding whatever happens. For energy tests. */
  neverCrash?: boolean;
  roped?: boolean;
}

/** Joules added to the board and rider since the last restart. Losses are negative. */
export interface EnergyAccount {
  rope: number;
  /** Drawing the handle in, less what the arms soak up as they give. */
  arms: number;
  legs: number;
  water: number;
  air: number;
  /** The wind's work on the kite, and the water's when it lands there. The kite's own energy counts while it is held. */
  wind: number;
  /** Lost in slack kite lines as they come tight. */
  slack: number;
  /** What is left unexplained. This is the calculation error. */
  error: number;
}

/** What the last step looked like, for drawing, sound, tests and the readouts. */
export interface Telemetry {
  speed: number;
  /** Angle between where the board points and where it goes. Radians, right positive. */
  slide: number;
  /** The same at the fins, which also swing out as the board turns. This is what breaks loose first. */
  tailSlide: number;
  lean: number;
  bank: number;
  pitch: number;
  turnRate: number;
  tension: number;
  legForce: number;
  legLength: number;
  /** Sideways force from rails and fins, N. */
  grip: number;
  /** Upward force from planing, N. */
  lift: number;
  /** Upward force from the board's foam, N. */
  floating: number;
  /** Power lost to the water, W. Drives the spray and the sound. */
  splash: number;
  /** Lowest point of the board above the water, m. Negative when wet. */
  clearance: number;
  airborne: boolean;
  /** How much of the balance reserve in the arms and hips is used, 0 to 1. */
  flail: number;
}

const NOTHING_FELT: Telemetry = {
  speed: 0, slide: 0, tailSlide: 0, lean: 0, bank: 0, pitch: 0, turnRate: 0, tension: 0, legForce: 0, legLength: STANDING,
  grip: 0, lift: 0, floating: 0, splash: 0, clearance: 0, airborne: false, flail: 0,
};

export class World {
  readonly tuning: Tuning;
  readonly assists: Assists;
  readonly switches: Switches;
  readonly water: Water;
  readonly sea: Sea;
  /** The wave being surfed, or null on the rope or the kite. */
  readonly wave: SurfWave | null;
  readonly board: BoardShape;

  tick = 0;
  mode: Mode = 'riding';
  crashCause: CrashCause | null = null;
  crashedFor = 0;
  restarts = 0;

  readonly boardPos: Vec3 = [0, 0, 0];
  readonly boardRot: Quat = [0, 0, 0, 1];
  readonly boardVel: Vec3 = [0, 0, 0];
  readonly boardSpin: Vec3 = [0, 0, 0];
  readonly riderPos: Vec3 = [0, 0, 0];
  readonly riderVel: Vec3 = [0, 0, 0];
  /** Spin held in the arms and hips, N m s. Whatever the legs twist, the body takes the other way. */
  readonly bodySpin: Vec3 = [0, 0, 0];
  /** How far a pull in the air has tipped the body, about the level axes, radians, and how fast. */
  readonly bodyTilt: Vec3 = [0, 0, 0];
  readonly tipping: Vec3 = [0, 0, 0];
  /** How far above the hips the pull takes hold, m. A harness holds it lower than two hands on a handle. */
  pullHeight = HELD_AT;
  tumble: Tumble | null = null;
  /** The rider while they lie on the board, and their hold on the keys just after. Only on rides that start paddling. */
  paddler: Paddler | null = null;

  /** Held in place of the tow rope while `roped`, on rides that began with the kite switched on. */
  kite: Kite | null = null;
  readonly stance = new KiteStance();
  /** The rider on a wave, who stands and turns by the water under the board. */
  readonly surfer: Surfer | null;

  /** Holding on to whatever pulls. */
  roped = true;
  towSpeed = 8;
  towX = 0;
  /** How far the rider has drawn the handle in, m. 0 is where a steady pull holds it. */
  armsIn = 0;

  /** Smoothed controls. */
  edge = 0;
  trim = 0;
  legTarget = STANDING;
  /** Where the feet press on the deck, along and across, m from the middle of the stance. */
  readonly pressure: [number, number] = [0, 0];

  readonly energy: EnergyAccount = { rope: 0, arms: 0, legs: 0, water: 0, air: 0, wind: 0, slack: 0, error: 0 };
  readonly telemetry: Telemetry = { ...NOTHING_FELT };

  private readonly options: WorldOptions;
  private readonly rot: Mat3 = new Float64Array(9);
  private readonly inertia: Vec3;
  private readonly sample = emptySample();
  private readonly a = new Float64Array(N * N);
  private readonly b = new Float64Array(N);
  private readonly x = new Float64Array(N);
  private readonly x0 = new Float64Array(N);
  private readonly g = new Float64Array(N);
  private readonly gx = new Float64Array(N);
  private readonly j = new Float64Array(N);
  /** Water and air resistance, kept so their work can be added up after the solve. */
  private readonly drags: { j: Float64Array; k: number; flow: number; air: boolean }[] = [];
  private dragCount = 0;
  private reach = 0;
  /** The lean the rider is moving through on the way to the one asked for, and its speed. */
  private leanGoal = 0;
  private leanGoalVel = 0;
  private feltLeanVel = 0;
  private feltAheadVel = 0;
  /** Extra bank the rider has learned this turn needs. */
  private bankHabit = 0;
  /**
   * How much air has been dragged down along the fins and rails, 0 to 1. It gets in when the tail slips too far
   * or leaves the water, and it stays until the board runs nearly straight again. That is what makes a slide last.
   */
  private airDown = 0;
  /** Which way the board was slipping when the air got in. 0 with the fins out of the water. */
  private airSide = 0;
  /** 1 with the board pressed on the water, fading to 0 when it goes light or takes off. */
  private grounded = 1;
  /** How hard the water pushes on the board, whichever way, N. */
  private pressed = 0;
  /** How hard the hips are throwing the tail out, -1 to 1. Right is a right turn. */
  private kicking = 0;
  /** Turning force of the pull on the body, N m. */
  private readonly pullTwist: Vec3 = [0, 0, 0];
  /** What each newton on the rope does to tip the body, N m. Also how fast the hands move along the rope as it tips, m a radian. */
  private readonly tug: Vec3 = [0, 0, 0];
  /** How far the legs trail behind the hips in the air, m. */
  private trailing = 0;
  private trailVel = 0;
  /** How much the rider is sitting back to brake, 0 to 1. */
  private braking = 0;
  /** How far back that puts the hips, m. */
  private brakeHips = 0;
  /** Seconds since the player let go of the edge. */
  private letGo = 0;
  /** Seconds since the pull fell away, and how fast the handle is coming in, m/s. */
  private looseFor = 0;
  private armsInVel = 0;
  /** Seconds since the weight went onto the back foot. */
  private stamped = 0;
  /** How far the board has come round in this turn since the rope was let go, radians, right positive. */
  private comeRound = 0;
  /** Seconds left of throwing the board round, and whether it still has to come out of that. */
  private spinLeft = 0;
  private spun = false;
  private wasCrouched = false;
  private popping = 0;
  /** What the legs are braced to hold up, as a share of the rider's weight. */
  private braced = 1;
  /** Time left after a pop to pull the board up, s. */
  private sprung = 0;
  private absorbing = 0;
  private storedEnergy = 0;
  /** True while a new ride settles out of sight. */
  private settling = false;

  constructor(options: WorldOptions = {}) {
    this.options = options;
    this.tuning = options.tuning ?? defaultTuning();
    this.assists = { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true, ...options.assists };
    this.switches = { surf: false, kite: false, waves: false, ...options.switches };
    this.wave = this.switches.surf ? options.wave ?? makeWave(options.seed ?? 0) : null;
    this.surfer = this.wave && !options.passiveLegs ? new Surfer() : null;
    this.sea = new Sea(options.seed);
    this.water = options.water ?? this.wave ?? this.sea;
    this.board = buildBoard(this.wave ? surfBoard(this.tuning) : this.tuning, options.stations, options.across);
    const { boardMass: m, boardLength: l, boardWidth: w } = this.tuning;
    const t = this.board.thickness;
    this.inertia = [(m * (w * w + t * t)) / 14, (m * (l * l + w * w)) / 14, (m * (l * l + t * t)) / 14];
    this.restart();
    this.restarts = 0;
  }

  /** What is left of the step being worked out, s. 0 between steps. */
  private toCome = 0;

  get time() {
    return this.tick * STEP - this.toCome;
  }

  /** Back to a steady ride behind the tow point. */
  restart(): void {
    const start = this.boardPos[0];
    this.place(start);
    const { passiveLegs, roped } = this.options;
    if (!passiveLegs && roped !== false && !this.wave) {
      // Ride for a few seconds out of sight, so play starts settled whatever the settings are.
      const { tick } = this;
      const neutral = neutralControls();
      this.settling = true;
      for (let i = 0; i < SETTLE_STEPS && this.mode === 'riding'; i++) this.ride(neutral);
      this.settling = false;
      this.tick = tick;
      const gone = this.boardPos[0] - start;
      if (this.mode === 'riding') for (const p of [this.boardPos, this.riderPos]) p[0] -= gone;
      this.towX -= gone;
      if (this.kite && this.mode === 'riding') {
        // A kite ride also drifts downwind while it settles.
        const drift = this.boardPos[2];
        for (const p of [this.boardPos, this.riderPos, this.kite.position]) p[2] -= drift;
        this.kite.position[0] -= gone;
      }
      if (this.mode !== 'riding') this.place(start);
    }
    this.restarts++;
    this.energy.rope = this.energy.arms = this.energy.legs = this.energy.water = this.energy.air = this.energy.wind = this.energy.slack = this.energy.error = 0;
    this.storedEnergy = this.mechanicalEnergy();
    this.measure();
  }

  private place(start: number): void {
    const { towSpeed, ropeLength } = this.tuning;
    this.mode = 'riding';
    this.crashCause = null;
    this.crashedFor = 0;
    this.tumble = null;
    this.sea.begin(this.tuning);
    this.footing.fill(0);
    this.g.fill(0);
    Object.assign(this.telemetry, NOTHING_FELT);
    this.gives = this.knees = this.heave = 0;
    this.roped = !this.wave && (this.options.roped ?? true);
    this.towSpeed = towSpeed;

    const pitch = 3 * DEG;
    this.boardPos.splice(0, 3, start, 0.03, 0);
    this.boardRot.splice(0, 4, 0, 0, Math.sin(pitch / 2), Math.cos(pitch / 2));
    this.boardVel.splice(0, 3, towSpeed, 0, 0);
    this.boardSpin.fill(0);
    this.riderPos.splice(0, 3, this.boardPos[0] + STANCE_CENTRE - 0.1, this.boardPos[1] + this.board.deckHeight + STANDING - 0.08, 0);
    this.riderVel.splice(0, 3, towSpeed, 0, 0);
    for (const v of [this.bodySpin, this.bodyTilt, this.tipping, this.pullTwist, this.tug]) v.fill(0);
    this.towX = this.riderPos[0] + Math.sqrt(ropeLength ** 2 - (TOW_HEIGHT - this.riderPos[1]) ** 2);
    this.edge = this.trim = 0;
    this.legTarget = STANDING;
    this.reach = 0.1;
    this.leanGoal = this.leanGoalVel = this.bankHabit = 0;
    this.feltLeanVel = this.feltAheadVel = 0;
    this.dropHandle();
    this.grounded = 1;
    this.airDown = this.airSide = this.letGo = 0;
    this.pressure.fill(0);
    this.wasCrouched = false;
    this.trailing = this.trailVel = 0;
    this.braced = 1;
    this.popping = this.sprung = this.absorbing = this.kicking = this.spinLeft = this.stamped = this.comeRound = 0;
    this.braking = this.brakeHips = 0;
    this.spun = false;
    this.kite = this.switches.kite && !this.wave ? new Kite() : null;
    this.stance.start();
    this.pullHeight = this.kite ? HOOKED_AT : HELD_AT;
    if (this.kite) this.leanOut(this.kite);
    this.paddler = null;
    if (this.wave && this.switches.paddle) this.lieDown(this.wave);
    else if (this.wave) {
      this.dropIn(this.wave);
      this.surfer?.start(STANDING);
    }
    this.storedEnergy = this.mechanicalEnergy();
    this.measure();
  }

  /** Starts already standing on the face of a wave. */
  private dropIn(wave: SurfWave): void {
    wave.begin(this.time);
    const start = startOnFace(wave, this.time);
    this.boardPos.splice(0, 3, ...start.boardPos);
    this.boardRot.splice(0, 4, ...start.boardRot);
    this.boardVel.splice(0, 3, ...start.velocity);
    this.riderVel.splice(0, 3, ...start.velocity);
    // Hips over the feet from side to side, and square to the water from front to back.
    const body = start.up;
    const reach = (this.board.deckHeight + STANDING - 0.05) / length(body);
    for (let i = 0; i < 3; i++) this.riderPos[i] = start.boardPos[i] + STANCE_CENTRE * start.forward[i] + reach * body[i];
  }

  /** Starts lying on the board in front of the wave. */
  private lieDown(wave: SurfWave): void {
    wave.begin(this.time);
    const { boardMass, riderMass } = this.tuning;
    const start = startLying(wave, this.time, this.board, boardMass + riderMass);
    this.boardPos.splice(0, 3, ...start.boardPos);
    this.boardRot.splice(0, 4, ...start.boardRot);
    this.riderPos.splice(0, 3, ...start.riderPos);
    this.boardVel.fill(0);
    this.riderVel.fill(0);
    this.mode = 'paddling';
    this.paddler = new Paddler();
    const { a, b, rot, board, water, boardPos, boardVel, boardSpin, riderPos, riderVel } = this;
    const resist: Footing['resist'] = (n0, n1, n2, arm, k, flow) => {
      this.aim(n0, n1, n2, arm);
      this.addDrag(k, flow);
    };
    this.lyingOn = { a, b, rot, board, water, boardPos, boardVel, boardSpin, riderPos, riderVel, resist };
  }

  /** What a lying rider pushes on. */
  private lyingOn!: Footing;

  /** The legs take over from the joint that held the rider while getting up, right where they are. */
  private standUp(): void {
    this.mode = 'riding';
    this.legTarget = this.telemetry.legLength;
    this.surfer?.start(this.legTarget);
    this.storedEnergy = this.mechanicalEnergy();
  }

  /** Starts a kite ride already leaning against the pull, with the board on its edge. */
  private leanOut(kite: Kite): void {
    const { boardPos: p, boardRot: q, riderPos, riderVel, stance, board, tuning: t } = this;
    kite.put(riderPos, riderVel, t);
    const lean = stance.expect(kite, t.riderMass, STANDING);
    const [half, pitch] = [lean / 2, (3 * DEG) / 2];
    q.splice(0, 4, Math.cos(pitch) * Math.sin(half), Math.sin(pitch) * Math.sin(half), Math.sin(pitch) * Math.cos(half), Math.cos(pitch) * Math.cos(half));
    const out = board.deckHeight + STANDING - 0.06;
    riderPos.splice(0, 3, p[0] + STANCE_CENTRE - 0.1 - stance.back, p[1] + out * Math.cos(lean), p[2] + out * Math.sin(lean));
    kite.put(riderPos, riderVel, t);
    // The rider feels what a steady ride feels like, whatever the last one ended in.
    Object.assign(this.telemetry, { tension: 0, legForce: t.riderMass * GRAVITY, lift: t.riderMass * GRAVITY, floating: 0, grip: 0, clearance: 0, airborne: false });
  }

  /** A visit may choose a new wave instead of restarting this one. */
  get restartDue(): boolean {
    return this.mode === 'crashed' && this.crashedFor + STEP >= RESTART_AFTER;
  }

  step(controls: Controls = neutralControls()): void {
    this.tick++;
    if (controls.restart) {
      this.restart();
      return;
    }
    this.sea.follow(this.tuning, this.switches.waves, STEP);
    this.ride(controls);
    if (this.mode === 'crashed') {
      if (this.restartDue) this.restart();
      else this.crashedFor += STEP;
    }
  }

  private ride(controls: Controls): void {
    const { towAcceleration } = this.tuning;
    if (this.paddler) controls = this.paddler.read(controls, STEP);
    if (controls.release && this.roped) {
      this.roped = false;
      this.kite?.letGo();
      this.dropHandle();
      this.storedEnergy = this.mechanicalEnergy();
    }
    if (this.kite) {
      const { kiteParking, stallRecovery } = this.assists;
      if (this.roped) this.kite.control(controls, kiteParking || this.settling, stallRecovery, this.stance, this.riderVel, this.tuning, STEP);
    } else this.towSpeed = clamp(this.towSpeed + clamp(controls.power, -1, 1) * towAcceleration * STEP, 0, 14);

    if (this.mode !== 'paddling' && this.surfer) this.feelWave(this.surfer, controls);
    else {
      this.readSwell();
      if (this.mode !== 'paddling') this.easeControls(controls);
    }
    this.telemetry.splash = 0;
    for (let i = 0; i < SUBSTEPS; i++) {
      this.toCome = (SUBSTEPS - 1 - i) * H;
      this.towX += this.towSpeed * H;
      this.substep();
      if (this.mode === 'riding' && !this.options.neverCrash) this.checkCrash();
      else if (this.mode === 'paddling') this.checkPaddler();
    }
    this.telemetry.splash /= SUBSTEPS;
    this.measure();
  }

  private easeKeys(controls: Controls): void {
    const t = this.tuning;
    const wanted = clamp(controls.edge, -1, 1);
    const easing = Math.abs(wanted) < Math.abs(this.edge) || wanted * this.edge < 0;
    this.edge = approach(this.edge, wanted, (easing ? t.edgeRampOut : t.edgeRampIn) * STEP);
    this.letGo = wanted === 0 ? this.letGo + STEP : 0;
    this.trim = approach(this.trim, clamp(controls.trim, -1, 1), t.trimRamp * STEP);
  }

  /** Turns on/off keys into movements a body could make. */
  private easeControls(controls: Controls): void {
    const t = this.tuning;
    this.easeKeys(controls);
    if (this.options.passiveLegs) return;

    this.sprung = Math.max(0, this.sprung - STEP);
    if (this.wasCrouched && !controls.crouch) {
      this.popping = 0.45;
      this.sprung = 0.8;
    }
    this.wasCrouched = controls.crouch;
    this.popping = this.telemetry.clearance > 0.03 ? 0 : Math.max(0, this.popping - STEP);

    if (this.assists.softLanding && this.telemetry.airborne && this.riderVel[1] - this.footing[4] < -0.5) this.absorbing = 0.3;
    else this.absorbing = Math.max(0, this.absorbing - STEP);

    // Water that is coming up closes the gap, so after a pop it counts as off the water sooner.
    const leftBelow = this.sprung > 0 ? 0.03 - TUCK_SOONER * Math.max(0, this.heave) : 0.03;
    let target = STANDING - BRAKE_SIT * this.braking;
    let speed = 0.9;
    // With soft landings on, the legs come down to meet the water even if Space is still held.
    const reaching = this.assists.softLanding && this.telemetry.airborne && this.riderVel[1] - this.footing[4] < -0.6;
    if (controls.crouch && !reaching) {
      target = STANDING - t.crouchDepth;
      speed = 1.7;
      if (this.kite && this.roped) speed *= KITE_CROUCH;
    } else if (this.popping > 0) {
      target = LEG_MAX;
      speed = t.popSpeed;
    } else if (this.telemetry.clearance > leftBelow && this.riderVel[1] - this.footing[4] > -0.6) {
      // Off the water and still going up: pull the board up after you.
      target = 0.62;
      speed = 2.5;
    } else if (this.telemetry.airborne) {
      // Coming down: reach for the water, so there is leg left to land on.
      target = 0.95;
      speed = 2;
    } else if (this.absorbing > 0) {
      target = STANDING - 0.6 * t.crouchDepth;
      speed = 2;
    }
    if (this.kite && this.roped && this.kite.wet > 0) {
      const dropped = this.stance.dropped(this.telemetry.lean) * this.grounded;
      if (dropped > 0) {
        target = Math.min(target, STANDING - KITE_SAG * dropped);
        speed = Math.max(speed, KITE_SAG_SPEED);
      }
    }
    this.legTarget = approach(this.legTarget, target, speed * STEP);
  }

  private feelWave(surfer: Surfer, controls: Controls): void {
    const wanted = clamp(controls.edge, -1, 1);
    this.edge = approach(this.edge, wanted, (wanted * this.edge <= 0 ? 1.5 : 1) * this.tuning.surfKeys * STEP);
    this.trim = approach(this.trim, clamp(controls.trim, -1, 1), this.tuning.surfKeys * STEP);
    rotationMatrix(this.boardRot, this.rot);
    surfer.feel(this, this.rot, controls.crouch, Math.abs(controls.trim) > 0.05, STEP);
    this.legTarget = surfer.legTarget;
  }

  private substep(): void {
    const { tuning: t, a, b, x, x0, rot } = this;
    rotationMatrix(this.boardRot, rot);
    a.fill(0);
    b.fill(0);
    this.dragCount = 0;
    this.ankleCount = 0;

    // Masses on the diagonal, and the board's inertia turned into world space.
    const riderMass = this.tumble ? 1e6 : t.riderMass;
    for (let i = 0; i < 3; i++) {
      a[i * N + i] = t.boardMass;
      a[(i + 6) * N + i + 6] = riderMass;
      for (let j = 0; j < 3; j++) {
        let s = 0;
        for (let k = 0; k < 3; k++) s += rot[k * 3 + i] * this.inertia[k] * rot[k * 3 + j];
        a[(i + 3) * N + j + 3] = s;
      }
      x0[i] = this.boardVel[i];
      x0[i + 3] = this.boardSpin[i];
      x0[i + 6] = this.riderVel[i];
    }
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let j = 0; j < N; j++) s += a[i * N + j] * x0[j];
      b[i] = s;
    }

    b[1] -= t.boardMass * GRAVITY * H;
    this.addHull();
    if (this.mode === 'riding') {
      b[7] -= riderMass * GRAVITY * H;
      this.addBody();
      this.addLegs();
    } else if (this.mode === 'paddling') {
      b[7] -= riderMass * GRAVITY * H;
      this.paddler!.push(this.lyingOn, STANCE_CENTRE, this.time, H);
    }

    choleskyFactor(a, N);
    choleskySolve(a, N, b, x);
    const tension = this.kite ? this.flyKite(this.kite) : this.mode === 'riding' && this.roped ? this.pullRope() : 0;
    this.twistBody(tension);
    if (this.surfer && this.mode === 'riding') this.surfReaction();

    this.accountForWork(tension);
    for (let i = 0; i < 3; i++) {
      this.boardVel[i] = x[i];
      this.boardSpin[i] = x[i + 3];
      this.boardPos[i] += x[i] * H;
      if (!this.tumble) {
        this.riderVel[i] = x[i + 6];
        this.riderPos[i] += x[i + 6] * H;
      }
    }
    integrateRotation(this.boardRot, this.boardSpin, H);
    // Water that rises under the board lifts it. That work is the water's, and shows as what moving the sea alone adds.
    const waves = this.mode === 'riding' && this.sea.fade > 0;
    const before = waves ? this.mechanicalEnergy() : 0;
    this.sea.advance(H, this.boardPos[0], this.boardPos[2]);
    this.telemetry.tension = tension;

    if (this.mode === 'riding') {
      const now = this.mechanicalEnergy();
      this.energy.error += now - this.storedEnergy;
      if (waves) {
        this.energy.water += now - before;
        this.energy.error -= now - before;
      }
      this.storedEnergy = now;
    } else if (this.tumble) {
      stepTumble(this.tumble, this.water, this.time, H, this.mode === 'swimming');
      for (let i = 0; i < 3; i++) {
        this.riderPos[i] = this.tumble.position[i];
        this.riderVel[i] = this.tumble.velocity[i];
      }
    }
  }

  /**
   * Resistance along one direction: force = -k * (speed along j - flow). Solving for the new speed
   * instead of using the old one means resistance can slow things down but never throw them back.
   */
  private addDrag(k: number, flow: number, air = false): void {
    const { a, b, j } = this;
    const kh = k * H;
    for (let r = 0; r < N; r++) {
      if (j[r] === 0) continue;
      const s = kh * j[r];
      for (let c = 0; c < N; c++) a[r * N + c] += s * j[c];
      b[r] += s * flow;
    }
    let slot = this.drags[this.dragCount];
    if (!slot) slot = this.drags[this.dragCount] = { j: new Float64Array(N), k: 0, flow: 0, air: false };
    slot.j.set(j);
    slot.k = k;
    slot.flow = flow;
    slot.air = air;
    this.dragCount++;
  }

  /** Aims `j` at how fast a point moves along n. The point sits at arm r on the board, or part way to the rider. */
  private aim(n0: number, n1: number, n2: number, r: Vec3, towardsRider = 0): void {
    const { j } = this;
    const w = 1 - towardsRider;
    j[0] = n0 * w;
    j[1] = n1 * w;
    j[2] = n2 * w;
    j[3] = (r[1] * n2 - r[2] * n1) * w;
    j[4] = (r[2] * n0 - r[0] * n2) * w;
    j[5] = (r[0] * n1 - r[1] * n0) * w;
    j[6] = n0 * towardsRider;
    j[7] = n1 * towardsRider;
    j[8] = n2 * towardsRider;
  }

  private toWorldArm(p: Vec3, out: Vec3): void {
    const { rot } = this;
    for (let i = 0; i < 3; i++) out[i] = rot[i] * p[0] + rot[i + 3] * p[1] + rot[i + 6] * p[2];
  }

  private readonly arm: Vec3 = [0, 0, 0];
  private readonly flowVel: Vec3 = [0, 0, 0];

  /** Speed of a point on the board through the water, into flowVel. Returns its size. */
  private flowAt(arm: Vec3): number {
    const { boardVel: v, boardSpin: w, flowVel: u, sample } = this;
    u[0] = v[0] + w[1] * arm[2] - w[2] * arm[1] - sample.velocity[0];
    u[1] = v[1] + w[2] * arm[0] - w[0] * arm[2] - sample.velocity[1];
    u[2] = v[2] + w[0] * arm[1] - w[1] * arm[0] - sample.velocity[2];
    return Math.sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]);
  }

  private addHull(): void {
    const { board, boardPos: p, rot, tuning: t, arm, flowVel: u, sample, b } = this;
    const half = 0.5 * WATER_DENSITY;
    // A buried rail holds far better than a flat bottom skimming over the water.
    const buried = this.surfer ? smoothstep(RAIL_DIGS, RAIL_HOLDS, Math.acos(clamp(dot([rot[3], rot[4], rot[5]], this.surfer.n), -1, 1))) : 0;
    // A sliding tail pushes a fan of water sideways, spending speed in the snap.
    const skid = this.surfer ? Math.max(0, -this.trim) * Math.abs(this.edge) * smoothstep(0.18, 0.6, Math.abs(this.telemetry.slide)) : 0;
    const sprayDrag = this.surfer && this.mode === 'riding' ? t.surfDrag * (1 - 0.65 * Math.max(0, this.trim)) : 0;
    const planing = t.planingLift + (t.surfLift - t.planingLift) * buried;
    let lift = 0;
    let lowest = Infinity;
    let floating = 0;
    let pressed = 0;

    for (const point of board.hull) {
      this.toWorldArm(point.position, arm);
      this.water.sample(p[0] + arm[0], p[1] + arm[1], p[2] + arm[2], this.time, sample);
      const depth = sample.depth;
      if (-depth < lowest) lowest = -depth;
      if (depth <= 0) continue;

      const buoyancy = WATER_DENSITY * GRAVITY * point.volume * Math.min(1, depth / point.thickness) * H;
      floating += buoyancy / H;
      const [n0, n1, n2] = sample.normal;
      this.aim(n0, n1, n2, arm);
      for (let i = 0; i < 6; i++) b[i] += buoyancy * this.j[i];

      const wet = smoothstep(0, 0.035, depth);
      const speed = this.flowAt(arm);
      const [l0, l1] = point.normal;
      const m0 = rot[0] * l0 + rot[3] * l1;
      const m1 = rot[1] * l0 + rot[4] * l1;
      const m2 = rot[2] * l0 + rot[5] * l1;
      const into = u[0] * m0 + u[1] * m1 + u[2] * m2;
      // Pushing into the water planes. Pulling away sucks only when water covers the deck too.
      const covered = smoothstep(0.05, 0.3, depth);
      const hold = into > 0 ? 1 : 0.06 + 0.94 * covered;
      const k = half * point.area * wet * (speed + 0.2) * planing * hold;
      this.aim(m0, m1, m2, arm);
      const flow = sample.velocity[0] * m0 + sample.velocity[1] * m1 + sample.velocity[2] * m2;
      this.addDrag(k, flow);
      lift -= k * into * m1;
      pressed += Math.abs(k * into);

      const spray = sprayDrag * smoothstep(7, 10, speed) + 0.018 * skid;
      const skin = half * point.area * wet * speed * (t.skinFriction + spray) * (1 + covered);
      for (let i = 0; i < 3; i++) {
        this.aim(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, arm);
        this.addDrag(skin, sample.velocity[i]);
      }
    }

    let grip = 0;
    let slip = 0;
    let wetness = 0;
    let load = 0;
    const surfing = this.mode === 'riding' ? this.surfer : null;
    const bite = surfing ? 2 : 1;
    const side = (points: BoardShape['rails'], peak: number, peakAngle: number, soak: number, offset: number) => {
      // A buried surf rail cuts a track across the face. The fins still act normal to their own blades.
      const axis = surfing && points === board.rails ? surfing.r : null;
      // Air on the fins only partly unloads the rail unless the rider pivots off the tail.
      const loss = t.gripLoss * this.airDown * (axis ? 0.6 + 0.4 * Math.max(0, -this.trim) : 1);
      const s0 = axis?.[0] ?? rot[6], s1 = axis?.[1] ?? rot[7], s2 = axis?.[2] ?? rot[8];
      for (const point of points) {
        this.toWorldArm(point.position, arm);
        this.water.sample(p[0] + arm[0], p[1] + arm[1], p[2] + arm[2], this.time, sample);
        if (sample.depth <= offset) continue;
        const wet = smoothstep(offset, soak, sample.depth);
        const speed = this.flowAt(arm);
        const across = u[0] * s0 + u[1] * s1 + u[2] * s2;
        // On the tow board the edge only bites against sliding away from it.
        if (!axis && across * point.side > 0) continue;
        const sine = Math.min(1, Math.abs(across) / (speed + 1e-6));
        // Grip rises, peaks at peakAngle, then fades as the slide grows.
        const angle = Math.asin(sine);
        const ratio = angle / peakAngle;
        if (point.side === 0) {
          slip += wet * angle * Math.sign(across);
          wetness += wet;
        }
        const strength = ((2 * peak) / peakAngle / (1 + ratio * ratio)) * (1 - loss);
        const k = half * point.area * wet * (speed + 0.1) * strength;
        this.aim(s0, s1, s2, arm);
        this.addDrag(k, sample.velocity[0] * s0 + sample.velocity[1] * s1 + sample.velocity[2] * s2);
        grip -= k * across;
        if (point.side === 0) load += k * across;
      }
    };
    side(board.rails, t.railGrip * bite, t.railPeakAngle * DEG, RAIL_HEIGHT, 0);
    side(board.fins, t.finGrip * bite, t.finPeakAngle * DEG, 0.12, 0.02);

    // Fins out of the water carry air back in with them.
    const wet = wetness > 0.05;
    const ratio = wet ? Math.abs(slip) / wetness / (t.finPeakAngle * DEG) : 9;
    const strain = Math.max(ratio, Math.abs(load) / (this.surfer ? t.surfFinHold : t.finHold));
    let enters = AIR_ENTERS * smoothstep(0.85, 1.2, strain) * (1 - this.airDown);
    let leaves = AIR_LEAVES * (1 - smoothstep(0.3, 0.7, ratio)) * this.airDown;
    // The air clings to one side of the fins. Swing past straight and the water closes over it.
    if (!wet) this.airSide = 0;
    else if (this.airSide === 0 || this.airDown < 0.05) this.airSide = Math.sign(slip);
    else if (slip * this.airSide < 0) {
      enters = 0;
      leaves = AIR_ENTERS * this.airDown;
    }
    this.airDown = clamp(this.airDown + (enters - leaves) * H, 0, 1);

    this.pressed = pressed + 0.5 * Math.abs(grip) + floating;
    this.telemetry.lift = lift;
    this.telemetry.floating = floating;
    this.telemetry.grip = grip;
    this.telemetry.clearance = lowest;
    this.telemetry.airborne = lowest > 0.005;
  }

  private readonly foot: Vec3 = [0, 0, 0];

  /** The rider's body in the water and the air. */
  private addBody(): void {
    const { foot, riderPos, riderVel, boardPos: p, b, sample } = this;
    this.toWorldArm([STANCE_CENTRE, this.board.deckHeight, 0], foot);
    for (const lump of BODY) {
      const s = lump.at;
      const y = (p[1] + foot[1]) * (1 - s) + riderPos[1] * s;
      const x = (p[0] + foot[0]) * (1 - s) + riderPos[0] * s;
      const z = (p[2] + foot[2]) * (1 - s) + riderPos[2] * s;
      this.water.sample(x, y, z, this.time, sample);
      const under = clamp((sample.depth + BODY_RADIUS) / (2 * BODY_RADIUS), 0, 1);
      if (under <= 0) continue;
      const [n0, n1, n2] = sample.normal;
      this.aim(n0, n1, n2, foot, s);
      const push = WATER_DENSITY * GRAVITY * lump.volume * under * H;
      for (let i = 0; i < N; i++) b[i] += push * this.j[i];

      const through: Vec3 = [riderVel[0] - sample.velocity[0], riderVel[1] - sample.velocity[1], riderVel[2] - sample.velocity[2]];
      const speed = length(through);
      const wet = this.surfer && s < 0.5 ? 1 - SHELTER * smoothstep(3, 6, speed) * (1 - smoothstep(0.1, 0.35, sample.depth)) : 1;
      const k = 0.5 * WATER_DENSITY * lump.drag * under * wet * (speed + 0.3);
      for (let i = 0; i < 3; i++) {
        this.aim(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, foot, s);
        this.addDrag(k, sample.velocity[i]);
      }
    }
    const wind: Vec3 = this.kite ? windAt(this.tuning) : [0, 0, 0];
    const air = 0.5 * AIR_DENSITY * 0.6 * length([riderVel[0] - wind[0], riderVel[1], riderVel[2] - wind[2]]);
    for (let i = 0; i < 3; i++) {
      this.aim(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, foot, 1);
      this.addDrag(air, wind[i], true);
    }
  }

  /**
   * What the rider sees the swell doing where they are, all of it 0 on flat water: how fast the water moves along x
   * and z, how it slopes along x and z, and how fast the surface lifts someone riding over it.
   */
  private readonly footing: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  /** How far the knees are bent to let the water rise under the rider, m, and how fast they are bending, m/s. */
  private knees = 0;
  private gives = 0;

  /** How fast the surface at the last sample lifts someone who rides over it at the board's speed, m/s. */
  private riseHere(): number {
    const { boardVel: v, sample: { normal: n, velocity: u } } = this;
    return u[1] - ((v[0] - u[0]) * n[0] + (v[2] - u[2]) * n[2]) / n[1];
  }

  /** How hard the swell throws the rider up, in units of gravity. Negative over a crest. */
  private heave = 0;

  private readSwell(): void {
    const { boardPos: p, sample, footing } = this;
    const [, , slopeX, slopeZ, before] = footing;
    footing.fill(0);
    for (const [x, z] of LOOKS) {
      this.water.sample(p[0] + x, p[1] + slopeX * x + slopeZ * z, p[2] + z, this.time, sample);
      const { normal: n, velocity: u } = sample;
      footing[0] += u[0] / LOOKS.length;
      footing[1] += u[2] / LOOKS.length;
      footing[2] -= n[0] / n[1] / LOOKS.length;
      footing[3] -= n[2] / n[1] / LOOKS.length;
      footing[4] += this.riseHere() / LOOKS.length;
    }
    this.heave += ((footing[4] - before) / STEP / GRAVITY - this.heave) * 0.15;
  }

  /** Bends and stretches the knees to the water, as far as this stance leaves them room to. */
  private soakUp(stance: number): void {
    const { boardPos: p, footing } = this;
    this.water.sample(p[0], p[1], p[2], this.time, this.sample);
    const most = clamp(stance - LEG_MIN - KNEES_SPARE, 0, KNEES_BEND);
    const least = -clamp(LEG_MAX - KNEES_SPARE - stance, 0, KNEES_REACH);
    let giving = this.grounded * (CHOP_GIVE * (this.riseHere() - footing[4]) + SWELL_GIVE * footing[4]) - KNEES_BACK * this.knees;
    // A pop takes the whole leg.
    if (this.popping > 0) giving = -KNEES_FASTEST * Math.sign(this.knees);
    if (giving > 0 ? this.knees >= most : this.knees <= least) giving = 0;
    this.gives += (giving - this.gives) * (1 - Math.exp(-H / REACTION));
    this.knees = approach(this.knees, clamp(this.knees + this.gives * H, least, most), KNEES_FASTEST * H);
  }

  /**
   * How far a rider with no edge held leans to follow the rope back behind the tow. Upright, only the sideways part
   * of the pull turns the board, which is slow, and nothing straightens it in the middle.
   * This is for the tow rope alone. A kite pulls from the side all the time, and the rider holds a course across it.
   */
  private leanHome(speed: number): number {
    if (this.switches.kite || !this.roped || speed < HOME_SLOW) return 0;
    const out = this.riderPos[2];
    const steepest = Math.acos(Math.max(-1, 1 - (HOME_STRAIGHTEN * Math.abs(out)) / speed ** 2));
    const heading = -Math.sign(out) * Math.min(Math.atan(Math.abs(out) / (HOME_AHEAD * speed)), steepest);
    // Where the rider's weight is going. The board swings the other way first as they lean, and following that would wobble.
    const off = heading - Math.atan2(this.riderVel[2], this.riderVel[0]);
    const most = HOME_LEAN * smoothstep(HOME_SLOW, HOME_FULL, speed);
    const lean = clamp(Math.atan((HOME_TURN * off * speed) / GRAVITY), -most, most);
    return lean * smoothstep(HOME_FROM, HOME_BY, this.letGo) * smoothstep(0, HOME_PULL, this.telemetry.tension);
  }

  // What the legs did this substep, kept for the energy account.
  private readonly legJ = new Float64Array(N);
  private legPush = 0;
  private legDamp = 0;
  private readonly legForceOnRider: Vec3 = [0, 0, 0];
  private readonly legTwistOnBoard: Vec3 = [0, 0, 0];

  /**
   * The legs join the rider to the board. They push along the line from the pressure point on the
   * deck to the hips, so where the feet press decides both how the board tips and which way the
   * rider falls. That is how a person balances. On top, the arms and hips can throw a limited
   * amount of spin.
   */
  private addLegs(): void {
    if (this.surfer) {
      this.standOnWave(this.surfer);
      return;
    }
    const { tuning: t, rot, boardPos: p, boardVel, boardSpin: w, riderPos, riderVel, foot, options, footing } = this;
    const fwdLength = Math.hypot(rot[0], rot[2]) || 1;
    const f0 = rot[0] / fwdLength, f2 = rot[2] / fwdLength;
    // Right is forward x up.
    const r0 = -f2, r2 = f0;

    const rel: Vec3 = [riderPos[0] - p[0] - foot[0], riderPos[1] - p[1] - foot[1], riderPos[2] - p[2] - foot[2]];
    const footVel = cross(w, foot);
    const relVel: Vec3 = [
      riderVel[0] - boardVel[0] - footVel[0] - w[1] * rel[2],
      riderVel[1] - boardVel[1] - footVel[1],
      riderVel[2] - boardVel[2] - footVel[2] + w[1] * rel[0],
    ];
    const ahead = rel[0] * f0 + rel[2] * f2;
    const across = rel[0] * r0 + rel[2] * r2;
    const up = Math.max(0.15, rel[1]);
    const acrossVel = relVel[0] * r0 + relVel[2] * r2;
    const lean = Math.atan2(across, up);
    // A body senses its own movement over a moment, not in an instant.
    const sense = 1 - Math.exp(-H / REACTION);
    this.feltAheadVel += (relVel[0] * f0 + relVel[2] * f2 - this.feltAheadVel) * sense;
    this.feltLeanVel += ((acrossVel * up - relVel[1] * across) / (up * up + across * across) - this.feltLeanVel) * sense;
    const aheadVel = this.feltAheadVel;
    const leanVel = this.feltLeanVel;
    const bank = -Math.asin(clamp(rot[7], -1, 1));
    // On a slope the rider stands square to the water, and level means along it.
    const uphill = footing[2] * f0 + footing[3] * f2;
    const pitch = Math.asin(clamp(rot[1], -1, 1)) - Math.atan(uphill);
    const bankVel = w[0] * f0 + w[2] * f2;
    const pitchVel = w[0] * r0 + w[2] * r2;

    const hipDistance = length(rel);
    const roughForce = clamp(this.telemetry.legForce, 200, 3000);
    const through0 = boardVel[0] - footing[0], through2 = boardVel[2] - footing[1];
    const speed = Math.hypot(through0, through2);
    const support = Math.abs(this.telemetry.lift) + 0.5 * Math.abs(this.telemetry.grip) + this.telemetry.floating;
    this.grounded = approach(this.grounded, smoothstep(20, 260, support), 25 * H);
    const wetness = this.grounded;

    /** Which way the board really goes, measured from its nose. Right is positive. */
    const slip = speed > 1 ? Math.atan2(through0 * r0 + through2 * r2, through0 * f0 + through2 * f2) : 0;

    const kite = this.kite && this.roped ? this.kite : null;
    const { stance } = this;
    if (kite) {
      stance.land(boardVel[1] - footing[4], this.telemetry.clearance, wetness);
      stance.feel(kite, this.telemetry.tension, t.riderMass, up, f0, f2, r0, r2, H);
    }

    /** How much the rider drives the turn off the back foot. On the rope, weight back on an edge throws the tail out instead. */
    const driving = this.roped ? 0 : Math.max(0, -this.trim);
    const slideAngle = (this.roped && !kite ? t.slideAngle : Math.min(kite ? KITE_DRIFT : DRIFT, t.slideAngle)) * DEG;

    const into = Math.sign(this.edge);

    const twist: Vec3 = [0, 0, 0];
    let shoveAhead = 0;
    let shoveAcross = 0;
    let upright: Vec3 = [0, 0, 0];
    if (!options.passiveLegs) {
      // --- Side to side: lean into the turn, and bank the board to stay under the lean.
      const steady = this.assists.steadyCarving;
      // A slow board can't hold a deep lean. Assisted riders ease off before they find out.
      const holdOn = this.roped ? 0 : HOLD_ON;
      const carving = steady ? clamp((speed + holdOn - LEAN_FROM) / (LEAN_FULL - LEAN_FROM), 0, 1) : smoothstep(1.5, 6, speed);
      // In a trough the rider weighs more, so the same turn takes less lean. The board can only bank so far from the
      // water either, which leaves less lean for turning up into a face.
      const heavier = 1 + Math.max(0, this.heave);
      const tipped = -Math.atan(footing[2] * r0 + footing[3] * r2);
      const intoFace = tipped * this.edge < 0 ? Math.abs(this.edge) * tipped : 0;
      const turning = kite
        ? stance.steer(this.edge, (steady ? 1 : FREE_LEAN) * t.maxLean * DEG * carving, boardVel[0], boardVel[2], kite, H)
        : this.edge * (steady ? 1 : FREE_LEAN) * t.maxLean * DEG * carving + this.leanHome(speed) * (1 - BRAKE_HOME * this.braking);
      const wantedLean = turning / heavier + intoFace;
      const pace = kite ? stance.pace : 1;
      const eased = 1 - SLIDE_EASE * this.airDown * smoothstep(10 * DEG, 30 * DEG, Math.abs(slip));
      this.water.sample(riderPos[0], riderPos[1], riderPos[2], this.time, this.sample);
      const hipHeight = -this.sample.depth;
      const hips = (SINK_AHEAD * (riderVel[1] - footing[4]) + hipHeight) / this.legTarget;
      // A fresh stamp on the back foot in a slow turn, with no rope, spins the board round for as long as the keys are held.
      this.stamped = this.trim < -0.4 ? this.stamped + H : 0;
      this.comeRound = this.roped || into === 0 || this.comeRound * into < 0 ? 0 : this.comeRound - w[1] * H;
      const turningIn = Math.min(-w[1] * into, lean * into * 4) > 0.5 && this.comeRound * into > SPIN_AFTER;
      if (this.stamped > 0 && this.stamped < STAMP_TIME && this.spinLeft === 0 && turningIn && !this.roped
        && speed > 1 && speed < SPIN_BELOW && wetness > 0.5) {
        this.spinLeft = SPIN_TIME;
        this.spun = true;
      }
      const flat = 1 - smoothstep(SPIN_FLAT, SPIN_BANKED, Math.abs(bank));
      this.spinLeft = driving * Math.abs(this.edge) > 0.4 ? Math.max(0, this.spinLeft - flat * H) : 0;
      const spinning = this.spinLeft > 0;
      if (!spinning && speed > 1 && Math.abs(slip) < 30 * DEG) this.spun = false;
      /** How much the rider stands for a board going sideways or backwards. */
      const round = spinning ? 1 : this.spun ? smoothstep(30 * DEG, 60 * DEG, Math.abs(slip)) : 0;
      const calm = 1 - smoothstep(ROUGH_FROM, ROUGH, Math.abs(footing[4]) + Math.abs(this.heave));
      const drive = (1 + (t.turnDrive / 100) * driving * carving * calm) * (this.roped ? 1 : 0.5 + 0.5 * smoothstep(HIPS_LOW, HIPS_CLEAR, hips));
      // In the air there is nothing to lean against, so the rider swings the board back underneath to land on.
      const kept = kite ? 0 : AIR_LEAN;
      const aim = (wantedLean * eased * drive * (1 - round) - (round * SPIN_BRACE * Math.sin(slip)) / STANDING) * (kept + (1 - kept) * wetness);
      // Letting go of the edge for a pop, the rider hurries upright to push up instead of sideways. Off the water it only throws them over.
      const pushing = this.popping > 0 && this.legTarget < LEG_MAX;
      const standing = pushing && this.letGo > 0 && (aim - this.leanGoal) * this.leanGoal < 0;
      const outwards = kite ? (aim - this.leanGoal) * Math.sign(lean) > 0 : false;
      const quick = t.leanQuickness * pace * (standing ? STAND_QUICKER : outwards ? KITE_LEAN_OUT : 1);
      this.leanGoalVel += (quick * quick * (aim - this.leanGoal) - 2 * quick * this.leanGoalVel) * H;
      const fastest = standing ? STAND_SWING : steady ? 2.3 : FREE_SWING;
      this.leanGoalVel = clamp(this.leanGoalVel, -fastest, fastest);
      this.leanGoal += this.leanGoalVel * H;
      // Against a kite, some of the lean only holds the pull and turns nothing.
      const leanError = lean - (kite ? stance.lean(this.leanGoal, wetness, H) : this.leanGoal);
      const leanVelError = leanVel - this.leanGoalVel;
      // Steer into the fall: tipping too far right means banking further right, to get back under it.
      this.bankHabit = clamp(this.bankHabit + 2 * leanError * wetness * H, -0.35, 0.35);
      // The same bank turns a fast board much harder, so fast riders use less of it.
      const touch = Math.min(1, (QUICK_SPEED / Math.max(speed, 1)) ** 2);
      let steer = clamp(touch * ((kite ? KITE_BALANCE : 1) * t.balanceStrength * leanError + (kite ? KITE_CALM / pace : 1) * t.leanDamping * (steady ? 1.4 : 1) * leanVelError), -0.6, 0.6);
      if (kite) steer = stance.keepEdge(steer, leanVelError);
      // Feet can only tilt the board so far. Lean harder than that and the rails and fins must hold the rest.
      const tilt = t.boardTilt * (1 + (t.turnDrive / 100) * driving) * DEG;
      const held = clamp(lean + this.bankHabit * wetness, tipped - tilt, tipped + tilt);
      const wantedBank = clamp(held + steer * wetness, -BANK_LIMIT, BANK_LIMIT) * (0.4 + 0.6 * wetness);
      const rollTorque = ANKLE_STIFFNESS * (wantedBank - bank);

      // --- Front to back: keep the board under the hips, and learn how far to lean on the rope.
      const e = -ahead - uphill * up - (kite ? stance.back : 0);
      // A nose below level is a warning to come off the front foot. Until then the rider needs all of it: pressing
      // there is the only way to stop falling forward.
      const noseRoom = clamp(FOOT_SPREAD + 5 * pitch, 0.05, FOOT_SPREAD);
      // In a slide, weight on the front foot brings the tail back and weight on the back foot lets it go further.
      const sliding = Math.abs(this.kicking) * this.airDown;
      const tooFar = clamp(Math.abs(slip) - slideAngle, -0.5, 0.5) * sliding;
      // Never ask for so much weight on one foot that there is nothing left to catch a stumble with.
      const furthestBack = FOOT_RESERVE - FOOT_SPREAD;
      const tailUp = this.roped ? 1 : 1 - smoothstep(NOSE_HIGH, NOSE_HIGHEST, pitch);
      const sitBack = this.roped ? 0 : SIT_BACK * tailUp * Math.abs(this.edge) * (1 - smoothstep(SIT_BACK_FULL, SIT_BACK_FROM, speed));
      const slackTurn = this.roped && !kite ? Math.abs(this.edge) * (1 - smoothstep(ARMS_HOLD, HOME_PULL, this.telemetry.tension)) : 0;
      // Legs that load a jump or take a landing are needed right under the hips.
      const jumping = this.wasCrouched || this.sprung > 0 || this.absorbing > 0;
      const back = this.trim * tailUp * (this.roped && !kite && jumping ? Math.abs(this.edge) : 1);
      const shift = this.trim > 0 ? this.trim * (1 - TURN_EASE * slackTurn) : back;
      const shifted = Math.max(furthestBack, 0.02 - (kite ? KITE_STANCE : 0) + (shift * t.weightShift * clamp(speed / 7, 0.3, 1) - sitBack) * (1 - round));
      // --- Weight back with no edge: sit back over the tail and hold the nose up, so the tail digs in and brakes.
      const wound = this.bodySpin[1] / Math.max(t.bodySwing, 5);
      const wantedBrake = (kite || jumping ? 0 : wetness) * smoothstep(0.5, 1, -this.trim * (1 - Math.abs(this.edge)))
        * (1 - smoothstep(BRAKE_WOUND, BRAKE_WOUND + 0.1, Math.abs(wound)))
        * (1 - smoothstep(BRAKE_SWELL, 2 * BRAKE_SWELL, Math.abs(footing[4])));
      const before = this.braking;
      this.braking = approach(before, wantedBrake, (wantedBrake > this.braking ? BRAKE_IN : BRAKE_OUT) * H);
      const brake = Math.min(1, 4 * this.braking);
      const nose = (5 + (BRAKE_NOSE + BRAKE_NOSE_SPEED * speed * speed - 5) * this.braking) * DEG;
      const steadyPress = clamp(shifted + SLIDE_FEET * tooFar, furthestBack, noseRoom - FOOT_RESERVE);
      const wantedPress = steadyPress + (BRAKE_PRESS - steadyPress) * this.braking;
      const tailRoom = FOOT_SPREAD + BRAKE_ROOM * brake;
      const pressAhead = clamp(
        wantedPress - STANCE_GAIN * (e - this.reach + this.trailing) + STANCE_CALM * (aheadVel - this.trailVel), -tailRoom, noseRoom);
      // The rider's own speed, because the rope shakes the board's.
      const sitting = BRAKE_HIPS + BRAKE_HIPS_SPEED * Math.min(Math.hypot(riderVel[0], riderVel[2]), BRAKE_FAST);
      const sat = this.braking - before;
      let settle = before * (sitting - this.brakeHips);
      if (sat > 0) settle += Math.max(0, sitting - this.reach) * (sat / (1 - before));
      else if (sat < 0) settle += Math.min(0, BRAKE_HIPS_AFTER - this.reach) * (-sat / before);
      this.brakeHips = sitting;
      const hurry = pressAhead > wantedPress && this.reach < HIPS_FORWARD ? CATCH_UP : 1;
      const learning = LEAN_LEARNING * (kite ? KITE_LEARNING : 1) * hurry * (pressAhead - wantedPress) * (1 - brake) + BRAKE_LEARN * Math.min(nose - pitch, BRAKE_FEET_GAIN * (pressAhead - BRAKE_FEET)) * brake;
      this.reach = clamp(this.reach + settle + learning * wetness * H, -0.3, 0.55 + 0.5 * brake);
      this.reach += (SPIN_BRACE * Math.cos(slip) - this.reach) * round * SPIN_CATCH * H;
      if (this.reach > SLIDE_REACH) this.reach = Math.max(SLIDE_REACH, this.reach - SLIDE_GATHER * sliding * H);
      const braced = this.roped ? 0 : HIPS_BACK * Math.abs(this.edge) * (1 - Math.max(0, this.trim));
      if (braced > 0 && round < 0.5 && this.reach < braced) this.reach = Math.min(braced, this.reach + HIPS_BACK_SPEED * H);

      const air = 1 - wetness;
      const pressAcross = clamp(rollTorque / roughForce, -0.19, 0.19);
      // Feet slide their pressure around the deck quickly, but not instantly.
      const slide = 9 * H;
      // Hanging from a kite the feet only hold the board up, by its middle.
      const footed = kite ? wetness : 1;
      this.pressure[0] = approach(this.pressure[0], pressAhead * footed - STANCE_CENTRE * (1 - footed), slide);
      this.pressure[1] = approach(this.pressure[1], pressAcross * footed, slide);

      // --- Ankles: small twists, mostly to hold the board level in the air.
      const rollLeft = clamp((rollTorque - roughForce * this.pressure[1]) * air, -45, 45);
      // A rope that pulls in the air already tips the body forward. Twisting the nose up tips it further, so that waits.
      const loose = this.roped && !kite ? clamp(1 - this.telemetry.tension / HOME_PULL, 0, 1) : 1;
      const wantedPitch = 4 * DEG - (this.trim < 0 ? this.trim * loose : this.trim) * 10 * DEG;
      const pitchTwist = clamp(60 * air * (wantedPitch - pitch), -45, 45);
      this.addAnkle(f0, 0, f2, bankVel, ANKLE_DAMPING);
      this.addAnkle(r0, 0, r2, pitchVel, ANKLE_PITCH_DAMPING);
      // Weight back in a turn, the hips kick the tail out. A kick is all or nothing. It waits for the legs to
      // finish a pop and for the body to lean into the turn, and is pointless on a slow board.
      // Otherwise the hips line the board up with where it's going, whenever the fins aren't doing it.
      const quickEnough = smoothstep(KICK_FROM, KICK_FROM + 2.5, speed);
      const wantedKick = into * smoothstep(0.4, 0.8, Math.max(0, -this.trim) * Math.abs(this.edge))
        * quickEnough * smoothstep(5 * DEG, 16 * DEG, lean * into);
      const harder = wantedKick * this.kicking >= 0 && Math.abs(wantedKick) > Math.abs(this.kicking);
      this.kicking = approach(this.kicking, wantedKick, (harder ? KICK_IN : KICK_OUT) * H);
      const kick = this.popping > 0 ? 0 : this.kicking;
      // After a spin that can be tail first, if that is nearer.
      const off = this.spun && Math.abs(slip) > Math.PI / 2 ? slip - Math.sign(slip) * Math.PI : slip;
      // With the weight ahead of the fins the water keeps the nose straight, and hips twisting against it only wind up.
      // Behind them it no longer does, and the hips have to.
      const [backFin, frontFin] = this.board.fins;
      const behind = brake * smoothstep(-frontFin.position[0], -backFin.position[0], -STANCE_CENTRE - this.pressure[0]);
      const swung = -off - slideAngle * kick - behind * BRAKE_UNWIND * wound;
      const effort = spinning ? t.hipTwist * flat : Math.max(45 * Math.max(air, this.airDown), t.hipTwist * behind, t.hipTwist * Math.abs(kick));
      const turnTo = clamp(spinning ? SPIN_GAIN * (-into * SPIN_RATE - w[1]) : effort * (3 * swung - 0.33 * w[1]), -effort, effort);
      // Twisting the board one way winds the body up the other way. It unwinds against the water. At speeds where the
      // hips kick, it waits while the board is giving way, or it would swing the nose out from under the rider.
      const twistRoom = clamp(1 + (this.bodySpin[1] * Math.sign(turnTo)) / (HIP_SHARE * t.bodySwing + 1e-6), 0, 1);
      const holding = clamp(1 - ((this.roped ? quickEnough : 1) * w[1] * Math.sign(this.bodySpin[1])) / UNWIND_UNTIL, 0, 1);
      const yawTwist = turnTo * twistRoom + 2 * this.bodySpin[1] * wetness * holding * (1 - round);
      twist[0] = rollLeft * f0 + pitchTwist * r0;
      twist[1] = yawTwist;
      twist[2] = rollLeft * f2 + pitchTwist * r2;

      // --- Arms and hips: throw the body into the lean, then bring it back.
      const limit = t.bodySwing;
      const rollSpin = this.bodySpin[0] * f0 + this.bodySpin[2] * f2;
      const pitchSpin = this.bodySpin[0] * r0 + this.bodySpin[2] * r2;
      shoveAcross = -t.riderMass * hipDistance * (60 * leanError + 14 * leanVelError);
      shoveAcross = clamp(shoveAcross, -260, 260);
      upright = this.straighten(wetness, hipDistance);
      const swing = this.trailLegs(this.telemetry.airborne ? this.yank(f0, f2) * air : 0, hipHeight, this.reach - e, aheadVel);
      shoveAhead = clamp(900 * (e - this.reach * (kite ? stance.ready : 1) + this.trailing) - 160 * (aheadVel - this.trailVel) + t.boardMass * swing, -220, 220);
      // Pushing sideways spins the body the other way, and a body can only take so much of that.
      const rollRoom = limit > 0 ? clamp(1 + (rollSpin * Math.sign(shoveAcross)) / limit, 0, 1) : 0;
      const pitchRoom = limit > 0 ? clamp(1 - (pitchSpin * Math.sign(shoveAhead)) / limit, 0, 1) : 0;
      shoveAcross = shoveAcross * rollRoom + (rollSpin * 2.5) / hipDistance;
      shoveAhead = shoveAhead * pitchRoom - (pitchSpin * 2.5) / hipDistance;
      if (kite) {
        // Feet with little weight on them can't push the board around.
        const planted = clamp(Math.max(this.telemetry.legForce / FULL_FOOTING, air), 0.2, 1);
        const firm = planted * (HANGS_LOOSE + (1 - HANGS_LOOSE) * stance.ready);
        shoveAcross *= firm;
        shoveAhead *= firm;
      }
    }

    const carve = clamp((1 - Math.cos(lean)) / 0.36, 0, 1);
    // Legs stretch in a carve, and reach for the water when the board goes light.
    const stretchOut = this.popping > 0 || this.wasCrouched ? 0 : Math.max(carve, 1 - wetness);
    const standing = this.legTarget + (STRETCHED - STANDING) * stretchOut * (kite ? KITE_STRETCH : 1) - TRAIL_KNEES * Math.max(0, this.trailing);
    if (!options.passiveLegs) this.soakUp(standing);
    const settled = options.passiveLegs ? this.legTarget : standing - this.knees;
    let effort = 0;
    if (!options.passiveLegs) {
      // Standing takes effort before the knees bend at all, and more when leaning into a turn.
      effort = wetness * 0.9 * t.riderMass * GRAVITY * this.brace(lean);
      if (kite) effort *= stance.weight;
      // Knees go soft when the body is rising by itself, as it does swinging from edge to edge.
      // They go firm when it drops, to catch it.
      const rising = riderVel[1] - (1 - SWELL_GIVE) * footing[4];
      if (this.popping === 0) effort *= clamp(1 - (rising > 0 ? 0.9 : CATCH) * rising, 0, CATCH_MOST);
    }
    const shove: Vec3 = [shoveAhead * f0 + shoveAcross * r0, 0, shoveAhead * f2 + shoveAcross * r2];
    this.pushOff(settled, effort, shove, upright, twist);
    this.telemetry.lean = lean;
  }

  /** The legs and feet work against relative movement in the same solve as the water. */
  private standOnWave(surfer: Surfer): void {
    const { a, b, rot, boardPos, riderPos, tuning: t, foot } = this;
    this.grounded = approach(this.grounded, smoothstep(20, 260, this.pressed), 25 * H);
    surfer.stand(rot, STANCE_CENTRE, this.board.deckHeight, this.grounded, this.bodySpin, H);
    const { n, r, hips, spin } = surfer;
    const leg: Vec3 = [0, 0, 0];
    const rising = dot(this.riderVel, n) - surfer.rise;
    const high = dot(riderPos, n) - dot(boardPos, n) - dot(hips, n);
    // Softer along the normal. Absorb the landing, then let the hips rise on extension.
    const give = t.riderMass * GRAVITY * n[1] + 2500 * high - (880 - 520 * surfer.spring) * clamp(rising, -1, 1);
    const extension = this.pressed > 0 ? t.surfLaunch * surfer.launchEffort * this.grounded : 0;
    const damp = SURF_LEGS * H;
    for (let i = 0; i < 3; i++) {
      const offset = riderPos[i] - boardPos[i];
      leg[i] = offset - foot[i];
      const push = 9000 * (hips[i] - offset) + (give + extension) * n[i];
      const torque = SURF_FEET * spin[i];
      this.legForceOnRider[i] = push;
      this.legTwistOnBoard[i] = torque;
      b[i] -= H * push;
      b[i + 6] += H * push;
      b[i + 3] += H * torque;
      a[i * N + i] += damp;
      a[(i + 6) * N + i + 6] += damp;
      a[i * N + i + 6] -= damp;
      a[(i + 6) * N + i] -= damp;
      a[(i + 3) * N + i + 3] += SURF_FEET * H;
    }
    this.telemetry.legLength = length(leg);
    this.telemetry.lean = Math.atan2(dot(leg, r), dot(leg, n));
  }

  /** Recover the solved forces for work, and give the arms the opposite moment about the hips. */
  private surfReaction(): void {
    const { x, legForceOnRider: force, legTwistOnBoard: twist, riderPos, boardPos } = this;
    const offset: Vec3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      offset[i] = riderPos[i] - boardPos[i];
      force[i] -= SURF_LEGS * (x[i + 6] - x[i]);
      twist[i] -= SURF_FEET * x[i + 3];
    }
    const moment = cross(offset, force);
    for (let i = 0; i < 3; i++) this.bodySpin[i] -= (twist[i] + moment[i]) * H;
    this.telemetry.legForce = length(force);
  }

  /**
   * The push itself, from the pressure point to the hips. `effort` is what the legs hold up before the knees bend at
   * all, N. The body takes the reaction of the sideways shove and the ankle twist.
   */
  private pushOff(settled: number, effort: number, shoved: Vec3, upright: Vec3, twist: Vec3): void {
    const { tuning: t, a, b, boardPos: p, boardVel, boardSpin: w, riderPos, riderVel, options } = this;
    const press: Vec3 = [STANCE_CENTRE + this.pressure[0], this.board.deckHeight, this.pressure[1]];
    const arm: Vec3 = [0, 0, 0];
    this.toWorldArm(press, arm);
    const d: Vec3 = [riderPos[0] - p[0] - arm[0], riderPos[1] - p[1] - arm[1], riderPos[2] - p[2] - arm[2]];
    const legLength = length(d);
    d[0] /= legLength;
    d[1] /= legLength;
    d[2] /= legLength;
    const pressVel = cross(w, arm);
    const stretch =
      (riderVel[0] - boardVel[0] - pressVel[0]) * d[0] +
      (riderVel[1] - boardVel[1] - pressVel[1]) * d[1] +
      (riderVel[2] - boardVel[2] - pressVel[2]) * d[2];

    let push = t.legStiffness * (settled - legLength);
    let damp = t.legDamping;
    if (!options.passiveLegs) {
      push += effort - damp * this.gives * d[1];
      const total = push - damp * stretch;
      const strongest = t.legStrength * clamp(1.35 - 0.2 * Math.max(0, stretch), 0.2, 1.35);
      if (total > strongest || total < -STRAP_PULL) {
        push = clamp(total, -STRAP_PULL, strongest);
        damp = 0;
      }
      // Knees and straps only go so far.
      if (legLength < LEG_MIN) {
        push += 60000 * (LEG_MIN - legLength);
        damp += 2500;
      } else if (legLength > LEG_MAX) {
        push -= 60000 * (legLength - LEG_MAX);
        damp += 2500;
      }
    }

    const { legJ } = this;
    this.aim(-d[0], -d[1], -d[2], arm);
    legJ.set(this.j);
    legJ[6] = d[0];
    legJ[7] = d[1];
    legJ[8] = d[2];
    const dh = damp * H;
    for (let r = 0; r < N; r++) {
      b[r] += push * H * legJ[r];
      for (let c = 0; c < N; c++) a[r * N + c] += dh * legJ[r] * legJ[c];
    }
    this.legPush = push;
    this.legDamp = damp;

    // --- Sideways shove and ankle twist, with the body taking the reaction.
    const shove = this.legForceOnRider;
    for (let i = 0; i < 3; i++) shove[i] = shoved[i];
    const onBody = cross([d[0] * legLength, d[1] * legLength, d[2] * legLength], shove);
    // The body has already felt this one.
    for (let i = 0; i < 3; i++) shove[i] += upright[i];
    const onBoard = cross(arm, shove);
    for (let i = 0; i < 3; i++) {
      b[i] -= shove[i] * H;
      b[i + 3] += (twist[i] - onBoard[i]) * H;
      b[i + 6] += shove[i] * H;
      this.legTwistOnBoard[i] = twist[i] - onBoard[i];
      this.bodySpin[i] -= (twist[i] + onBody[i]) * H;
    }

    const tel = this.telemetry;
    tel.legForce = push - damp * stretch;
    tel.legLength = legLength;
    tel.flail = t.bodySwing > 0 ? clamp(length(this.bodySpin) / t.bodySwing, 0, 1) : 0;
  }

  private readonly ankles = [
    { axis: [0, 0, 0] as Vec3, k: 0 },
    { axis: [0, 0, 0] as Vec3, k: 0 },
  ];
  private ankleCount = 0;

  /** Feet resisting the board's spin about an axis. Solved with everything else, so it can't shake. */
  private addAnkle(axis0: number, axis1: number, axis2: number, speed: number, damping: number): void {
    const k = Math.min(damping, ANKLE_LIMIT / (Math.abs(speed) + 1e-6));
    const { a } = this;
    const ankle = this.ankles[this.ankleCount++];
    ankle.axis[0] = axis0;
    ankle.axis[1] = axis1;
    ankle.axis[2] = axis2;
    ankle.k = k;
    for (let r = 0; r < 3; r++) {
      for (let c = r; c < 3; c++) {
        const held = k * H * ankle.axis[r] * ankle.axis[c];
        a[(r + 3) * N + c + 3] += held;
        if (c > r) a[(c + 3) * N + r + 3] += held;
      }
    }
  }

  /** How hard the arms pull on the handle, N: less the faster they draw it in, more the faster it is drawn out. */
  private armPull(): number {
    const quick = this.armsInVel / ARMS_SPEED;
    return ARMS_HOLD * (quick > 0 ? (1 - quick) / (1 + ARMS_CURVE * quick) : 1 - quick);
  }

  /** The most the arms hold without giving, N. The straighter they are, the less the pull can bend them. */
  private armStrength(): number {
    const bent = this.armsIn / ARMS_REACH;
    return ARMS_STRENGTH / Math.sqrt(bent * (2 - bent));
  }

  /** Puts the hands `armsIn` metres in, and notes whether the pull has fallen away. */
  private moveHands(armsIn: number, tension: number): void {
    this.armsInVel = (armsIn - this.armsIn) / H;
    this.armsIn = armsIn;
    this.looseFor = tension < ARMS_HOLD + 1 ? this.looseFor + H : 0;
  }

  /** Arms out, as on a steady pull. */
  private dropHandle(): void {
    this.armsIn = this.armsInVel = this.looseFor = 0;
  }

  /**
   * The rope sets a limit on how far the hands can be from the tow point, and the arms on how far the hips can be from the hands.
   * The pull is whatever meets those limits, solved together with everything the pull will move.
   */
  private pullRope(): number {
    const { riderPos, riderVel, tipping, tug, tuning: t, x, g, gx, a } = this;
    // A tipped body carries the hands from where they are over an upright one.
    const held = this.heldAt();
    const d: Vec3 = [riderPos[0] + held[0] - this.towX, riderPos[1] + held[1] - this.handleHeight() - TOW_HEIGHT, riderPos[2] + held[2]];
    const distance = length(d);
    g.fill(0);
    for (let i = 0; i < 3; i++) g[i + 6] = d[i] / distance;
    tug.splice(0, 3, ...cross([g[6], g[7], g[8]], held));
    const carried = tug[0] * tipping[0] + tug[2] * tipping[2];
    /** How much nearer the tow the rider is than a tight rope and straight arms would hold them. */
    const nearer = t.ropeLength - distance;
    const closing = g[6] * (x[6] - this.towSpeed) + g[7] * x[7] + g[8] * x[8] - carried;
    const before = g[6] * (riderVel[0] - this.towSpeed) + g[7] * riderVel[1] + g[8] * riderVel[2] - carried;
    // Moving sideways on the end of a rope also carries the rider outwards.
    const swing = Math.max(0, (x[6] - this.towSpeed) ** 2 + x[7] ** 2 + x[8] ** 2 - closing ** 2) / distance;
    /** How much too fast the rider is closing to be stopped by this slowing down, m/s2, in the room left after this substep. */
    const over = (slowing: number) => {
      const perStep = slowing * H;
      return closing - (nearer > 0 ? Math.sqrt(perStep ** 2 + 2 * slowing * nearer) - perStep - swing * H : (nearer / H) * 0.2);
    };
    // A rider whose arms have given is past a full pull. They are slowed down as evenly as the room left allows.
    let tooFast = over(Math.max(SLACK_PULL, nearer > 0 ? Math.max(0, before) ** 2 / (2 * nearer) : 0));
    if (closing > 0 && nearer > closing * H) {
      // Before that the pull is a share of it, growing with the steady slowing down that would just use up the room.
      const slowing = Math.min(SLACK_PULL, closing ** 2 / (2 * (nearer - closing * H)));
      const share = clamp((slowing - SLACK_PULL_FROM) / (SLACK_PULL - SLACK_PULL_FROM), 0, 1);
      tooFast = Math.max(tooFast, Math.min(closing, share * (closing - before + slowing * H)));
    }
    /** As far in as the hands can be after this substep. If the hips end up further from the tow than that, the rope is tight. */
    const furthest = Math.min(ARMS_REACH, this.armsIn + (this.looseFor > ARMS_REACTION ? ARMS_SPEED * H : 0));
    const tight = nearer - closing * H < furthest;
    if (tooFast <= 0 && !tight) {
      this.moveHands(furthest, 0);
      return 0;
    }
    choleskySolve(a, N, g, gx);
    // The body feels this pull in the next substep, and no more of it than it does in straighten().
    const tips = ((1 - this.grounded) * (tug[0] ** 2 + tug[2] ** 2)) / BODY_INERTIA;
    const ease = g[6] * gx[6] + g[7] * gx[7] + g[8] * gx[8] + tips;
    // On a tight rope the arms always pull a little, unless that would take the hands in faster than they can go.
    if (tight) tooFast = Math.max(tooFast, Math.min(this.armPull() * H * ease, closing - (nearer - furthest) / H));
    // A pull the arms can't hold draws the handle out instead, and gets no further past them than it must.
    const strength = this.armStrength() * H;
    const impulse = Math.min(Math.max(0, tooFast) / ease, Math.max(strength * (1 + ARMS_BRAKE), over(ARMS_SPARE) / ease));
    const giving = (Math.max(0, impulse / strength - 1) / ARMS_BRAKE) * ARMS_OUT * H;
    for (let i = 0; i < N; i++) x[i] -= gx[i] * impulse;
    this.moveHands(clamp(nearer - (closing - impulse * ease) * H, 0, Math.max(0, furthest - giving)), impulse / H);
    return impulse / H;
  }

  /**
   * Flies the kite and, while the rider holds it, finds the pull that keeps the lines at full length. The kite
   * gives a little, being light, so its give is added to that of the rider and board: one pull that suits both.
   */
  private flyKite(kite: Kite): number {
    const { riderPos, tipping, tug, tuning: t, x, g, gx, a, sample } = this;
    this.water.sample(kite.position[0], kite.position[1], kite.position[2], this.time, sample);
    // A tipped body carries the hook from where it is over an upright one.
    const held = this.heldAt();
    const carried = cross(tipping, held);
    kite.fly([riderPos[0] + held[0], riderPos[1] + held[1] - this.handleHeight(), riderPos[2] + held[2]], t, sample.depth, H);
    g.fill(0);
    tug.fill(0);
    let impulse = 0;
    if (this.roped && this.mode === 'riding') {
      const hookVel = carried.map((n, i) => n + x[i + 6]);
      const parting = kite.leaving(hookVel) - kite.apart(hookVel, t.lineLength, H);
      if (parting > 0) {
        for (let i = 0; i < 3; i++) g[i + 6] = -kite.along[i];
        tug.splice(0, 3, ...cross([g[6], g[7], g[8]], held));
        choleskySolve(a, N, g, gx);
        const tips = ((1 - this.grounded) * (tug[0] ** 2 + tug[2] ** 2)) / BODY_INERTIA;
        impulse = parting / (kite.give(H) + g[6] * gx[6] + g[7] * gx[7] + g[8] * gx[8] + tips);
        for (let i = 0; i < N; i++) x[i] -= gx[i] * impulse;
      }
      const wind = kite.move(impulse, H);
      const onKite = kite.lineWork(impulse);
      let onRider = 0;
      for (let i = 0; i < 3; i++) onRider += impulse * kite.along[i] * (carried[i] + 0.5 * (x[i + 6] + this.x0[i + 6]));
      this.energy.wind += wind;
      this.energy.error -= wind + onKite;
      // Tight lines only pass work on, so any they make is an error. Lines coming tight soak some up.
      if (kite.slack > 0) this.energy.slack += onKite + onRider;
      else this.energy.error += onKite + onRider;
    } else kite.move(0, H);
    return impulse / H;
  }

  /** How hard the legs stand, as a share of the rider's weight. In a pop they don't go slack the moment the lean does. */
  private brace(lean: number): number {
    const load = 1 / Math.max(0.45, Math.cos(lean));
    this.braced = Math.max(load, this.braced + (load - this.braced) * (H / LEGS_RELAX));
    return this.popping > 0 ? this.braced : load;
  }

  /** How far above the hips the pull takes hold, m. */
  private handleHeight(): number {
    return this.pullHeight - (DRAWN_LOWER * this.armsIn) / ARMS_REACH;
  }

  /** Where that is from the hips, m. */
  private heldAt(): Vec3 {
    return this.tipped([0, 1, 0]).map((n) => n * this.handleHeight()) as Vec3;
  }

  /** How hard the rope pulls the rider ahead, or is about to as the slack runs out, N. */
  private yank(f0: number, f2: number): number {
    if (!this.roped || this.kite) return 0;
    const { g, riderVel } = this;
    const closing = g[6] * (riderVel[0] - this.towSpeed) + g[7] * riderVel[1] + g[8] * riderVel[2];
    return -(g[6] * f0 + g[8] * f2) * Math.max(this.telemetry.tension, YANK * closing);
  }

  /** How far past what the rider goes along with the body is heading, about the level axes, rad. */
  private tooFar(free: number): Vec3 {
    const { bodyTilt, tipping } = this;
    const heading = bodyTilt.map((tilt, i) => tilt + LOOSE_AHEAD * tipping[i]) as Vec3;
    const past = Math.max(0, 1 - free / (length(heading) + 1e-9));
    return heading.map((n) => n * past) as Vec3;
  }

  /**
   * In the air a pull above the hips tips the body towards it, less whatever the arms can haul back. On the water the
   * handle is held at the hips, and a tipped rider hauls it lower still, so the pull stands them up again. A kite pulls
   * on the harness, and there the rider bends at the hips to bring the pull in line.
   */
  private twistBody(tension: number): void {
    const { bodyTilt, tipping, pullTwist, g, grounded } = this;
    const twist = cross(this.tipped([0, 1, 0]), [-g[6], -g[7], -g[8]]);
    const size = length(twist) || 1;
    const force = tension * this.handleHeight() * size * (1 - grounded);
    if (this.kite) {
      const moved = tension * HOOK_MOVES * size * (1 - grounded);
      const bend = clamp(((1 - grounded) * (BEND * dot(bodyTilt, twist) + BEND_CALM * dot(tipping, twist))) / size, -moved, force + moved);
      for (let i = 0; i < 3; i++) pullTwist[i] = ((force - bend) * twist[i]) / size;
      return;
    }
    // Hauling can bring the handle this far below the hips, and no further.
    const most = Math.min(ARM_STRENGTH, force + tension * HAUL_LOW * size);
    const back = (HAUL * (1 - grounded) * dot(this.tooFar(LOOSE), twist) + grounded * (STRAIGHTEN * dot(bodyTilt, twist) + STRAIGHTEN_CALM * dot(tipping, twist))) / size;
    const haul = clamp(back, -grounded * most, most);
    for (let i = 0; i < 3; i++) pullTwist[i] = ((force - haul) * twist[i]) / size;
  }

  /**
   * Tips the body with the pull. All the hips can do about it in the air is throw the legs and arms round instead, as far
   * as there is room for more of that spin. On the water they help the body up a little, pushing off the board. Returns
   * that push on the hips. The board gets the opposite.
   */
  private straighten(wetness: number, hipDistance: number): Vec3 {
    const { bodyTilt, tipping, pullTwist, bodySpin, energy, tuning: t } = this;
    const push: Vec3 = [0, 0, 0];
    const tooFar = this.tooFar(FOLD_FROM);
    const hung = this.kite && this.roped;
    const most = hung ? SWING_SHARE * t.bodySwing : t.bodySwing;
    const help = this.kite ? HIP_STRENGTH : HIP_ALONE + (HIP_HELP - HIP_ALONE) * Math.min(1, this.telemetry.tension / HOME_PULL);
    for (const i of [0, 2]) {
      const fold = clamp(FOLD * tooFar[i], -HIP_STRENGTH, HIP_STRENGTH);
      const effort = wetness * (clamp(STRAIGHTEN * bodyTilt[i] + STRAIGHTEN_CALM * tipping[i], -help, help) + fold);
      const swing = fold + (hung ? clamp(SWING_UPRIGHT * bodyTilt[i] + SWING_CALM * tipping[i], -HIP_STRENGTH, HIP_STRENGTH) : 0);
      const brake = (1 - wetness) * swing * clamp(1 - (bodySpin[i] * Math.sign(swing)) / (most + 1e-6), 0, 1);
      const pull = pullTwist[i];
      const before = tipping[i];
      tipping[i] += ((pull - effort - brake) / BODY_INERTIA) * H;
      bodyTilt[i] += tipping[i] * H;
      bodySpin[i] += brake * H;
      push[2 - i] = ((i === 0 ? 1 : -1) * effort) / hipDistance;
      const turned = 0.5 * (before + tipping[i]) * H;
      // The tow pays for all the hands move. The arms haul some of that back.
      const towed = this.telemetry.tension * this.tug[i];
      energy.rope += towed * turned;
      energy.arms += (pull - towed) * turned;
      energy.legs -= (effort + brake) * turned;
      energy.error -= (pull - effort - brake) * turned;
    }
    return push;
  }

  /**
   * Lets the legs fly back when the rope yanks the rider ahead, N, while there is time to bring them home again.
   * `late` is how far they already hang back, m, and `lateVel` how fast that grows. Returns how hard they swing, m/s2.
   */
  private trailLegs(yank: number, hipHeight: number, late: number, lateVel: number): number {
    const rise = this.riderVel[1] - this.footing[4];
    const left = (rise + Math.sqrt(Math.max(0, rise * rise + 2 * GRAVITY * (hipHeight - STRETCHED)))) / GRAVITY;
    let wanted = clamp(TRAIL * (yank - TRAIL_FROM), 0, TRAIL_MOST);
    if (Math.abs(this.trailing) + Math.abs(this.trailVel) < 1e-6) {
      if (wanted === 0 || left < TRAIL_LEAST) return 0;
      this.trailing = late;
      this.trailVel = lateVel;
    }
    const { trailing, trailVel } = this;
    const home = trailVel / TRAIL_SWING + 2 * Math.sqrt(Math.max(0, trailing + trailVel ** 2 / (2 * TRAIL_SWING)) / TRAIL_SWING);
    const after = FEET_LATE - FEET_SOONER * smoothstep(FEET_SLOW, FEET_FAST, this.telemetry.speed);
    if (trailVel < -0.5 || left < home - after) wanted = 0;
    const gap = wanted - trailing;
    const speed = Math.min(Math.sqrt(2 * TRAIL_SWING * Math.abs(gap)), Math.abs(gap) / H);
    this.trailVel = approach(trailVel, Math.sign(gap) * speed, TRAIL_SWING * H);
    this.trailing += this.trailVel * H;
    return (this.trailVel - trailVel) / H;
  }

  /** The same direction on the body once it is tipped. */
  tipped(v: Vec3): Vec3 {
    const { bodyTilt } = this;
    const angle = length(bodyTilt);
    if (angle < 1e-9) return v;
    const axis = bodyTilt.map((n) => n / angle) as Vec3;
    const across = cross(axis, v);
    const along = dot(axis, v) * (1 - Math.cos(angle));
    return v.map((n, i) => n * Math.cos(angle) + across[i] * Math.sin(angle) + axis[i] * along) as Vec3;
  }

  /** Work done on the board and rider, using the average speed over the substep. */
  private accountForWork(tension: number): void {
    const { x, x0, energy, g } = this;
    let water = 0;
    let air = 0;
    for (let i = 0; i < this.dragCount; i++) {
      const drag = this.drags[i];
      let after = 0;
      let middle = 0;
      for (let c = 0; c < N; c++) {
        after += drag.j[c] * x[c];
        middle += drag.j[c] * 0.5 * (x[c] + x0[c]);
      }
      const work = -drag.k * (after - drag.flow) * middle * H;
      if (drag.air) air += work;
      else water += work;
    }
    this.telemetry.splash -= water / H;
    if (this.mode !== 'riding') return;

    let after = 0;
    let middle = 0;
    for (let c = 0; c < N; c++) {
      after += this.legJ[c] * x[c];
      middle += this.legJ[c] * 0.5 * (x[c] + x0[c]);
    }
    let legs = (this.legPush - this.legDamp * after) * middle * H;
    for (let i = 0; i < 3; i++) {
      const board = 0.5 * (x[i] + x0[i]);
      const spin = 0.5 * (x[i + 3] + x0[i + 3]);
      const rider = 0.5 * (x[i + 6] + x0[i + 6]);
      legs += (this.legForceOnRider[i] * (rider - board) + this.legTwistOnBoard[i] * spin) * H;
    }
    for (let i = 0; i < this.ankleCount; i++) {
      const { axis, k } = this.ankles[i];
      const spin = axis[0] * x[3] + axis[1] * x[4] + axis[2] * x[5];
      legs -= k * spin * 0.5 * (spin + axis[0] * x0[3] + axis[1] * x0[4] + axis[2] * x0[5]) * H;
    }
    let rope = 0;
    if (tension > 0) for (let i = 6; i < N; i++) rope -= tension * g[i] * 0.5 * (x[i] + x0[i]) * H;
    // The rope pulls on the hands. What the hips don't get of that, the arms took or gave.
    const arms = tension * this.armsInVel * H;
    rope -= arms;

    // Passive legs are a plain spring, and mechanicalEnergy() already counts what a spring holds.
    if (this.options.passiveLegs) legs = -this.legDamp * after * middle * H;
    energy.water += water;
    energy.air += air;
    energy.legs += legs;
    energy.arms += arms;
    energy.rope += rope;
    energy.error -= water + air + legs + arms + rope;
  }

  /** Movement, height, and what the water stores when the board and body push it aside. Joules. */
  mechanicalEnergy(): number {
    const { boardVel: v, boardSpin: w, riderVel, riderPos, boardPos: p, tuning: t, rot, arm, sample } = this;
    rotationMatrix(this.boardRot, rot);
    let e = 0.5 * t.boardMass * dot(v, v) + 0.5 * t.riderMass * dot(riderVel, riderVel);
    for (let k = 0; k < 3; k++) {
      const spin = rot[k * 3] * w[0] + rot[k * 3 + 1] * w[1] + rot[k * 3 + 2] * w[2];
      e += 0.5 * this.inertia[k] * spin * spin;
    }
    e += 0.5 * BODY_INERTIA * dot(this.tipping, this.tipping);
    e += GRAVITY * (t.boardMass * p[1] + t.riderMass * riderPos[1]);
    if (this.kite && this.roped) e += this.kite.energy();
    for (const point of this.board.hull) {
      this.toWorldArm(point.position, arm);
      this.water.sample(p[0] + arm[0], p[1] + arm[1], p[2] + arm[2], this.time, sample);
      const d = sample.depth;
      if (d <= 0) continue;
      const h = point.thickness;
      e += WATER_DENSITY * GRAVITY * point.volume * (d < h ? (d * d) / (2 * h) : d - h / 2);
    }
    this.toWorldArm([STANCE_CENTRE, this.board.deckHeight, 0], arm);
    for (const lump of BODY) {
      const at = (i: number) => (p[i] + arm[i]) * (1 - lump.at) + riderPos[i] * lump.at;
      this.water.sample(at(0), at(1), at(2), this.time, sample);
      const d = sample.depth + BODY_RADIUS;
      if (d <= 0) continue;
      const h = 2 * BODY_RADIUS;
      e += WATER_DENSITY * GRAVITY * lump.volume * (d < h ? (d * d) / (2 * h) : d - h / 2);
    }
    if (this.options.passiveLegs) {
      this.toWorldArm([STANCE_CENTRE + this.pressure[0], this.board.deckHeight, this.pressure[1]], arm);
      const l = Math.hypot(riderPos[0] - p[0] - arm[0], riderPos[1] - p[1] - arm[1], riderPos[2] - p[2] - arm[2]);
      e += 0.5 * t.legStiffness * (this.legTarget - l) ** 2;
    }
    return e;
  }

  private checkPaddler(): void {
    const { paddler, boardPos: p, riderPos, tuning: t, telemetry: tel } = this;
    const end = paddler!.thrown(this.lyingOn, this.time, H);
    if (end) return this.crash(end);
    this.toWorldArm([STANCE_CENTRE, this.board.deckHeight, 0], this.foot);
    tel.legLength = Math.hypot(riderPos[0] - p[0] - this.foot[0], riderPos[1] - p[1] - this.foot[1], riderPos[2] - p[2] - this.foot[2]);
    tel.legForce = t.riderMass * GRAVITY;
    if (paddler!.up) this.standUp();
  }

  private checkCrash(): void {
    const { riderPos, riderVel, boardPos: p, rot, foot, sample } = this;
    rotationMatrix(this.boardRot, rot);
    this.toWorldArm([STANCE_CENTRE, this.board.deckHeight, 0], foot);
    const body: Vec3 = [riderPos[0] - p[0] - foot[0], riderPos[1] - p[1] - foot[1], riderPos[2] - p[2] - foot[2]];
    const neck = this.tipped(body);
    const head = (i: number) => riderPos[i] + neck[i] * (HEAD_AT - 1);
    this.water.sample(head(0), head(1), head(2), this.time, sample);
    const headDepth = sample.depth;
    // The lip over the rider's head can face down even while the deck is upright.
    if (this.surfer) this.water.sample(...p, this.time, sample);
    const { normal } = sample;
    const deckUp = this.surfer ? rot[3] * normal[0] + rot[4] * normal[1] + rot[5] * normal[2] : rot[4];
    // The deck can cross under the hips on a rail change before the body follows.
    const upright = (body[0] * rot[3] + body[1] * rot[4] + body[2] * rot[5]) / length(body);

    this.water.sample(riderPos[0], riderPos[1], riderPos[2], this.time, sample);
    // The lip can carry a board at nearly the water’s speed. Wait for the hips to actually sink.
    const sunk = sample.depth > (this.surfer ? 0 : -HIPS_SINK);
    const { velocity: u } = sample;
    const speed = length([riderVel[0] - u[0], riderVel[1] - u[1], riderVel[2] - u[2]]);
    let cause: CrashCause | null = null;
    if (headDepth > 0) cause = 'fell in';
    else if (!this.telemetry.airborne && this.surfer?.landingSideways) cause = 'hard landing';
    else if (deckUp < -0.1 || upright < (this.surfer ? -0.2 : 0.3)) cause = 'flipped';
    else if (this.telemetry.legForce > LANDING_LIMIT) cause = 'hard landing';
    else if (length(body) > LEG_MAX + 0.12) cause = 'overstretched';
    else if (length(this.bodyTilt) > PULLED_OVER) cause = 'pulled over';
    // Sinking slowly into the water is stopping, not crashing.
    if (speed < STOPPING_SPEED && cause !== 'hard landing') {
      if (cause || sunk) this.comeLoose('swimming');
    } else if (cause) this.crash(cause);
  }

  crash(cause: CrashCause): void {
    if (this.mode === 'crashed') return;
    this.crashCause = cause;
    this.comeLoose('crashed');
  }

  /** Feet leave the board, hands leave the rope. */
  private comeLoose(mode: 'crashed' | 'swimming'): void {
    this.mode = mode;
    this.crashedFor = 0;
    this.roped = false;
    this.kite?.letGo();
    this.dropHandle();
    this.telemetry.tension = 0;
    this.telemetry.legForce = 0;
    this.tumble = createTumble(this);
  }

  private measure(): void {
    const { boardVel, boardPos: p, boardSpin: w, rot, sample, telemetry: tel } = this;
    rotationMatrix(this.boardRot, rot);
    tel.speed = Math.hypot(boardVel[0], boardVel[2]);
    // The slide is through the water, which moves too.
    this.water.sample(p[0], p[1], p[2], this.time, sample);
    const v = [boardVel[0] - sample.velocity[0], 0, boardVel[2] - sample.velocity[2]];
    const fwd = v[0] * rot[0] + v[2] * rot[2];
    const flat = Math.hypot(rot[0], rot[2]) || 1;
    const right = (-v[0] * rot[2] + v[2] * rot[0]) / flat;
    tel.slide = tel.speed > 0.5 ? Math.atan2(right, fwd / flat) : 0;
    const tail = -0.9 * this.tuning.boardLength * 0.5;
    // Turning right swings the tail left, on top of any slide.
    tel.tailSlide = tel.speed > 0.5 ? Math.atan2(right - w[1] * tail, fwd / flat) : 0;
    tel.bank = -Math.asin(clamp(rot[7], -1, 1));
    tel.pitch = Math.asin(clamp(rot[1], -1, 1));
    tel.turnRate = -w[1];
  }
}
