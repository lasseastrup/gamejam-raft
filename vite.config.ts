import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const root = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Every page of the build: the game, and the development pages under dev/. Add a page here and in tools/pages.ts. */
const PAGES = {
  main: root('./index.html'),
  dev: root('./dev/index.html'),
  river: root('./dev/river.html'),
  bear: root('./dev/bear.html'),
  water: root('./dev/water.html'),
  hud: root('./dev/hud.html'),
  music: root('./dev/music.html'),
};

/**
 * The offline cache (docs/ARCHITECTURE.md §7): writes sw.js beside index.html. It lists the game page's files (its
 * chunks and styles, found through the bundle's imports, and everything in public/) and a version made from their
 * contents, so a new build replaces the cache. The development pages stay online-only. src/game/install.ts registers
 * it in a build; the dev server never has one.
 */
function offlineCache(): Plugin {
  return {
    name: 'rapid-post-offline-cache',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const entry = Object.values(bundle).find((f) => f.type === 'chunk' && f.isEntry && f.name === 'main');
      if (!entry || entry.type !== 'chunk') {
        this.warn('no main entry: no sw.js');
        return;
      }
      const files = new Set<string>(['./', 'index.html']);
      const visit = (name: string) => {
        const f = bundle[name];
        if (!f || files.has(name)) return;
        files.add(name);
        if (f.type !== 'chunk') return;
        for (const i of [...f.imports, ...f.dynamicImports]) visit(i);
        const meta = (f as { viteMetadata?: { importedCss: Set<string>; importedAssets: Set<string> } }).viteMetadata;
        for (const a of [...(meta?.importedCss ?? []), ...(meta?.importedAssets ?? [])]) visit(a);
      };
      visit(entry.fileName);
      const pub = fileURLToPath(new URL('public', import.meta.url));
      const publicFiles = new Map<string, string>();
      const walk = (dir: string) => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const p = join(dir, e.name);
          if (e.isDirectory()) walk(p);
          else publicFiles.set(relative(pub, p).split('\\').join('/'), p);
        }
      };
      if (existsSync(pub)) walk(pub);
      for (const name of publicFiles.keys()) files.add(name);
      const list = [...files].sort();
      const hash = createHash('sha256');
      for (const name of list) {
        hash.update(name);
        const out = bundle[name];
        const file = publicFiles.get(name);
        if (out) hash.update(out.type === 'chunk' ? out.code : out.source);
        else if (file) hash.update(readFileSync(file));
      }
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorker(hash.digest('hex').slice(0, 12), list) });
    },
  };
}

/** The worker: everything listed cached at install; the page from the network when it can be had, else the cache. */
function serviceWorker(version: string, files: string[]): string {
  return `// Rapid Post's offline cache, written by the build (vite.config.ts). Version ${version}.
const CACHE = 'rapid-post-${version}';
const FILES = ${JSON.stringify(files)};

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Past the HTTP cache, so a new version never keeps an old file.
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('rapid-post-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    // The network first, so a new build arrives as soon as there is a connection; the kept page when there is none.
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) ?? Response.error();
    }));
    return;
  }
  // Ignoring Vary: a module script asks with an Origin header the install's requests lacked, and a server that
  // varies by Origin (Vite's preview does) would otherwise miss every file offline. The files never differ by it.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(request, { ignoreVary: true })) ?? fetch(request);
  })());
});
`;
}

export default defineConfig({
  // A relative base, so the build works on GitHub Pages under /<repo>/ and anywhere else.
  base: './',
  plugins: [offlineCache()],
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
