import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * `npm run screenshots`: regenerates docs/screenshots/ from the seeded demo data.
 * Same server and helpers as the e2e suite, but it is not part of it.
 */
export default defineConfig({
  ...base,
  testDir: './screenshots',
  reporter: [['list']],
});
