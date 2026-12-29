// node scripts/makeLofoten.ts
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { hash, noise } from '../src/render/sky/shore.ts';
import { daylight } from '../src/render/sun.ts';
import { ridges, skyline } from './lofoten.ts';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const n = (x: number, y: number) => noise(x, y) - 0.5;
const scale = 36;
const width = 360 * scale, height = 24 * scale;
const pixels = new Uint8ClampedArray(width * height * 4);

// In each channel, white would return all the incident light. Alpha identifies distance and material.
function put(x: number, y: number, air: number, sky: number, sun: number, moon: number) {
  if (y < 0 || y >= height) return;
  const at = (y * width + x) * 4;
  pixels[at] = 255 * Math.sqrt(sun);
  pixels[at + 1] = 255 * Math.sqrt(sky);
  pixels[at + 2] = 255 * Math.sqrt(moon);
  pixels[at + 3] = air;
}

function mountains(line: number[], layer: number) {
  const depth = 1024;
  const field = new Float32Array(depth * width);
  const index = (x: number, z: number) => z * width + x;
  const offset = layer * 1371 - 10 * scale;
  const from = (line[0] + 190) * scale, to = (line.at(-2)! + 190) * scale;
  const outline = Float32Array.from({ length: width }, (_, x) => skyline(line, x / scale - 190) * scale);
  const round = outline.map((_, x) => {
    let sum = 0;
    for (let i = -30; i <= 30; i++) sum += (31 - Math.abs(i)) * (outline[x + i] ?? 0);
    return sum / 961;
  });

  // Section through the granite, from the back of the crest towards the viewer. The near side
  // breaks into long buttresses. Talus spreads across the bottom and buries their feet.
  for (let x = from; x < to; x++) {
    const u = x + offset;
    const top = outline[x];
    const slope = 1.03 + 0.85 * n(u / 210, 8);
    const foot = layer === 2 ? Math.min(top * 0.39, 78 + 48 * n(u / 147, 6)) : 0;
    const crest = 125 + 74 * n(u / 211, 3) + 18 * n(u / 45, 7);
    for (let z = 0; z < depth; z++) {
      const d = z - crest;
      if (d > top * 1.6 + 110) break;
      const v = z + layer * 1371;
      const s = u + d * (1.15 * n(u / 380, 9) + 0.23) + 33 * n(u / 95, v / 140) + 6 * n(u / 27, v / 31);
      // Away from the crest each arete wanders and rounds off, or it would fall as a ruled line.
      const away = smooth(Math.abs(d) / 130);
      const bend = away * (190 * n(u / 260, v / 105) + 70 * n(u / 90, v / 41) + 22 * n(u / 30, v / 15));
      const at = Math.min(to, Math.max(from, Math.round(x + bend)));
      const body = top + (round[at] - top) * away;
      let cut = 0;
      for (let size = 85; size > 1; size *= 0.49) {
        const fracture = n(s / size, v / (2.1 * size));
        cut += (0.16 - Math.abs(fracture)) * size * 1.13;
      }
      const crag = body - Math.abs(d) * slope + cut + 24 * n(s / 84, v / 55) + 8 * n(u / 16, v / 13) + 3 * n(u / 4, v / 5);
      const fan = body * 0.47 - Math.abs(d) * 0.41 + cut * 0.32 + 11 * n(s / 70, v / 58) + 2 * n(s / 5, v / 4);
      const scree = foot - Math.abs(d) * 0.26 + cut * 0.18 + 7 * n(s / 44, v / 71);
      field[index(x, z)] = Math.max(crag, fan, scree) * smooth(top / 83) * smooth((top * 1.6 + 110 - d) / 80);
    }
  }

  function direction(x: number, place: 'lofoten' | 'aurora') {
    const [a, b, c] = daylight(place).sun;
    const turn = (x / scale - 190) * Math.PI / 180;
    return [c * Math.cos(turn) - a * Math.sin(turn), -a * Math.cos(turn) - c * Math.sin(turn), b];
  }

  // Project each column front to back. Only a new high point can show above a nearer spur.
  for (let x = from; x < to; x++) {
    const sun = direction(x, 'lofoten'), moon = direction(x, 'aurora');
    let row = 0;
    for (let z = depth - 1; z > 0; z--) {
      const i = index(x, z), h = field[i];
      if (h < row + 0.5) continue;
      const dx = (field[i - 1] - field[i + 1]) / 2;
      const dz = ((field[i + width] ?? 0) - field[i - width]) / 2;
      const up = 1 / Math.sqrt(1 + dx * dx + dz * dz);
      const ray = ([a, b, c]: number[]) => {
        const light = (dx * a + dz * b + c) * up;
        if (light <= 0) return 0;
        for (let t = 3; t < 950; t *= 1.14) {
          const s = Math.round(x + a * t), r = Math.round(z + b * t);
          if (s < from || s >= to || r >= depth || r < 0) break;
          if (field[index(s, r)] > h + c * t + 1.2) return 0;
        }
        return light;
      };
      const direct = ray(sun), night = ray(moon);
      const hollow = (field[i + 10] + field[i - 10] - 2 * h) * 0.05;
      const ambient = (0.42 + 0.58 * up) * (1 - 0.53 * clamp(hollow));
      const stone = 0.12 + n(x / 40, z / 32) * 0.08 + n(x / 8, (h + 0.32 * x) / 4) * 0.07;
      const snowline = h / scale - [1.4, 3.7, 7][layer] + 3.5 * n(x / 107, z / 96);
      const drift = up + hollow * 0.18 + n(x / 19, z / 14) * 0.16 + Math.min(0.39, snowline * 0.104);
      const grass = snowline < -0.5 && up > 0.60 && layer === 2;
      for (; row + 0.5 <= h; row++) {
        const grit = hash(x, row) - 0.5;
        const snow = smooth((drift + grit * 0.18 - 0.69) * 8);
        const rock = (grass ? 0.21 + 0.18 * n(x / 35, z / 53) : stone) * (1 + grit * 0.46);
        const albedo = rock + (0.88 - rock) * snow;
        put(x, row, grass && snow < 0.1 ? 213 : 100 + 40 * layer, albedo * ambient, albedo * direct, albedo * night);
      }
    }
  }
}

ridges.forEach(mountains);

function strand() {
  const xAt = (bearing: number) => Math.round((bearing + 190) * scale);
  const heightAt = (x: number) => 18 + 15 * n(x / 133, 5) + 5 * n(x / 18, 19);
  for (let x = xAt(-109); x < xAt(134); x++) {
    const end = smooth(Math.min(x - xAt(-109), xAt(134) - x) / 315);
    const top = heightAt(x) * end;
    const beach = (8 + 7 * n(x / 90, 2)) * end;
    for (let y = 0; y < top; y++) {
      const grit = hash(x, y);
      const sand = y < beach;
      const a = sand ? (0.35 + 0.27 * grit) * (0.6 + 0.4 * smooth(y / 4)) : 0.19 + n(x / 17, y / 6) * 0.13 + grit * 0.19;
      put(x, y, sand ? 194 : 213, a, a * (sand ? 0.29 : 0.19 + 0.18 * grit), a * 0.52);
    }
  }

  // Gables towards the water, a narrow return wall and a slate roof.
  function cabin(bearing: number, size: number, facing: number) {
    const at = xAt(bearing), base = Math.floor(heightAt(at)) - 6;
    for (let i = -size; i < size * 1.6; i++) {
      const x = at + i * facing;
      const pile = i % Math.floor(size / 4) === 0;
      for (let j = -7; j < 1; j++) {
        const shade = pile || j > -2 ? 0.045 : 0.1;
        if (i > -0.6 * size && i < 1.47 * size) put(x, base + j, 190, shade, 0, 0.02);
      }
      if (size >= 30 && Math.abs(i / size - 0.54) < 0.06) {
        for (let j = size; j < size * 1.28; j++) put(x, base + j, 190, 0.07, 0.03, 0.02);
      }
      const side = i > size * 0.55;
      const wall = side ? (i / size - 0.55) * 1.14 : i / size;
      const edge = side ? 1 : 0.55;
      if (Math.abs(wall) > edge + 0.07) continue;
      for (let j = 0; j < size * 1.3; j++) {
        const y = j / size, pitch = 1.13 - 0.87 * Math.max(0, -i / size, i / size - 0.88);
        const eave = 1.13 - 0.87 * Math.min(0.55, Math.abs(i / size));
        const roof = y > eave;
        if (y > pitch || (!roof && Math.abs(wall) > edge)) continue;
        const across = Math.abs(Math.abs(side ? wall - 0.5 : wall) - 0.24);
        const pane = Math.max(across, Math.abs(y - 0.37) * 0.77);
        const glass = pane < 0.085 && (size < 30 || across > 0.014);
        const trim = !roof && (edge - Math.abs(wall) < 0.055 || eave - y < 0.045 || pane < 0.12);
        const wood = 0.41 + 0.074 * (i % 2);
        const value = roof ? 0.06 + 0.06 * hash(i, j) : glass ? 0.08 : trim ? 0.93 : wood;
        const kind = glass && (wall > 0 || !side) ? 255 : roof || trim ? 190 : 240;
        const lit = side === (facing > 0);
        const sun = lit && (roof || eave - y > 0.09) ? 0.51 : 0.06;
        put(x, base + j, kind, value * 0.75, value * sun, value * 0.37);
      }
    }
  }
  cabin(-44, 37, 1);
  cabin(-41.5, 28, 1);
  cabin(12, 45, -1);
  cabin(14.4, 33, -1);
  cabin(48, 31, 1);
  cabin(50.7, 42, 1);
  cabin(54, 28, -1);
  cabin(91, 29, 1);
  cabin(93, 26, 1);
  cabin(103.8, 36, 1);
  cabin(106.1, 29, 1);
  cabin(109.1, 22, 1);
  cabin(120, 25, -1);
  cabin(122.7, 27, -1);

  for (let k = 0; k < 7200; k++) {
    const at = xAt(-110 + 245 * hash(k, 4));
    const base = Math.floor(8 * hash(k, 41));
    const a = 1 + Math.floor(12 * hash(k, 8) ** 2 * noise(at / 83, 91)), b = Math.ceil(0.72 * a);
    if (hash(k, 19) > noise(at / 121, 71)) continue;
    for (let i = -a; i <= a; i++) for (let j = -b; j <= b; j++) {
      const x = at + i, y = base + j;
      const up = j / b, side = i / a, front = 1 - up * up - side * side;
      if (y < 0 || front < 0) continue;
      const light = clamp(up * 0.42 + side * 0.75);
      const tone = 0.07 + 0.09 * hash(k, 33);
      put(x, y, 190, tone * (0.53 + 0.47 * up), tone * light, tone * light);
    }
  }
}

strand();

// Four strips with a gutter at each end, to fit the 4096 limit on small devices.
const w = width / 4 + 2, h = height * 4;
const map = Buffer.alloc(w * h * 4);
const source = new Uint32Array(pixels.buffer), target = new Uint32Array(map.buffer);
for (let strip = 0; strip < 4; strip++) for (let y = 0; y < height; y++) {
  for (let x = 0; x < w; x++) {
    const at = y * width + (strip * (w - 2) + x - 1 + width) % width;
    target[(h - 1 - y - strip * height) * w + x] = source[at];
  }
}
const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage();
await page.route('http://local/**', route => route.fulfill({ contentType: 'application/octet-stream', body: map, headers: { 'Access-Control-Allow-Origin': '*' } }));
const result = await page.evaluate(async ([w, h]) => {
  const canvas = new OffscreenCanvas(w, h);
  const data = new Uint8ClampedArray(await (await fetch('http://local/map')).arrayBuffer());
  canvas.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0);
  const packed = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 });
  return new Promise<string>(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(packed);
  });
}, [w, h]);
await browser.close();
writeFileSync('src/render/sky/lofoten/land.webp', Buffer.from(result, 'base64'));
