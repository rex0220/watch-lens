import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('公開のワークフロー（REL-01・5.13）', () => {
  const text = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const jobs = text.slice(text.indexOf('\njobs:'));
  const [check, deploy] = [jobs.slice(0, jobs.indexOf('\n  deploy:')), jobs.slice(jobs.indexOf('\n  deploy:'))];
  const ON_MAIN = "if: github.event_name == 'push' && github.ref == 'refs/heads/main'";

  it('型検査・lint・テスト・ビルド・dist の確かめを、この順に行う。失敗を見逃す書き方は無い', () => {
    const runs = [...check.matchAll(/^ {8}run: (.+)$/gm)].map(([, command]) => command);
    expect(runs).toEqual(['npm ci', 'npm run typecheck', 'npm run lint', 'npm run test', 'npm run build', 'node scripts/check-dist.mjs dist --base /watch-lens/']);
    expect(check).toContain('VITE_BASE_PATH: /watch-lens/');
    expect(text).not.toMatch(/continue-on-error|always\(\)|failure\(\)|\|\| true/);
    // 確かめる手順に、条件を付けて飛ばさない。条件があるのは、公開するものを渡す手順だけ
    expect(check.match(/\bif: .+/g)).toEqual([ON_MAIN]);
    expect(check.indexOf(ON_MAIN)).toBeGreaterThan(check.indexOf('check-dist.mjs'));
  });

  it('公開は、確かめがすべて通った後、main への push のときだけ', () => {
    expect(deploy).toMatch(/^ {4}needs: check$/m);
    expect(deploy.match(/\bif: .+/g)).toEqual([ON_MAIN]);
    // 公開の権限は、公開の処理だけが持つ
    expect(text.match(/^.*: (?:read|write)$/gm)?.map((line) => line.trim())).toEqual(['contents: read', 'pages: write', 'id-token: write']);
    expect(check).not.toContain('permissions:');
    expect(deploy).toMatch(/environment:\n {6}name: github-pages\n/);
  });

  it('使う Actions と、渡すフォルダーが決めたとおり。同じブランチのものは、順に走らせる', () => {
    expect([...text.matchAll(/uses: (.+)$/gm)].map(([, name]) => name)).toEqual([
      'actions/checkout@v7',
      'actions/setup-node@v7',
      'actions/upload-pages-artifact@v5',
      'actions/deploy-pages@v5',
    ]);
    expect(check).toMatch(/upload-pages-artifact@v5\n {8}with:\n {10}path: dist\n/);
    expect(text).toMatch(/^concurrency:\n {2}group: ci-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: false$/m);
  });
});

describe('dist の確かめ（REL-01・REL-02・5.13）', () => {
  const work = mkdtempSync(join(tmpdir(), 'watch-lens-dist-'));
  afterAll(() => rmSync(work, { recursive: true }));
  const good = join(work, 'good');
  const original = (name: string): string => readFileSync(join(root, 'node_modules', name, 'LICENSE'), 'utf8');
  const license = (name: string): string => `## ${name} - 1.0.0 (MIT)\n\n${original(name)}\n\n`;
  const PAGE = '<!doctype html><link rel="icon" href="/watch-lens/favicon.svg" /><script type="module" crossorigin src="/watch-lens/assets/index-a_B-1.js"></script><link rel="stylesheet" href="/watch-lens/assets/index-c.css">';
  mkdirSync(join(good, 'assets'), { recursive: true });
  const files = {
    'index.html': PAGE,
    'favicon.svg': '<svg/>',
    'third-party-licenses.md': `# Licenses\n\n${['react-dom', 'react', 'scheduler'].map(license).join('')}`,
    'tailwindcss-license.txt': original('tailwindcss'),
    'assets/index-a_B-1.js': 'x',
    'assets/index-c.css': 'x',
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(good, name), content);
  const run = (dir: string, base = '/watch-lens/') => {
    const { status, stderr } = spawnSync(process.execPath, [join(root, 'scripts/check-dist.mjs'), dir, '--base', base], { encoding: 'utf8' });
    return { status, stderr };
  };
  let count = 0;
  /** そろったものを写し、1 か所だけ変える。content が null なら消す */
  const broken = (name: string, content: string | null) => {
    const dir = join(work, `broken-${(count += 1)}`);
    cpSync(good, dir, { recursive: true });
    mkdirSync(join(dir, name, '..'), { recursive: true });
    if (content === null) rmSync(join(dir, name));
    else writeFileSync(join(dir, name), content);
    return run(dir);
  };

  it('そろっていれば通る', () => {
    expect(run(good)).toEqual({ status: 0, stderr: '' });
  });

  it.each([
    ['index.html', null, 'index.html が無い'],
    ['index.html', PAGE.replaceAll('/watch-lens/', '/'), '/watch-lens/ の下でない'],
    ['index.html', PAGE.replace('/watch-lens/assets/index-c.css', 'https://example.com/a.css'), '/watch-lens/ の下でない'],
    ['index.html', PAGE.replace(' type="module"', ''), 'スクリプトを読んでいない'],
    ['index.html', PAGE.replace(/<link rel="stylesheet"[^>]*>/, ''), 'スタイルを読んでいない'],
    ['index.html', `${PAGE}<script>1</script>`, '読むファイルの分からないタグ'],
    ['index.html', PAGE.replace(/<script.*<\/script>/, '<!-- $& -->'), 'スクリプトを読んでいない'],
    ['index.html', PAGE.replace('rel="stylesheet"', 'rel="preload"'), 'スタイルを読んでいない'],
    ['index.html', PAGE.replace('/watch-lens/favicon.svg', '/watch-lens/../good/favicon.svg'), '/watch-lens/ の下でない'],
    ['index.html', PAGE.replace('/watch-lens/favicon.svg', '//example.com/watch-lens/favicon.svg'), '/watch-lens/ の下でない'],
    ['index.html', `${PAGE}<img src="https://example.com/a.png">`, '/watch-lens/ の下でない'],
    ['index.html', `${PAGE}<img src='https://example.com/a.png'>`, '読むファイルの分からないタグ'],
    ['index.html', `${PAGE}<iframe srcdoc="x"></iframe>`, '確かめていないタグ'],
    ['assets/index-c.css', 'a{background:url(https://example.com/a.png)}', 'ほかのファイルを読んでいる'],
    ['assets/index-c.css', '@import "https://example.com/a.css";', 'ほかのファイルを読んでいる'],
    ['tailwindcss-license.txt', null, 'tailwindcss の表記が無い'],
    ['tailwindcss-license.txt', original('tailwindcss').slice(0, 400), 'tailwindcss の表記が無い'],
    ['assets/index-a_B-1.js', null, 'index-a_B-1.js が無い'],
    ['assets/index-c.css', '', 'index-c.css が無い'],
    ['third-party-licenses.md', null, 'react の表記が無い'],
    ['third-party-licenses.md', files['third-party-licenses.md'].replace(license('react'), ''), 'に、react の表記が無い'],
    ['third-party-licenses.md', files['third-party-licenses.md'].replace(license('scheduler'), '## scheduler - 1.0.0 (MIT)\n'), 'scheduler の表記が無い'],
    ['prototypes/viewer.html', 'x', '公開しないはずのファイルがある: prototypes/viewer.html'],
    ['assets/index-a_B-1.js.map', 'x', '公開しないはずのファイルがある: assets/index-a_B-1.js.map'],
  ])('%s を壊すと、見つける（%#）', (name, content, message) => {
    const { status, stderr } = broken(name, content);
    expect(status).toBe(1);
    expect(stderr).toContain(message);
  });

  it('別の場所のために作ったものは通さない', () => {
    expect(run(good, '/other/').status).toBe(1);
  });
});
