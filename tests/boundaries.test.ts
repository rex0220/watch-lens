import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../src/engine', import.meta.url));
const MODEL = fileURLToPath(new URL('../src/ui/model', import.meta.url));
const SAMPLES = fileURLToPath(new URL('../src/samples', import.meta.url));
const SHARE = fileURLToPath(new URL('../src/share', import.meta.url));
const EXPLAIN = fileURLToPath(new URL('../src/explain', import.meta.url));
const TEXT = fileURLToPath(new URL('../src/text', import.meta.url));

/** エンジンで使わない名前（ENG-01: ブラウザーの API、ENG-02: 実行のたびに変わる値）。 */
const FORBIDDEN =
  /\b(?:window|document|navigator|localStorage|requestAnimationFrame|setTimeout|setInterval|performance|Date|Math\.random|crypto|globalThis)\b|\bMath\s*\[/g;

/** コメントを除く。`//` の前が `:` のもの（URL）は残す。 */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** 静的な import・再 export・動的な import() の読み込み先。 */
export function importedModules(source: string): string[] {
  const pattern = /(?:(?<!['"])\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])([^'"\n]+)\1/g;
  return [...source.matchAll(pattern)].map((match) => match[2] ?? '');
}

/**
 * ソース 1 つの違反。file は絶対パス。読み込んでよいのは、allowed の下のファイルだけ。
 * prose は、文を持つファイル。案内の英語には「window」（窓）などのことばがあるので、使わない名前は、引用符の外だけで探す。読み込み先は、どちらでも全部見る。
 */
export function violations(file: string, source: string, allowed: readonly string[] = [ENGINE], prose = false): string[] {
  const code = stripComments(source);
  const names = prose ? code.replace(/'(?:[^'\\\n]|\\.)*'/g, "''") : code;
  const outside = importedModules(code).filter((name) => {
    if (!name.startsWith('.')) return true;
    const target = resolve(dirname(file), name);
    return allowed.every((root) => relative(root, target).split(sep)[0] === '..');
  });
  return [...outside.map((name) => `import ${name}`), ...(names.match(FORBIDDEN) ?? [])];
}

const filesIn = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(root, name));

describe('エンジンの境界（ENG-01・ENG-02）', () => {
  const files = filesIn(ENGINE);

  it('エンジンのファイルを見つけている', () => {
    expect(files).toContain(join(ENGINE, 'index.ts'));
  });

  it.each(files)('%s は、外の部品とブラウザーの API を使わない', (file) => {
    expect(violations(file, readFileSync(file, 'utf8'))).toEqual([]);
  });

  it('違反を見つけられる', () => {
    const file = join(ENGINE, 'graph', 'x.ts');
    expect(violations(file, `import { useState } from 'react';`)).toEqual(['import react']);
    expect(violations(file, `import '../../ui/theme.css';`)).toEqual(['import ../../ui/theme.css']);
    expect(violations(file, `const m = import('node:fs');`)).toEqual(['import node:fs']);
    expect(violations(file, `const t = Date.now() + Math.random();`)).toEqual(['Date', 'Math.random']);
    expect(violations(file, `const t = Math['random']() + globalThis.x;`)).toEqual(['Math[', 'globalThis']);
    expect(violations(file, `import { a } from '../ratio'; // window は使わない`)).toEqual([]);
  });
});

describe('見本と共有 URL の境界（5.10）', () => {
  it.each([...filesIn(SAMPLES), ...filesIn(SHARE)])('%s は、エンジンと同じフォルダーのほかを使わない', (file) => {
    expect(violations(file, readFileSync(file, 'utf8'), [ENGINE, dirname(file)])).toEqual([]);
  });

  it('ファイルを見つけている', () => {
    expect([...filesIn(SAMPLES), ...filesIn(SHARE)]).toEqual([join(SAMPLES, 'index.ts'), join(SHARE, 'index.ts')]);
  });
});

describe('解説と辞書の境界（5.7・AD-19）', () => {
  it('解説は文を持たず、エンジンだけを使う', () => {
    const files = ['index.ts', 'quartz.ts'].map((name) => join(EXPLAIN, name));
    expect(filesIn(EXPLAIN).sort()).toEqual(files);
    for (const file of files) expect(violations(file, readFileSync(file, 'utf8'), [ENGINE, EXPLAIN])).toEqual([]);
  });

  it.each(filesIn(TEXT))('%s は、解説とエンジンの型のほかを使わない', (file) => {
    const source = readFileSync(file, 'utf8');
    expect(violations(file, source, [ENGINE, EXPLAIN, TEXT], true)).toEqual([]);
    // エンジンと解説からは、型だけを読み込む
    const code = stripComments(source);
    expect([...code.matchAll(/^import (?!type\b).*from '\.\.\/.*$/gm)].map(([line]) => line)).toEqual([]);
  });

  it('辞書でも、読み込み先と、引用符の外の名前は見つける。文の中のことばは、違反にしない', () => {
    const found = (source: string): string[] => violations(join(TEXT, 'x.ts'), source, [ENGINE, EXPLAIN, TEXT], true);
    expect(found(`import 'react';`)).toEqual(['import react']);
    expect(found(`import { x } from 'react';`)).toEqual(['import react']);
    expect(found(`const f = await import('node:fs');`)).toEqual(['import node:fs']);
    expect(found(`import { play } from '../ui/model/player';`)).toEqual(['import ../ui/model/player']);
    expect(found(`const width = window.innerWidth; const t = \`\${Date.now()}\`;`)).toEqual(['window', 'Date']);
    expect(found(`import type { Cause } from '../engine';\nconst note = 'In a narrow window, don\\'t look for the document.';`)).toEqual([]);
  });

  it('辞書のファイルを見つけている', () => {
    expect(filesIn(TEXT).map((file) => relative(TEXT, file)).sort()).toEqual(['ask-ai-en.ts', 'ask-ai-ja.ts', 'build-en.ts', 'build-ja.ts', 'check-en.ts', 'check-ja.ts', 'en.ts', 'format.ts', 'help-en.ts', 'help-ja.ts', 'index.ts', 'ja.ts', 'own.ts', 'quartz.ts']);
  });
});

describe('音の時刻の境界（5.8）', () => {
  it('鳴らす時刻を求める部分は、エンジンと画面のモデルだけを使う', () => {
    const file = fileURLToPath(new URL('../src/ui/sound/schedule.ts', import.meta.url));
    expect(violations(file, readFileSync(file, 'utf8'), [ENGINE, MODEL])).toEqual([]);
  });
});

describe('画面のモデルの境界（4.7）', () => {
  const files = filesIn(MODEL);

  it('画面のモデルのファイルを見つけている', () => {
    expect(files).toContain(join(MODEL, 'player.ts'));
  });

  it.each(files)('%s は、画面の部品（React・DOM）を使わない', (file) => {
    expect(violations(file, readFileSync(file, 'utf8'), [ENGINE, MODEL, SAMPLES, SHARE, EXPLAIN, TEXT])).toEqual([]);
  });

  it('違反を見つけられる', () => {
    const file = join(MODEL, 'x.ts');
    expect(violations(file, `import { useState } from 'react'; import '../panels/Panel';`, [ENGINE, MODEL])).toEqual(['import react', 'import ../panels/Panel']);
    expect(violations(file, `import { ratio } from '../../engine'; import { polar } from './geometry';`, [ENGINE, MODEL])).toEqual([]);
  });
});
