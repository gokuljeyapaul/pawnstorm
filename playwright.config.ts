import { defineConfig } from '@playwright/test';

const junit = process.env.PAWNSTORM_JUNIT_DIR ? `${process.env.PAWNSTORM_JUNIT_DIR}/chromium.xml` : 'test-results/chromium.xml';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 40 * 60_000,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['junit', { outputFile: junit }]],
  use: { trace: 'off', video: 'off', screenshot: 'off' },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
