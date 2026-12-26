import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { goldenOf, OLD_IDS, openedUrl, writtenUrls } from './golden';

// 作り直すのは、機械式の動きを、わけがあって変えたときだけ: `UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts`
const FILE = new URL('data/v1.6.0.json', import.meta.url);
/** CPU や JavaScript のエンジンが違うと、三角関数などの最後の桁が変わる。同じときだけ、ビットまで比べる */
const MACHINE = `${process.arch} V8 ${process.versions.v8.split('.')[0]}`;

interface Golden {
  readonly machine: string;
  readonly models: Readonly<Record<string, unknown>>;
  readonly urls: readonly { readonly text: string; readonly opened: unknown }[];
}

if (process.env.UPDATE_GOLDEN === '1') {
  const urls = OLD_IDS.flatMap(writtenUrls).map((text) => ({ text, opened: openedUrl(text) }));
  const made: Golden = { machine: MACHINE, models: Object.fromEntries(OLD_IDS.map((id) => [id, goldenOf(id)])), urls };
  writeFileSync(FILE, `${JSON.stringify(made)}\n`);
}
const golden = JSON.parse(readFileSync(FILE, 'utf8')) as Golden;

/** 分数と整数の文字なら、その値 */
function valueOf(text: string): number | null {
  const [, num, den = '1'] = /^(-?\d+)(?:n|\/(\d+))$/.exec(text) ?? [];
  return num === undefined ? null : Number(num) / Number(den);
}
const near = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(1e-12, 1e-7 * Math.max(Math.abs(a), Math.abs(b)));

/** v1.6.0 の後で、わけがあって変えた文。歯の飛ぶ間隔は、公称の振動数での値なので、v1.9.0 で「約」を付けた（5.22） */
const renewed = (then: string): string => then.replace(/（([\d.]+ (?:秒|分|時間|日)ごと)）/, '（約 $1）').replace(/ \((every [\d.]+ (?:s|min|h|days))\)/, ' (about $1)');

/** 違う所を並べる。exact なら、ビットまで同じでなければ違うとする */
function differences(now: unknown, then: unknown, exact: boolean, at = ''): string[] {
  if (Object.is(now, then) || (typeof then === 'string' && now === renewed(then))) return [];
  if (typeof now === 'object' && typeof then === 'object' && now !== null && then !== null) {
    const keys = [...new Set([...Object.keys(now), ...Object.keys(then)])];
    return keys.flatMap((key) => differences((now as Record<string, unknown>)[key], (then as Record<string, unknown>)[key], exact, `${at}/${key}`));
  }
  if (!exact) {
    const [a, b] = [now, then].map((each) => (each === '-0' ? 0 : typeof each === 'string' ? valueOf(each) : each));
    if (typeof a === 'number' && typeof b === 'number' && near(a, b)) return [];
  }
  return [`${at}: ${JSON.stringify(then)} → ${JSON.stringify(now)}`];
}

describe('機械式の 5 つは、v1.6.0 と同じ（QTZ-10・5.21）', () => {
  it.each(OLD_IDS)('%s の、機構・部品・層・状態・計測・解説・再生の時刻', (id) => {
    const found = differences(goldenOf(id), golden.models[id], golden.machine === MACHINE);
    expect(found.slice(0, 20)).toEqual([]);
  });

  it('v1.6.0 が書いた共有 URL を、同じ結果に開き、同じ文字に書き直す', () => {
    expect(golden.urls.length).toBeGreaterThan(40);
    // 開くだけなら、最後の桁の違う計算は通らない
    for (const { text, opened } of golden.urls) expect(differences(openedUrl(text), opened, true)).toEqual([]);
    if (golden.machine === MACHINE) expect(OLD_IDS.flatMap(writtenUrls)).toEqual(golden.urls.map(({ text }) => text));
  });
});
