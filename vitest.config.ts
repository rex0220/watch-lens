import { defineConfig } from 'vitest/config';

// エンジンのテストは、DOM の無い Node.js の上で動かす（要件 ENG-01）。
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
