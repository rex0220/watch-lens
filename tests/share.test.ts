import { describe, expect, it } from 'vitest';
import { beatFrom, breakable, changeFault, createSession, type FaultChange, initialState, inspect, KNOBS, MAX_SHARED_BEATS, placeOf, poseAt, secondsOf, type State, windMainspring } from '../src/engine';
import { isSampleId, type MechanicalId, sampleMovement } from '../src/samples';
import { decodeShare, encodeShare, type Shared } from '../src/share';
import { createPlayer } from '../src/ui/model/player';
import { CLOCK_IDS, mechanicalSample, randomNumbers } from './helpers';

const decode = (text: string) => decodeShare(text, isSampleId, sampleMovement);
const problem = (text: string): string => {
  const result = decode(text);
  return result.ok ? 'ok' : result.problem;
};
/** 見本を beats ビート動かし、途中で巻き、針を合わせた状態。 */
const played = (sample: MechanicalId, beats: number, teeth = 0, hands = 0): State => {
  const session = createSession(sampleMovement(sample), { limit: 10 });
  for (let i = 0; i < beats; i += 1) session.step();
  if (teeth > 0) session.wind(teeth);
  session.setHands(hands);
  return session.current.state;
};
/** 故障のある状態を、いろいろな順で操作して作る。止まったもの、巻いたもの、針を合わせたものも入れる。 */
function faulty(sample: MechanicalId, seed: number): State[] {
  const movement = sampleMovement(sample);
  const random = randomNumbers(seed);
  const states: State[] = [];
  for (let round = 0; round < 12; round += 1) {
    let state = initialState(movement);
    for (let i = 0; i < 9; i += 1) {
      const changes: FaultChange[] = [
        { type: 'knob', knob: KNOBS[Math.floor(random() * KNOBS.length)]!, level: Math.floor(random() * 11) },
        { type: 'tooth', mesh: Math.floor(random() * breakable(movement).length) },
        ...(i > 3 ? (['fork', 'click'] as const).map((part): FaultChange => ({ type: 'remove', part })) : []),
      ];
      state = changeFault(movement, state, changes[Math.floor(random() * changes.length)]!);
      for (let count = Math.floor(random() * 90); count > 0; count -= 1) {
        const beat = beatFrom(movement, state);
        if (typeof beat === 'string') break;
        state = beat.next;
      }
      if (random() < 0.3) state = windMainspring(movement, state, 1 + Math.floor(random() * 400)).state;
      if (state.faults !== undefined) states.push(state);
    }
  }
  return states;
}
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
    const { pose, beat, movement } = createPlayer(mechanicalSample(sample), { opening: { state, place } });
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
    const { pose, beat, movement, measured } = createPlayer(mechanicalSample(sample), { opening: { state, place } });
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

describe('故障のある時計の URL（LAB-10・5.17）', () => {
  const base = 'v=3&m=small-second-1&beat=8000&wound=338&hands=0&swing=4.830117598879214&elapsed=1000.0522';
  /** 衝撃の無い 1 件は、最後の静止だけに長さがある */
  const placeIn = (text: string): string => (text.includes('train=') ? '&stage=4&part=0' : '&stage=0&part=0');
  const open = (text: string): string => problem(`${text}${placeIn(text)}`);

  it('自分で作った状態は、書いて読むとビットまで同じ', () => {
    let longest = 0;
    const seen = { tooth: 0, fork: 0, click: 0, stopped: 0 };
    for (const sample of CLOCK_IDS) {
      const movement = sampleMovement(sample);
      for (const state of faulty(sample, 11)) {
        const beat = beatFrom(movement, state);
        // 衝撃の無い 1 件は、最後の静止だけに長さがある
        const place = typeof beat === 'string' ? { stage: 0, part: 0 } : beat.spin === null ? { stage: 2, part: 0.25 } : { stage: 4, part: 0.75 };
        const text = encodeShare({ sample, state, place })!;
        expect([text, decode(text)]).toEqual([text, { ok: true, shared: { sample, state, place } }]);
        expect(encodeShare((decode(text) as { shared: Shared }).shared)).toBe(text);
        longest = Math.max(longest, text.length);
        const { tooth, fork, click } = state.faults!;
        for (const [name, on] of Object.entries({ tooth: tooth !== null, fork, click, stopped: typeof beat === 'string' })) if (on) seen[name as keyof typeof seen] += 1;
      }
    }
    expect(Object.values(seen).every((count) => count > 20)).toBe(true);
    expect(longest).toBeLessThan(300);
  });

  // 公開した後は、この文字と結果を変えない（5.9）
  it.each([
    [`${base}&faults=1,2,3,4,5,0,0&tooth=2,9&stage=2&part=0.5`, { trainOil: 1, palletOil: 2, balanceOil: 3, magnet: 4, beatError: 5, tooth: { mesh: 2, at: 9 }, fork: false, click: false }, undefined],
    [`${base}&faults=0,0,0,0,0,1,0&train=70000,0.25,4000&stage=4&part=0.5`, { trainOil: 0, palletOil: 0, balanceOil: 0, magnet: 0, beatError: 0, tooth: null, fork: true, click: false }, { beat: 70_000, progress: 0.25, speed: 4000 }],
    [`${base}&faults=0,0,0,0,0,0,1&train=7400,0,0&stage=4&part=0.5`, { trainOil: 0, palletOil: 0, balanceOil: 0, magnet: 0, beatError: 0, tooth: null, fork: false, click: true }, { beat: 7400, progress: 0, speed: 0 }],
  ] as const)('書式: %s', (text, faults, train) => {
    const result = decode(text);
    if (!result.ok) throw new Error(result.problem);
    expect([result.shared.state.faults, result.shared.state.train]).toEqual([faults, train]);
    expect(encodeShare(result.shared)).toBe(text);
  });

  it('ありえない故障は、理由を返す', () => {
    const cases: Record<string, string[]> = {
      unreadable: ['', '&faults=1,0,0,0,0,0', '&faults=1,0,0,0,0,0,0,0', '&faults=1,0,0,0,0,0,x', '&faults=1,0,0,0,0,0,0&tooth=1', '&faults=1,0,0,0,0,0,0&tooth=', '&faults=0,0,0,0,0,1,0&train=8000,0', '&faults=1,0,0,0,0,0,0&faults=1,0,0,0,0,0,0', '&faults=1,0,0,0,0,0,0&tooth=1,2&tooth=1,2', '&faults=1,0,0,0,0,0,0&gear=1'],
      impossible: [
        '&faults=0,0,0,0,0,0,0', // 故障が 1 つも無い
        '&faults=11,0,0,0,0,0,0', '&faults=-1,0,0,0,0,0,0', '&faults=0.5,0,0,0,0,0,0', '&faults=0,0,0,0,0,2,0&train=8000,0,0', '&faults=0,0,0,0,0,-1,0&train=8000,0,0',
        // 8000 ビートで、三番車の噛み合いを通るのは 166 歯
        '&faults=0,0,0,0,0,0,0&tooth=2,1', '&faults=0,0,0,0,0,0,0&tooth=2,169', '&faults=0,0,0,0,0,0,0&tooth=2,2.5', '&faults=0,0,0,0,0,0,0&tooth=4,2', '&faults=0,0,0,0,0,0,0&tooth=-1,2', '&faults=0,0,0,0,0,0,0&tooth=0.5,2',
        // 部品を外していないのに train がある、外したのに無い
        '&faults=1,0,0,0,0,0,0&train=8000,0,0', '&faults=0,0,0,0,0,1,0', '&faults=0,0,0,0,0,0,1',
        '&faults=0,0,0,0,0,1,0&train=-1,0,0', '&faults=0,0,0,0,0,1,0&train=0.5,0,0', '&faults=0,0,0,0,0,1,0&train=1000000001,0,0', '&faults=0,0,0,0,0,1,0&train=8000,1,0', '&faults=0,0,0,0,0,1,0&train=8000,-0.5,0',
        '&faults=0,0,0,0,0,1,0&train=8000,0,-1', '&faults=0,0,0,0,0,1,0&train=8000,0,4500', // 満巻きで落ち着く速さは、4444 ラジアン/秒
        '&faults=0,0,0,0,0,1,0&train=1300000,0,0', // ゼンマイが足りない
        '&faults=0,0,0,0,0,1,1&train=8000,0,1', '&faults=0,0,0,0,0,0,1&train=8000,0.5,0', '&faults=0,0,0,0,0,0,1&train=8001,0,0',
      ],
    };
    for (const [expected, tails] of Object.entries(cases)) for (const tail of tails) expect([tail, open(base + tail)]).toEqual([tail, expected]);
    // 上の境目の、すぐ内側は開ける
    for (const tail of ['&faults=10,0,0,0,0,0,0', '&faults=0,0,0,0,0,0,0&tooth=2,2', '&faults=0,0,0,0,0,0,0&tooth=2,168', '&faults=0,0,0,0,0,1,0&train=8000,0,0', '&faults=0,0,0,0,0,1,0&train=8000,0,4444', '&faults=0,0,0,0,0,1,1&train=9000,0.5,0', '&faults=0,0,0,0,0,0,1&train=8000,0,0']) expect([tail, open(base + tail)]).toEqual([tail, 'ok']);
    expect(open(`${base.replace('small-second-1', 'stopwatch-1')}&faults=1,0,0,0,0,0,0`)).toBe('impossible');
    const start = `v=3&m=small-second-1&beat=0&wound=336&hands=0&swing=${initialState(sampleMovement('small-second-1')).swing}&elapsed=0&faults=0,0,0,0,0,1,0&train=`;
    expect([open(`${start}0,0,0`), open(`${start}5,0,0`)]).toEqual(['ok', 'impossible']);
  });

  it('輪列のビート数が、開ける範囲を超えたら、URL を作らない', () => {
    const state = faulty('small-second-1', 11).find(({ train }) => train !== undefined)!;
    const far: State = { ...state, train: { ...state.train!, beat: MAX_SHARED_BEATS + 1 } };
    expect(encodeShare({ sample: 'small-second-1', state: far, place: { stage: 0, part: 0 } })).toBeNull();
  });

  it('余分にほどけたぶんは、巻いた量の検査にも入る', () => {
    const movement = sampleMovement('small-second-1');
    // 二番車の歯が 20 回飛ぶと、2 歯ぶん多くほどける
    let state: State = { ...changeFault(movement, initialState(movement), { type: 'tooth', mesh: 1 }), beat: 580_000, elapsed: 72_500 };
    state = windMainspring(movement, state, 1000).state;
    const text = encodeShare({ sample: 'small-second-1', state, place: { stage: 0, part: 0 } })!;
    expect(decode(text)).toMatchObject({ ok: true });
    expect(problem(text.replace(/&tooth=[^&]*/, '').replace('faults=0', 'faults=1'))).toBe('impossible');
  });
});

describe('他人の作った URL の検査（SHR-02・5.9）', () => {
  it('形の違うものは、理由を返す', () => {
    expect(problem(URL_TEXT)).toBe('ok');
    const cases: Record<string, string[]> = {
      unreadable: [
        '', 'v', 'v=1', '&', '=', '=1', 'a=b&c=d', `${URL_TEXT}&`, `&${URL_TEXT}`, `${URL_TEXT}&x=1`, `${URL_TEXT}&beat=8000`, `${URL_TEXT}&__proto__=1`,
        URL_TEXT.replace('&hands=48123456', ''), URL_TEXT.replace('&m=small-second-1', ''), URL_TEXT.replace('v=1&', ''), URL_TEXT.replaceAll('&', ';'), `${URL_TEXT}${' '.repeat(1000)}`,
        change('v', ''), change('v', '0'), change('v', '01'), change('v', '-1'), change('v', '1.0'), change('v', 'x'), change('v', '2'), 'v=2', change('v', '3'), 'v=3', change('v', '5'), 'v=5', change('v', '6'), 'v=6', 'v=4', 'v=4&anything=1', change('v', '7'), 'v=7', 'v=7&anything=1',
        // 9〜11 は、機構をまるごと持つ版。展開してから decodeOwn で読む
        ...['9', '10', '11'].flatMap((version) => [change('v', version), `v=${version}`, `v=${version}&anything=1`]),
        ...['', ' 8000', '+8000', '8e3', '08000', '8000.0', '0x1f40', '8000n', 'NaN', 'Infinity', '1e999', '-0', '%38000', '８０００'].map((value) => change('beat', value)),
        change('swing', '4.8301175988792140'), change('elapsed', '.5'), change('part', '1e-1'), change('stage', 'rest'),
      ],
      newer: [change('v', '12'), change('v', '100'), 'v=12', 'v=12&anything=1'],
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
    good.push(
      ...CLOCK_IDS.flatMap((sample) =>
        faulty(sample, 3).map((state) => {
          const beat = beatFrom(sampleMovement(sample), state);
          return encodeShare({ sample, state, place: typeof beat === 'string' ? { stage: 0, part: 0 } : placeOf(beat, beat.seconds * random()) })!;
        }),
      ),
    );
    for (const text of good) expect([text, problem(text)]).toEqual([text, 'ok']); // 壊す前は、どれも開ける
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
            if (key === 'faults' || key === 'tooth' || key === 'train') {
              const group = value!.split(',');
              group[Math.floor(random() * group.length)] = random() < 0.5 ? pick(numbers) : String(Number(pick(group)) + pick([1, -1, 0.5]));
              items[which] = `${key}=${group.join()}`;
            } else items[which] = `${key}=${random() < 0.5 ? pick(numbers) : String(Number(value) * pick([1, -1, 1 + 1e-9, 0.7, 2]) + pick([0, 0, 1, -1, 0.1]))}`;
            text = items.join('&');
          }
        }
      }
      const result = decode(text);
      const name = result.ok ? 'ok' : result.problem;
      seen.set(name, (seen.get(name) ?? 0) + 1);
      if (!result.ok) continue;
      const { sample, state, place } = result.shared;
      const movement = mechanicalSample(sample);
      const player = createPlayer(movement, { opening: { state, place } });
      const { dailyRate, amplitude, hands } = inspect(movement, state);
      expect([player.seconds, player.clock, player.pose.balance, amplitude, dailyRate ?? 0, ...hands.map(({ angle }) => angle)].every(Number.isFinite)).toBe(true);
      if (player.beat !== null) expect(player.stage).toBe(place.stage);
    }
    for (const name of ['ok', 'unreadable', 'newer', 'unknown-sample', 'impossible']) expect([name, (seen.get(name) ?? 0) > 100]).toEqual([name, true]);
  });
});
