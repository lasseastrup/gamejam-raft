// Serving the game for tools: Vite's dev server with hot reload and the file watcher off, so another agent saving a
// file never reloads a page mid-run (docs/PLAYTESTING.md §8), or the built dist/ through Vite's preview server.
import { createServer as createNetServer } from 'node:net';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { ROOT } from './args.ts';

export interface Served {
  url: string;
  close(): Promise<void>;
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

/** Serves the game; `dist` serves the last build instead of the sources. */
export async function serve(options: { dist?: boolean; port?: number } = {}): Promise<Served> {
  const port = options.port || (await freePort());
  const configFile = join(ROOT, 'vite.config.ts');
  if (options.dist) {
    const server = await preview({
      configFile,
      root: ROOT,
      logLevel: 'warn',
      preview: { port, strictPort: true, host: '127.0.0.1' },
    });
    return {
      url: `http://127.0.0.1:${port}/`,
      close: () => new Promise<void>((resolve) => server.httpServer.close(() => resolve())),
    };
  }
  const server = await createServer({
    configFile,
    root: ROOT,
    logLevel: 'warn',
    clearScreen: false,
    server: { port, strictPort: true, host: '127.0.0.1', hmr: false, watch: null },
  });
  await server.listen();
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}
