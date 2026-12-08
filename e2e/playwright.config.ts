import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { BASE_URL, PORT } from './support/env';

const repoRoot = path.resolve(__dirname, '..');
const serverBundle = path.join(repoRoot, 'apps', 'api', 'dist', 'server.js');
if (!existsSync(serverBundle)) {
  throw new Error('The production build is missing. Run `npm run build` before `npm run e2e`.');
}

/**
 * End-to-end suite: the built API serves both built apps from one process on an in-memory
 * database that reseeds at every boot, so each `npm run e2e` starts from the same demo data.
 *
 * The specs share that one server (a ticket finished by one spec stays finished), so they
 * run in file order on a single worker. Rebuild (`npm run build`) after changing app code.
 */
export default defineConfig({
  testDir: './specs',
  outputDir: '../test-results',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: '../playwright-report', open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    // The system Chrome: nothing to download.
    channel: 'chrome',
    headless: true,
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  },
  webServer: {
    command: 'node apps/api/dist/server.js',
    cwd: repoRoot,
    url: `${BASE_URL}/healthz`,
    // A server left running locally is reused; global-setup refuses one that is not freshly seeded.
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      PORT: String(PORT),
      PGLITE_DIR: 'memory://',
      // Blank, so a DATABASE_URL in apps/api/.env (dotenv never overrides a set variable)
      // cannot point the suite at a developer's real database.
      DATABASE_URL: '',
      SERVE_STATIC: 'true',
      AUTH_RATE_LIMIT_MAX: '0',
      LOG_LEVEL: 'warn',
    },
  },
});
