import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works at a site's root or in any subfolder.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
