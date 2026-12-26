import { describe, expect, it } from 'vitest';
import { beatFrom, createSession, energyOf, initialState, inspect, type Knob, KNOBS, settingOf, springTorque, toNumber } from '../src/engine';
import { happeningOf, skipped } from '../src/explain';
import { MECHANICAL_IDS, sampleMovement } from '../src/samples';
import { HELP_TEXTS, isLanguage, LANGUAGES, type Language, languageFor, tellHappening, tellProblem, tellScene, type Text, TEXTS, textsFor } from '../src/text';
import { digits, fixed, withUnit } from '../src/text/format';
import type { EffectKey } from '../src/text/ja';
import { examine } from '../src/ui/model/examine';
import { laidOut } from '../src/ui/model/json-text';
import { createPlayer, type MechanicalPlayer } from '../src/ui/model/player';
import { storyOf } from '../src/ui/model/story';
import { CLOCK_IDS, compiled, type Json, part, sample } from './helpers';

const { ja, en } = TEXTS;
const languages = Object.keys(LANGUAGES) as Language[];
const small = sampleMovement('small-second-1');
const JAPANESE = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;

const still = (movement = small): MechanicalPlayer => {
  const player = createPlayer(movement);
  player.setAnimated(false);
  return player;
};
const finish = (player: MechanicalPlayer): void => {
  while (player.motion !== 'idle') player.advance(0, () => true);
};
const scene = (player: MechanicalPlayer, text: Text = ja): string => tellScene(storyOf(player).scene, text);
const happening = (player: MechanicalPlayer, text: Text = ja): readonly string[] => {
  const found = storyOf(player).happening;
  return found === null ? [] : tellHappening(found, text);
};

/** 辞書の鍵の道と、文を作る関数の引数の数 */
function shapeOf(value: unknown, path = ''): string[] {
  if (typeof value === 'function') return [`${path}(${value.length})`];
  if (typeof value !== 'object' || value === null) return [path];
  return Object.entries(value).flatMap(([key, inner]) => shapeOf(inner, `${path}.${key}`));
}

/** 辞書のすべての文。関数には、見分けの付く引数を渡す */
function sentencesOf(value: unknown): string[] {
  if (typeof value === 'function') {
    const args = Array.from({ length: value.length }, (_, i) => `<${i}>`);
    return [String((value as (...args: unknown[]) => unknown)(...args))];
  }
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(sentencesOf);
  return [String(value)];
}

describe('2 つの言語の辞書（UI-04）', () => {
  it('鍵と引数の数がそろい、空の文が無い', () => {
    expect(shapeOf(en)).toEqual(shapeOf(ja));
    for (const language of languages) expect(sentencesOf(TEXTS[language]).filter((text) => text.trim() === '')).toEqual([]);
  });

  it('渡した値を、どちらの言語でも落とさずに書く', () => {
    const missing = (text: Text) =>
      [text.span, text.controls, text.scene, text.happening, text.watch, text.meters, text.energy, text.part, text.parts].flatMap((part) =>
        Object.entries(part).flatMap(([key, make]) => {
          // 秒針の動きと、針と一緒に回る歯車は、文字でなく値で渡す。別のテストで確かめる
          if (typeof make !== 'function' || key === 'direction' || (part === text.happening && ['secondHand', 'hands'].includes(key))) return [];
          // 終わりの引数が、言い方を替えるだけの印（真か偽）なら、値は書かない
          const count = make.length - (['rest', 'turned', 'residual'].includes(key) ? 1 : 0);
          // 前と後の組を渡すところは、組で渡す
          const args = Array.from({ length: count }, (_, i) => (key === 'skip' && i > 0) || (key === 'wind' && i > 1) ? [`<${i}a>`, `<${i}b>`] : `<${i}>`);
          const written = String((make as (...args: unknown[]) => unknown)(...args));
          return args.flat().filter((arg) => !written.includes(arg)).map((arg) => `${key} ${arg}`);
        }),
      );
    expect(missing(ja)).toEqual([]);
    expect(missing(en)).toEqual([]);
  });

  it('英語では、1 のときに単数形にする（付録 B.37 の C11）', () => {
    expect([en.part.reserve('1', '7 h'), en.part.reserve('0.5', '3 h'), en.meters.reserveText('0.5', 1), en.meters.reserveText('0.5', 7)]).toEqual(['1 turn (7 h)', '0.5 turns (3 h)', '0.5 / 1 turn', '0.5 / 7 turns']);
    expect([en.part.wheel(1, '3 mm'), en.part.wheel(15, '3 mm')]).toEqual(['1 tooth, 3 mm across the tips', '15 teeth, 3 mm across the tips']);
    expect(en.happening.wind(1, '1', ['0', '1'], ['0.1', '0.2'])).toContain('(1 turn) and wound the mainspring from 0 to 1 turn.');
  });

  it('英語の振動数・ビート・角度・日・年も、1 のときに単数形にする（付録 B.38 の RB-6）', () => {
    expect([en.meters.beatsNote('1'), en.meters.beatsNote('18,000'), en.part.frequency('1', '0.5'), en.meters.lifeText('1'), en.span.days('1'), en.span.days('1.5')]).toEqual(['1 beat per hour', '18,000 beats per hour', '1 beat per hour (0.5 Hz)', '1 year', '1 day', '1.5 days']);
    expect([en.happening.skip('1', ['1', '1'], ['0', '0']), en.pulse.skipped('1', '1 µJ', '1')].map((each) => each.startsWith('Advanced 1 beat. '))).toEqual([true, true]);
    const told = (change: (json: Json) => void): string => {
      const json = sample('small-second');
      change(json);
      return examine(laidOut(json)).found.map((each) => tellProblem(each, 'en')).join(' ');
    };
    expect(told((json) => (json.beatsPerHour = 1))).toContain('The beat rate (1 beat per hour)');
    expect(told((json) => ((part(json, 'escape-wheel').teeth = 180), (part(json, 'pallet-fork').drop = 1)))).toContain('(1 degree).');
  });

  it('案内は、比が合わなければ針だけが回る、とは書かない。分針の速さが違っても、日の裏の歯車は一緒に回る（BLD-09、付録 B.38 の RB-5）', () => {
    const json = sample('small-second');
    part(json, 'third-wheel').teeth = 74;
    expect(settingOf(compiled(json).movement)).not.toBeNull();
    expect([JSON.stringify(HELP_TEXTS.ja).includes('比が合わなければ'), JSON.stringify(HELP_TEXTS.en).includes('whose gear ratios do not match')]).toEqual([false, false]);
  });

  it('自分のクオーツでは、先の軸ほど遅く強いとは書かない。速く弱くなる輪列も作れる（BLD-08・BLD-09、付録 B.37 の C5）', () => {
    for (const language of languages) {
      const texts = [true, false].map((model) => textsFor(language, 'quartz', model)).map(({ part, parts }) => `${part.notes.quartzTrain} ${parts.speedNote}`);
      expect(texts.map((each) => /遅く、強く|more slowly and more strongly/.test(each))).toEqual([true, false]);
    }
  });

  it('故障の文も、渡した値を落とさずに書く（LAB-11）', () => {
    /** 見分けの付く値を、鍵ごとに作る */
    const value = Object.fromEntries((['mesh', 'train', 'impulse', 'unlock', 'friction', 'stiffness', 'offset'] satisfies EffectKey[]).map((key) => [key, `<${key}>`])) as Record<EffectKey, string>;
    const uses: Readonly<Record<Knob, readonly EffectKey[]>> = { trainOil: ['mesh', 'train'], palletOil: ['impulse', 'unlock'], balanceOil: ['friction'], magnet: ['stiffness'], beatError: ['offset'] };
    for (const { lab, happening: { fault, freeBeat, jumped }, scene: { free }, timegrapher: t, meters } of [ja, en]) {
      const holds = (written: string, ...parts: readonly (string | number)[]): void => expect([written, parts.filter((part) => !written.includes(String(part)))]).toEqual([written, []]);
      for (const knob of KNOBS) {
        holds(fault.knobs[knob].set(8765, value), 8765, ...uses[knob].map((key) => value[key]));
        holds(fault.knobs[knob].down(8765), 8765);
        holds(lab.effects[knob](value), value[uses[knob].at(knob === 'palletOil' ? 0 : -1)!]);
      }
      holds(fault.removed('<a>'), '<a>');
      holds(fault.tooth('<a>', '<b>'), '<a>', '<b>');
      holds(fault.tooth('<a>', null), '<a>');
      expect(fault.tooth('<a>', null)).not.toContain('null');
      holds(fault.jumpingHands('<a>', '<b>'), '<a>', '<b>');
      holds(fault.compare(['<a>', '<b>'], ['<c>', '<d>']), '<a>', '<b>', '<c>', '<d>');
      holds(lab.compare(['<a>', '<b>'], ['<c>', '<d>']), '<a>', '<b>', '<c>', '<d>');
      holds(free.spinning(['<a>', '<b>']), '<a>', '<b>');
      holds(free.balance('<a>', '<b>', '<c>'), '<a>', '<b>', '<c>');
      holds(freeBeat('<a>'), '<a>');
      holds(jumped('<a>', '<b>'), '<a>', '<b>');
      holds(jumped('<a>', null), '<a>');
      expect(jumped('<a>', null)).not.toContain('null');
      holds(t.jumpsText('<a>', '<b>'), '<a>', '<b>');
      expect(t.jumpsText('<a>', null)).not.toContain('null');
      holds(t.after('<a>', '<b>'), '<a>', '<b>');
      for (const make of [t.degrees, t.milliseconds, t.note, lab.broken, lab.withoutPart, lab.notice, lab.whirl]) holds(make('<a>'), '<a>');
      for (const make of [t.chart, t.early, t.late, t.ago, meters.faultsText]) holds(make(8765), 8765);
      holds(lab.level('<a>', 8765), '<a>', 8765);
      holds(lab.valueText(8765, '<a>'), 8765, '<a>');
    }
  });

  it('英語の文に、日本語が残っていない。見本の名前と部品の名前も、すべて英語にする', () => {
    expect(sentencesOf(en).filter((text) => JAPANESE.test(text))).toEqual([]);
    const names = MECHANICAL_IDS.flatMap((id) => {
      const movement = sampleMovement(id);
      return [movement.name, ...movement.bodies.map(({ name }) => name)];
    });
    expect(names.length).toBeGreaterThan(20);
    expect(names.map(en.name).filter((name) => JAPANESE.test(name) || name === '')).toEqual([]);
    expect(names.map(ja.name)).toEqual(names);
    // 表に無い名前は、そのまま出す
    expect([en.name('自作の車'), en.name('constructor')]).toEqual(['自作の車', 'constructor']);
  });

  it('初めの言語は、ブラウザーの言語から決める', () => {
    expect(['ja', 'ja-JP', 'JA', 'en-US', 'fr', 'jav', ''].map(languageFor)).toEqual(['ja', 'ja', 'ja', 'en', 'en', 'en', 'en']);
    expect(['ja', 'en', 'fr', null, 'toString'].map(isLanguage)).toEqual([true, true, false, false, false]);
  });
});

describe('いまの場面の解説（ESC-01・UI-04）', () => {
  it('段階ごとに、そのビートの計算の値で書く。ツメの名前は、1 ビートごとに入れ替わる', () => {
    const player = still();
    for (const [holding, catching, inHolding, inCatching] of [
      ['入りヅメ', '出ヅメ', 'entry pallet', 'exit pallet'],
      ['出ヅメ', '入りヅメ', 'exit pallet', 'entry pallet'],
    ] as const) {
      const energy = energyOf(small, player.beat!);
      const texts = [0, 1, 2, 3, 4].map((at) => {
        player.goToStage(at);
        return [scene(player), scene(player, en)] as const;
      });
      const [rest, unlock, impulse, drop, hold] = texts;
      expect(rest![0]).toContain(`ガンギ車は${holding}に止められ`);
      expect(rest![0]).toContain('284.0°');
      expect(rest![1]).toContain(`back from 284.0°. The ${inHolding} holds the escape wheel`);
      expect(unlock![0]).toContain(`${holding}をガンギ車の歯から外します`);
      expect(unlock![1]).toContain(`pulls the ${inHolding} off the tooth`);
      expect(impulse![0]).toContain(`${holding}の斜面`);
      expect(impulse![1]).toContain(`sloped face of the ${inHolding}`);
      expect(drop![0]).toContain(`歯が${holding}を離れ、輪列がガンギ車を回します`);
      expect(drop![0]).toContain(`次の歯が${catching}に当たると終わります`);
      expect(drop![1]).toContain(`left the ${inHolding}, and the gear train turns the escape wheel`);
      expect(drop![1]).toContain(`lands on the ${inCatching}`);
      expect(hold![0]).toContain(`${catching}が次の歯を受け止め`);
      expect(hold![1]).toContain(`The ${inCatching} has caught`);
      // 段階の長さは、残り時間と読めないように「この段階は」と書く
      for (const [i, { seconds }] of player.beat!.segments.entries()) {
        expect(texts[i]![0]).toContain(`この段階は ${digits(seconds * 1000)} ミリ秒で、`);
        expect(texts[i]![1]).toContain(`This stage lasts ${digits(seconds * 1000)} ms and ends when `);
      }
      for (const text of unlock!) expect(text).toContain(withUnit(energy.unlock, 'J'));
      for (const text of impulse!) expect(text).toContain(withUnit(energy.impulse, 'J'));
      player.nextStage();
    }
  });

  it('折り返しの角度は、初めの静止では前の、終わりの静止では次の折り返し', () => {
    const json = sample('small-second');
    json.parts.find(({ id }: { id: string }) => id === 'balance').amplitude = 200;
    const player = still(compiled(json).movement);
    const next = fixed((Math.abs(player.beat!.next.swing) * 180) / Math.PI, 1);
    expect(next).not.toBe('200.0');
    expect(scene(player)).toContain('200.0°');
    player.goToStage(4);
    expect(scene(player)).toContain(`${next}°`);
    expect(scene(player, en)).toContain(`reaches ${next}°`);
  });

  it('止まっていれば、そのわけを書く', () => {
    const json = sample('small-second');
    json.parts.find(({ id }: { id: string }) => id === 'balance').amplitude = 10;
    const player = still(compiled(json).movement);
    expect(scene(player)).toBe(ja.scene.stopped['unlock-not-reached']);
    expect(scene(player, en)).toBe(en.scene.stopped['unlock-not-reached']);
    expect(happening(player)).toEqual([]);
  });
});

describe('いまの状態になったわけの解説（UI-04・5.7）', () => {
  it('1 ビート終えると、エネルギーの出入りと、秒針の進みを書く。ビートの途中では書かない', () => {
    const player = still();
    expect(happening(player)).toEqual([]);
    const { impulse, unlock, friction, change } = energyOf(small, player.beat!);
    player.step();
    const sign = change > 0 ? '+' : '−';
    expect(happening(player)).toEqual([
      ja.happening.beat(withUnit(impulse, 'J'), withUnit(unlock, 'J'), withUnit(friction, 'J'), sign + withUnit(Math.abs(change), 'J')),
      '秒針は 0.75° 進みました。',
    ]);
    expect(happening(player, en)[1]).toBe('The seconds hand moved 0.75°.');
    player.moveTo(0.3);
    expect(happening(player)).toEqual([]);
    player.moveTo(0);
    expect(happening(player)).toHaveLength(2);
    player.stepBack();
    expect(happening(player)).toEqual([]);
  });

  it('秒針の進む角度は、見本の振動数で変わる', () => {
    const texts = CLOCK_IDS.map((id) => {
      const player = still(sampleMovement(id));
      player.step();
      return happening(player, en)[1];
    });
    expect(texts).toEqual(CLOCK_IDS.map((id) => `The seconds hand moved ${id === 'low-beat-1' ? '1.2' : '0.75'}°.`));
  });

  it('まとめて進めると、前と後を比べ、もらう仕事が減ったから振り角が下がった、と結び付ける', () => {
    const player = still();
    const before = inspect(small, player.record.state);
    player.skip(21_600);
    finish(player);
    const after = inspect(small, player.record.state);
    const texts = happening(player);
    expect(texts[0]).toContain('172,800 ビート進めました');
    expect(texts[0]).toContain(`${fixed(toNumber(before.remaining), 3)} → ${fixed(toNumber(after.remaining), 3)} 巻き`);
    expect(texts[0]).toContain(`${fixed(before.amplitude, 1)}° → ${fixed(after.amplitude, 1)}°`);
    expect(texts[2]).toBe(ja.happening.weakened);
    expect(after.amplitude).toBeLessThan(before.amplitude);
    const impulse = [before, after].map((_, i) => energyOf(small, beatFrom(small, i === 0 ? initialState(small) : player.record.state) as never).impulse);
    expect(impulse[1]).toBeLessThan(impulse[0]!);
    // 次の操作をすると、比べる相手が変わるので、消える
    player.step();
    expect(happening(player)[0]).toContain('1 ビート終わりました');
  });

  it('振り角が上がるときは、「下がった」と書かない', () => {
    const json = sample('small-second');
    json.parts.find(({ id }: { id: string }) => id === 'balance').amplitude = 200;
    const { movement } = compiled(json);
    const player = still(movement);
    player.skip(60);
    finish(player);
    const [first, ...rest] = happening(player);
    const [from, to] = [...first!.matchAll(/([\d.]+)°/g)].map((match) => Number(match[1]));
    expect(to).toBeGreaterThan(from!);
    expect(rest).not.toContain(ja.happening.weakened);
  });

  it('切れるまで進めると、比べるだけにして、止まったわけは場面が書く', () => {
    const state = { ...initialState(small), beat: 1_209_500 };
    const player = createPlayer(small, { opening: { state, place: { stage: 0, part: 0 } } });
    player.skip(3600);
    finish(player);
    expect(scene(player)).toBe(ja.scene.stopped['mainspring-empty']);
    expect(happening(player)).toHaveLength(1);
    expect(happening(player)[0]).toContain('100 ビート進めました');
    expect(happening(player)[0]).toContain('→ 0.000 巻き');
  });

  it('巻くと、歯の数・残量・トルクと、時間が進まないことを書く', () => {
    const player = createPlayer(small, { opening: { state: { ...initialState(small), beat: 691_200 }, place: { stage: 0, part: 0 } } });
    player.setAnimated(false);
    const before = player.record.state;
    player.wind();
    const after = player.record.state;
    const teeth = small.winding.ratchet.teeth;
    const text = happening(player)[0]!;
    expect(text).toContain(`角穴車を ${teeth} 歯（1 巻き）`);
    expect(text).toContain('残量は 3.000 → 4.000 巻き');
    expect(text).toContain(`${withUnit(springTorque(small, before), 'N·m')} → ${withUnit(springTorque(small, after), 'N·m')}`);
    expect(springTorque(small, after)).toBeGreaterThan(springTorque(small, before));
    expect(happening(player, en)[0]).toContain(`by ${teeth} teeth (1 turn)`);
  });

  it('1 歯だけ巻けたときは、英語の数をそろえる', () => {
    const state = initialState(small);
    const wound = { ...state, wound: state.wound + 1 };
    const found = happeningOf(small, { position: 1, cause: { type: 'wind', teeth: 1 }, state: wound, clean: null, losses: [] }, { position: 0, cause: { type: 'initial' }, state, clean: null, losses: [] }, false);
    expect(tellHappening(found!, en)[0]).toContain('by 1 tooth (0.0');
  });

  it('針を合わせると、合わせた時刻を書く', () => {
    const session = createSession(small);
    session.setHands((24 * 3600 + 3 * 3600 + 25 * 60 - small.startSeconds) * 1000);
    const found = happeningOf(small, session.current, session.record(0), false);
    expect(tellHappening(found!, ja)[0]).toContain('針を 03:25:00 に合わせました');
    expect(tellHappening(found!, en)[0]).toContain('set to 03:25:00');
  });

  it('共有 URL から開くと、見本の名前とビート数を書く', () => {
    const state = { ...initialState(small), beat: 28_800 };
    const player = createPlayer(small, { opening: { state, place: { stage: 0, part: 0 } } });
    expect(happening(player)).toEqual(['共有された URL から、スモールセコンドの 28,800 ビート目の状態を開きました。']);
    expect(happening(player, en)).toEqual(['Opened from a shared URL: Small seconds, at beat 28,800.']);
  });

  it('0 ビート目の途中の URL でも、共有から開いたことを書く。ふつうに始めたときは書かない', () => {
    const player = createPlayer(small, { opening: { state: initialState(small), place: { stage: 2, part: 0.5 } } });
    expect([player.record.state.beat, player.stage]).toEqual([0, 2]);
    expect(happening(player)).toEqual(['共有された URL から、スモールセコンドの 0 ビート目の状態を開きました。']);
    player.nextStage();
    player.reset();
    expect(happening(player)).toHaveLength(1);
    expect(happening(createPlayer(small))).toEqual([]);
  });

  it('ビートの途中で合わせても、止めた後まで、合わせた時刻のまま書く', () => {
    const player = createPlayer(small);
    player.setAnimated(false);
    const clocks = [[0.5, 3600_000, '01:00:00'], [0.9, 45_296_000, '12:34:56'], [0.2, 0, '00:00:00']] as const;
    for (const [share, now, shown] of clocks) {
      player.step();
      player.moveTo(share);
      player.sync(now);
      expect(happening(player)[0]).toContain(`針を ${shown} に合わせました`);
      player.pause();
      expect(happening(player)[0]).toContain(`針を ${shown} に合わせました`);
    }
    // 履歴を戻しても、それぞれの記録の時刻を書く
    const seen: string[] = [];
    for (let at = player.latest; at > 0; at -= 1) {
      player.seek(at);
      if (player.record.cause.type === 'hands') seen.push(happening(player)[0]!);
    }
    expect(seen.map((text, i) => text.includes(clocks[2 - i]![2]))).toEqual([true, true, true]);
  });

  it('動かしている間は書かない', () => {
    const player = createPlayer(small);
    player.step();
    expect(player.motion).toBe('step');
    expect(happening(player)).toEqual([]);
    player.pause();
    player.run();
    expect(happening(player)).toEqual([]);
    // 1 ビート終えたところから、次の Step を始めた瞬間と、巻いた直後に Run したとき
    const stepping = createPlayer(small);
    stepping.step();
    while (stepping.moving) stepping.advance(0.1, () => true);
    expect(happening(stepping)).toHaveLength(2);
    stepping.step();
    expect([stepping.seconds, happening(stepping)]).toEqual([0, []]);
    stepping.pause();
    stepping.skip(3600);
    finish(stepping);
    stepping.wind();
    expect(happening(stepping)).toHaveLength(1);
    stepping.run();
    expect(happening(stepping)).toEqual([]);
  });

  it('実時間で動いている間は、合わせた時刻を出しておく（UI-10）', () => {
    const player = createPlayer(small);
    player.sync(((21 * 60 + 5) * 60 + 7) * 1000);
    player.advance(2.5, () => true);
    expect(player.motion).toBe('live');
    expect(happening(player)[0]).toContain('針を 21:05:07 に合わせました');
    player.pause();
    expect(happening(player)).toEqual([]);
  });

  it('振り角が下がっても、もらう仕事が増えていれば、結び付けない', () => {
    const from = { ...initialState(small), beat: 691_200 };
    const to = { ...from, beat: 691_202, wound: from.wound + 96, swing: from.swing * 0.9 };
    const found = skipped(small, from, to);
    expect(found).toMatchObject({ kind: 'skip', weakened: false });
    expect(skipped(small, from, { ...to, wound: from.wound })).toMatchObject({ weakened: true });
  });

  it('履歴が上限を超えて、1 つ前の記録が残っていなければ、書かない', () => {
    const player = createPlayer(small, { limit: 5 });
    player.setAnimated(false);
    for (let i = 0; i < 10; i += 1) player.step();
    player.seek(player.oldest);
    expect([player.oldest > 0, player.previous, happening(player)]).toEqual([true, null, []]);
    player.seek(player.oldest + 1);
    expect(player.previous!.position).toBe(player.oldest);
    expect(happening(player)).toHaveLength(2);
  });

  it('比べる前と後は、その状態で計算し直した値と同じ（UI-05）', () => {
    const from = initialState(small);
    const to = { ...from, beat: 1000 };
    const found = skipped(small, from, to);
    if (found.kind !== 'skip') throw new Error('種類が違います');
    for (const [condition, state] of [[found.before, from], [found.after, to]] as const) {
      const reading = inspect(small, state);
      const beat = beatFrom(small, state);
      if (typeof beat === 'string') throw new Error('止まりました');
      expect(condition).toEqual({ remaining: toNumber(reading.remaining), amplitude: reading.amplitude, dailyRate: reading.dailyRate, impulse: energyOf(small, beat).impulse });
    }
    expect(found.beats).toBe(1000);
  });
});
