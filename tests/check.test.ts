import { describe, expect, it } from 'vitest';
import { FORMAT, MAX_CONNECTIONS, MAX_NAME, MAX_PARTS, parseMovement, PART_FIELDS, type Problem, VERSION } from '../src/engine';
import { type Language, tellProblem } from '../src/text';
import { shown } from '../src/text/format';
import { fixed, gear, machine, mesh, pathText, placed, problemsOf, rejected, sample } from './helpers';

const NAMES = ['small-second', 'sweep-second', 'low-beat', 'eight-day', 'stopwatch', 'quartz'] as const;
/** 見本を書き換えて、形の検査の診断を返す */
// oxlint-disable-next-line typescript/no-explicit-any -- JSON をわざと壊すため
const broken = (change: (json: any) => void) => {
  const json = sample('small-second');
  change(json);
  const result = parseMovement(json);
  return result.ok ? [] : result.diagnostics;
};

describe('項目の表（AD-49）', () => {
  it('モデルの部品は、表の項目を、表の順に持つ', () => {
    for (const name of NAMES) {
      for (const { id, type, ...values } of sample(name).parts as { id: string; type: keyof typeof PART_FIELDS }[]) {
        expect([name, id, Object.keys(values)]).toEqual([name, id, Object.keys(PART_FIELDS[type])]);
      }
    }
  });
});

describe('名前と ID の文字（BLD-16）', () => {
  const texts: Readonly<Record<string, readonly [set: (json: ReturnType<typeof sample>, text: string) => void, where: string]>> = {
    機構の名前: [(json, text) => (json.name = text), 'name'],
    部品の: [
      (json, text) => {
        json.parts[1].id = text;
        for (const { parts } of json.connections) for (const [at, id] of parts.entries()) if (id === 'barrel') parts[at] = text;
      },
      'parts[1].id',
    ],
    軸の名前: [(json, text) => (json.connections[0].name = text), 'connections[0].name'],
  };

  it.each(Object.entries(texts))('%s は 40 文字まで。長くても、つないだ先まで誤りにしない', (_, [set, where]) => {
    expect(MAX_NAME).toBe(40);
    for (const letter of ['a', '車', '𠮷']) {
      expect(broken((json) => set(json, letter.repeat(40)))).toEqual([]);
      expect(broken((json) => set(json, letter.repeat(41))).map(placed)).toEqual([`out-of-range ${where}`]);
    }
  });

  it.each(Object.entries(texts))('%s に、制御文字・文字の向きを変える文字・壊れた文字は使えない', (_, [set, where]) => {
    for (const bad of ['\n', '\0', '\u007f', '\u0085', '\u2028', '\u061c', '\u200e', '\u200f', '\u202a', '\u202e', '\u2066', '\u2069', '\ud800', '\udc00']) {
      const found = broken((json) => set(json, `a${bad}b`));
      expect([JSON.stringify(bad), found.map(placed)]).toEqual([JSON.stringify(bad), [`out-of-range ${where}`]]);
      expect(shown(`a${bad}b`)).toBe('ab'); // 文の中に入れるときも除く
    }
    for (const good of [' ', '"', '/', ', ', '.', '<b>', '👨‍👩‍👧', 'e\u0301', '日本語']) expect([good, broken((json) => set(json, `a${good}b`))]).toEqual([good, []]);
  });

  it('文に出す ID は、40 文字で切る', () => {
    const [found] = broken((json) => (json.connections[1].parts[0] = 'x\n'.repeat(50)));
    expect(tellProblem(found!, 'ja')).toBe(`"${'x'.repeat(40)}…" という部品はありません。`);
  });
});

describe('知らせの数と場所（BLD-05・16）', () => {
  it('1 つの接続に書ける部品は、部品の上限まで。超えても、知らせは 1 件', () => {
    const list = (length: number) => broken((json) => (json.connections[0].parts = Array.from({ length }, () => 'nowhere')));
    expect(list(MAX_PARTS)).toHaveLength(MAX_PARTS);
    expect(list(MAX_PARTS + 1).map(placed)).toEqual(['out-of-range connections[0].parts']);
    expect(list(30_000)).toEqual([{ severity: 'error', code: 'out-of-range', expected: { kind: 'most', most: MAX_PARTS }, where: [['connections', 0, 'parts']] }]);
    expect([MAX_PARTS, MAX_CONNECTIONS]).toEqual([200, 400]);
  });

  it('機構の検査の場所は、書いた番号。ID に区切りの文字があっても混ざらない', () => {
    // 3 枚が互いに噛み合う輪。正三角形に並べるので、位置は合う
    const json = machine(
      [gear('x, y', 20), gear('x', 20), gear('y', 20), gear('a', 60), gear('b', 10)],
      [fixed('spring', 'a'), mesh('a', 'b'), fixed('b', 'escape'), mesh('x, y', 'x', 90), mesh('x, y', 'y', 30), mesh('x', 'y', 330)],
    );
    expect(rejected(json).map(({ code, where }) => [code, ...where.map(pathText)])).toEqual([
      ['locked', 'connections[4]', 'parts[2]', 'parts[4]'],
      ['unreached', 'parts[3]', 'parts[2]', 'parts[4]'],
    ]);
  });

  it('名前が 2 つある軸の、主な場所は、後から違う名前を付けた接続', () => {
    const json = machine([gear('a', 60), gear('b', 10)], [{ ...fixed('spring', 'a'), name: '香箱' }, mesh('a', 'b'), fixed('b', 'escape'), { ...fixed('a'), name: '香箱' }, { ...fixed('a'), name: '別名' }]);
    expect(rejected(json)[0]?.where.map(pathText)).toEqual(['connections[4]', 'parts[2]', 'parts[0]']);
  });

  it('モデルでは、何も知らせない', () => {
    for (const name of NAMES) expect(problemsOf(sample(name))).toEqual([]);
  });
});

describe('検査の文（BLD-05・17）', () => {
  it('形式と版の文は、エンジンの値と同じ', () => {
    for (const language of ['ja', 'en'] satisfies Language[]) {
      expect(tellProblem({ code: 'wrong-format' }, language)).toContain(`"${FORMAT}"`);
      expect(tellProblem({ code: 'wrong-version' }, language)).toMatch(new RegExp(`\\b${VERSION}\\b`));
    }
  });

  it('英語の文に、日本語が混ざらない', () => {
    const problems: Problem[] = [
      { code: 'wrong-part', why: 'order', nth: 2, expected: 'gear' },
      { code: 'wrong-count', of: 'part', type: 'heart_cam', count: 2, stopwatch: true },
      { code: 'out-of-range', expected: { kind: 'less', field: 'liftAngle', value: 52, by: 1 } },
      { code: 'out-of-range', expected: { kind: 'ends', count: 6 } },
    ];
    expect(problems.map((found) => tellProblem(found, 'en'))).toEqual([
      'Number 2 in the list must be the ratchet wheel (gear).',
      'A stopwatch must have exactly two heart cams (heart_cam).',
      'Use a value at least 1 less than liftAngle (52).',
      'List exactly 6 parts.',
    ]);
  });
});
