import { describe, expect, it } from 'vitest';
import {
  beatFrom, beatsLeft, checkMovement, type CheckResult, type Diagnostic, finished, forecast, type Forecast, gearDrift, initialState, type MechanicalMovement, MOST, paceOf, reviewForecast, settingOf, specOf, type State
} from '../src/engine';
import { LANGUAGES, tellProblem } from '../src/text';
import { longSpan } from '../src/text/format';
import { ja } from '../src/text/ja';
import { reviewFigure } from '../src/ui/model/figure-check';
import { fixed, gear, type Json, loosen, mesh, part, placed, randomNumbers, sample, without } from './helpers';

// 利用者の作った機構の検査と、機構の値（BLD-05・06・09〜11・16、docs/architecture.md 5.22）。形とグラフの検査は tests/parse.test.ts・compile.test.ts・check.test.ts。

type Name = Parameters<typeof sample>[0];
const CLOCKS = ['small-second', 'sweep-second', 'low-beat', 'eight-day', 'quartz'] as const;

function check(name: Name, change: (json: Json) => void = () => {}): { readonly json: Json; readonly result: CheckResult } {
  const json = sample(name);
  change(json);
  return { json, result: checkMovement(json) };
}
/** 動かせる機構と、その場の検査の知らせ（図に頼るものを含む） */
function passed(name: Name, change?: (json: Json) => void) {
  const { json, result } = check(name, change);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return { json, ...result, warnings: [...result.warnings, ...reviewFigure(result.definition, result.movement)] };
}
/** 動かして分かる知らせ */
function run(name: Name, change?: (json: Json) => void): { readonly seen: Forecast; readonly found: readonly Diagnostic[]; readonly movement: MechanicalMovement } {
  const { definition, movement } = passed(name, change);
  if (movement.kind !== 'mechanical') throw new Error('機械式ではありません');
  const seen = finished(forecast(movement));
  return { seen, found: reviewForecast(definition, movement, seen), movement };
}
/** 「種類 主な場所」。日本語と英語の文があることも確かめる。部品なら、番号を ID に直す */
const listed = (json: Json, found: readonly Diagnostic[]): string[] =>
  found.map((each) => placed(each).replace(/parts\[(\d+)\]/, (_, index: string) => json.parts[Number(index)].id));
const told = (found: readonly Diagnostic[], code: Diagnostic['code']): string[] => found.filter((each) => each.code === code).map((each) => tellProblem(each, 'ja'));

describe('モデルの機構', () => {
  it.each(CLOCKS)('%s では、何も知らせない（BLD-01）', (name) => {
    expect(passed(name).warnings).toEqual([]);
    if (name !== 'quartz') expect(run(name).found).toEqual([]);
  });

  it('ストップウォッチは、動かせないことだけを知らせる（BLD-02）', () => {
    const { json, result } = check('stopwatch', (each) => (each.beatsPerHour = 14_400));
    expect(result.ok ? [] : listed(json, result.diagnostics)).toEqual(['stopwatch-parts second-heart']);
    expect(result.ok ? [] : result.diagnostics.map(({ severity }) => severity)).toEqual(['unsupported']);
  });
});

describe('動かせない機構（BLD-02・16）', () => {
  it('分針が無いか、分針に力が届かなければ、時刻を読めない。ほかの誤りと一緒に知らせる', () => {
    const missing = check('small-second', (json) => without(json, 'minute-hand'));
    expect(missing.result.ok ? [] : listed(missing.json, missing.result.diagnostics)).toEqual(['no-minute parts']);
    const loose = check('small-second', (json) => loosen(json, 'minute-hand'));
    expect(loose.result.ok ? [] : listed(loose.json, loose.result.diagnostics)).toEqual(['no-minute minute-hand', 'unreached minute-hand']);
    const both = check('small-second', (json) => {
      without(json, 'minute-hand');
      loosen(json, 'escape-pinion');
    });
    expect(both.result.ok ? [] : listed(both.json, both.result.diagnostics)).toEqual(['not-driven spring', 'no-minute parts']);
  });

  it('部品・接続・歯の合計は、上限ちょうどまで動かせる', () => {
    const grown = (parts: number, connections: number, teeth: number) =>
      check('small-second', (json) => {
        const more = parts - json.parts.length;
        const now = json.parts.reduce((sum: number, each: Json) => sum + (each.teeth ?? 0), 0);
        for (let i = 0; i < more; i += 1) json.parts.push(gear(`more-${i}`, i === 0 ? 1 : Math.floor((teeth - now - 1) / (more - 1)) + (i <= (teeth - now - 1) % (more - 1) ? 1 : 0)));
        while (json.connections.length < connections) json.connections.push(fixed('more-0', 'more-1'));
      }).result;
    const { parts, connections, teeth } = MOST;
    expect([parts, connections, teeth]).toEqual([100, 200, 10_000]);
    expect(grown(parts, connections, teeth).ok).toBe(true);
    const sizes = (result: CheckResult) => (result.ok ? null : result.diagnostics.flatMap((each) => (each.code === 'too-large' ? [[placed(each), each.of, each.count]] : [])));
    expect(sizes(grown(parts + 1, connections, teeth))).toEqual([['too-large parts', 'parts', 101]]);
    expect(sizes(grown(parts, connections + 1, teeth))).toEqual([['too-large connections', 'connections', 201]]);
    expect(sizes(grown(parts, connections, teeth + 1))).toEqual([['too-large parts', 'teeth', 10_001]]);
  });

  it('形が壊れていれば、形の誤りだけを知らせる', () => {
    for (const json of [null, 1, 'x', [], {}, { format: 'watch-lens-movement', version: 1 }]) {
      const result = checkMovement(json);
      expect(result.ok ? [] : result.diagnostics.map(({ severity }) => severity)).toContain('error');
    }
  });
});

describe('針の速さ（BLD-09）', () => {
  it('分針が 1 時間に 1 回転しなければ、1 日のずれを、歯数の比だけで求めて知らせる', () => {
    const drift = (id: string, teeth: number) => told(passed('small-second', (json) => (part(json, id).teeth = teeth)).warnings, 'hand-speed')[0];
    expect(drift('third-wheel', 74)).toBe('分針が、1 時間に 1 回転しません。歯車の比だけで、時計は 1 日に 19 分 28 秒進みます。'); // 86,400 × (75/74 − 1) = 1,167.6 秒
    expect(drift('third-pinion', 9)).toBe('分針が、1 時間に 1 回転しません。歯車の比だけで、時計は 1 日に 2 時間 24 分遅れます。'); // 9/10
    // 12 時間以上ずれるなら、何倍の速さか
    expect(drift('third-pinion', 15)).toBe('分針が、1 時間に 1 回転しません。本来の 1.5 倍の速さです。');
    expect(drift('third-pinion', 14)).toContain('9 時間 36 分進みます');
    expect(drift('third-pinion', 5)).toBe('分針が、1 時間に 1 回転しません。本来の 0.5 倍の速さです。');
    // 香箱と筒カナの歯は、分針の速さに関わらない
    expect([drift('barrel', 71), drift('cannon-pinion', 10)]).toEqual([undefined, undefined]);
  });

  it('小数では 1 と区別できない比でも、進むか遅れるかを取り違えない（付録 B.37 の A4）', () => {
    // 分針を、12 段の輪列の先に付ける。24 の 12 乗 ÷ 歯数の積は、36520347436056576/36520347436056575
    const near = (first: number, teeth: readonly number[]) =>
      passed('small-second', (json) => {
        loosen(json, 'minute-hand');
        let last = 'center-wheel';
        teeth.forEach((count, i) => {
          const from = i === 0 ? first : 24;
          json.parts.push(gear(`from-${i}`, from), gear(`to-${i}`, count));
          json.connections.push(fixed(last, `from-${i}`), mesh(`from-${i}`, `to-${i}`));
          last = `to-${i}`;
        });
        json.connections.push(fixed(last, 'minute-hand'));
      });
    const fast = near(24, [5, 5, 7, 13, 23, 73, 79, 349, 577, 601, 1, 1]);
    expect(paceOf(fast.movement)).toEqual({ num: 36520347436056576n, den: 36520347436056575n });
    expect(told(fast.warnings, 'hand-speed')[0]).toBe('分針が、1 時間に 1 回転しません。歯車の比だけで、時計は 1 日に 0.1 秒未満進みます。');
    expect(gearDrift(fast.movement)!.daily).toBeGreaterThan(0);
  });

  it('時針と秒針は、分針と比べる。逆に回るものも知らせる', () => {
    const third = passed('small-second', (json) => (part(json, 'third-wheel').teeth = 74));
    expect(listed(third.json, third.warnings)).toEqual(['hand-speed minute-hand', 'hand-speed second-hand']);
    expect(told(third.warnings, 'hand-speed')[1]).toBe('秒針が、分針と合いません。分針に対して、本来の 0.9867 倍の速さです。'); // 74/75
    // 筒カナと筒車をじかに噛み合わせる
    const direct = passed('small-second', (json) => {
      without(json, 'minute-pinion', 'minute-wheel');
      json.connections.push(mesh('cannon-pinion', 'hour-wheel', 240));
      part(json, 'hour-wheel').teeth = 120;
    });
    expect(told(direct.warnings, 'hand-speed')).toEqual(['時針が、逆に回ります。']);
    expect(tellProblem(direct.warnings[0]!, 'en')).toBe('The hour hand turns backwards.');
  });

  it('力の届かない針は、速さを調べず、図に出ないことを書く。時針に届かなければ、日の裏の歯車は針と一緒に回さない（5.22 の条件 3）', () => {
    const { json, warnings, movement } = passed('small-second', (each) => without(each, 'minute-pinion'));
    expect(listed(json, warnings)).toEqual(['hands-only minute-hand', 'unreached hour-hand']);
    expect(told(warnings, 'unreached')).toEqual(['力が届かない部品です。時針は、図に出ません。']);
    expect(settingOf(movement)).toBeNull();
    // 時針が無ければ、比べるものが無いので、回せる。秒針は、日の裏の歯車で回るときだけ比べる
    const none = passed('small-second', (each) => without(each, 'minute-pinion', 'hour-wheel', 'hour-hand'));
    expect([none.warnings, [...settingOf(none.movement)!.gears].sort()]).toEqual([[], ['cannon-pinion', 'minute-wheel']]);
    const still = passed('small-second', (each) => loosen(each, 'second-hand'));
    expect([listed(still.json, still.warnings), settingOf(still.movement) === null]).toEqual([['unreached second-hand'], false]);
  });
});

describe('軸の中心と、噛み合いの輪（BLD-10）', () => {
  it('時針の軸が 0.01 mm を超えてずれるか、秒針の軸のずれが小さくて読めなければ、長さを知らせる', () => {
    const cannon = passed('small-second', (json) => (part(json, 'cannon-pinion').teeth = 11));
    expect(told(cannon.warnings, 'off-center')).toEqual(['時針の軸が、分針の軸から 0.050 mm ずれています。']); // 0.1 × (11 + 30 − 40) ÷ 2
    const sweep = passed('sweep-second', (json) => (part(json, 'third-wheel').teeth = 74));
    expect(told(sweep.warnings, 'off-center')).toEqual(['秒針の軸が、分針の軸から 0.053 mm ずれています。']); // 0.10588 ÷ 2
    expect(listed(sweep.json, sweep.warnings).at(-1)).toBe('off-center second-hand');
    // 許す長さの中なら、知らせない
    expect(told(passed('small-second', (json) => (part(json, 'minute-pinion').module = part(json, 'hour-wheel').module = 0.1004)).warnings, 'off-center')).toEqual([]);
  });

  it('輪を閉じる噛み合いで、歯と谷の位置がずれれば、知らせる', () => {
    // 筒カナと、同じ歯数の歯車を、2 枚の遊び車でつなぐ、ひし形の輪。2 つの向きの差が spread
    const loop = (spread: number) =>
      passed('small-second', (json) => {
        json.parts.push(gear('one', 30), gear('two', 30), gear('far', 10));
        const [a, b] = [130, 130 + spread];
        json.connections.push(mesh('cannon-pinion', 'one', a), mesh('one', 'far', b), mesh('cannon-pinion', 'two', b), mesh('two', 'far', a));
      });
    // 歯の位置の式を 4 つ足し引きすると、(10 + 30) × 2 × spread が 360° の倍数のとき、ちょうど閉じる
    for (const spread of [4.5, 90, 45, 91, 92.25, 60, 33.3]) {
      const over = (80 * spread) / 360;
      const shift = Math.abs(over - Math.round(over));
      const { json, warnings } = loop(spread);
      const uneven = warnings.flatMap((each) => (each.code === 'uneven-mesh' ? [each] : []));
      expect([spread, uneven.length]).toEqual([spread, shift > 0.01 ? 1 : 0]);
      for (const each of uneven) {
        expect(each).toMatchObject({ why: 'teeth', shift: expect.closeTo(shift, 9) });
        // 場所は、その噛み合いと、2 つの歯車
        const [link, ...gears] = each.where;
        expect(gears.map(([, index]) => json.parts[Number(index)].id)).toEqual(json.connections[Number(link[1])].parts);
      }
    }
    expect(told(loop(92.25).warnings, 'uneven-mesh')).toEqual(['噛み合いの輪が、ちょうど閉じません。この噛み合いで、歯と谷の位置が、歯 1 枚ぶんの 50% ずれます。本物では組めず、図では歯が重なって見えます。']);
  });

  it('輪の中の 2 つの歯車を同じ高さに置けなければ、知らせる', () => {
    // 分針の軸から、2 枚重ねの車（15 と 30 歯）と、遊び車（25 歯）の 2 通りで着く歯車
    const { json, warnings } = passed('small-second', (each) => {
      each.parts.push(gear('other', 20), gear('near', 15), gear('next', 30), gear('idler', 25), gear('goal', 40));
      const far = 4;
      /** 分針の軸から far だけ離れた goal へ、間の軸 1 つを通って行くときの、2 つの向き */
      const turns = (first: number, second: number): readonly [number, number] => {
        const angle = (a: number, b: number, c: number): number => (Math.acos((a * a + b * b - c * c) / (2 * a * b)) * 180) / Math.PI;
        return [angle(far, first, second), 360 - angle(far, second, first)];
      };
      const [a, b] = turns((10 + 15) / 20, (30 + 40) / 20);
      const [c, d] = turns((20 + 25) / 20, (25 + 40) / 20);
      each.connections.push(fixed('minute-hand', 'other'), fixed('near', 'next'));
      each.connections.push(mesh('cannon-pinion', 'near', a), mesh('next', 'goal', b), mesh('other', 'idler', 360 - c), mesh('idler', 'goal', 360 - d));
    });
    const level = warnings.filter((each) => each.code === 'uneven-mesh' && each.why === 'level');
    expect(listed(json, level)).toEqual(['uneven-mesh connections[20]']);
    expect(told(level, 'uneven-mesh')[0]).toContain('同じ高さに置けません');
  });
});

describe('針合わせ（P61）', () => {
  const notice = (change: (json: Json) => void, name: Name = 'small-second') => {
    const { json, warnings } = passed(name, change);
    return listed(json, warnings).filter((each) => each.startsWith('hands-only'));
  };
  it('日の裏の歯車を、針と一緒に回せない機構では、知らせる', () => {
    expect(notice((json) => (part(json, 'hour-wheel').teeth = 31))).toEqual(['hands-only minute-hand']);
    expect(notice((json) => (part(json, 'hour-wheel').teeth = 31), 'quartz')).toEqual(['hands-only minute-hand']);
    // 分針の比だけが違うのは、かまわない
    expect(notice((json) => (part(json, 'third-wheel').teeth = 74))).toEqual([]);
    // 時針も日の裏も無ければ、合わせるのは分針だけ
    expect(notice((json) => without(json, 'cannon-pinion', 'minute-wheel', 'minute-pinion', 'hour-wheel', 'hour-hand'))).toEqual([]);
  });
});

describe('計算の誤差を確かめた範囲（BLD-11・ENG-05）', () => {
  it('振動数は、18,000〜36,000 の外なら知らせる', () => {
    const at = (beats: number) => told(passed('small-second', (json) => (json.beatsPerHour = beats)).warnings, 'out-of-accuracy');
    expect([at(18_000), at(36_000)]).toEqual([[], []]);
    expect(at(17_999)).toEqual(['振動数（毎時 17,999 振動）が、計算の誤差を確かめた範囲（18,000〜36,000 振動）の外です。日差などの値は、目安としてください。']);
    expect(at(36_001)).toHaveLength(1);
    expect(passed('quartz').warnings).toEqual([]); // クオーツは、1 時間に 3,600
  });

  it('振り角は、180〜320° の外なら知らせる。動かした値で決める', () => {
    const weak = run('small-second', (json) => Object.assign(part(json, 'spring'), { torqueFull: 0.003, torqueEmpty: 0.001 }));
    expect(told(weak.found, 'out-of-accuracy')).toEqual(['落ち着いた振り角（174°）が、計算の誤差を確かめた範囲（180〜320°）の外です。日差などの値は、目安としてください。']);
    expect(weak.seen.amplitude).toBeCloseTo(173.8, 0);
  });

  it('まだ変わっている振り角を、落ち着いたとは書かない（P62、付録 B.37 の A6）', () => {
    const { seen, found } = run('small-second', (json) => {
      Object.assign(part(json, 'balance'), { quality: 1_000_000, amplitude: 120 });
      Object.assign(part(json, 'spring'), { torqueFull: 0.00002, torqueEmpty: 0.00002 });
    });
    expect(seen).toMatchObject({ settled: false, after: 5000, amplitude: expect.closeTo(163.5, 0) });
    expect(told(found, 'out-of-accuracy')).toEqual(['5,000 ビート動かしたところの振り角（164°。まだ変わっています）が、計算の誤差を確かめた範囲（180〜320°）の外です。日差などの値は、目安としてください。']);
    expect(tellProblem(found.find(({ code }) => code === 'out-of-accuracy')!, 'en')).toMatch(/^The amplitude after 5,000 beats \(164°, still changing\) is outside the range/);
  });
});

/** 本当に、止まるまで動かす */
function truth(movement: MechanicalMovement): NonNullable<Forecast['end']> {
  for (let state: State = initialState(movement); ; ) {
    const beat = beatFrom(movement, state);
    if (typeof beat === 'string') return { beat: state.beat, reason: beat, amplitude: (Math.abs(state.swing) * 180) / Math.PI };
    state = beat.next;
  }
}

describe('途中で止まるか（BLD-04・06・11）', () => {
  it('でたらめな強さと Q の機構で、止まるビート・わけ・振り角が、全部動かした結果と同じ', () => {
    const next = randomNumbers(5);
    const pick = (least: number, most: number): number => least * (most / least) ** next();
    const kinds = new Map<string, number>();
    for (let made = 0; made < 12; made += 1) {
      const { seen, movement } = run('small-second', (json) => {
        part(json, 'barrel').teeth = 24; // 動く時間を 1/3 にする
        Object.assign(part(json, 'spring'), { turns: 1, torqueFull: pick(0.00013, 0.004), torqueEmpty: next() < 0.4 ? pick(1e-9, 1e-4) : pick(1e-4, 0.004) });
        part(json, 'balance').quality = pick(5, 1000);
      });
      const { beat, reason, amplitude } = truth(movement);
      expect([made, seen.end]).toEqual([made, { beat, reason, amplitude: expect.closeTo(amplitude, 1) }]);
      kinds.set(reason, (kinds.get(reason) ?? 0) + 1);
    }
    expect([kinds.has('mainspring-empty'), kinds.size > 1]).toEqual([true, true]); // ほどけ切るものと、途中で止まるものがある
  });

  it('動き出さない・すぐ止まる・ほどけ切る少し前に止まる', () => {
    const still = run('small-second', (json) => (part(json, 'balance').amplitude = 20));
    expect(still.seen).toMatchObject({ amplitude: null, dailyRate: null, end: { beat: 0, reason: 'unlock-not-reached' } });
    expect(told(still.found, 'stops')).toEqual(['満巻きでも、動き出しません。テンプの振れが小さく、振り石がアンクルに届きません。']);
    const strong = run('small-second', (json) => (part(json, 'spring').torqueFull = 0.012));
    expect(strong.seen).toMatchObject({ amplitude: null, settled: false, end: { beat: 116 } });
    // 3,000 ビートでは 284° で動いているのに、5 時間分を残さずに止まる（付録 B.36）
    const late = run('small-second', (json) => (part(json, 'spring').torqueEmpty = 1e-12));
    expect(late.seen).toMatchObject({ settled: true, after: 1000, end: { beat: 1_198_835, reason: 'out-of-model' } });
    expect(late.seen.amplitude).toBeCloseTo(283.8, 1);
    expect(told(late.found, 'stops')[0]).toMatch(/^満巻きから 41\.6 時間ほどで、ほどけ切る前に止まります。止まる前の振り角は \d+° です。/);
  });

  it('満巻きでも 1 ビート動かす巻きが無ければ、Q が大きくても、動き出さないと知らせる（付録 B.37 の A3）', () => {
    for (const quality of [250, 1251]) {
      const { seen, found, movement } = run('small-second', (json) => {
        for (const id of ['barrel', 'center-wheel', 'third-wheel', 'fourth-wheel']) part(json, id).teeth = 1;
        part(json, 'balance').quality = quality;
      });
      expect(beatsLeft(movement, initialState(movement))).toBe(0);
      expect(seen).toEqual({ amplitude: null, dailyRate: null, after: 0, settled: false, end: { beat: 0, reason: 'mainspring-empty', amplitude: expect.closeTo(284, 0) } });
      expect(found.map(({ code }) => code)).toEqual(['stops']);
      expect(told(found, 'stops')).toEqual(['満巻きでも、動き出しません。ゼンマイの巻きが、1 ビートを動かすのに足りません。']);
      expect(found[0]!.where[0]).toEqual(['parts', sample('small-second').parts.findIndex(({ type }: Json) => type === 'mainspring')]);
    }
  });

  it('ほどけ切るまで動かし終えたら、Q が大きくても、確かめたことになる', () => {
    const { seen, found, movement } = run('small-second', (json) => {
      part(json, 'balance').quality = 1251;
      // 香箱を 1 歯にすると、1 巻きで 5 分動く。二番車に届くトルクは、Q を大きくしたぶんだけ弱くする
      part(json, 'barrel').teeth = 1;
      Object.assign(part(json, 'spring'), { turns: 1, torqueFull: 0.0048 / 72 / 5, torqueEmpty: 0.0024 / 72 / 5 });
    });
    const all = beatsLeft(movement, initialState(movement));
    expect([all > 0 && all < 5000, seen.after, seen.settled]).toEqual([true, all, false]);
    expect([seen.end, truth(movement).beat]).toEqual([{ ...truth(movement), amplitude: expect.closeTo(truth(movement).amplitude, 6) }, all]);
    expect(told(found, 'unsure')).toEqual([]);
  });

  it('落ち着くまでが長いテンプ（Q が 1,250 より大きい）と、とても長く動く機構では、確かめていないと書く（P62）', () => {
    /** 押す力とテンプの摩擦を、同じ割合で変える */
    const quality = (value: number) =>
      run('small-second', (json) => {
        part(json, 'balance').quality = value;
        Object.assign(part(json, 'spring'), { torqueFull: (0.0048 * 250) / value, torqueEmpty: (0.0024 * 250) / value });
      });
    const edge = quality(1250);
    expect([edge.seen.settled, edge.seen.after, edge.seen.end]).toEqual([true, 5000, expect.anything()]);
    expect(told(edge.found, 'unsure')).toEqual([]);
    const over = quality(1251);
    expect(over.seen).toMatchObject({ settled: false, after: 5000, end: null, amplitude: expect.any(Number) });
    expect(told(over.found, 'unsure')[0]).toContain('Q 値が大きく');

    // ゼンマイから二番カナまでに、1,000 対 1 の噛み合いを 4 つ入れる。ほどけ切るまでのビート数は、整数で数えられる大きさを超える
    const endless = run('small-second', (json) => {
      without(json, 'barrel');
      part(json, 'center-pinion').module = 0.01;
      let last = 'center-pinion';
      for (let i = 0; i < 4; i += 1) {
        json.parts.push(gear(`big-${i}`, 1000, 0.01), gear(`small-${i}`, 1, 0.01));
        json.connections.push(mesh(`big-${i}`, last), fixed(`big-${i}`, `small-${i}`));
        last = `small-${i}`;
      }
      json.connections.push(fixed('spring', 'small-3'));
      // 二番カナに届くトルクの割合だけ、テンプとガンギ車を軽くする
      const share = (5 * 12) / 1000 ** 4 / ((0.008 * 12) / 72);
      Object.assign(part(json, 'spring'), { torqueFull: 5, torqueEmpty: 2.5 });
      for (const id of ['balance', 'escape-wheel']) part(json, id).inertia *= share;
    });
    expect(endless.seen).toMatchObject({ settled: true, end: null, amplitude: expect.closeTo(283.8, 0) });
    expect(told(endless.found, 'unsure')).toEqual(['ほどけ切る前に止まるかは、確かめていません。動く時間が、とても長い機構です。']);
    expect(beatsLeft(endless.movement, initialState(endless.movement))).toBe(Number.MAX_SAFE_INTEGER - 1);
  });

  it('短い区切りで計算し、途中でやめられる', () => {
    const work = forecast((passed('small-second').movement as MechanicalMovement));
    expect(work.next()).toEqual({ done: false, value: undefined });
    work.return({ amplitude: null, dailyRate: null, after: 0, settled: false, end: null });
    expect(work.next().done).toBe(true);
  });
});

describe('機構の値（BLD-06）', () => {
  it('針の 1 回転の時間と、ほどけ切るまでの時間が、歯数の比から求めた値と同じ', () => {
    const next = randomNumbers(11);
    const teeth = (least: number, most: number): number => least + Math.floor(next() * (most - least + 1));
    for (let i = 0; i < 40; i += 1) {
      const n: Record<string, number> = {
        barrel: teeth(60, 90), 'center-pinion': teeth(8, 14), 'center-wheel': teeth(60, 90), 'third-pinion': teeth(8, 12), 'third-wheel': teeth(60, 90), 'fourth-pinion': teeth(8, 12), 'fourth-wheel': teeth(60, 90), 'escape-pinion': teeth(6, 9),
        'cannon-pinion': teeth(8, 14), 'minute-wheel': teeth(20, 40), 'minute-pinion': teeth(6, 12), 'hour-wheel': teeth(20, 40),
      };
      const beats = teeth(18_000, 36_000);
      const { movement } = passed('small-second', (json) => {
        json.beatsPerHour = beats;
        for (const [id, count] of Object.entries(n)) part(json, id).teeth = count;
      });
      const { hands, unwinding, consumption } = specOf(movement);
      /** ガンギ車（20 歯）は、40 ビートで 1 回転 */
      const second = ((40 * 3600) / beats) * (n['fourth-wheel']! / n['escape-pinion']!);
      const minute = second * (n['third-wheel']! / n['fourth-pinion']!) * (n['center-wheel']! / n['third-pinion']!);
      const hour = minute * (n['minute-wheel']! / n['cannon-pinion']!) * (n['hour-wheel']! / n['minute-pinion']!);
      for (const [kind, seconds] of [['hour', hour], ['minute', minute], ['second', second]] as const) {
        const found = hands.find((each) => each.kind === kind);
        expect([(found?.seconds ?? 0) / seconds, found?.backwards]).toEqual([expect.closeTo(1, 12), false]);
      }
      expect(unwinding! / (7 * minute * (n.barrel! / n['center-pinion']!))).toBeCloseTo(1, 12);
      expect(consumption).toBeNull();
    }
  });

  it('クオーツでは、電気の使い道。無い針は並べず、力の届かない針は時間を null にする', () => {
    const { hands, unwinding, consumption } = specOf(passed('quartz').movement);
    expect([hands.map(({ kind, seconds }) => [kind, seconds]), unwinding]).toEqual([[['hour', 43_200], ['minute', 3600], ['second', 60]], null]);
    expect(consumption!.current * 1e6).toBeCloseTo(2.48, 2);
    const bare = specOf(passed('small-second', (json) => (without(json, 'second-hand'), loosen(json, 'hour-hand'))).movement);
    expect(bare.hands).toEqual([{ kind: 'hour', seconds: null, backwards: false }, { kind: 'minute', seconds: 3600, backwards: false }]);
  });

  it('時間の長さを、時・分・秒に分けて書く', () => {
    const write = (seconds: number, n?: number): string => longSpan(seconds, ja.span, n);
    expect([write(1167.57), write(8640), write(3600), write(59.96, 1), write(12.34, 1), write(43_200), write(3552), write(3599.97, 1), write(3599.94, 1), write(0.1, 1)]).toEqual([
      '19 分 28 秒', '2 時間 24 分', '1 時間', '1 分', '12.3 秒', '12 時間', '59 分 12 秒', '1 時間', '59 分 59.9 秒', '0.1 秒',
    ]);
    expect(Object.keys(LANGUAGES)).toEqual(['ja', 'en']);
  });
});
