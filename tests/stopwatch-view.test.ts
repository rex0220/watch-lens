import { describe, expect, it } from 'vitest';
import { energyOf, initialState, inspect, poseAt, type State } from '../src/engine';
import { MECHANICAL_IDS, sampleMovement } from '../src/samples';
import { tellHappening, tellScene, type Text, TEXTS } from '../src/text';
import { digits, fixed, lap, signed, withUnit } from '../src/text/format';
import { dialOf, handAngle } from '../src/ui/model/dial';
import { SCALE } from '../src/ui/model/geometry';
import { INITIAL_LAYERS, layersIn, revealing, SPREAD_LAYERS } from '../src/ui/model/look';
import { partDetails } from '../src/ui/model/part-details';
import { partRows } from '../src/ui/model/part-rows';
import { bodyKey, CONTROL_KEYS, type PartKey, partKeys, partName } from '../src/ui/model/parts';
import { createPlayer, type MechanicalPlayer, shareAt } from '../src/ui/model/player';
import { storyOf } from '../src/ui/model/story';
import { createSchedule, type Strike } from '../src/ui/sound/schedule';
import { CLOCK_IDS, randomNumbers } from './helpers';

// ストップウォッチの、図・値・解説・音（SWT-01〜09、docs/architecture.md 5.16）

const movement = sampleMovement('stopwatch-1');
const { ja, en } = TEXTS;
const always = () => true;
const DEG = Math.PI / 180;

const make = (state?: State): MechanicalPlayer => {
  const player = createPlayer(movement, state === undefined ? {} : { opening: { state, place: { stage: 0, part: 0 } } });
  player.setAnimated(false);
  player.setSpeed(1);
  return player;
};
/** 始めて seconds 秒進めて止める */
const measure = (player: MechanicalPlayer, seconds: number): void => {
  player.press('start');
  player.advance(seconds, always);
  player.press('stop');
};
/** 計っている時計を Pause し、いまのビートの、その段階のまん中へ移る */
const into = (player: MechanicalPlayer, stage: number): void => {
  player.pause();
  const { beat } = player;
  const { from, seconds } = beat!.segments[stage]!;
  player.moveTo(shareAt(beat!, from + seconds / 2));
  expect([player.stage, player.seconds]).toEqual([stage, expect.closeTo(from + seconds / 2, 9)]);
};
const told = (player: MechanicalPlayer, text: Text = ja): readonly string[] => {
  const { happening } = storyOf(player);
  return happening === null ? [] : tellHappening(happening, text);
};
const scene = (player: MechanicalPlayer, text: Text = ja): string => tellScene(storyOf(player).scene, text);
const keyNamed = (name: string): PartKey => bodyKey(movement.bodies.find((body) => body.name === name)!.index);

describe('文字盤と部品（SWT-01）', () => {
  it('中心に 60 秒計、12 時の側に 30 分計。目盛りの数は、歯車の比から決まる', () => {
    const { hands, scale, small, radius } = dialOf(movement);
    expect(hands.map(({ kind }) => kind)).toEqual(['minute', 'second']);
    // 1/5 秒ごとの目盛り。1 秒ごとと 5 秒ごとは長くする
    expect(scale).toEqual({ marks: 300, long: 25, middle: 5, numbers: [60, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] });
    expect(small!.scale).toEqual({ marks: 30, long: 5, middle: 5, numbers: [30, 5, 10, 15, 20, 25] });
    const [minute, second] = hands;
    expect(Math.hypot(...second!.center)).toBeLessThan(0.1);
    expect(second!.length).toBeGreaterThan(radius * 0.8);
    // 12 時の側（y は下が正）。文字盤からも、中心の軸からも、はみ出さない
    expect(small!.center).toEqual(minute!.center);
    expect(Math.abs(small!.center[0]) / SCALE).toBeLessThan(0.02);
    expect(-small!.center[1]).toBeGreaterThan(small!.radius);
    expect(-small!.center[1] + small!.radius).toBeLessThan(radius);
  });

  it('針の向きは、ビートの初めの計測の値と同じ', () => {
    const player = make();
    measure(player, 95.3);
    const { state } = player.record;
    const readings = inspect(movement, state).hands;
    expect(readings).toHaveLength(2);
    for (const { kind, body, angle } of readings) {
      const shown = handAngle(movement, kind, state.hands, player.pose.bodies[body]!);
      expect(Math.abs(((shown - angle + 540) % 360) - 180)).toBeLessThan(0.75 + 1e-9); // 止めたビートの中で進んだぶんまで
    }
  });

  it('選べる部品は、力の道、30 分計、針の軸、ボタンのしくみの順。選ぶと「ボタンのしくみ」の層が出る', () => {
    const names = (text: Text) => partKeys(movement).map((key) => partName(movement, key, text));
    expect(names(ja)).toEqual(['角穴車', 'コハゼ', '香箱', '二番車', '三番車', '四番車', 'ガンギ車', 'アンクル', 'テンプ', '分計の中間車', '分計車', '秒針の軸', '分針の軸', 'コラムホイール', 'ハンマー', 'レバー']);
    expect(new Set(names(en)).size).toBe(names(ja).length);
    const hidden = { ...INITIAL_LAYERS, control: false };
    for (const key of [...CONTROL_KEYS, keyNamed('分計車'), keyNamed('秒針の軸')]) expect(revealing(movement, { usual: hidden, spread: SPREAD_LAYERS }, 'front', key).usual).toEqual({ ...hidden, control: true });
  });

  it('「日の裏」は時計だけ、「ボタンのしくみ」はストップウォッチだけで選べる', () => {
    expect(layersIn(movement)).toEqual(['main', 'escapement', 'control', 'winding', 'force', 'names', 'sizes']);
    for (const id of CLOCK_IDS) expect(layersIn(sampleMovement(id))).toEqual(['main', 'escapement', 'motion', 'winding', 'force', 'names', 'sizes']);
    expect(CLOCK_IDS).toEqual(MECHANICAL_IDS.filter((id) => id !== 'stopwatch-1'));
  });
});

describe('ボタンのしくみの値（SWT-01・SWT-07・SWT-09）', () => {
  const facts = (player: MechanicalPlayer, key: PartKey, text = ja): Record<string, string | null> => {
    const { facts: list, note } = partDetails(player, inspect(movement, player.record.state), key, text);
    return { ...Object.fromEntries(list.map(({ label, value }) => [label, value])), note };
  };

  it('コラムホイール・ハンマー・レバーは、押すたびに変わる', () => {
    const player = make();
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      seen.push([facts(player, 'column')['押した回数'], facts(player, 'hammer')['いま'], facts(player, 'lever')['いま']]);
      player.press(player.action!);
    }
    const { pressing, lifted } = ja.part.hammer;
    expect(seen).toEqual([
      ['0 回', pressing, ja.part.lever.pressing],
      ['1 回', lifted, ja.part.lever.lifted],
      ['2 回', lifted, ja.part.lever.pressing],
      ['3 回', pressing, ja.part.lever.pressing],
    ]);
    expect(facts(player, 'column')).toMatchObject({ 柱: '5 本', '1 回押すと回る角度': '24°' });
    // はじく強さは、仮の値と書く
    expect(facts(player, 'lever')).toMatchObject({ 振れる角度: '5.9°', はじく強さ: '摩擦が無ければ 100° 振れる勢い（仮の値）' });
    expect(facts(player, 'lever').note).toContain('仮の値');
    expect(partDetails(player, inspect(movement, player.record.state), 'lever', en).note).toContain('placeholder');
  });

  it('針の軸は、1 回転の時間と、摩擦ではまっている相手', () => {
    const player = make();
    expect(facts(player, keyNamed('秒針の軸'))).toMatchObject({ '1 回転': '1 分（時計回り）', 付いている針: '秒針', 摩擦ではまっている相手: '四番車', note: ja.part.notes.heart });
    expect(facts(player, keyNamed('分針の軸'))).toMatchObject({ '1 回転': '30 分（時計回り）', 付いている針: '分針', 摩擦ではまっている相手: '分計車' });
    expect(facts(player, keyNamed('分計車')).note).toBe(ja.part.notes.counter);
  });

  it('どの部品も、どの状態でも、壊れた値を出さない', () => {
    const player = make();
    for (let i = 0; i < 4; i += 1) {
      for (const text of [ja, en]) {
        for (const key of partKeys(movement)) {
          const { facts: list } = partDetails(player, inspect(movement, player.record.state), key, text);
          expect(list.length).toBeGreaterThan(0);
          for (const { label, value } of list) expect(`${label}${value}`).not.toMatch(/NaN|undefined|Infinity/);
        }
      }
      player.press(player.action!);
      player.advance(0.33, always);
    }
  });

  it('止まっている間は、段階の途中でも、部品の表を「動いている」にしない（SWT-02）', () => {
    const states = (player: MechanicalPlayer) => Object.fromEntries(partRows(player, inspect(movement, player.record.state), ja).map(({ name, state }) => [name, state]));
    const player = make();
    expect(states(player)).toMatchObject({ 香箱: 'pushing', ガンギ車: 'pushing', アンクル: 'pushing', テンプ: 'still', 分計車: 'still', 秒針の軸: 'still' });
    player.press('start');
    player.advance(40, always);
    into(player, 2);
    expect([player.pose.phase, states(player)]).toMatchObject(['impulse', { 香箱: 'turning', 秒針の軸: 'turning', アンクル: 'turning', テンプ: 'turning' }]);
    player.press('stop');
    expect([player.pose.phase, states(player)]).toMatchObject(['impulse', { 香箱: 'pushing', 秒針の軸: 'still', アンクル: 'pushing', テンプ: 'still' }]);
  });
});

describe('0 に戻る途中の部品の表（UI-05・SWT-03）', () => {
  it('針の軸の角度は、いつも 0° 以上 360° 未満で書く（付録 B.21 の A-6）', () => {
    const player = make();
    measure(player, 40.05);
    player.setAnimated(true);
    player.press('zero');
    const angles: number[] = [];
    let negative = false;
    for (; player.moving; player.advance(0.01, always)) {
      const row = partRows(player, inspect(movement, player.record.state), ja).find(({ key }) => key === keyNamed('秒針の軸'))!;
      negative ||= player.pose.bodies[movement.bodies.find(({ name }) => name === '秒針の軸')!.index]! < 0;
      angles.push(Number.parseFloat(row.angle));
    }
    expect(negative).toBe(true); // 図の側では、負の角度で動かしている
    // 240° から、時計回りに 0° へ
    expect([angles[0], angles.some((angle) => angle > 270)]).toEqual([240, true]);
    for (const angle of angles) expect(angle === 0 || (angle >= 240 && angle < 360)).toBe(true);
  });
});

describe('計った時間の書き方（SWT-04）', () => {
  it('分:秒.ミリ秒。1 時間からは、時も書く', () => {
    expect([0, 0.0004, 59.9996, 60, 754.2, 3600, 36_000.05].map(lap)).toEqual(['0:00.000', '0:00.000', '1:00.000', '1:00.000', '12:34.200', '1:00:00.000', '10:00:00.050']);
  });

  it('設計の例: 10 ミリ秒で止めると、差は −0.010 秒で、きざみのぶんが −0.012 秒、テンプの進みが +0.002 秒', () => {
    const player = make();
    measure(player, 0.01);
    const { shown, ran, difference, ticking, rate } = player.measured!;
    expect([lap(shown), lap(ran)]).toEqual(['0:00.000', '0:00.010']);
    expect([difference, ticking, rate].map((value) => signed(value, 3))).toEqual(['-0.010', '-0.012', '+0.002']);
  });
});

describe('ボタンの後の解説（SWT-02・SWT-03・SWT-09）', () => {
  it('初めは、レバーが押さえていることと、次の動き。計算できない止まり方の注は付けない', () => {
    const player = make();
    expect(scene(player)).toBe(ja.scene.stopped.held + ja.scene.next.start);
    expect(scene(player, en)).toBe(`${en.scene.stopped.held} ${en.scene.next.start}`);
    measure(player, 1);
    expect(scene(player)).toBe(ja.scene.stopped.held + ja.scene.next.zero);
  });

  it('スタート: はじいた角度、エネルギー、最初の振り角。動いている間も、次の操作まで出しておく', () => {
    const player = make();
    const beat = (() => {
      const probe = make();
      probe.press('start');
      return probe.beat!;
    })();
    player.press('start');
    const { kick } = energyOf(movement, beat);
    const first = Math.abs(beat.next.swing) / DEG;
    expect(fixed(first, 0)).toBe('182');
    // k·θ²/2。θ は 100°（仮の値）
    expect(kick).toBeCloseTo(0.5 * movement.escapement.stiffness * (100 * DEG) ** 2, 20);
    const expected = [ja.happening.start('150.0', withUnit(kick, 'J'), fixed(first, 1)), ja.happening.settling];
    expect(told(player)).toEqual(expected);
    expect(expected[0]).toContain('仮の値');
    expect(told(player, en)[0]).toContain('placeholder');
    player.advance(3, always);
    expect([player.motion, told(player)]).toEqual(['run', expected]);
    expect(scene(player)).not.toContain('はじかれた');
    player.pause();
    expect(told(player)).toEqual([]);
    // はじかれたビートの場面は、折り返しからでなく、はじかれたところから
    player.reset();
    player.press('start');
    expect(scene(player)).toContain('レバーにはじかれたテンプが、150.0° のところから');
  });

  it('振れすぎないように弱めたときだけ、そのことを書く', () => {
    const player = make();
    // 折り返しのすぐ後で止めてははじくと、勢いが足されていく（付録 B.19 の V13-D1）
    const softened: boolean[] = [];
    for (let i = 0; i < 12; i += 1) {
      player.press('start');
      softened.push(told(player).includes(ja.happening.softened));
      player.advance(player.beat!.seconds + 0.002, always);
      player.press('stop');
      player.press('zero');
    }
    expect(softened[0]).toBe(false);
    expect(softened.at(-1)).toBe(true);
  });

  it('ストップ: 段階、角度、止めたエネルギー、残ったエネルギー、計った時間。足すと、止める直前のエネルギーになる', () => {
    const player = make();
    player.press('start');
    player.advance(40.05, always);
    const { beat, seconds } = player;
    const pose = poseAt(movement, beat!, seconds);
    player.press('stop');
    const { stiffness, omega0 } = movement.escapement;
    const kept = 0.5 * stiffness * (pose.balance * DEG) ** 2;
    const moving = 0.5 * stiffness * ((pose.balanceVelocity * DEG) / omega0) ** 2;
    expect(told(player)).toEqual([ja.happening.stop(ja.stage.fullNames[pose.phase], fixed(Math.abs(pose.balance), 1), withUnit(moving, 'J'), withUnit(kept, 'J')), ja.happening.measured(lap(player.measured!.shown))]);
    expect(player.measured!.shown).toBeCloseTo(40, 0);
  });

  it('ストップ: 衝撃の途中なら針が目盛りの間にあること、折り返しなら動きが無いことを書く', () => {
    const player = make();
    player.press('start');
    player.advance(40, always);
    into(player, 2);
    player.press('stop');
    expect(told(player)).toHaveLength(3);
    expect(told(player)[2]).toBe(ja.happening.betweenMarks);
    const marks = player.measured!.shown / 0.2;
    expect(Math.abs(marks - Math.round(marks))).toBeGreaterThan(0.1);
    const still = make();
    still.press('start');
    still.advance(40, always);
    still.pause();
    still.moveTo(0);
    still.press('stop');
    expect(told(still)[0]).toBe(ja.happening.stopTurned(fixed(Math.abs(still.record.state.swing) / DEG, 1), withUnit(0.5 * movement.escapement.stiffness * still.record.state.swing ** 2, 'J')));
  });

  it('ストップ: 目盛りの間にあるかは、止めた段階でなく、針の読みで決める（付録 B.21 の A-1）', () => {
    const { betweenMarks, offMarks } = ja.happening;
    // 衝撃に入ったとたんに止めたら、針はまだ目盛りの上にある
    const early = make();
    early.press('start');
    early.pause();
    early.goToStage(2);
    early.press('stop');
    expect([early.pose.phase, early.measured!.shown, told(early).length]).toEqual(['impulse', 0, 2]);
    // 衝撃の途中で 0 に戻し、すぐに止めたら、針は 0 の目盛りの上にある
    const again = make();
    again.press('start');
    again.advance(40, always);
    into(again, 2);
    again.press('stop');
    expect(told(again)[2]).toBe(betweenMarks);
    again.press('zero');
    again.press('start');
    again.press('stop');
    expect([again.pose.phase, again.measured!.shown, told(again).length]).toEqual(['impulse', 0, 2]);
    // そこから計ると、輪列が止まっている段階で止めても、針は目盛りの間にある
    again.press('zero');
    again.press('start');
    again.advance(3, always);
    into(again, 4);
    again.press('stop');
    expect([again.pose.phase, told(again)[2]]).toEqual(['hold', offMarks]);
    expect(told(again, en)[2]).toBe(en.happening.offMarks);
    // 丸めの境目（0.6005 秒は 0:00.601 と出る）でも、画面に出す読みと合う
    const edge = make();
    edge.press('start');
    edge.pause();
    for (let i = 0; i < 3; i += 1) edge.step();
    edge.moveTo(0.3609583680605406);
    edge.press('stop');
    expect([lap(edge.measured!.shown), told(edge).length]).toEqual(['0:00.601', 3]);
    // 書いたことは、いつも、画面に出す読み（0.001 秒まで）と合う
    const random = randomNumbers(21);
    const player = make();
    const seen = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      player.press('start');
      player.advance(random() * 0.6, always);
      if (random() < 0.5) into(player, player.reachable[2] ? 2 : 4);
      player.press('stop');
      const { shown } = player.measured!;
      const between = Math.round(shown * 1000) % 200 !== 0;
      const texts = told(player);
      expect([shown, texts.length]).toEqual([shown, between ? 3 : 2]);
      seen.add(`${player.pose.phase}/${texts[2] ?? ''}`);
      player.press('zero');
      if (i % 20 === 19) player.reset();
    }
    for (const text of ['impulse/' + betweenMarks, 'hold/' + offMarks, 'hold/']) expect([...seen]).toContain(text);
  });

  it('0 に戻す: 2 本の針の回った角度と向き。回った後は、ちょうど 0 を指す', () => {
    const player = make();
    measure(player, 40.05);
    player.press('zero');
    // 秒針は 240° で止まっていたので、時計回りに 120° のほうが近い
    const [text] = told(player);
    expect(text).toContain(`秒針を${ja.happening.turned('120.0', true)}`);
    expect(text).toContain(`分針を${ja.happening.turned('8.0', false)}`);
    expect(told(player, en)[0]).toContain(en.happening.turned('120.0', true));
    for (const { kind, angle } of inspect(movement, player.record.state).hands) expect([kind, angle]).toEqual([kind, expect.closeTo(0, 9)]);
    // 動かないうちに戻せば、0°
    const quick = make();
    measure(quick, 0.01);
    quick.press('zero');
    expect(told(quick)[0]).toContain('秒針を 0°');
  });

  it('ゼンマイが切れていれば、レバーが離れても動き出さないことを書く', () => {
    const empty = make({ ...initialState(movement), wound: 0 });
    expect(empty.stopped).toBe('held');
    empty.press('start');
    expect([empty.stopped, told(empty)]).toEqual(['mainspring-empty', [ja.happening.startEmpty]]);
    expect(told(empty, en)).toEqual([en.happening.startEmpty]);
  });

  it('ゼンマイが切れていれば、「0 で待つ」ところで、スタートしても動き出さないと書く。巻けば、元の案内に戻る（付録 B.21 の A-2）', () => {
    const empty = make({ ...initialState(movement), wound: 0 });
    for (const push of ['start', 'stop', 'zero'] as const) {
      expect(scene(empty)).toBe({ start: ja.scene.stopped.held + ja.scene.next.empty, stop: ja.scene.stopped['mainspring-empty'], zero: ja.scene.stopped.held + ja.scene.next.zero }[push]);
      empty.press(push);
    }
    expect(scene(empty)).toBe(ja.scene.stopped.held + ja.scene.next.empty);
    expect(scene(empty, en)).toBe(`${en.scene.stopped.held} ${en.scene.next.empty}`);
    empty.wind();
    expect(scene(empty)).toBe(ja.scene.stopped.held + ja.scene.next.start);
    empty.press('start');
    expect(empty.stopped).toBe(null);
  });

  it('1 ビートの説明に、はじかれて得たエネルギーを足す。英語も同じ数の文になる', () => {
    const player = make();
    player.press('start');
    player.pause();
    const { kick } = energyOf(movement, player.beat!);
    player.step();
    expect(told(player)).toContain(ja.happening.kicked(withUnit(kick, 'J')));
    expect(told(player, en)).toHaveLength(told(player).length);
    expect(told(player)).toContain(ja.happening.secondHand({ degrees: digits(1.2), backwards: false }));
    player.step();
    expect(told(player).some((text) => text.includes('はじかれて'))).toBe(false);
  });
});

describe('ストップウォッチの音（SWT-07・5.8）', () => {
  /** 描画のたびに予約したときに、鳴る音。every には、後で取り消したものも入れる */
  const listen = (player: MechanicalPlayer, seconds: number, operate = (_time: number): boolean => false, every: Strike[] = []): Strike[] => {
    const schedule = createSchedule();
    const booked: Strike[] = [];
    for (let i = 0; i < seconds * 60; i += 1) {
      const now = i / 60;
      const operated = operate(now);
      if (operated || player.beat === null || player.motion !== 'run') {
        // 取り消し: まだ鳴っていない音を捨てる
        while (booked.length > 0 && booked.at(-1)!.at > now) booked.pop();
        schedule.reset();
      }
      if (player.beat !== null && player.motion === 'run') {
        const strikes = schedule.next({ coming: player.coming(), seconds: player.seconds, speed: 1, now, delay: 0 });
        booked.push(...strikes);
        every.push(...strikes);
      }
      player.advance(1 / 60, always);
    }
    return booked;
  };
  const names = (strikes: readonly Strike[]) => strikes.map(({ beat, kind }) => `${beat}/${kind}`);

  it('記録をたどるとき、「ストップ」より後の音は予約しない', () => {
    const whole = listen((() => {
      const player = make();
      player.press('start');
      return player;
    })(), 2);
    for (let stop = 1; stop < 1.25; stop += 0.004) {
      const player = make();
      measure(player, stop);
      player.seek(0);
      player.run();
      // 取り消しに頼らない。遅れの大きい出力先では、止まる前に鳴らし始めてしまう
      const every: Strike[] = [];
      listen(player, 2, () => false, every);
      expect([player.motion, player.record.cause.type]).toEqual(['idle', 'stop']);
      expect([stop, names(every)]).toEqual([stop, names(whole.filter(({ at }) => at < stop))]);
    }
  });

  it('途中から始まるビートでは、もう過ぎた段階の音を鳴らさない', () => {
    for (const [stage, left] of [[1, ['impulse', 'hold']], [2, ['hold']], [4, []]] as const) {
      const player = make();
      player.press('start');
      player.advance(40, always);
      into(player, stage);
      player.press('stop');
      player.press('zero');
      player.press('start');
      const { beat } = player.record.state;
      const strikes = listen(player, 0.5);
      expect([stage, strikes.filter((each) => each.beat === beat).map(({ kind }) => kind)]).toEqual([stage, left]);
      expect(strikes.some((each) => each.beat === beat + 1)).toBe(true);
    }
  });

  it('同じビートを何度も止めて始めても、残りの音が抜けない', () => {
    const player = make();
    let next = 0.02;
    // 0.02 秒ごとに、止めて、0 に戻して、始める。ビートは進まない
    const strikes = listen(player, 1.2, (now) => {
      if (now < next || next > 0.13) return false;
      next += 0.02;
      if (player.action === 'stop') player.press('stop');
      if (player.action === 'zero') player.press('zero');
      player.press('start');
      return true;
    });
    const { pushes } = player.record.state.stopwatch!;
    expect(pushes).toBeGreaterThan(6);
    // 最後に始めた後は、続けて動かしたときと同じく、1 ビートに 3 つずつ鳴る
    const after = strikes.filter((each) => each.beat >= 2 && each.beat <= 4);
    expect(names(after)).toEqual([2, 3, 4].flatMap((beat) => ['unlock', 'impulse', 'hold'].map((kind) => `${beat}/${kind}`)));
    for (const [i, { at }] of strikes.slice(1).entries()) expect(at).toBeGreaterThan(strikes[i]!.at);
  });

  it('でたらめに押しても、音の時刻は戻らず、重ならない', () => {
    const player = make();
    const random = randomNumbers(41);
    const strikes = listen(player, 20, () => {
      if (random() > 0.04) return false;
      player.press(player.action!);
      return true;
    });
    expect(strikes.length).toBeGreaterThan(50);
    for (const [i, { at }] of strikes.slice(1).entries()) expect(at).toBeGreaterThan(strikes[i]!.at);
  });
});
