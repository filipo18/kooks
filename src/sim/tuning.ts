/**
 * Every number worth playing with, in one place. The tuning panel is built from this list.
 * Numbers that only keep the maths stable stay next to the code that needs them.
 */
export interface TuningEntry {
  value: number;
  min: number;
  max: number;
  unit: string;
  note: string;
  group: 'Board' | 'Water grip' | 'Rider' | 'Surf' | 'Legs' | 'Controls' | 'Rope' | 'Kite' | 'Waves';
}

const define = <K extends string>(entries: Record<K, TuningEntry>) => entries;

export const TUNING = define({
  boardLength: { group: 'Board', value: 1.78, min: 1.4, max: 3.2, unit: 'm', note: 'Longer glides better and turns slower' },
  boardWidth: { group: 'Board', value: 0.48, min: 0.38, max: 0.8, unit: 'm', note: 'Wider planes earlier and resists tipping' },
  boardVolume: { group: 'Board', value: 28, min: 18, max: 180, unit: 'L', note: 'How much it floats when slow' },
  boardMass: { group: 'Board', value: 3.5, min: 2, max: 12, unit: 'kg', note: 'Weight of the board' },
  noseRocker: { group: 'Board', value: 0.12, min: 0, max: 0.25, unit: 'm', note: 'Nose lift. More saves nose dives' },
  tailRocker: { group: 'Board', value: 0.05, min: 0, max: 0.12, unit: 'm', note: 'Tail lift. More turns tighter' },

  planingLift: { group: 'Water grip', value: 0.9, min: 0.4, max: 2, unit: '', note: 'Lift from the bottom at a given angle' },
  skinFriction: { group: 'Water grip', value: 0.005, min: 0.001, max: 0.02, unit: '', note: 'Drag from water sliding along the board' },
  railGrip: { group: 'Water grip', value: 0.15, min: 0, max: 1, unit: '', note: 'Peak sideways hold of a sunken rail' },
  railPeakAngle: { group: 'Water grip', value: 22, min: 8, max: 45, unit: 'deg', note: 'Slide angle where the rail starts to let go' },
  finGrip: { group: 'Water grip', value: 0.6, min: 0, max: 2, unit: '', note: 'Peak sideways hold of the fins' },
  finPeakAngle: { group: 'Water grip', value: 14, min: 6, max: 40, unit: 'deg', note: 'Slide angle where the fins start to let go' },
  finHold: { group: 'Water grip', value: 110, min: 50, max: 800, unit: 'N', note: 'Side push that breaks the tail loose. Less slides sooner' },
  gripLoss: { group: 'Water grip', value: 0.97, min: 0, max: 0.99, unit: '', note: 'How much grip vanishes once a slide starts' },
  finArea: { group: 'Water grip', value: 0.016, min: 0, max: 0.08, unit: 'm2', note: 'Total side area of the fins' },

  riderMass: { group: 'Rider', value: 75, min: 45, max: 110, unit: 'kg', note: 'Weight of the rider' },
  maxLean: { group: 'Rider', value: 42, min: 15, max: 70, unit: 'deg', note: 'Lean at full edge, with assists on. Turn drive goes past it' },
  boardTilt: { group: 'Rider', value: 44, min: 20, max: 60, unit: 'deg', note: 'How far the feet tilt the board in a held turn. Leaning past this strains the grip. Turn drive goes past it' },
  turnDrive: { group: 'Rider', value: 20, min: 0, max: 40, unit: '%', note: 'With no rope, how much further S and an edge lean the rider and tilt the board. On a swell the extra lean fades to nothing' },
  leanQuickness: { group: 'Rider', value: 8, min: 3, max: 20, unit: '1/s', note: 'How fast the rider moves into a lean' },
  balanceStrength: { group: 'Rider', value: 2, min: 0, max: 3, unit: '', note: 'How firmly the board steers back under a fall' },
  leanDamping: { group: 'Rider', value: 0.45, min: 0, max: 1, unit: 's', note: 'Calms wobble while leaning' },
  bodySwing: { group: 'Rider', value: 28, min: 0, max: 80, unit: 'N m s', note: 'How much the arms and hips can throw' },
  weightShift: { group: 'Rider', value: 0.26, min: 0.05, max: 0.4, unit: 'm', note: 'How far W, or S with an edge, moves the weight. S alone brakes' },
  hipTwist: { group: 'Rider', value: 240, min: 0, max: 400, unit: 'N m', note: 'How hard the hips throw the tail out with S and an edge' },
  slideAngle: { group: 'Rider', value: 40, min: 0, max: 80, unit: 'deg', note: 'How far the hips try to swing the tail out. Above 20 only matters on the tow rope, as they stop there with no rope, and at 13 with a kite' },

  carveRadius: { group: 'Rider', value: 4.7, min: 3, max: 9, unit: 'm', note: 'Radius of a flowing turn on a wave' },
  snapRadius: { group: 'Rider', value: 1.94, min: 1.5, max: 5, unit: 'm', note: 'Radius off the tail with S' },
  driveRadius: { group: 'Rider', value: 3.35, min: 2.5, max: 6, unit: 'm', note: 'Radius of a driven turn with Space' },
  surfKeys: { group: 'Rider', value: 10, min: 4, max: 20, unit: '1/s', note: 'How quickly an edge or a shift of weight builds on a wave' },
  surfResponse: { group: 'Rider', value: 18, min: 6, max: 25, unit: '1/s', note: 'How quickly the rail bites' },
  surfLeanRate: { group: 'Rider', value: 3.2, min: 1, max: 6, unit: 'rad/s', note: 'How fast the hips cross from rail to rail' },
  surfPivot: { group: 'Rider', value: 1.15, min: 0, max: 2, unit: '1/s', note: 'How hard S swings the tail past the direction of travel' },
  surfTilt: { group: 'Rider', value: 45, min: 20, max: 65, unit: 'deg', note: 'Maximum bank against the wave in a flowing turn' },
  driveTilt: { group: 'Rider', value: 51, min: 30, max: 70, unit: 'deg', note: 'Maximum bank while driving the rail with Space' },
  snapTilt: { group: 'Rider', value: 61, min: 30, max: 72, unit: 'deg', note: 'Maximum bank before the tail breaks loose with S' },
  surfPitch: { group: 'Rider', value: 7, min: 2, max: 14, unit: 'deg', note: 'Nose above the face when trimming' },
  surfStall: { group: 'Rider', value: 18, min: 5, max: 30, unit: 'deg', note: 'Extra nose lift to brake with S alone' },
  surfLine: { group: 'Rider', value: 1.7, min: 0.5, max: 3, unit: '1/s', note: 'How much a press raises or lowers the line held on release' },
  surfBend: { group: 'Rider', value: 0.32, min: 0.1, max: 0.4, unit: 'm', note: 'How deep the rider crouches on a wave' },
  surfBendRate: { group: 'Rider', value: 1.1, min: 0.4, max: 2, unit: 'm/s', note: 'How fast the knees bend and straighten' },
  surfPump: { group: 'Rider', value: 0.38, min: 0, max: 0.6, unit: '', note: 'Share of the face to climb on a full pump' },
  surfPush: { group: 'Rider', value: 2.8, min: 0, max: 6, unit: 'm/s', note: 'Extra extension speed on release from a loaded turn' },
  surfLaunch: { group: 'Rider', value: 4400, min: 0, max: 5200, unit: 'N', note: 'Extra leg force against the board when releasing Space off the lip' },
  surfDrag: { group: 'Rider', value: 0.02, min: 0, max: 0.06, unit: '', note: 'Extra drag at speed on a wave' },

  surfNoseRocker: { group: 'Surf', value: 0.2, min: 0, max: 0.3, unit: 'm', note: 'Nose lift on a wave. Less digs in at the foot of a steep one' },
  surfTailRocker: { group: 'Surf', value: 0.08, min: 0, max: 0.15, unit: 'm', note: 'Tail lift on a wave. More turns tighter and runs slower' },
  surfLift: { group: 'Surf', value: 2.8, min: 0.4, max: 4, unit: '', note: 'Lift from the bottom with the rail in the water. More holds hard turns and keeps speed' },
  surfFinHold: { group: 'Surf', value: 900, min: 50, max: 2000, unit: 'N', note: 'Side push that breaks the tail loose on a wave. Less slides sooner' },

  legStiffness: { group: 'Legs', value: 7000, min: 2000, max: 20000, unit: 'N/m', note: 'Springiness of the legs' },
  legDamping: { group: 'Legs', value: 900, min: 100, max: 3000, unit: 'N s/m', note: 'How much the legs soak up' },
  legStrength: { group: 'Legs', value: 2600, min: 1000, max: 5000, unit: 'N', note: 'Hardest push of the legs' },
  crouchDepth: { group: 'Legs', value: 0.4, min: 0.1, max: 0.5, unit: 'm', note: 'How far Space bends the legs' },
  popSpeed: { group: 'Legs', value: 3.2, min: 1, max: 6, unit: 'm/s', note: 'How fast the legs extend on release' },

  edgeRampIn: { group: 'Controls', value: 4.5, min: 1, max: 15, unit: '1/s', note: 'How fast a held key reaches full edge' },
  edgeRampOut: { group: 'Controls', value: 6, min: 1, max: 15, unit: '1/s', note: 'How fast edge eases off on release' },
  trimRamp: { group: 'Controls', value: 5, min: 1, max: 15, unit: '1/s', note: 'How fast W and S move the weight' },

  towSpeed: { group: 'Rope', value: 8, min: 0, max: 14, unit: 'm/s', note: 'Tow speed after a restart' },
  towAcceleration: { group: 'Rope', value: 2.5, min: 0.5, max: 8, unit: 'm/s2', note: 'How fast the arrows change tow speed' },
  ropeLength: { group: 'Rope', value: 18, min: 8, max: 30, unit: 'm', note: 'Length of the tow rope' },

  windSpeed: { group: 'Kite', value: 9.3, min: 6, max: 14, unit: 'm/s', note: '9.3 is 18 knots. More wind pulls harder, and wants a smaller kite' },
  kiteArea: { group: 'Kite', value: 12, min: 5, max: 18, unit: 'm2', note: 'Bigger pulls harder' },
  lineLength: { group: 'Kite', value: 24, min: 14, max: 30, unit: 'm', note: 'Longer lines give the kite more room, and longer pulls' },
  startPower: { group: 'Kite', value: 30, min: 0, max: 60, unit: '%', note: 'Where the bar starts, 100 being all the way in. In more wind or on a bigger kite it starts further out, in less further in' },
  barSpeed: { group: 'Kite', value: 0.5, min: 0.2, max: 3, unit: '1/s', note: 'How fast the up and down arrows move the bar' },
  kiteLift: { group: 'Kite', value: 1, min: 0.5, max: 1.5, unit: '', note: 'Pull of the kite against measured ones. 1 is a typical surf kite' },
  kiteTurning: { group: 'Kite', value: 0.33, min: 0.1, max: 0.6, unit: 'rad/m', note: 'How sharply the kite turns, with the bar in. It turns less with the bar out' },

  swellHeight: { group: 'Waves', value: 1, min: 0, max: 3, unit: 'm', note: 'Trough to crest. A second swell adds up to 40%. Short swell stays lower than asked' },
  swellLength: { group: 'Waves', value: 45, min: 20, max: 120, unit: 'm', note: 'Crest to crest. Longer swell travels faster and slopes less' },
  swellDirection: { group: 'Waves', value: 24, min: -180, max: 180, unit: 'deg', note: 'Where the swell runs. 0 is across the ride with the wind, 90 straight at you, -90 the way you ride' },
  chop: { group: 'Waves', value: 0.13, min: 0, max: 0.4, unit: 'm', note: 'Height of the short waves, 4 to 9 m long, that run with the wind' },
});

export type TuningKey = keyof typeof TUNING;
export type Tuning = Record<TuningKey, number>;

export function defaultTuning(): Tuning {
  return Object.fromEntries(Object.entries(TUNING).map(([key, entry]) => [key, entry.value])) as Tuning;
}

/** Reads a pasted set. Unknown names are ignored and values are kept inside their range. */
export function parseTuning(text: string): Tuning {
  const pasted: unknown = JSON.parse(text);
  if (typeof pasted !== 'object' || pasted === null) throw new Error('Expected a list of settings');
  const tuning = defaultTuning();
  for (const key of Object.keys(TUNING) as TuningKey[]) {
    const value = (pasted as Record<string, unknown>)[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    tuning[key] = Math.min(TUNING[key].max, Math.max(TUNING[key].min, value));
  }
  return tuning;
}
