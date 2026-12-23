import { expect, test } from 'vitest';
import type { BreakingWave } from '../src/sim/surf/breakWave.ts';
import { makeWave } from '../src/sim/surf/wave.ts';
import { emptySample } from '../src/sim/water.ts';

const SEEDS = [0, 1, 2, 3, 12];
const wave = (seed = 0) => {
  const made = makeWave(seed) as BreakingWave;
  made.begin(0);
  return made;
};

/** A spot on the drawn sheet, by metres from the break and by column, with straight lines between the points. */
function onSheet(w: BreakingWave, from: number, column: number, time: number): [number, number, number] {
  const { data, columns, spacing, from: first } = w.table;
  const row = Math.floor((from - first) / spacing);
  const [share, c] = [(from - first) / spacing - row, Math.floor(column)];
  const at = (k: number) => {
    const line = (r: number) => data[(r * columns + c) * 4 + k] * (1 - column + c) + data[(r * columns + c + 1) * 4 + k] * (column - c);
    return line(row) * (1 - share) + line(row + 1) * share;
  };
  return [w.crestX(time) + at(0), at(1), w.breakZ(time) + w.side * from];
}

/** Evenly spread spots over a part of the sheet. */
function* spots(w: BreakingWave, near: number, far: number, first: number, last: number, count = 1500) {
  for (let i = 0; i < count; i++) {
    const time = 3 + ((i * 0.7548777) % 1) * 55;
    const p = onSheet(w, near + (far - near) * ((i * 0.5698403) % 1), first + (last - first) * ((i * 0.6180340) % 1), time);
    yield { p, time };
  }
}

const turned = (a: number[], b: number[]) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI;

test('the physics feels the surface the picture draws, the lip and the barrel too', () => {
  const s = emptySample();
  for (const seed of SEEDS) {
    const w = wave(seed);
    for (const { p, time } of spots(w, -40, 60, 0, w.table.columns - 1.01, 3000)) {
      w.sample(...p, time, s);
      expect(Math.abs(s.depth)).toBeLessThan(0.002);
    }
  }
});

test('5 cm under the face is 5 cm deep, and the way out never jumps', () => {
  const [s, t] = [emptySample(), emptySample()];
  for (const seed of SEEDS) {
    const w = wave(seed);
    const { face, roof } = w.table.start;
    for (const { p, time } of spots(w, 0.5, 50, face, roof)) {
      w.sample(...p, time, s);
      const n = [...s.normal];
      w.sample(p[0] - 0.05 * n[0], p[1] - 0.05 * n[1], p[2] - 0.05 * n[2], time, t);
      expect(Math.abs(t.depth - 0.05)).toBeLessThan(0.002);
      for (const [x, y, z] of [[0.01, 0, 0], [0, 0.01, 0], [0, 0, 0.01]]) {
        w.sample(p[0] + x, p[1] + y, p[2] + z, time, t);
        // A centimetre further on, the face has hardly turned.
        expect(turned(n, t.normal)).toBeLessThan(3);
      }
    }
  }
});

test('water on the surface stays on the surface', () => {
  const s = emptySample();
  for (const seed of SEEDS) {
    const w = wave(seed);
    const { columns, start } = w.table;
    const through = (near: number, far: number, first: number, last: number) => {
      let sum = 0;
      let count = 0;
      for (const { p, time } of spots(w, near, far, first, last)) {
        w.sample(...p, time, s);
        const v = [...s.velocity];
        const dt = 0.002;
        w.sample(p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt, time + dt, s);
        const after = s.depth;
        w.sample(p[0] - v[0] * dt, p[1] - v[1] * dt, p[2] - v[2] * dt, time - dt, s);
        sum += ((after - s.depth) / (2 * dt)) ** 2;
        count++;
      }
      return Math.sqrt(sum / count);
    };
    expect(through(0.5, 60, start.face, columns - 2)).toBeLessThan(0.05);
    expect(through(-3, 0.5, start.face, start.roof)).toBeLessThan(0.2);
    expect(through(-35, -12, start.face, columns - 2)).toBeLessThan(0.1);
  }
});

test('seen from the beach, the trough is nearly still and the crest nearly keeps up with the wave', () => {
  const w = wave();
  const s = emptySample();
  const at = (from: number, column: number) => {
    w.sample(...onSheet(w, from, column, 10), 10, s);
    return Math.hypot(...s.velocity);
  };
  const { face, roof, edge } = w.table.start;
  expect(at(2, face)).toBeLessThan(0.15 * w.speed);
  expect(at(1, roof + 6)).toBeGreaterThan(0.75 * w.speed);
  expect(at(-1.5, edge)).toBeGreaterThan(w.speed);
  // Up the face, and a little towards the break.
  w.sample(...onSheet(w, 4, face + 40, 10), 10, s);
  expect(s.velocity[1]).toBeGreaterThan(1);
  expect(s.velocity[2] * w.side).toBeLessThan(0);
});

test('the shoulder is gentle, the pocket is steep, and a crouching rider fits in the barrel', () => {
  const w = wave();
  const { data, facing, columns, spacing, from, start } = w.table;
  const row = (s: number) => Math.round((s - from) / spacing) * columns;
  const steepest = (s: number) => {
    let most = 0;
    for (let c = start.face; c < start.roof; c++) most = Math.max(most, Math.atan2(facing[(row(s) + c) * 4], facing[(row(s) + c) * 4 + 1]) * 180 / Math.PI);
    return most;
  };
  const highest = (s: number) => Math.max(...Array.from({ length: columns }, (_, c) => data[(row(s) + c) * 4 + 1]));
  expect(steepest(20)).toBeGreaterThan(10);
  expect(steepest(20)).toBeLessThan(20);
  expect(steepest(4)).toBeGreaterThan(35);
  expect(steepest(4)).toBeLessThan(50);
  expect(steepest(-0.5)).toBeGreaterThan(80);
  expect(highest(-20) / highest(1)).toBeGreaterThan(0.4);
  expect(highest(-20) / highest(1)).toBeLessThan(0.6);

  // Room for 1.2 m somewhere on the floor of the barrel, dry from the deck to the head.
  const s = emptySample();
  let tallest = 0;
  const z = w.breakZ(10) - 3.5 * w.side;
  for (let ahead = 0; ahead < 2.5; ahead += 0.05) {
    let dry = 0;
    let roofed = 0;
    for (let y = 0; y < 2.5; y += 0.02) {
      w.sample(w.crestX(10) + ahead, y, z, 10, s);
      if (s.depth < 0 && w.barrelAt(w.crestX(10) + ahead, y, z, 10) > 0) dry += 0.02;
      else if (dry > 0 && s.depth > 0) roofed = dry;
    }
    tallest = Math.max(tallest, roofed);
  }
  expect(tallest).toBeGreaterThan(1.3);
});

test('inside the barrel and in the whitewater, the wave says so', () => {
  const w = wave();
  const at = (from: number) => [w.crestX(10) + 0.9, 0.9, w.breakZ(10) + from * w.side, 10] as const;
  expect(w.barrelAt(...at(-4))).toBeGreaterThan(0.95);
  for (const from of [-20, 2, 30]) expect(w.barrelAt(...at(from))).toBe(0);
  expect(w.foamAt(...at(-20))).toBeGreaterThan(0.8);
  expect(w.foamAt(...at(5))).toBe(0);
});

test('the lip never leaves air under the water', () => {
  const s = emptySample();
  for (let seed = 0; seed < 40; seed++) {
    const w = wave(seed);
    for (let from = -4; from < -0.8; from += 0.1) {
      for (let ahead = 0.4; ahead < 1.7; ahead += 0.05) {
        w.sample(ahead * w.height, -0.05, w.breakZ(0) + from * w.height * w.side, 0, s);
        expect(s.depth).toBeGreaterThan(0);
      }
    }
  }
});

test('every wave can be ridden for a minute, and then closes out', () => {
  let lefts = 0;
  for (let seed = 0; seed < 60; seed++) {
    const w = wave(seed);
    if (w.side < 0) lefts++;
    expect(w.height).toBeGreaterThanOrEqual(1.4);
    expect(w.height).toBeLessThanOrEqual(2.6);
    let far = w.breakZ(0) * w.side;
    let [slow, fast] = [Infinity, 0];
    for (let t = 0.5; t < 90; t += 0.5) {
      const now = w.breakZ(t) * w.side;
      const needed = Math.hypot(w.speed, w.peelSpeed(t));
      expect((now - far) / 0.5).toBeGreaterThan(0);
      far = now;
      if (t < w.lasts) [slow, fast] = [Math.min(slow, needed), Math.max(fast, needed)];
      if (t > w.lasts + 4) expect(needed).toBeGreaterThan(11);
    }
    expect(slow).toBeLessThan(8.5);
    expect(fast).toBeLessThan(11);
    expect(fast - slow).toBeGreaterThan(0.4);
    expect(w.lasts).toBeGreaterThan(54);
  }
  expect(wave(0).side).toBe(1);
  expect(lefts).toBeGreaterThan(6);
  expect(lefts).toBeLessThan(28);
});

test('the same seed gives the same water, and nothing breaks far away or long after', () => {
  const [a, b] = [wave(7), wave(7)];
  const [s, t] = [emptySample(), emptySample()];
  for (let i = 0; i < 4000; i++) {
    const time = (i * 0.37) % 400;
    const x = a.crestX(time) + ((i * 7.7) % 120) - 60;
    const p = [x, ((i * 1.3) % 20) - 8, a.breakZ(time) + ((i * 13.1) % 600) - 300] as const;
    a.sample(...p, time, s);
    // Ask the other wave something else in between: what was asked before must not matter.
    b.sample(p[0] + 3, p[1] / 2, p[2] - 9, time + 1, t);
    b.sample(...p, time, t);
    expect(s).toEqual(t);
    for (const value of [s.depth, ...s.normal, ...s.velocity]) expect(Number.isFinite(value)).toBe(true);
    expect(Math.hypot(...s.normal)).toBeCloseTo(1, 6);
    expect(Math.hypot(...s.velocity)).toBeLessThan(40);
  }
});
