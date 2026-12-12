import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const root = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Every page of the build: the game, and the development pages under dev/. Add a page here and in tools/pages.ts. */
const PAGES = {
  main: root('./index.html'),
  dev: root('./dev/index.html'),
  river: root('./dev/river.html'),
  bear: root('./dev/bear.html'),
  water: root('./dev/water.html'),
};

export default defineConfig({
  // A relative base, so the build works on GitHub Pages under /<repo>/ and anywhere else.
  base: './',
  build: {
    target: 'es2023',
    // Rapier's compat build carries its WebAssembly inline, about 3 MB of the page's chunk.
    chunkSizeWarningLimit: 5000,
    rolldownOptions: {
      input: PAGES,
    },
  },
  // Every page's imports are pre-bundled at start, so the dev server never reloads a page to add one mid-test.
  optimizeDeps: { entries: ['index.html', 'dev/*.html'] },
  worker: { format: 'es' },
  server: { host: true },
});
