// node scripts/profileFilm.ts — measure the render passes at 1080p, with no hooks in the production build.
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 0, hmr: false } });
const browser = await chromium.launch({
  channel: 'chromium',
  args: process.platform === 'linux' ? ['--ignore-gpu-blocklist', '--use-angle=vulkan'] : [],
});
try {
  await server.listen();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text());
      process.exitCode = 1;
    }
  });
  await page.route('**/measure.html', (route) => route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
  await page.goto(server.resolvedUrls!.local[0] + 'measure.html');
  const result = await page.evaluate(async (entry) => (await import(entry)).profile(), '/scripts/profileScene.ts');
  console.log(result.device);
  console.log('GPU milliseconds by pass (medians), their sum, and mean time between frames (including vsync).');
  console.table(result.samples);
} finally {
  await browser.close();
  await server.close();
}
