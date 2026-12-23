import { expect, test } from 'vitest';
import { applySetting, parseRecording, record, replay, startRecording } from '../src/sim/recording.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { World } from '../src/sim/world.ts';
import { roughRiding, state } from './helpers.ts';

const assists = { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true };

test('both switches are off unless asked for, and each world keeps its own copy', () => {
  const switches = { kite: true };
  const w = new World({ switches });
  w.switches.kite = false;
  expect(switches.kite).toBe(true);
  expect(new World().switches).toEqual({ surf: false, kite: false, waves: false });
});

test('with the switches off a ride is the same as with none given, whatever the arrows steer', () => {
  const plain = new World();
  const off = new World({ switches: { surf: false, kite: false, waves: false } });
  for (const controls of roughRiding(5, 2400)) {
    plain.step(controls);
    off.step({ ...controls, steer: 1 });
  }
  expect(state(off)).toEqual(state(plain));
});

test('a switch changed in the middle of a ride is part of the recording', () => {
  const recording = startRecording(defaultTuning(), assists, 0, { surf: false, kite: true, waves: false });
  const w = new World({ tuning: { ...recording.tuning }, assists, switches: recording.switches });
  let step = 0;
  for (const controls of roughRiding(3, 1200)) {
    if (step === 400) {
      recording.changes.push([step, 'waves', 1]);
      applySetting(w, 'waves', 1);
    }
    const steered = { ...controls, steer: step < 600 ? -1 : 1 };
    record(recording, steered);
    w.step(steered);
    step++;
  }
  const again = replay(parseRecording(JSON.stringify(recording)));
  expect(state(again)).toEqual(state(w));
  expect(again.switches).toEqual({ surf: false, kite: true, waves: true });
  expect(recording.switches).toEqual({ surf: false, kite: true, waves: false });
  expect(recording.runs.some(([, c]) => c.steer === -1) && recording.runs.some(([, c]) => c.steer === 1)).toBe(true);
});

test('a ride saved before the switches existed loads with both off', () => {
  const old = { version: 1, runs: [[5, { edge: 1, trim: 0, power: 0, crouch: false, release: false, restart: false }]] };
  const loaded = parseRecording(JSON.stringify(old));
  expect(loaded.switches).toEqual({ surf: false, kite: false, waves: false });
  expect(loaded.runs[0][1].steer).toBe(0);
});
