// Makes the sky the game ships from a photographed one. It takes the photo's sun out, turns the sky so that spot stands
// where the game's own sun is, and packs it into two small pictures. See docs/look-target.md for where the photo is from.
// Usage: node scripts/makeSky.ts <photo.hdr> [place] [quality]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { BREAK_IDS, type BreakId } from '../src/sim/surf/breaks.ts';
import { shore } from '../src/render/sky/shore.ts';
import { daylight } from '../src/render/sun.ts';

const [file, name, quality = '0.93'] = process.argv.slice(2);
const place = (name || null) as BreakId | null;
if (place && !BREAK_IDS.includes(place)) throw new Error('Unknown break');
const { sun } = daylight(place);
const folder = 'src/render/sky' + (place && place !== 'jetty' ? '/' + place : '');
const WIDE = 4096;
const TALL = 1024;
/** The small picture: how bright each part of the sky is, so the large one only has to hold the detail. */
const GAIN_WIDE = 128;
const GAIN_TALL = 32;
/** Mean light of the sky, in the game's units (20 000 cd/m2), straight up being worth the most. */
const LIGHT = place === 'widow' ? 0.16 : place === 'nursery' ? 0.31 : place === 'point' ? 0.225 : 0.27;
/** Nothing in the sky but the sun is brighter than this many times the mean. */
const BRIGHTEST = 7;
/** How far the green of blue sky is brought up towards its blue. */
const PURPLE = 0.17;

function read(path: string): { data: Float32Array; wide: number; tall: number } {
  const bytes = readFileSync(path);
  let at = bytes.indexOf('\n\n') + 2;
  const end = bytes.indexOf('\n', at);
  const [, tall, , wide] = bytes.toString('latin1', at, end).split(' ').map(Number);
  at = end + 1;
  const data = new Float32Array(wide * tall * 3);
  const line = new Uint8Array(wide * 4);
  for (let y = 0; y < tall; y++) {
    if (bytes[at] !== 2 || bytes[at + 1] !== 2) throw new Error('Only the usual packed kind of .hdr is read');
    at += 4;
    for (let part = 0; part < 4; part++) {
      for (let x = 0; x < wide;) {
        const count = bytes[at++];
        if (count > 128) {
          line.fill(bytes[at++], part * wide + x, part * wide + x + count - 128);
          x += count - 128;
        } else {
          line.set(bytes.subarray(at, at + count), part * wide + x);
          at += count;
          x += count;
        }
      }
    }
    for (let x = 0; x < wide; x++) {
      const scale = line[3 * wide + x] ? 2 ** (line[3 * wide + x] - 136) : 0;
      for (let k = 0; k < 3; k++) data[(y * wide + x) * 3 + k] = line[k * wide + x] * scale;
    }
  }
  return { data, wide, tall };
}

const { data, wide, tall } = read(file);
const bright = (r: number, g: number, b: number) => 0.21 * r + 0.72 * g + 0.07 * b;

// The sun is where the light is strongest, evened out over a few pixels.
let [most, sunX, sunY] = [0, 0, 0];
for (let y = 4; y < tall / 2; y += 2) {
  for (let x = 4; x < wide - 4; x += 2) {
    let sum = 0;
    for (let j = -4; j <= 4; j += 2) for (let i = -4; i <= 4; i += 2) {
      const at = ((y + j) * wide + x + i) * 3;
      sum += bright(data[at], data[at + 1], data[at + 2]);
    }
    if (sum > most) [most, sunX, sunY] = [sum, x, y];
  }
}
const photoUp = Math.PI * (0.5 - sunY / tall);
const ourUp = Math.asin(sun[1]);
const ourRound = Math.atan2(sun[2], sun[0]);
console.log(`the photo's sun stands ${((photoUp * 180) / Math.PI).toFixed(1)} degrees high, ours ${((ourUp * 180) / Math.PI).toFixed(1)}`);

const sample = (x: number, y: number, k: number) => {
  const [x0, y0] = [Math.floor(x), Math.max(0, Math.min(tall - 2, Math.floor(y)))];
  const [fx, fy] = [x - x0, Math.min(1, Math.max(0, y - y0))];
  const at = (i: number, j: number) => data[((y0 + j) * wide + ((((x0 + i) % wide) + wide) % wide)) * 3 + k];
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
};
const sky = new Float32Array(WIDE * TALL * 3);
let [sum, weight] = [0, 0];
for (let y = 0; y < TALL; y++) {
  // Rows are squeezed towards the horizon, as the game's shaders read them. Row 0 is the horizon.
  const up = (((y + 0.5) / TALL) ** 2 * Math.PI) / 2;
  // The photo's sky is drawn out or pressed together so that its sun ends up as high as ours.
  const there = up < ourUp ? (up / ourUp) * photoUp : photoUp + ((up - ourUp) / (Math.PI / 2 - ourUp)) * (Math.PI / 2 - photoUp);
  for (let x = 0; x < WIDE; x++) {
    const round = ((x + 0.5) / WIDE - 0.5) * 2 * Math.PI;
    for (let k = 0; k < 3; k++) sky[(y * WIDE + x) * 3 + k] = sample(sunX + ((round - ourRound) / (2 * Math.PI)) * wide, (0.5 - there / Math.PI) * tall - 0.5, k);
  }
  const share = Math.cos(up) * Math.sin(up) * ((y + 0.5) / TALL);
  for (let x = 0; x < WIDE; x++) {
    const o = (y * WIDE + x) * 3;
    sum += share * Math.min(4, bright(sky[o], sky[o + 1], sky[o + 2]));
    weight += share;
  }
}
const scale = LIGHT / (sum / weight);
let over = 0;
for (let i = 0; i < sky.length; i += 3) {
  const light = bright(sky[i], sky[i + 1], sky[i + 2]) * scale;
  const knee = LIGHT * BRIGHTEST * 0.5;
  // The sun, and the glare round it, bend over into the brightness of a sunlit cloud.
  const kept = light < knee ? light : knee * (2 - knee / light);
  if (light > knee * 2) over++;
  for (let k = 0; k < 3; k++) sky[i + k] = Math.max(0, sky[i + k] * scale * (light > 0 ? kept / light : 1));
  // The camera saw clear sky a little purple. Clouds, being grey, stay as they are.
  sky[i + 1] += PURPLE * Math.max(0, sky[i + 2] - sky[i + 1]);
}
console.log(`${((100 * over) / (WIDE * TALL)).toFixed(2)}% was taken for sun`);

// The break in the storm stays bright while the cloud base darkens. Late sun warms even the shaded clouds.
if (place && place !== 'jetty') {
  const warmth = { point: [1.32, 0.88, 0.62], nursery: [1.09, 1, 0.98], shelf: [0.85, 1.03, 1.15], widow: [0.83, 0.96, 1.05], lofoten: [1, 1, 1], aurora: [1, 1, 1] }[place];
  for (let i = 0; i < sky.length; i += 3) {
    const contrast = place === 'widow' ? Math.min(1.7, (bright(sky[i], sky[i + 1], sky[i + 2]) / LIGHT) ** 1.35) : 1;
    for (let k = 0; k < 3; k++) sky[i + k] *= warmth[k] * contrast;
  }
  if (place !== 'lofoten') shore(sky, WIDE, TALL, place);
}

// The brightest colour near each spot, a little wider than one square of the small picture.
const gain = new Float32Array(GAIN_WIDE * GAIN_TALL);
const [bw, bt] = [WIDE / GAIN_WIDE, TALL / GAIN_TALL];
for (let y = 0; y < TALL; y++) {
  for (let x = 0; x < WIDE; x++) {
    const o = (y * WIDE + x) * 3;
    const top = Math.max(sky[o], sky[o + 1], sky[o + 2]);
    const [gx, gy] = [Math.floor(x / bw - 0.5), Math.floor(y / bt - 0.5)];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const g = Math.min(GAIN_TALL - 1, Math.max(0, gy + j)) * GAIN_WIDE + ((gx + i + GAIN_WIDE) % GAIN_WIDE);
      gain[g] = Math.max(gain[g], top);
    }
  }
}
// Kept as 8 bits over 8 doublings, from 1/64 up to 4.
const code = gain.map((v) => Math.min(255, Math.max(1, Math.ceil(((Math.log2(Math.max(v, 1e-6)) + 6) / 8) * 255))));
const gainAt = (x: number, y: number) => {
  const [gx, gy] = [(x + 0.5) / bw - 0.5, Math.min(GAIN_TALL - 1, Math.max(0, (y + 0.5) / bt - 0.5))];
  const [x0, y0] = [Math.floor(gx), Math.min(GAIN_TALL - 2, Math.floor(gy))];
  const at = (i: number, j: number) => code[(y0 + j) * GAIN_WIDE + ((x0 + i + GAIN_WIDE) % GAIN_WIDE)];
  const [fx, fy] = [gx - x0, gy - y0];
  return 2 ** ((((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy) / 255) * 8 - 6);
};
const picture = Buffer.alloc(WIDE * TALL * 4, 255);
const small = Buffer.alloc(GAIN_WIDE * GAIN_TALL * 4, 255);
for (let y = 0; y < TALL; y++) for (let x = 0; x < WIDE; x++) {
  const [from, to, g] = [(y * WIDE + x) * 3, ((TALL - 1 - y) * WIDE + x) * 4, gainAt(x, y)];
  for (let k = 0; k < 3; k++) {
    const v = Math.min(1, sky[from + k] / g);
    picture[to + k] = Math.round(255 * (v < 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  }
}
for (let y = 0; y < GAIN_TALL; y++) for (let x = 0; x < GAIN_WIDE; x++) small.fill(code[y * GAIN_WIDE + x], ((GAIN_TALL - 1 - y) * GAIN_WIDE + x) * 4, ((GAIN_TALL - 1 - y) * GAIN_WIDE + x) * 4 + 3);

mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const page = await browser.newPage();
const pack = async (pixels: Buffer, w: number, h: number, type: string) => Buffer.from(await page.evaluate(async ([text, w, h, type, quality]) => {
  const bytes = Uint8ClampedArray.from(atob(text), (c) => c.charCodeAt(0));
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d')!.putImageData(new ImageData(bytes, w, h), 0, 0);
  const packed = new Uint8Array(await (await canvas.convertToBlob({ type, quality })).arrayBuffer());
  let out = '';
  for (let i = 0; i < packed.length; i += 8192) out += String.fromCharCode(...packed.subarray(i, i + 8192));
  return btoa(out);
}, [pixels.toString('base64'), w, h, type, Number(quality)] as const), 'base64');
const large = await pack(picture, WIDE, TALL, 'image/webp');
const tiny = await pack(small, GAIN_WIDE, GAIN_TALL, 'image/png');
writeFileSync(`${folder}/sky.webp`, large);
writeFileSync(`${folder}/light.png`, tiny);
console.log(`sky.webp ${(large.length / 1e6).toFixed(2)} MB, light.png ${(tiny.length / 1e3).toFixed(1)} kB`);
await browser.close();
