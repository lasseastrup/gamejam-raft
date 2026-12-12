import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tools/**/*.test.ts'],
    // Rapier's WebAssembly starts once per file, and whole runs take a few seconds on a busy machine.
    testTimeout: 60000,
  },
});
