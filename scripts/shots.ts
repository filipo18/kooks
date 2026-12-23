// Plays the built game in Chromium with a plan of keys and takes pictures. Build first: npx vite build
// Usage: node scripts/shots.ts <folder> "<plan>" [--ride=jetty/teo/fish] [--rope] [--small] [--from=dist]
// It surfs at The Nursery unless told otherwise. --rope is rope practice, and --from another folder with a build.
// The plan is a list of moments: seconds, then +key to press, -key to let go, or a name for a picture.
//   node scripts/shots.ts test-output/surf "0.5 start; 1 +d; 1.6 -d; 2 climbing"
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';

const [folder, plan] = process.argv.slice(2);
const given = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
const root = `${resolve(given('from') ?? new URL('../dist', import.meta.url).pathname)}/`;
const rope = process.argv.includes('--rope');
const out = resolve(folder);
mkdirSync(out, { recursive: true });
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((request, response) => {
  const file = normalize(new URL(request.url!, 'http://x').pathname).slice(1) || 'index.html';
  try {
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(join(root, file)));
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const gpu = process.platform === 'linux' ? ['--ignore-gpu-blocklist', '--use-angle=vulkan'] : [];
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: gpu });
const size = process.argv.includes('--small') ? { width: 960, height: 540 } : { width: 1280, height: 720 };
const page = await browser.newPage({ viewport: size });
const problems: string[] = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels/.test(m.text()) && problems.push(m.text()));
await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/${rope ? '' : `?ride=${given('ride') ?? 'nursery'}`}`);
await page.waitForTimeout(1000);
if (rope) await page.getByRole('button', { name: 'Rope practice' }).click();
const from = Date.now();
for (const moment of plan.split(';').map((part) => part.trim()).filter(Boolean)) {
  const [when, what] = moment.split(/\s+/);
  await page.waitForTimeout(Math.max(0, from + Number(when) * 1000 - Date.now()));
  if (what[0] === '+') await page.keyboard.down(what.slice(1));
  else if (what[0] === '-') await page.keyboard.up(what.slice(1));
  else {
    await page.screenshot({ path: join(out, `${what}.jpg`), type: 'jpeg', quality: 82 });
    console.log(what.padEnd(16), await page.locator('#speed').textContent(), 'km/h', (await page.locator('#message').textContent()) || '-');
  }
}
console.log(problems.length ? problems : 'no problems');
await browser.close();
server.close();
