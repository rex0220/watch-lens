// @ts-check
// 公開するもの（dist/）の確かめ（docs/architecture.md 5.13、REL-01・REL-02）。ワークフローが、ビルドの後に走らせる。
//
// 使い方: node scripts/check-dist.mjs [フォルダー。省くと dist] [--base /watch-lens/]
// 問題が無ければ 0、あれば書き出して 1 で終わる。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';

/** 置いてよいもの。試作・ソースマップ・見本の元のファイルなどが混ざったら気づく */
const ALLOWED = [/^index\.html$/, /^favicon\.svg$/, /^third-party-licenses\.md$/, /^tailwindcss-license\.txt$/, /^assets\/[\w-]+\.(?:js|css)$/];
/** 同梱するものと、ライセンスの表記を置くところ */
const BUNDLED = [
  ['react', 'third-party-licenses.md'],
  ['react-dom', 'third-party-licenses.md'],
  ['scheduler', 'third-party-licenses.md'],
  ['tailwindcss', 'tailwindcss-license.txt'],
];
const SITE = 'https://site.invalid';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: 'string', default: '/' } } });
const dir = positionals[0] ?? 'dist';
const { base } = values;
/** @type {string[]} */
const problems = [];

/** 普通のファイルで、空でない。 @param {string} path */
const isFilled = (path) => existsSync(join(dir, path)) && statSync(join(dir, path)).isFile() && statSync(join(dir, path)).size > 0;
/** @param {string} path */
const read = (path) => (isFilled(path) ? readFileSync(join(dir, path), 'utf8') : '');
/** 空白と改行の違いを除く。 @param {string} text */
const plain = (text) => text.replace(/\s+/g, ' ').trim();

if (!isFilled('index.html')) {
  problems.push(`${dir}/index.html が無い`);
} else {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  for (const file of files) {
    if (!ALLOWED.some((form) => form.test(file))) problems.push(`公開しないはずのファイルがある: ${file}`);
    // このサイトの CSS は、ほかのファイルを読まない
    if (file.endsWith('.css') && /@import|url\(\s*["']?(?!data:|#)/i.test(read(file))) problems.push(`${file} が、ほかのファイルを読んでいる`);
  }

  // Vite の書き出す形だけを読む。ほかの書き方（単引用符など）は、読めないものとして断る
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  /** 読むファイル。 @type {{ tag: string; path: string }[]} */
  const loaded = [];
  for (const [tag, name] of html.matchAll(/<([a-z][\w-]*)\b[^>]*>/gi)) {
    if (/\s(?:srcset|data|poster|style)\s*=/i.test(tag) || /^(?:base|iframe|style)$/i.test(name ?? '')) problems.push(`index.html に、確かめていないタグがある: ${tag}`);
    const written = /\s(?:src|href)="([^"]*)"/.exec(tag)?.[1];
    if (written === undefined) {
      if (/^(?:script|link)$/i.test(name ?? '') || /\s(?:src|href)\s*=/i.test(tag)) problems.push(`index.html に、読むファイルの分からないタグがある: ${tag}`);
      continue;
    }
    // `..` やほかのサイトも、ブラウザーと同じに直してから比べる
    const url = URL.canParse(written, SITE + base) ? new URL(written, SITE + base) : null;
    if (url === null || url.origin !== SITE || !url.pathname.startsWith(base)) {
      problems.push(`index.html の ${written} が、${base} の下でない`);
      continue;
    }
    const path = url.pathname.slice(base.length);
    loaded.push({ tag, path });
    if (!isFilled(path)) problems.push(`index.html の読む ${written} が無い`);
  }
  if (!loaded.some(({ tag, path }) => /^<script\b.*\stype="module"/.test(tag) && path.endsWith('.js'))) problems.push('index.html がスクリプトを読んでいない');
  if (!loaded.some(({ tag, path }) => /^<link\b.*\srel="stylesheet"/.test(tag) && path.endsWith('.css'))) problems.push('index.html がスタイルを読んでいない');

  // 表記は、入れてある部品の原文と照らし合わせる
  for (const [name, place] of BUNDLED) {
    const original = plain(readFileSync(new URL(`../node_modules/${name}/LICENSE`, import.meta.url), 'utf8'));
    const text = read(place ?? '');
    // third-party-licenses.md は、部品ごとに「## 名前 - 版 (種類)」の見出しがある
    const section = place?.endsWith('.md') ? (text.split(/^## /m).find((each) => each.startsWith(`${name} - `)) ?? '') : text;
    if (!plain(section).includes(original)) problems.push(`${place} に、${name} の表記が無い`);
  }
}

for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exitCode = 1;
else console.log(`${dir} は公開できます（${base}）`);
