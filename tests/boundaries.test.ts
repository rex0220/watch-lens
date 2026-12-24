import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../src/engine', import.meta.url));

/** エンジンで使わない名前（ENG-01: ブラウザーの API、ENG-02: 実行のたびに変わる値）。 */
const FORBIDDEN =
  /\b(?:window|document|navigator|localStorage|requestAnimationFrame|setTimeout|setInterval|performance|Date|Math\.random|crypto|globalThis)\b|\bMath\s*\[/g;

/** コメントを除く。`//` の前が `:` のもの（URL）は残す。 */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** 静的な import・再 export・動的な import() の読み込み先。 */
export function importedModules(source: string): string[] {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])([^'"]+)\1/g;
  return [...source.matchAll(pattern)].map((match) => match[2] ?? '');
}

/** ソース 1 つの違反。file は絶対パス。 */
export function violations(file: string, source: string): string[] {
  const code = stripComments(source);
  const outside = importedModules(code).filter((name) => {
    if (!name.startsWith('.')) return true;
    return relative(ENGINE, resolve(dirname(file), name)).split(sep)[0] === '..';
  });
  return [...outside.map((name) => `import ${name}`), ...(code.match(FORBIDDEN) ?? [])];
}

describe('エンジンの境界（ENG-01・ENG-02）', () => {
  const files = readdirSync(ENGINE, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(ENGINE, name));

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
