import { expect, test } from 'vitest';
import { Stepper } from '../src/app/stepper.ts';
import { blendPose, emptyPose, readPose } from '../src/render/pose.ts';
import { applySetting, parseRecording, playback, record, replay, startRecording } from '../src/sim/recording.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { STEP, World } from '../src/sim/world.ts';
import { roughRiding, state } from './helpers.ts';

const STEPS = 60 * 120;
const assists = { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true };

function recordedRide() {
  const recording = startRecording(defaultTuning(), assists, 7);
  const w = new World({ tuning: recording.tuning, assists });
  for (const controls of roughRiding(7, STEPS)) {
    record(recording, controls);
    w.step(controls);
  }
  return { recording, end: state(w) };
}

test('a recorded minute ends exactly the same when drawn at 30, 60 and 144 fps', () => {
  const { recording, end } = recordedRide();
  for (const fps of [30, 60, 144]) {
    const w = new World({ tuning: recording.tuning, assists });
    const controls = playback(recording);
    const stepper = new Stepper(STEP);
    const [before, now, shown] = [emptyPose(), emptyPose(), emptyPose()];
    let done = 0;
    let most = 0;
    while (done < STEPS) {
      const steps = stepper.advance(1 / fps);
      most = Math.max(most, steps);
      for (let i = 0; i < steps && done < STEPS; i++, done++) {
        readPose(w, before);
        w.step(controls.next().value!);
        readPose(w, now);
      }
      blendPose(before, now, stepper.blend, shown);
    }
    expect(stepper.dropped).toBe(0);
    expect(most).toBeGreaterThanOrEqual(fps === 30 ? 4 : 1);
    expect(state(w), `${fps} fps`).toEqual(end);
  }
});

test('a ride survives being saved as text', () => {
  const { recording, end } = recordedRide();
  expect(state(replay(parseRecording(JSON.stringify(recording))))).toEqual(end);
});

test('settings changed in the middle of a ride are part of the recording', () => {
  const recording = startRecording(defaultTuning(), assists);
  const w = new World({ tuning: { ...recording.tuning }, assists });
  let step = 0;
  for (const controls of roughRiding(3, 1200)) {
    if (step === 400) {
      recording.changes.push([step, 'maxLean', 30], [step, 'steadyCarving', 0]);
      applySetting(w, 'maxLean', 30);
      applySetting(w, 'steadyCarving', 0);
    }
    record(recording, controls);
    w.step(controls);
    step++;
  }
  expect(state(replay(recording))).toEqual(state(w));
});

test('a long stall drops time and counts it, instead of racing to catch up', () => {
  const stepper = new Stepper(STEP, 12);
  expect(stepper.advance(2)).toBe(12);
  expect(stepper.dropped).toBeCloseTo(2 - 0.1, 6);
  expect(stepper.advance(1 / 60)).toBeLessThanOrEqual(3);
});

test('a frame between two steps is drawn between them, but never across a restart', () => {
  const w = new World();
  const [a, b, out] = [emptyPose(), emptyPose(), emptyPose()];
  readPose(w, a);
  w.step();
  readPose(w, b);
  blendPose(a, b, 0.5, out);
  expect(out.boardPos[0]).toBeCloseTo((a.boardPos[0] + b.boardPos[0]) / 2, 9);
  readPose(w, a);
  w.restart();
  readPose(w, b);
  blendPose(a, b, 0.25, out);
  expect(out.riderPos).toEqual(b.riderPos);
});

test('after a restart the ride is exactly the one a new game gives, whatever came before', () => {
  for (const kite of [false, true]) {
    const switches = { kite, waves: false };
    const w = new World({ assists, switches });
    for (const controls of roughRiding(5, 900)) w.step(controls);
    const fresh = new World({ assists, switches });
    // Only the place may differ.
    w.boardPos[0] = fresh.boardPos[0] = 0;
    w.restart();
    fresh.restart();
    for (const controls of roughRiding(6, 360)) {
      w.step(controls);
      fresh.step(controls);
    }
    const place = ({ boardPos, riderPos, boardRot, bodyTilt, bodySpin }: World) => [boardPos, riderPos, boardRot, bodyTilt, bodySpin].map((v) => [...v]);
    expect(place(w), kite ? 'kite' : 'rope').toEqual(place(fresh));
  }
});
