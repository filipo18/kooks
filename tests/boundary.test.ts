import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const folder = new URL('../src/sim/', import.meta.url);

test('the physics uses nothing from Three.js, the browser or the rest of the game', () => {
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  expect(files).toContain('world.ts');
  expect(files).toContain('surf/wave.ts');
  for (const file of files) {
    const code = readFileSync(new URL(file, folder), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    for (const [, from] of code.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      expect(from, `${file} imports ${from}`).toMatch(file.includes('/') ? /^\.\.?\/[^/.]+\.ts$/ : /^\.\/(surf\/)?[^/.]+\.ts$/);
    }
    expect(code, file).not.toMatch(/\b(window|document|navigator|performance|localStorage|requestAnimationFrame|Date|Math\.random)\b/);
  }
});
