import { neutralControls, type Controls } from './controls.ts';
import { defaultTuning, type Tuning, type TuningKey } from './tuning.ts';
import { World, type Assists, type Switches } from './world.ts';

/**
 * Everything needed to repeat a ride exactly: the settings and the controls on every step.
 * A new world always starts the same way from the same settings, so those are the starting state.
 */
export interface Recording {
  version: 1;
  /** Seed for anything random in the ride, such as which waves turn up. */
  seed: number;
  tuning: Tuning;
  assists: Assists;
  /** As they were when the ride started. */
  switches: Switches;
  /** Runs of identical controls: how many steps, then the controls. */
  runs: [number, Controls][];
  /** Settings changed while riding: before which step, which one, and its new value. */
  changes: [number, Setting, number][];
}

export type Setting = TuningKey | keyof Assists | keyof Switches;

/** Changes one setting on a running world. Assists count as on above 0. */
export function applySetting(world: World, key: Setting, value: number): void {
  if (key in world.assists) world.assists[key as keyof Assists] = value > 0;
  else if (key === 'surf' || key === 'kite' || key === 'waves' || key === 'paddle') world.switches[key] = value > 0;
  else world.tuning[key as TuningKey] = value;
}

export function startRecording(tuning: Tuning, assists: Assists, seed = 0, switches: Switches = { surf: false, kite: false, waves: false }): Recording {
  return { version: 1, seed, tuning: { ...tuning }, assists: { ...assists }, switches: { ...switches }, runs: [], changes: [] };
}

const same = (a: Controls, b: Controls) =>
  a.edge === b.edge && a.trim === b.trim && a.steer === b.steer && a.power === b.power &&
  a.crouch === b.crouch && a.release === b.release && a.restart === b.restart && a.next === b.next;

export function record(recording: Recording, controls: Controls): void {
  const last = recording.runs.at(-1);
  if (last && same(last[1], controls)) last[0]++;
  else recording.runs.push([1, { ...controls }]);
}

export const recordedSteps = (recording: Recording) => recording.runs.reduce((sum, [steps]) => sum + steps, 0);

/** The controls for each step in turn. */
export function* playback(recording: Recording): Generator<Controls> {
  for (const [steps, controls] of recording.runs) for (let i = 0; i < steps; i++) yield controls;
}

/** Rides it again on a new world, and shows each() the world after every step. */
export function replay(recording: Recording, each?: (world: World) => void): World {
  const world = new World({ tuning: { ...recording.tuning }, assists: recording.assists, switches: recording.switches, seed: recording.seed });
  let step = 0;
  let change = 0;
  for (const controls of playback(recording)) {
    for (; change < recording.changes.length && recording.changes[change][0] <= step; change++) {
      applySetting(world, recording.changes[change][1], recording.changes[change][2]);
    }
    world.step(controls);
    each?.(world);
    step++;
  }
  return world;
}

export function parseRecording(text: string): Recording {
  const data = JSON.parse(text) as Partial<Recording>;
  if (data.version !== 1 || !Array.isArray(data.runs)) throw new Error('This is not a Kooks ride');
  return {
    version: 1,
    seed: data.seed ?? 0,
    tuning: { ...defaultTuning(), ...data.tuning },
    assists: { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true, ...data.assists },
    switches: { surf: false, kite: false, waves: false, ...data.switches },
    runs: data.runs.map(([steps, controls]) => [steps, { ...neutralControls(), ...controls }]),
    changes: data.changes ?? [],
  };
}
