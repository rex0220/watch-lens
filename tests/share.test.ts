import { describe, expect, it } from 'vitest';
import { beatFrom, createSession, inspect, MAX_SHARED_BEATS, poseAt, secondsOf, type State } from '../src/engine';
import { isSampleId, type SampleId, sampleMovement } from '../src/samples';
import { decodeShare, encodeShare, type Shared } from '../src/share';
import { createPlayer } from '../src/ui/model/player';
import { CLOCK_IDS, randomNumbers } from './helpers';

const decode = (text: string) => decodeShare(text, isSampleId, sampleMovement);
const problem = (text: string): string => {
  const result = decode(text);
  return result.ok ? 'ok' : result.problem;
};
/** 見本を beats ビート動かし、途中で巻き、針を合わせた状態。 */
const played = (sample: SampleId, beats: number, teeth = 0, hands = 0): State => {
  const session = createSession(sampleMovement(sample), { limit: 10 });
  for (let i = 0; i < beats; i += 1) session.step();
  if (teeth > 0) session.wind(teeth);
  session.setHands(hands);
  return session.current.state;
};
const URL_TEXT = 'v=1&m=small-second-1&beat=8000&wound=338&hands=48123456&swing=4.830117598879214&elapsed=1000.0522&stage=2&part=0.3512';
const change = (key: string, value: string): string => URL_TEXT.replace(new RegExp(`(^|&)${key}=[^&]*`), `$1${key}=${value}`);

describe('共有 URL の書き方と読み方（SHR-01・5.9）', () => {
  it('書いて読むと、5 つの値はビットまで同じで、段階も同じ', () => {
    const random = randomNumbers(5);
    for (const sample of CLOCK_IDS) {
      const movement = sampleMovement(sample);
      for (const beats of [0, 1, 2, 777, 7201]) {
        const state = played(sample, beats, 1, Math.floor(random() * 86_400_000));
        const beat = beatFrom(movement, state);
        if (typeof beat === 'string') throw new Error(beat);
        const places = [0, 1, 2, 3, 4].flatMap((stage) => [0, random(), 1 - 2 ** -53].map((part) => ({ stage, part })));
        for (const place of [...places, { stage: 4, part: 1 }]) {
          const text = encodeShare({ sample, state, place })!;
          const result = decode(text);
          expect(result).toEqual({ ok: true, shared: { sample, state, place } });
          expect(text.length).toBeLessThan(170);
          // 開いた画面も、同じ段階にいる。もう一度書くと、同じ文字になる
          const player = createPlayer(movement, { opening: { state, place } });
          expect(player.place.stage).toBe(place.stage);
          expect(player.pose).toEqual(poseAt(movement, beat, secondsOf(beat, place)));
          expect(encodeShare((result as { shared: Shared }).shared)).toBe(text);
        }
      }
    }
  });

  it('再生の状態から書いた URL を開くと、同じ時計の、同じ姿になる', () => {
    const player = createPlayer(sampleMovement('sweep-second-1'));
    player.setAnimated(false);
    player.setSpeed(1);
    player.run();
    player.advance(12.345, () => true);
    player.sync(1_234_567.8);
    player.advance(0.0321, () => true);
    const text = encodeShare({ sample: 'sweep-second-1', state: player.record.state, place: player.place })!;
    const result = decode(text);
    if (!result.ok) throw new Error(result.problem);
    const other = createPlayer(sampleMovement(result.shared.sample), { opening: result.shared });
    expect(other.record.state).toEqual(player.record.state);
    expect(other.stage).toBe(player.stage);
    expect(other.seconds).toBeCloseTo(player.seconds, 14);
    expect(other.clock).toBeCloseTo(player.clock, 9);
  });

  // 公開した後は、この 4 つの文字と結果を変えない。計算のしかたを変えて合わなくなったら、`v` をどうするかを決める（5.9）
  it.each([
    ['v=1&m=small-second-1&beat=20011&wound=337&hands=7654321&swing=-4.93781407347349&elapsed=2501.506525148724&stage=1&part=0.25', 'unlock', -24.500378723824475, 4.711611293043168, 261, 0.12500658371248974, 4.937813046042731],
    ['v=1&m=sweep-second-1&beat=20012&wound=337&hands=15308642&swing=4.937813046042731&elapsed=2501.6315317324365&stage=2&part=0.5', 'impulse', -2.9715250863560563, 0.5714471319915493, 248.50433313903278, 0.125006583713817, -4.937812018611758],
    ['v=1&m=low-beat-1&beat=20013&wound=337&hands=22962963&swing=-5.035669017022009&elapsed=4002.803871581703&stage=3&part=0.75', 'drop', 30.781102850347416, -5, 313.09375000000006, 0.20001021634950134, 5.035667332164902],
    ['v=1&m=eight-day-1&beat=20014&wound=384&hands=30617284&swing=4.95009752909419&elapsed=2501.8813945294564&stage=4&part=1', 'hold', -283.61968374993756, 5, 225, 0.1250065680449629, -4.950097304901465],
  ] as const)('決めた URL を開くと、いつも同じ段階、同じ姿、同じ次の 1 ビートになる: %s', (text, phase, balance, fork, escape, length, swing) => {
    const result = decode(text);
    if (!result.ok) throw new Error(result.problem);
    const { sample, state, place } = result.shared;
    const { pose, beat, movement } = createPlayer(sampleMovement(sample), { opening: { state, place } });
    expect(pose.phase).toBe(phase);
    expect([pose.balance, pose.fork, pose.bodies[movement.escapeBody]]).toEqual([balance, fork, escape].map((value) => expect.closeTo(value, 9)));
    expect([beat!.seconds, beat!.next.swing]).toEqual([expect.closeTo(length, 13), expect.closeTo(swing, 11)]);
    expect(encodeShare(result.shared)).toBe(text);
  });

  // v1.3.0 を公開した後は、上と同じく変えない
  it.each([
    ['v=2&m=stopwatch-1&beat=0&wound=336&swing=2.6179938779914944&elapsed=0&pushes=0&from=0,2.6179938779914944,0&zero=0,0,0,0&stage=0&part=0', 'rest', 150.00000000000003, 0, 0, 0, null, null],
    ['v=2&m=stopwatch-1&beat=0&wound=336&swing=2.6179938779914944&elapsed=0&pushes=1&from=0,2.6179938779914944,0&zero=0,0,0,0&stage=0&part=0.5803382878288511', 'rest', 85.82867417145306, 0, 0, 0.030999999999999996, 0.1625676044412115, -3.1783361555690095],
    ['v=2&m=stopwatch-1&beat=500&wound=336&swing=5.061766908223322&elapsed=100.06863852783192&pushes=2&from=2,0.028491780044353376,0.49880889680594137&zero=0,0,0,0&stage=0&part=0', 'impulse', 1.63245874735651, 116.20670343695406, 100.0632216093841, 100.06863852783192, null, null],
    ['v=2&m=stopwatch-1&beat=500&wound=336&swing=5.061766908223322&elapsed=100.06863852783192&pushes=3&from=2,0.028491780044353376,0.49880889680594137&zero=500,0.3161080469204948,0.49880889680594137,100.06863852783192&stage=0&part=0', 'impulse', 1.63245874735651, 116.20670343695406, 0, 0, null, null],
    ['v=2&m=stopwatch-1&beat=500&wound=336&swing=5.061766908223322&elapsed=100.06863852783192&pushes=4&from=2,0.028491780044353376,0.49880889680594137&zero=500,0.3161080469204948,0.49880889680594137,100.06863852783192&stage=4&part=0.013790602216919603', 'hold', -29.970629878575487, 108, 0.13677839061590102, 0.02, 0.10118183885329282, -1.8028919366921985],
    ['v=2&m=stopwatch-1&beat=9650&wound=336&swing=5.0493197572717765&elapsed=1930.0662790571948&pushes=4&zero=500,0.3161080469204948,0.49880889680594137,100.06863852783192&stage=3&part=0.49999999999999883', 'drop', -29.188396711962152, 109.87500000000001, 1830.1055283906162, 1830.1041928200657, 0.20001018963063363, -5.049318076969871],
    ['v=2&m=stopwatch-1&beat=9650&wound=336&swing=5.0493197572717765&elapsed=1930.1728313478977&pushes=5&from=4,-0.5094336260020265,0.5327343116848589&zero=500,0.3161080469204948,0.49880889680594137,100.06863852783192&stage=0&part=0', 'hold', -29.188396711962152, 108, 1830.1367783906162, 1830.1041928200657, null, null],
  ] as const)('ストップウォッチの決めた URL を開くと、いつも同じ段階、同じ姿、同じ計測、同じ次の 1 ビートになる: %s', (text, phase, balance, escape, shown, ran, length, swing) => {
    const result = decode(text);
    if (!result.ok) throw new Error(result.problem);
    const { sample, state, place } = result.shared;
    const { pose, beat, movement, measured } = createPlayer(sampleMovement(sample), { opening: { state, place } });
    expect(pose.phase).toBe(phase);
    expect([pose.balance, pose.bodies[movement.escapeBody], measured!.shown, measured!.ran]).toEqual([balance, escape, shown, ran].map((value) => expect.closeTo(value, 9)));
    expect(beat === null ? [null, null] : [beat.seconds, beat.next.swing]).toEqual(length === null ? [null, null] : [expect.closeTo(length, 13), expect.closeTo(swing, 11)]);
    expect(encodeShare(result.shared)).toBe(text);
  });

  it('ゼンマイの切れた状態も開ける。位置は初めだけ', () => {
    const text = (stage: number, part: number) => `v=1&m=small-second-1&beat=1209600&wound=336&hands=0&swing=3.5&elapsed=151207&stage=${stage}&part=${part}`;
    expect(problem(text(0, 0))).toBe('ok');
    for (const [stage, part] of [[0, 0.5], [1, 0], [4, 1], [0, 1]] as const) expect(problem(text(stage, part))).toBe('impossible');
  });

  it('長さが 0 の段階には、いられない', () => {
    // 振り石がアンクルに触れる角度ちょうど（26°）から始まるビート
    const text = (stage: number, part: number) => `v=1&m=small-second-1&beat=2&wound=336&hands=0&swing=0.4537856055185257&elapsed=0.25&stage=${stage}&part=${part}`;
    for (const part of [0, 0.5]) expect(problem(text(0, part))).toBe('impossible');
    expect(problem(text(1, 0))).toBe('ok');
  });

  it('ビート数が上限を超えた時計の URL は作らない', () => {
    const state = played('small-second-1', 2);
    const place = { stage: 0, part: 0 };
    expect(encodeShare({ sample: 'small-second-1', state: { ...state, beat: MAX_SHARED_BEATS }, place })).not.toBeNull();
    expect(encodeShare({ sample: 'small-second-1', state: { ...state, beat: MAX_SHARED_BEATS + 1 }, place })).toBeNull();
  });
});

describe('他人の作った URL の検査（SHR-02・5.9）', () => {
  it('形の違うものは、理由を返す', () => {
    expect(problem(URL_TEXT)).toBe('ok');
    const cases: Record<string, string[]> = {
      unreadable: [
        '', 'v', 'v=1', '&', '=', '=1', 'a=b&c=d', `${URL_TEXT}&`, `&${URL_TEXT}`, `${URL_TEXT}&x=1`, `${URL_TEXT}&beat=8000`, `${URL_TEXT}&__proto__=1`,
        URL_TEXT.replace('&hands=48123456', ''), URL_TEXT.replace('&m=small-second-1', ''), URL_TEXT.replace('v=1&', ''), URL_TEXT.replaceAll('&', ';'), `${URL_TEXT}${' '.repeat(1000)}`,
        change('v', ''), change('v', '0'), change('v', '01'), change('v', '-1'), change('v', '1.0'), change('v', 'x'), change('v', '2'), 'v=2',
        ...['', ' 8000', '+8000', '8e3', '08000', '8000.0', '0x1f40', '8000n', 'NaN', 'Infinity', '1e999', '-0', '%38000', '８０００'].map((value) => change('beat', value)),
        change('swing', '4.8301175988792140'), change('elapsed', '.5'), change('part', '1e-1'), change('stage', 'rest'),
      ],
      newer: [change('v', '3'), change('v', '10'), 'v=3', 'v=4&anything=1'],
      'unknown-sample': ['', 'small-second', 'small-second-2', 'toString', '__proto__', '<script>', 'small-second-1%20'].map((value) => change('m', value)),
      impossible: [
        change('beat', '-2'), change('beat', '0.5'), change('beat', '8001'), change('beat', '1000000002'), change('wound', '335'), change('wound', '339'), change('hands', '86400000'),
        change('hands', '1.5'), change('swing', '0'), change('swing', '-4.8'), change('swing', '7'), change('elapsed', '0'), change('elapsed', '2001'),
        change('stage', '5'), change('stage', '-1'), change('stage', '1.5'), change('part', '1'), change('part', '1.5'), change('part', '-0.1'),
        change('m', 'eight-day-1'), // 8 日巻きの満巻きは 384 歯で、巻いた量が足りない
        change('m', 'stopwatch-1'), // ストップウォッチは v=2
      ],
    };
    for (const [expected, texts] of Object.entries(cases)) for (const text of texts) expect([text, problem(text)]).toEqual([text, expected]);
  });

  it('でたらめな文字 100,000 通りで、例外を出さない。開けたものは、次のビートと計測の値まで求められる', () => {
    const random = randomNumbers(31);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const good = CLOCK_IDS.flatMap((sample) =>
      [0, 1, 3700, 9001].map((beats) => encodeShare({ sample, state: played(sample, beats, 1, 5), place: { stage: beats % 5, part: 0.25 } })!),
    );
    const numbers = ['0', '1', '-1', '2', '4', '0.5', '336', '384', '1e21', '1e-7', '5e-324', '1.7976931348623157e+308', '9007199254740991', '1000000000', '86399999', '', 'NaN'];
    const letters = 'v=1&m.-e0987654321abcstagepartswing%\u0000あ😀\ud800';
    const seen = new Map<string, number>();
    for (let i = 0; i < 100_000; i += 1) {
      let text = pick(good);
      const kind = random();
      if (kind < 0.1) text = Array.from({ length: Math.floor(random() * 60) }, () => pick([...letters])).join('');
      else {
        for (let edits = 1 + Math.floor(random() * 2); edits > 0; edits -= 1) {
          const at = Math.floor(random() * text.length);
          if (kind < 0.3) text = text.slice(0, at) + pick([...letters]) + text.slice(at + Math.floor(random() * 3));
          else if (kind < 0.4) text = text.split('&').sort(() => random() - 0.5).slice(random() < 0.5 ? 1 : 0).join('&');
          else {
            const items = text.split('&');
            const which = Math.floor(random() * items.length);
            const [key, value] = items[which]!.split('=');
            items[which] = `${key}=${random() < 0.5 ? pick(numbers) : String(Number(value) * pick([1, -1, 1 + 1e-9, 0.7, 2]) + pick([0, 0, 1, -1, 0.1]))}`;
            text = items.join('&');
          }
        }
      }
      const result = decode(text);
      const name = result.ok ? 'ok' : result.problem;
      seen.set(name, (seen.get(name) ?? 0) + 1);
      if (!result.ok) continue;
      const { sample, state, place } = result.shared;
      const movement = sampleMovement(sample);
      const player = createPlayer(movement, { opening: { state, place } });
      const { dailyRate, amplitude, hands } = inspect(movement, state);
      expect([player.seconds, player.clock, player.pose.balance, amplitude, dailyRate ?? 0, ...hands.map(({ angle }) => angle)].every(Number.isFinite)).toBe(true);
      if (player.beat !== null) expect(player.stage).toBe(place.stage);
    }
    for (const name of ['ok', 'unreadable', 'newer', 'unknown-sample', 'impossible']) expect([name, (seen.get(name) ?? 0) > 100]).toEqual([name, true]);
  });
});
