// Prints the numbers that describe the ride, and how long a physics step takes here.
import { cpus, platform } from 'node:os';
import { roughRiding, ride, world, DEG, NO_ASSISTS } from '../tests/helpers.ts';

const row = (name: string, value: string) => console.log(name.padEnd(44), value);

{
  const w = ride(world(), 10);
  const { speed, tension, pitch } = w.telemetry;
  row('Steady ride at 8 m/s tow', `${speed.toFixed(2)} m/s, rope ${tension.toFixed(0)} N, nose up ${(pitch * DEG).toFixed(1)} deg`);
}

for (const [name, options] of [
  ['Full carve', {}],
  ['Full carve, assists off', { assists: NO_ASSISTS }],
] as const) {
  const w = world(options);
  let rate = 0;
  let radius = Infinity;
  let lean = 0;
  let heading = 0;
  // Half a second to lean in, then watch how sharply the rider's path bends.
  ride(w, 0.5, () => ({ edge: 1 }));
  const smooth: number[] = [];
  ride(w, 1, () => ({ edge: 1 }), () => {
    const now = Math.atan2(w.boardVel[2], w.boardVel[0]);
    smooth.push(now);
    if (smooth.length > 24) {
      const turn = (now - smooth[smooth.length - 25]) / 0.2;
      if (turn > 0.05) radius = Math.min(radius, w.telemetry.speed / turn);
      rate = Math.max(rate, turn);
    }
    lean = Math.max(lean, w.telemetry.lean);
    heading = Math.max(heading, now);
  });
  row(name, `radius ${radius.toFixed(1)} m, ${(rate * DEG).toFixed(0)} deg/s, lean ${(lean * DEG).toFixed(0)} deg, ${w.mode}`);
}

for (const [name, from] of [['Slide (S and an edge, on the water)', 0], ['Slide (the same, out of a pop)', 0.35]] as const) {
  const slides: number[] = [];
  const w = world();
  ride(w, 4, (t) => (t < from ? { crouch: true } : t < from + 2.5 ? { edge: 1, trim: -1 } : {}), (t) => {
    if (t > from + 1 && t < from + 2.5) slides.push(Math.abs(w.telemetry.slide) * DEG);
  });
  row(name, `holds ${Math.min(...slides).toFixed(0)} to ${Math.max(...slides).toFixed(0)} deg, ${w.mode}`);
}

{
  let best = { height: 0, hold: 0, air: 0 };
  for (let hold = 0.1; hold <= 1; hold += 0.05) {
    const w = world();
    let height = 0;
    let air = 0;
    ride(w, hold + 1.5, (t) => ({ crouch: t < hold }), () => {
      height = Math.max(height, w.telemetry.clearance);
      if (w.telemetry.airborne) air += 1 / 120;
    });
    if (w.mode === 'riding' && height > best.height) best = { height, hold, air };
  }
  row('Best pop', `${(best.height * 100).toFixed(0)} cm under the board, ${best.air.toFixed(2)} s of air, crouch held ${best.hold.toFixed(2)} s`);
}

{
  const w = world();
  let stopped = 0;
  ride(w, 12, () => ({ release: true }), (t) => {
    if (!stopped && Math.hypot(w.riderVel[0], w.riderVel[2]) < 0.5) stopped = t;
  });
  row('Rope let go at 8 m/s', `stopped after ${stopped.toFixed(1)} s and ${w.boardPos[0].toFixed(0)} m, ${w.mode}`);
}

{
  const w = world();
  ride(w, 20, (t) => ({ edge: [0, 1, -1, 0][Math.floor(t) % 4], crouch: Math.floor(t * 2) % 5 === 4 }));
  const { rope, legs, water, air, error } = w.energy;
  const kj = (joules: number) => (joules / 1000).toFixed(1);
  row('Energy over 20 s of carving and popping', `rope ${kj(rope)} kJ, legs ${kj(legs)}, water ${kj(water)}, air ${kj(air)}, unexplained ${error.toFixed(1)} J (${((100 * Math.abs(error)) / rope).toFixed(2)}%)`);
}

{
  const w = world();
  for (const controls of roughRiding(9, 3000)) w.step(controls);
  const times: number[] = [];
  for (const controls of roughRiding(11, 24000)) {
    const restarts = w.restarts;
    const start = performance.now();
    w.step(controls);
    const took = performance.now() - start;
    if (w.restarts === restarts) times.push(took);
  }
  times.sort((a, b) => a - b);
  const at = (share: number) => times[Math.floor(times.length * share)].toFixed(3);
  row('One physics step', `median ${at(0.5)} ms, 95% ${at(0.95)} ms, 99% ${at(0.99)} ms`);
  row('Measured on', `${cpus()[0].model.trim()}, ${platform()}, Node ${process.version}`);
}
