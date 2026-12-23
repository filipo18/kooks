import { lightWave } from '../src/app/waves.ts';
import { theBody } from '../src/render/body/bodyFile.ts';
import { CardTimer } from '../src/render/cardTimer.ts';
import { emptyPose, readPose } from '../src/render/pose.ts';
import { View } from '../src/render/view.ts';
import { neutralControls } from '../src/sim/controls.ts';
import { World } from '../src/sim/world.ts';

const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
const round = (n: number) => Number(n.toFixed(2));

/** Draw the same 60 Hz trajectory at each detail level, regardless of how quickly the machine draws it. */
export async function profile() {
  const sheet = lightWave(0);
  const { wave } = sheet;
  const surf = () => new World({ switches: { surf: true }, wave });
  const view = new View(document.querySelector('canvas')!, surf().tuning, true);
  await theBody();
  const gl = view.renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const device = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  const samples: Record<string, Record<string, number>> = {};
  const keys = neutralControls();
  const pose = emptyPose();
  const scenes = ['face', 'barrel', 'rope'] as const;
  let restart = 0;
  for (const scene of scenes) {
    for (const light of [false, true]) {
      const rope = scene === 'rope';
      const world = rope ? new World() : surf();
      if (rope && !light) view.rebuild(world.tuning, false);
      view.lighter(light);
      world.restarts = ++restart;
      const timer = new CardTimer(view.renderer);
      let start = 0;
      for (let i = -48; i < 96; i++) {
        const now = await frame();
        if (i === 0) {
          start = now;
          view.film.timer = timer;
        }
        world.step(keys);
        world.step(keys);
        readPose(world, pose);
        // Stress the moving curtain and mist from the gameplay camera. This tests the renderer, not a successful ride.
        if (scene === 'barrel') {
          const x = wave.crestX(pose.time) + 0.9;
          const z = wave.breakZ(pose.time) - 4 * wave.side;
          pose.riderPos = [x, 0.9, z];
          pose.boardPos = [x, 0.32, z];
          pose.boardVel = [wave.speed, 0, wave.peelSpeed(pose.time) * wave.side];
          if (wave.barrelAt(...pose.riderPos, pose.time) < 0.9) throw new Error('The timing fixture missed the barrel');
        }
        if (!rope) view.prepare(sheet);
        view.render(pose, 1 / 60);
      }
      const elapsed = (await frame()) - start;
      view.film.timer = null;
      timer.collect();
      const times = timer.middles();
      if (!times.film) throw new Error('No GPU timings. Check support for EXT_disjoint_timer_query_webgl2.');
      samples[scene + (light ? ' low' : ' high')] = {
        ...Object.fromEntries(Object.entries(times).map(([key, ms]) => [key, round(ms)])),
        sum: round(Object.values(times).reduce((a, b) => a + b, 0)),
        frame: round(elapsed / 96),
      };
    }
  }
  return { device, samples };
}
