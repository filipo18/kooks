// Measures what the lab page costs on the graphics card's own clock, at 1920 x 1080 (or SIZE=1280x720), in about a minute.
// Start the page first: npx vite --port 4199 --strictPort
// Usage: node lab/look/measure.ts "view=surfer" "view=surfer&off=GLOW" ...   Each address is measured in turn, twice.
import { execSync } from 'node:child_process';
import { chromium } from 'playwright';

const cases = process.argv.slice(2);
const [width, height] = (process.env.SIZE ?? '1920x1080').split('x').map(Number);
const gpu = process.platform === 'linux' ? ['--ignore-gpu-blocklist', '--use-angle=gl-egl'] : [];
const card = () => {
  try {
    return execSync('nvidia-smi --query-gpu=utilization.gpu,clocks.gr,temperature.gpu --format=csv,noheader').toString().trim();
  } catch {
    return 'unknown';
  }
};
// Someone else's work on the card would end up in the numbers.
for (let i = 0; i < 8 && Number.parseInt(card()) > 5; i++) await new Promise((done) => setTimeout(done, 1000));
console.log('card before:', card());
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: [...gpu, '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void browser.close().then(() => process.exit(1)));
const page = await browser.newPage({ viewport: { width, height } });
type Costs = Record<string, number>;
const total = (c: Costs) => Object.values(c).reduce((a, b) => a + b, 0);
const seen = new Map<string, Costs[]>();
for (let round = 0; round < 2; round++) {
  for (const query of cases) {
    await page.goto(`http://127.0.0.1:${process.env.PORT ?? 4199}/lab/look/index.html?bare&speed=1&${query}`);
    await page.waitForFunction(() => 'lab' in window, undefined, { timeout: 60_000 });
    // The first frames build shaders and wake the card up. Then 100 frames, always from the same moment of the wave.
    const costs = await page.evaluate(async () => {
      const { lab } = window as unknown as { lab: { at(t: number): void; timer: { times: Map<string, number[]>; middles(): Costs } } };
      const frames = async (n: number) => {
        lab.timer.times.clear();
        while ((lab.timer.times.get('camera')?.length ?? 0) < n) await new Promise((done) => setTimeout(done, 30));
      };
      await frames(50);
      lab.at(3);
      await frames(100);
      return lab.timer.middles();
    });
    seen.set(query, [...(seen.get(query) ?? []), costs]);
  }
}
console.log('card after:', card());
for (const [query, rounds] of seen) {
  const parts = Object.keys(rounds[0]).map((k) => `${k} ${rounds.map((r) => r[k].toFixed(2)).join('/')}`);
  console.log(`${query || 'default'}: ${rounds.map((r) => total(r).toFixed(2)).join('/')} ms (${parts.join(', ')})`);
}
await browser.close();
