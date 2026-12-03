import { defineConfig } from 'vitest/config';

// Two groups (plan "CI and evidence strategy"): `fast` runs no model inference;
// `slow` runs real pinned models in real Chromium (needs setup.sh + build:test).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'fast',
          include: ['tests/unit/**/*.test.ts'],
          environment: 'node',
          testTimeout: 120_000,
        },
      },
      {
        test: {
          name: 'slow',
          include: ['tests/slow/**/*.test.ts'],
          environment: 'node',
          testTimeout: 1_800_000,
          hookTimeout: 600_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
