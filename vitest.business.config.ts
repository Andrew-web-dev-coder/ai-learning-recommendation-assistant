import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'server/assessment.test.ts',
      'server/catalog-service.test.ts',
      'server/attempt-service.test.ts',
      'server/recommendations.test.ts',
    ],
    coverage: {
      provider: 'v8',
      include: ['server/assessment.ts', 'server/attempt-service.ts', 'server/catalog-service.ts', 'server/recommendations.ts'],
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: 'coverage/business',
      thresholds: { lines: 70, perFile: true },
    },
  },
});
