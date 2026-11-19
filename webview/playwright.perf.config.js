// `npm run perf`: measures the view on large generated diagrams (e2e/perf/*.perf.js), one at a time so the
// measurements do not compete. Not part of the tests, which only match *.spec.js.
import { defineConfig } from '@playwright/test';

import base from './playwright.config.js';

export default defineConfig({
  ...base,
  testMatch: '**/*.perf.js',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: 'list'
});
