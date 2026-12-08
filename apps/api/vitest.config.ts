import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    env: { NODE_ENV: 'test' },
    // Each file boots its own embedded Postgres, which takes a moment.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
