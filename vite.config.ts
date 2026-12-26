import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** CSS に入る Tailwind CSS のライセンスの全文も置く。`build.license` が書き出すのは、JavaScript の部品のぶんだけ */
const tailwindLicense: Plugin = {
  name: 'watch-lens:tailwind-license',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'tailwindcss-license.txt', source: readFileSync(new URL('node_modules/tailwindcss/LICENSE', import.meta.url)) });
  },
};

export default defineConfig({
  // GitHub Pages では /watch-lens/ の下に置く。ワークフローが VITE_BASE_PATH で渡す（docs/architecture.md 5.13）
  base: process.env['VITE_BASE_PATH'] ?? '/',
  plugins: [react(), tailwindcss(), tailwindLicense],
  build: {
    // 同梱した JavaScript の部品のライセンスの表記（REL-02）
    license: { fileName: 'third-party-licenses.md' },
    // 使い方の案内の文（5.18）と、外部の部品（React）は、別のファイルに分ける。1 つにまとめると、500 kB の警告が出る
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'help', test: /[\\/]src[\\/]text[\\/]help-/ },
            { name: 'react', test: /[\\/]node_modules[\\/]/ },
          ],
        },
      },
    },
  },
});
