import { neutralControls, type Controls } from './controls.ts';
import { defaultTuning, type Tuning } from './tuning.ts';
import { World, type Assists } from './world.ts';

/**
 * Everything needed to repeat a ride exactly: the settings and the controls on every step.
 * A new world always starts the same way from the same settings, so those are the starting state.
 */
export interface Recording {
  version: 1;
  /** Seed for anything random in the ride. Stage 1 has nothing random, so it only labels test rides. */
  seed: number;
  tuning: Tuning;
  assists: Assists;
  /** Runs of identical controls: how many steps, then the controls. */
  runs: [number, Controls][];
}

export function startRecording(tuning: Tuning, assists: Assists, seed = 0): Recording {
  return { version: 1, seed, tuning: { ...tuning }, assists: { ...assists }, runs: [] };
}

const same = (a: Controls, b: Controls) =>
  a.edge === b.edge && a.trim === b.trim && a.power === b.power &&
  a.crouch === b.crouch && a.release === b.release && a.restart === b.restart;

export function record(recording: Recording, controls: Controls): void {
  const last = recording.runs.at(-1);
  if (last && same(last[1], controls)) last[0]++;
  else recording.runs.push([1, { ...controls }]);
}

/** The controls for each step in turn. */
export function* playback(recording: Recording): Generator<Controls> {
  for (const [steps, controls] of recording.runs) for (let i = 0; i < steps; i++) yield controls;
}

export function replay(recording: Recording): World {
  const world = new World({ tuning: { ...recording.tuning }, assists: recording.assists });
  for (const controls of playback(recording)) world.step(controls);
  return world;
}

export function parseRecording(text: string): Recording {
  const data = JSON.parse(text) as Partial<Recording>;
  if (data.version !== 1 || !Array.isArray(data.runs)) throw new Error('This is not a Kooks ride');
  return {
    version: 1,
    seed: data.seed ?? 0,
    tuning: { ...defaultTuning(), ...data.tuning },
    assists: { steadyCarving: true, softLanding: true, ...data.assists },
    runs: data.runs.map(([steps, controls]) => [steps, { ...neutralControls(), ...controls }]),
  };
}
