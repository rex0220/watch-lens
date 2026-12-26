import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Path } from '../src/engine';
import { SAMPLE_IDS, sampleJson } from '../src/samples';
import { beginDrafts, changeDraft, type Draft, KEPT, leaveField, redoDraft, undoDraft } from '../src/ui/model/draft';
import { fileNameFor, readFile } from '../src/ui/model/files';
import { type JsonNode, laidOut, lineAt, MAX_BYTES, nearestNode, nodeAt, readJson, rewritten, valueAt } from '../src/ui/model/json-text';
import { randomNumbers } from './helpers';

const fileOf = (id: string): string => readFileSync(new URL(`../src/samples/${id}.json`, import.meta.url), 'utf8');
const troubleOf = (text: string): unknown => {
  const read = readJson(text);
  return read.ok ? null : read.trouble;
};
const parses = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};
/** 値と、その位置を、奥まで並べる */
function placesOf(node: JsonNode, path: Path = []): readonly { readonly path: Path; readonly node: JsonNode }[] {
  const inner = node.kind === 'object' ? [...node.members] : node.kind === 'array' ? node.items.map((item, index): [number, JsonNode] => [index, item]) : [];
  return [{ path, node }, ...inner.flatMap(([step, each]) => placesOf(each, [...path, step]))];
}

describe('機構 JSON の文字を読む（BLD-05・12）', () => {
  it('モデルを写した文字は、モデルのファイルと同じ', () => {
    for (const id of SAMPLE_IDS) expect(laidOut(sampleJson(id))).toBe(fileOf(id));
    expect([laidOut({}), laidOut({ parts: [], a: { b: [1, 'c'] } }), laidOut([1])]).toEqual(['{}\n', '{\n  "parts": [],\n  "a": { "b": [1, "c"] }\n}\n', '[1]\n']);
  });

  it('どの値の位置も、その値の文字を指す', () => {
    for (const id of SAMPLE_IDS) {
      for (const text of [fileOf(id), JSON.stringify(sampleJson(id)), JSON.stringify(sampleJson(id), null, '\t').replaceAll('\n', '\r\n')]) {
        const read = readJson(text);
        if (!read.ok) throw new Error(JSON.stringify(read.trouble));
        const places = placesOf(read.root);
        expect(places.length).toBeGreaterThan(100);
        for (const { path, node } of places) {
          expect(JSON.parse(text.slice(node.from, node.to))).toEqual(valueAt(read.value, path));
          expect(nodeAt(read.root, path)).toBe(node);
        }
      }
    }
  });

  it('読めないときは、行と桁を出す', () => {
    const at = (text: string): unknown => {
      const read = readJson(text);
      return read.ok || !('at' in read.trouble) ? null : [read.trouble.why, ...Object.values(lineAt(text, read.trouble.at))];
    };
    expect(at('{\n  "a": 1,\n  "b": 01\n}')).toEqual(['syntax', 3, 9]);
    expect(at('{\r\n  "a": 1,\r\n  "歯": }')).toEqual(['syntax', 3, 8]);
    expect(at('{\n  "a": 1\n')).toEqual(['end', 3, 1]);
    expect(at('{ "a": "𠮷野" x }')).toEqual(['syntax', 1, 13]);
    expect(at('{ "a": "とじない')).toEqual(['end', 1, 13]);
    expect(at('{ "a": 1, "b": 2, "a": 3 }')).toEqual(['duplicate', 1, 19]);
    expect(at('[1, 2] 3')).toEqual(['syntax', 1, 8]);
    expect(at("{ 'a': 1 }")).toEqual(['syntax', 1, 3]);
    expect(at('{ "a": 1, }')).toEqual(['syntax', 1, 11]);
    expect([troubleOf(''), troubleOf(' \n '), troubleOf('```json\n```')]).toEqual([{ why: 'empty' }, { why: 'empty' }, { why: 'empty' }]);
  });

  it('同じ名前の項目は、書き方が違っても見つける。`__proto__` も、ただの名前として扱う', () => {
    expect(troubleOf('{ "parts": 1, "p\\u0061rts": 2 }')).toEqual({ why: 'duplicate', at: 14, name: 'parts' });
    const read = readJson('{ "__proto__": 1, "constructor": 2 }');
    expect(read.ok && [valueAt(read.value, ['__proto__']), nodeAt(read.root, ['constructor'])?.kind, valueAt(read.value, ['toString'])]).toEqual([1, 'value', undefined]);
  });

  it('初めの BOM と、``` の囲みを外して読む。行と桁は、外す前の文字で数える', () => {
    const plain = '{ "a": [1, 2] }';
    for (const text of [`\uFEFF${plain}`, `\`\`\`json\n${plain}\n\`\`\``, `\n\`\`\`\r\n${plain}\r\n\`\`\`\n`, `\uFEFF\`\`\`\n${plain}`]) {
      const read = readJson(text);
      expect(read.ok && [read.value, text.slice(read.root.from, read.root.to)]).toEqual([{ a: [1, 2] }, plain]);
    }
    const broken = '```json\n{ "a": x }\n```';
    const read = readJson(broken);
    expect(!read.ok && 'at' in read.trouble && lineAt(broken, read.trouble.at)).toEqual({ line: 2, column: 8 });
  });

  it('大きすぎるものと、深すぎるものは読まない', () => {
    const text = (bytes: number): string => `"${'a'.repeat(bytes - 2)}"`;
    expect([troubleOf(text(MAX_BYTES)), troubleOf(text(MAX_BYTES + 1))]).toEqual([null, { why: 'large', bytes: MAX_BYTES + 1 }]);
    expect(troubleOf(`"${'歯'.repeat(MAX_BYTES / 3)}"`)).toMatchObject({ why: 'large' });
    const deep = (depth: number): string => '['.repeat(depth) + ']'.repeat(depth);
    expect([troubleOf(deep(32)), troubleOf(deep(33)), troubleOf('['.repeat(60_000))]).toEqual([null, { why: 'deep', at: 32 }, { why: 'deep', at: 32 }]);
  });

  it('JSON.parse と、位置を求める読み取りの、合否が同じ', () => {
    const next = randomNumbers(20261226);
    const pick = (list: string): string => [...list][Math.floor(next() * [...list].length)] ?? '';
    const source = JSON.stringify(sampleJson('quartz-1')).slice(0, 900);
    let accepted = 0;
    for (let i = 0; i < 6000; i += 1) {
      // 初めの 1/3 はモデルを壊したもの、残りは記号をでたらめに並べたもの
      let text = '';
      if (i % 3 === 0) {
        text = `${source.slice(0, source.lastIndexOf('}') + 1)}]}`;
        for (let n = 1 + Math.floor(next() * 3); n > 0; n -= 1) {
          const at = Math.floor(next() * text.length);
          text = text.slice(0, at) + (next() < 0.5 ? pick('{}[]",:\\0123.eE+-tfn \n\t\u0001歯') : '') + text.slice(at + (next() < 0.7 ? 1 : 0));
        }
      } else for (let n = 1 + Math.floor(next() * 12); n > 0; n -= 1) text += ['{', '}', '[', ']', ',', ':', '"a"', '"b"', '1', '-0', '1.5e3', '0', '.', '-', 'true', 'null', ' ', '\n', '"\\u00e9"', '"\\x"', '\u00a0'][Math.floor(next() * 21)];
      const read = readJson(text);
      const why = read.ok ? null : read.trouble.why;
      if (why === 'duplicate' || why === 'deep' || why === 'empty') continue;
      expect([text, read.ok]).toEqual([text, parses(text)]);
      if (read.ok) accepted += 1;
    }
    expect(accepted).toBeGreaterThan(100);
  });
});

describe('書き出すファイル（BLD-13）', () => {
  it('名前の、使えない文字・前後の空白と点・決まった名前を直し、60 文字までにする', () => {
    const cases: readonly (readonly [unknown, string])[] = [
      [' ..私の/時計. . ', '私の-時計'],
      ['a. .b', 'a. .b'],
      ['...', 'movement'],
      ['CON', 'movement'],
      ['時'.repeat(61), '時'.repeat(60)],
      [`${'a'.repeat(59)}. b`, 'a'.repeat(59)],
      [5, 'movement'],
    ];
    for (const [name, expected] of cases) expect([name, fileNameFor({ name })]).toEqual([name, `${expected}.watch-lens.json`]);
    expect(fileNameFor(null)).toBe('movement.watch-lens.json');
  });

  it('長い名前でも、かかる時間は、長さに比例する（付録 B.37 の B2）', () => {
    const name = `x${'.'.repeat(65_000)}x`;
    const began = performance.now();
    for (let i = 0; i < 5; i += 1) expect(fileNameFor({ name })).toBe('x.watch-lens.json');
    expect(performance.now() - began).toBeLessThan(1000); // 前後を正規表現で探すと、1 回で 2 秒ほど
  });

  it('初めの BOM も、文字として残す。2 つあれば、貼り付けたときと同じく断る（付録 B.37 の B5）', async () => {
    const read = async (text: string): Promise<unknown> => readFile(new Blob([text]));
    expect(await read('\uFEFF{}\r\n')).toEqual({ ok: true, text: '\uFEFF{}\r\n' });
    expect(await read('\uFEFF\uFEFF{}')).toEqual({ ok: true, text: '\uFEFF\uFEFF{}' });
    expect([readJson('\uFEFF{}').ok, readJson('\uFEFF\uFEFF{}').ok]).toEqual([true, false]);
  });
});

describe('値のところだけを書き換える（BLD-12）', () => {
  const text = '\uFEFF{\r\n  "name" : "時計",\n\t"parts": [ {"id":"a" , "teeth":  080e-1, "x": 1.50 } ,{ } ], "extra": [1,2]\n}\n'.replace('080e-1', '80');
  const rootOf = (written: string): JsonNode => {
    const read = readJson(written);
    if (!read.ok) throw new Error(JSON.stringify(read.trouble));
    return read.root;
  };

  it('ほかの文字（順番・空白・数の書き方・知らない項目）は変えない', () => {
    const root = rootOf(text);
    expect(rewritten(text, root, [{ path: ['parts', 0, 'teeth'], written: '79' }])).toBe(text.replace('80', '79'));
    expect(rewritten(text, root, [{ path: ['name'], written: '"別"' }, { path: ['parts', 0, 'x'], written: '2' }, { path: ['extra', 1], written: '-3' }])).toBe(text.replace('"時計"', '"別"').replace('1.50', '2').replace('[1,2]', '[1,-3]'));
  });

  it('無い項目は、その部品の終わりに足す。部品が無ければ、何も変えない', () => {
    const root = rootOf(text);
    expect(rewritten(text, root, [{ path: ['parts', 0, 'module'], written: '0.1' }])).toBe(text.replace('1.50', '1.50, "module": 0.1'));
    expect(rewritten(text, root, [{ path: ['parts', 1, 'module'], written: '0.1' }])).toBe(text.replace('{ }', '{ "module": 0.1  }'));
    expect([rewritten(text, root, [{ path: ['parts', 7, 'module'], written: '0.1' }]), rewritten(text, root, [{ path: ['parts', 7], written: '0.1' }])]).toEqual([null, null]);
    expect(nearestNode(root, ['parts', 0, 'module'])).toBe(nodeAt(root, ['parts', 0]));
  });
});

describe('元に戻す・やり直す（BLD-07）', () => {
  const draft = (text: string, against: Draft['against'] = null): Draft => ({ text, against });

  it('続けて打った文字は、欄を離れるまでを 1 回とする。ほかの操作とは混ぜない', () => {
    let drafts = beginDrafts(draft('0'));
    for (const text of ['1', '12', '123']) drafts = changeDraft(drafts, draft(text), 'teeth');
    drafts = leaveField(drafts);
    drafts = changeDraft(drafts, draft('1234'), 'teeth');
    drafts = changeDraft(drafts, draft('貼る'));
    drafts = changeDraft(drafts, draft('貼る!'), 'teeth');
    const seen: string[] = [];
    while (drafts.past.length > 0) seen.push((drafts = undoDraft(drafts)).now.text);
    expect(seen).toEqual(['貼る', '1234', '123', '0']);
    expect(undoDraft(drafts).now.text).toBe('0');
    while (drafts.future.length > 0) seen.push((drafts = redoDraft(drafts)).now.text);
    expect(seen.slice(4)).toEqual(['123', '1234', '貼る', '貼る!']);
  });

  it('打って元に戻したら、変えなかったことにする。戻した後に打つと、別の 1 回になる', () => {
    let drafts = beginDrafts(draft('0'));
    drafts = changeDraft(drafts, draft('01'), 'teeth');
    drafts = changeDraft(drafts, draft('0'), 'teeth');
    expect([drafts.past, drafts.now.text]).toEqual([[], '0']);
    drafts = undoDraft(changeDraft(changeDraft(drafts, draft('02'), 'teeth'), draft('023'), 'teeth'));
    expect([drafts.now.text, drafts.future.length]).toEqual(['0', 1]);
    expect(changeDraft(drafts, draft('04'), 'teeth')).toMatchObject({ past: [draft('0')], future: [] });
  });

  it('200 回ぶんたまった後で、打ってから元の値に打ち直しても、いちばん古いものを失わない。戻れるのは 200 回まで', () => {
    let drafts = beginDrafts(draft('0'));
    for (let i = 1; i <= KEPT; i += 1) drafts = changeDraft(drafts, draft(`${i}`));
    const { past } = drafts;
    expect([past.length, past[0]]).toEqual([KEPT, draft('0')]);
    const typed = changeDraft(changeDraft(drafts, draft('2000'), 'teeth'), draft('20'), 'teeth');
    expect(changeDraft(typed, draft(`${KEPT}`), 'teeth').past).toEqual(past);
    // 打ったまま欄を離れても、別の欄を打っても、そのまま戻しても、200 回まで
    for (const ended of [leaveField(typed), changeDraft(typed, draft('x')), redoDraft(typed)]) expect(ended.past.length).toBe(KEPT);
    let steps = 0;
    for (let now = changeDraft(typed, draft('y'), 'module'); undoDraft(now).now !== now.now; now = undoDraft(now)) steps += 1;
    expect(steps).toBe(KEPT);
  });

  it('でたらめな順で変えて戻しても、別に書いた一覧と同じ。覚えるのは 200 回前まで', () => {
    const next = randomNumbers(7);
    let drafts = beginDrafts(draft('はじめ'));
    let list = [draft('はじめ')];
    let at = 0;
    let deepest = 0;
    for (let i = 0; i < 4000; i += 1) {
      const dice = next();
      if (dice < 0.62) {
        const made = draft(`${i}`, dice < 0.05 ? 'quartz-1' : null);
        list = [...list.slice(0, at + 1), made].slice(-(KEPT + 1));
        at = list.length - 1;
        drafts = changeDraft(drafts, made);
      } else if (dice < 0.86) {
        at = Math.max(0, at - 1);
        drafts = undoDraft(drafts);
      } else {
        at = Math.min(list.length - 1, at + 1);
        drafts = redoDraft(drafts);
      }
      deepest = Math.max(deepest, at);
      expect([drafts.past.length, drafts.now, drafts.future.length]).toEqual([at, list[at], list.length - 1 - at]);
    }
    expect(deepest).toBe(200);
  });
});
