import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the build works at a site's root or in any subfolder.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  // The longest rides take 5 seconds on a busy computer.
  test: { testTimeout: 30_000 },
});
