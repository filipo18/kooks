// Takes pictures of the lab page. Start it first: npx vite --port 4199 --strictPort
// Usage: node lab/look/shoot.ts <folder> <view[,view]> ["other=address&parts=here"] [name]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [folder, views, query = '', name = ''] = process.argv.slice(2);
mkdirSync(folder, { recursive: true });
const gpu = process.platform === 'linux' ? ['--ignore-gpu-blocklist', '--use-angle=gl-egl'] : [];
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: gpu });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text()) && console.log(m.type(), m.text().slice(0, 3000)));
page.on('pageerror', (e) => console.log('exception', e.message));
for (const view of views.split(',')) {
  await page.goto(`http://127.0.0.1:${process.env.PORT ?? 4199}/lab/look/index.html?bare&speed=0&view=${view}&${query}`);
  await page.waitForFunction(() => 'lab' in window, undefined, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(folder, `${view}${name}.png`) });
}
await browser.close();
