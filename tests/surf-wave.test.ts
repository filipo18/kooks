import { expect, test } from 'vitest';
import type { BreakingWave } from '../src/sim/surf/breakWave.ts';
import { makeWave } from '../src/sim/surf/wave.ts';
import { emptySample } from '../src/sim/water.ts';
import { World } from '../src/sim/world.ts';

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
    const { floor } = w as unknown as { floor: { under: number } };
    let hidden = 0;
    for (const { p, time } of spots(w, -40, 60, 0, w.table.columns - 1.01, 3000)) {
      w.sample(...p, time, s);
      // Where the lip reaches down into the water in front, its edge is under water.
      if (s.depth > 0.002 && p[1] < 0.1 * w.height && floor.under > -1e-6) hidden++;
      else expect(Math.abs(s.depth)).toBeLessThan(0.002);
    }
    expect(hidden).toBeLessThan(60);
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
      if (t > w.lasts + 4) expect(w.peelSpeed(t)).toBeGreaterThan(1.3 * w.speed);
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
    // Shorter only in the middle of a thin sheet of water.
    expect(Math.hypot(...s.normal)).toBeLessThan(1 + 1e-6);
    expect(Math.hypot(...s.velocity)).toBeLessThan(40);
  }
});

/** Where a spot lies in the drawn cross-section: how far from any line of it, and how many layers of water it is under. */
function drawnThere(w: BreakingWave, from: number, x: number, y: number): { away: number; layers: number } {
  const { data, columns, spacing, from: first } = w.table;
  const row = Math.floor((from - first) / spacing);
  const share = (from - first) / spacing - row;
  const at = (c: number, k: number) => data[(row * columns + c) * 4 + k] * (1 - share) + data[((row + 1) * columns + c) * 4 + k] * share;
  let [away, layers] = [Infinity, 0];
  for (let c = 1; c < columns; c++) {
    const [x0, y0, ex, ey] = [at(c - 1, 0), at(c - 1, 1), at(c, 0) - at(c - 1, 0), at(c, 1) - at(c - 1, 1)];
    const t = Math.max(0, Math.min(1, ((x - x0) * ex + (y - y0) * ey) / (ex * ex + ey * ey)));
    away = Math.min(away, Math.hypot(x - x0 - t * ex, y - y0 - t * ey));
    if ((x0 > x) !== (x0 + ex > x) && y < y0 + ((x - x0) / ex) * ey) layers += ex < 0 ? 1 : -1;
  }
  return { away, layers };
}

test('in and around the lip, water is water and air is air', () => {
  const s = emptySample();
  for (const seed of [0, 1, 7, 8, 16, 17, 18]) {
    const w = wave(seed);
    for (let i = 0; i < 4000; i++) {
      const time = i % 4 ? 20 : w.lasts + 4;
      const from = (-6.8 + 8.2 * ((i * 0.7548777) % 1)) * w.height;
      const x = (-0.4 + 2 * ((i * 0.5698403) % 1)) * w.height;
      const y = (-0.15 + 1.4 * ((i * 0.6180340) % 1)) * w.height;
      const { away, layers } = drawnThere(w, from, x, y);
      if (away < 0.004) continue;
      w.sample(w.crestX(time) + x, y, w.breakZ(time) + w.side * from, time, s);
      expect(s.depth > 0).toBe(layers > 0);
      // Never deeper than the nearest line. Low down, that line can itself be under water.
      if (layers === 1 && from < 1 && y > 0.3 * w.height) expect(Math.abs(s.depth)).toBeLessThan(away + 0.002);
    }
  }
});

test('the push and the speed of the water change smoothly through the lip, at the close-out too', () => {
  const [s, t] = [emptySample(), emptySample()];
  const step = 0.0001;
  for (const seed of [0, 1, 7, 8, 16, 17, 18]) {
    const w = wave(seed);
    for (let i = 0; i < 6000; i++) {
      const time = i % 4 ? 46 : w.lasts + 4;
      const p = [
        w.crestX(time) + (0.1 + 1.3 * ((i * 0.5698403) % 1)) * w.height,
        (0.1 + 1.1 * ((i * 0.6180340) % 1)) * w.height,
        w.breakZ(time) + w.side * (-3.5 + 3.8 * ((i * 0.7548777) % 1)) * w.height,
      ] as const;
      w.sample(...p, time, s);
      // Nothing presses on the board in the first millimetres.
      if (s.depth < 0.004) continue;
      expect(Math.hypot(...s.velocity)).toBeLessThan(20);
      for (const [x, y, z] of [[step, 0, 0], [0, step, 0], [0, 0, step]]) {
        w.sample(p[0] + x, p[1] + y, p[2] + z, time, t);
        const change = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        expect(Math.abs(s.depth - t.depth)).toBeLessThan(0.0005);
        expect(change(s.velocity, t.velocity)).toBeLessThan(0.1);
        expect(change(s.normal, t.normal)).toBeLessThan(0.05);
      }
    }
  }
});

test('water in the lip goes with the lip as it is drawn', () => {
  const s = emptySample();
  for (const seed of [0, 1, 17]) {
    const w = wave(seed);
    const { data, columns, spacing, from: first, start } = w.table;
    const through: number[] = [];
    // From the first throw until it is about to land.
    for (const { p: [, , z], time } of spots(w, -0.9 * w.height, 0, 0, 1, 3000)) {
      const from = (z - w.breakZ(time)) * w.side;
      const c = start.roof + Math.floor(through.length * 7.3) % (start.top - start.roof);
      const p = onSheet(w, from, c + 0.5, time);
      const i = (Math.floor((from - first) / spacing) * columns + c) * 4;
      const j = i + columns * 4;
      const share = (from - first) / spacing - Math.floor((from - first) / spacing);
      const [ex, ey] = [0, 1].map((k) => (data[i + 4 + k] - data[i + k]) * (1 - share) + (data[j + 4 + k] - data[j + k]) * share);
      const [sx, sy] = [0, 1].map((k) => (data[j + k] - data[i + k] + data[j + 4 + k] - data[i + 4 + k]) / 2 / spacing);
      const size = Math.hypot(ex, ey);
      const lean = -(ey * sx - ex * sy) / size;
      w.sample(...p, time, s);
      const out = ((s.velocity[0] - w.speed) * ey - s.velocity[1] * ex) / size + lean * (s.velocity[2] * w.side - w.peelSpeed(time));
      through.push(Math.abs(out) / Math.hypot(1, lean));
    }
    through.sort((a, b) => a - b);
    expect(through[Math.floor(through.length * 0.99)]).toBeLessThan(0.5);
    expect(through[through.length - 1]).toBeLessThan(1.2);
  }
});

test('a ride begun later is the very same ride', () => {
  const ride = (wait: number) => {
    const world = new World({ switches: { surf: true }, seed: 2 });
    for (let i = 0; i < wait * 120; i++) world.step();
    world.restart();
    let steps = 0;
    while (world.mode === 'riding' && steps < 120 * 30) {
      world.step();
      steps++;
    }
    return [steps, ...world.boardPos, ...world.riderVel];
  };
  const first = ride(0);
  ride(5).forEach((value, i) => expect(value).toBeCloseTo(first[i], 9));
});

test('far in front and far behind, the sea is level, and the wave joins it without a step', () => {
  const [s, t] = [emptySample(), emptySample()];
  for (const seed of SEEDS) {
    const w = wave(seed);
    for (const time of [0, 20, 60]) {
      for (const from of [-60, -5, 0, 20, 90]) {
        const z = w.breakZ(time) + w.side * from;
        for (const ahead of [-400, -80, 60, 500]) {
          w.sample(w.crestX(time) + ahead, -0.3, z, time, s);
          expect(s).toEqual({ depth: 0.3, normal: [0, 1, 0], velocity: [0, 0, 0] });
        }
        const { data, columns } = w.table;
        for (const end of [data[0], data[(columns - 1) * 4]]) {
          w.sample(w.crestX(time) + end - 0.001, -0.02, z, time, s);
          w.sample(w.crestX(time) + end + 0.001, -0.02, z, time, t);
          expect(Math.abs(s.depth - t.depth)).toBeLessThan(0.0005);
          expect(turned(s.normal, t.normal)).toBeLessThan(0.5);
          s.velocity.forEach((value, i) => expect(Math.abs(value - t.velocity[i])).toBeLessThan(0.05));
        }
      }
    }
  }
});

test('the first look at a part of the wave is as cheap as the next', () => {
  const s = emptySample();
  let best = Infinity;
  for (let seed = 0; seed < 8; seed++) {
    const w = wave(seed);
    const from = performance.now();
    for (let i = 0; i < 400; i++) w.sample(w.crestX(1) - 1 + (i % 40) * 0.1, Math.floor(i / 40) * 0.25, w.breakZ(1) - 4 + (i % 7) * 0.2, 1, s);
    best = Math.min(best, performance.now() - from);
  }
  // It took about 1 ms when every new place had to be worked out first. Aim 0.15, with room for a busy computer.
  expect(best).toBeLessThan(0.6);
});

test('at a steady 7.7 m/s, no wave runs away from the rider or is left far behind', () => {
  for (let seed = 0; seed <= 30; seed++) {
    const w = wave(seed);
    let lead = 0;
    for (let t = 0; t < w.lasts; t += 0.05) {
      lead += (Math.sqrt(7.7 ** 2 - w.speed ** 2) - w.peelSpeed(t)) * 0.05;
      expect(Math.abs(lead)).toBeLessThan(45);
    }
  }
});

test('the lip reaches the water on every wave', () => {
  for (let seed = 0; seed < 60; seed++) {
    const w = wave(seed);
    const { data, columns, spacing, from, start } = w.table;
    for (const s of [-1.6, -2, -2.5, -3]) {
      const row = Math.round((s * w.height - from) / spacing) * columns;
      let edge = start.edge;
      for (let c = start.edge; c < start.top; c++) if (data[(row + c) * 4 + 1] < data[(row + edge) * 4 + 1]) edge = c;
      const [x, y] = [data[(row + edge) * 4], data[(row + edge) * 4 + 1]];
      let c = 0;
      while (data[(row + c + 1) * 4] > x) c++;
      expect(y).toBeLessThan(data[(row + c + 1) * 4 + 1] + 0.005);
    }
  }
});
