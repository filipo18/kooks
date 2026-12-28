import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { RiderId } from '../src/sim/surf/gear.ts';

const source = {
  maya: 'young_caucasian_female/young_lightskinned_female_diffuse.png',
  teo: 'young_caucasian_male2/young_lightskinned_male_diffuse2.png',
  noa: 'young_african_female/young_darkskinned_female_diffuse.png',
  sal: 'old_caucasian_male/old_lightskinned_male_diffuse.png',
};

type Point = { u: [number, number]; p: number; part: number };

/** Clip each triangle at the edge of the garment before sampling the source. */
export async function skinPicture(folder: string, rider: RiderId, points: Point[], index: number[], suit: number[]) {
  const edges: number[][] = [], covered: number[][] = [];
  for (let i = 0; i < index.length; i += 3) {
    const tri = index.slice(i, i + 3).map((j) => points[j]);
    // Skin and outer cloth. The eyes, linings and cord have places of their own.
    if (tri[0].part !== 0 && tri[0].part !== 2) continue;
    const poly: number[] = [], cloth: number[] = [];
    tri.forEach(({ u, p }, k) => {
      const next = tri[(k + 1) % 3];
      const a = suit[p], b = suit[next.p];
      (a <= 0 ? poly : cloth).push(...u);
      if ((a <= 0) !== (b <= 0)) {
        const t = a / (a - b);
        const cut = u.map((x, j) => x + (next.u[j] - x) * t);
        poly.push(...cut);
        cloth.push(...cut);
      }
    });
    if (poly.length) edges.push(poly);
    if (cloth.length) covered.push(cloth);
  }
  const bytes = execFileSync('unzip', ['-p', join(folder, 'system.zip'), 'skins/' + source[rider]], { maxBuffer: 8 << 20 });
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const page = await browser.newPage();
    const encoded = await page.evaluate(async ({ png, rider, edges, covered }) => {
      const size = 2048;
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = new OffscreenCanvas(size, size);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const contours = (polys: number[][]) => {
        const path = new Path2D();
        for (const poly of polys) {
          path.moveTo(size * poly[0], size * (1 - poly[1]));
          for (let j = 2; j < poly.length; j += 2) path.lineTo(size * poly[j], size * (1 - poly[j + 1]));
          path.closePath();
        }
        return path;
      };
      // Leave a margin outside UV cuts so filtering cannot carry the plain tone onto the neck.
      const visible = contours(edges);
      ctx.lineWidth = 12;
      ctx.lineJoin = 'round';
      ctx.fill(visible);
      ctx.stroke(visible);
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(image, 0, 0);
      // One even skin tone under the clothes and between the cuts, the same as `source` in suit.ts.
      // Any other colour would bleed into the blurred copy and draw a pale line along each cut.
      ctx.fillStyle = ({ maya: '#e3c2a8', teo: '#d9ad91', noa: '#663d2b', sal: '#e6b891' })[rider];
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillRect(0, 0, size, size);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fill(contours(covered));
      const result = await canvas.convertToBlob({ type: 'image/webp', quality: 0.94 });
      return new Promise<string>((resolve) => {
        const file = new FileReader();
        file.onload = () => resolve(String(file.result).split(',')[1]);
        file.readAsDataURL(result);
      });
    }, { png: bytes.toString('base64'), rider, edges, covered });
    writeFileSync(new URL(`../src/render/body/${rider}.webp`, import.meta.url), Buffer.from(encoded, 'base64'));
  } finally {
    await browser.close();
  }
}
