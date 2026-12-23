// Plays the built game in a real browser with scripted keys, takes screenshots and reports errors and speed.
// Usage: node scripts/playtest.ts [chromium|firefox|webkit] [--show] [--quick] [--uncapped] [--from=<build folder>]
// --quick skips the speed measurement. --uncapped lets Chromium draw as fast as it can, to see how much room is left.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import * as playwright from 'playwright';

const name = (['firefox', 'webkit'].find((b) => process.argv.includes(b)) ?? 'chromium') as 'chromium' | 'firefox' | 'webkit';
const show = process.argv.includes('--show');
const quick = process.argv.includes('--quick');
const from = process.argv.find((a) => a.startsWith('--from='))?.slice(7) ?? 'dist';
const root = new URL(`../${from}/`, import.meta.url).pathname;
const out = new URL('../test-output/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

// Served from a subfolder, the way a plain web host might.
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url!, 'http://x').pathname);
  if (!path.startsWith('/games/kooks/')) return void response.writeHead(404).end();
  const file = path.slice('/games/kooks/'.length) || 'index.html';
  try {
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(join(root, file)));
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const port = (server.address() as { port: number }).port;

// Without these, Chromium with no window on Linux draws on the processor instead of the graphics card.
const gpu = process.platform === 'linux' ? ['--ignore-gpu-blocklist', '--use-angle=gl-egl'] : [];
if (process.argv.includes('--uncapped')) gpu.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
const browser = await playwright[name].launch(name === 'chromium' ? { headless: !show, channel: 'chromium', args: gpu } : { headless: !show });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const problems: string[] = [];
page.on('console', (m) => {
  // Screenshots make the graphics card wait, and the last check drops it on purpose. Chromium warns about both.
  if (['error', 'warning'].includes(m.type()) && !/GPU stall due to ReadPixels|CONTEXT_LOST_WEBGL/.test(m.text())) problems.push(`${m.type()}: ${m.text()}`);
});
page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
// Going to another beach cancels the sky that was still on its way.
page.on('requestfailed', (r) => r.failure()?.errorText !== 'net::ERR_ABORTED' && problems.push(`request failed: ${r.url()}`));
const outside: string[] = [];
page.on('request', (r) => !r.url().startsWith(`http://127.0.0.1:${port}/`) && !/^(data|blob):/.test(r.url()) && outside.push(r.url()));

const text = (id: string) => page.locator(id).evaluate((el) => el.textContent ?? '');
const shot = (file: string) => page.screenshot({ path: join(out, `${name}-${file}.png`) });
const wait = (ms: number) => page.waitForTimeout(ms);
const hold = async (keys: string[], ms: number, during?: string) => {
  for (const key of keys) await page.keyboard.down(key);
  await wait(ms);
  if (during) await shot(during);
  for (const key of keys) await page.keyboard.up(key);
};
const note = async (what: string) => console.log(what.padEnd(26), `${await text('#speed')} km/h`, '|', (await text('#pull')).trim(), '|', await text('#message') || '-');

await page.goto(`http://127.0.0.1:${port}/games/kooks/`);
await wait(1500);
await shot('0-start');
const card = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'no WebGL2';
});
console.log(`${name} ${browser.version()}, drawing with ${card}`);

await page.getByRole('button', { name: 'Rope practice' }).click();
await wait(1500);
await shot('1-steady');
await note('steady');
await hold(['d'], 1300, '2-carve-right');
await note('carve right');
await hold(['a'], 1300, '3-carve-left');
await note('carve left');
await wait(1500);
await hold([' '], 400);
await wait(260);
await shot('4-pop');
await note('pop');
await wait(1200);
await hold(['d', 's'], 1500, '5-slide');
await note('slide');
await wait(1500);
await hold(['ArrowUp'], 1500);
await note('tow faster');
await hold(['d', 'w', ' ', 'ArrowUp'], 800);
await note('four keys at once');

if (!quick) {
  await page.keyboard.press('r');
  await wait(400);
  const frames = await page.evaluate(async () => {
    const times: number[] = [];
    const first = performance.now();
    let last = first;
    return new Promise<number[]>((done) => {
      const tick = (now: number) => {
        times.push(now - last);
        last = now;
        if (times.length < 900 || now - first < 6000) requestAnimationFrame(tick);
        else done(times.slice(5));
      };
      requestAnimationFrame(tick);
    });
  });
  const average = frames.reduce((sum, f) => sum + f, 0) / frames.length;
  frames.sort((a, b) => a - b);
  const at = (share: number) => frames[Math.floor(frames.length * share)].toFixed(1);
  // Uncapped frames arrive in bunches, so only their average means anything.
  if (process.argv.includes('--uncapped')) console.log(`frames: average ${average.toFixed(2)} ms`);
  else console.log(`frames: median ${at(0.5)} ms, 95% ${at(0.95)} ms, over 20 ms ${((100 * frames.filter((f) => f > 20).length) / frames.length).toFixed(1)}%`);
}
console.log((await text('#meter')).replace(/\n/g, ' | '));

await page.keyboard.press('t');
await wait(200);
await shot('6-tuning');
await page.keyboard.press('t');
await page.keyboard.press('x');
await wait(6500);
await shot('7-stopped');
await note('rope let go');
await page.keyboard.press('r');
await wait(700);
await note('restarted');

// Losing focus must pause and let go of every key.
await page.keyboard.down('d');
await wait(200);
await page.evaluate(() => window.dispatchEvent(new Event('blur')));
await wait(200);
console.log('after losing focus:', await page.evaluate(() => document.body.dataset.state), '|', await text('#menu h2'));
await shot('8-paused');
await page.keyboard.up('d');
await page.keyboard.press('Enter');
await wait(500);
await note('carried on');

// If the graphics card drops the page, the game must say so and stay stopped.
await page.evaluate(() => (document.querySelector('#view') as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
await wait(200);
await page.keyboard.press('Enter');
await wait(200);
console.log('after losing the graphics card:', await page.evaluate(() => document.body.dataset.state), '|', (await text('#broken')).trim());
console.log('page scrolled by', await page.evaluate(() => window.scrollY), 'px');
console.log('requests to other sites:', outside.length ? outside : 'none');
console.log('problems:', problems.length ? problems : 'none');
await browser.close();
server.close();
process.exitCode = problems.length || outside.length ? 1 : 0;
