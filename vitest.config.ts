import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    host: '127.0.0.1',
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.integration.test.ts'],
    setupFiles: ['./src/env.ts'],
  },
});
