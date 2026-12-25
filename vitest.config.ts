import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// テストは 2 つの環境で動かす。どちらも `npm test` の 1 回で動く（docs/architecture.md 5.18）。
export default defineConfig({
  test: {
    projects: [
      {
        // エンジンと画面のモデルのテストは、DOM の無い Node.js の上で動かす（要件 ENG-01）
        test: {
          name: 'node',
          environment: 'node',
          include: ['tests/**/*.test.ts'],
          // 多くの値を試すテストがあり、GitHub の機械では、手元の何倍もかかる
          testTimeout: 30_000,
        },
      },
      {
        // 画面を動かすテスト。happy-dom の上で動かす
        plugins: [react()],
        test: { name: 'dom', environment: 'happy-dom', include: ['tests/ui/**/*.test.tsx'], setupFiles: ['tests/ui/setup.ts'], testTimeout: 30_000 },
      },
    ],
  },
});
