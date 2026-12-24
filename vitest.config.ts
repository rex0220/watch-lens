import { defineConfig } from 'vitest/config';

// エンジンのテストは、DOM の無い Node.js の上で動かす（要件 ENG-01）。
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // 多くの値を試すテストがあり、GitHub の機械では、手元の何倍もかかる
    testTimeout: 30_000,
  },
});
