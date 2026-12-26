import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AHEAD, consumptionOf, DIAL_RANGE, DRIVES, initialState, inspect, NO_TRIAL, quartzBeat, type QuartzBeat, quartzOf, SNAGS, type State, type Trial, type TrialChange, TURNED_CURRENT,
} from '../src/engine';
import { outlookOf, pulsedMany, type QuartzHappening, quartzScene, trialChanged, usualDraw } from '../src/explain/quartz';
import { sampleMovement } from '../src/samples';
import { drawText, type Language, LANGUAGES, tellHappening, tellScene, textsFor } from '../src/text';
import { digits, fixed, withUnit } from '../src/text/format';
import { comparedWave, PLOT, plotAt, WAVE, waveOf } from '../src/ui/model/motor';
import { partDetails } from '../src/ui/model/part-details';
import { bodyKey } from '../src/ui/model/parts';
import { createPlayer, type QuartzPlayer, shareAt } from '../src/ui/model/player';
import { lostAt, PER_ROW, placeOfMark, pulseRecord, RECORDED } from '../src/ui/model/pulses';
import { fresh, openShared, shareText } from '../src/ui/model/shared-look';
import { storyOf } from '../src/ui/model/story';
import { dialEffect, drawsOf, trialNames, trialShown } from '../src/ui/model/trial';
import { randomNumbers } from './helpers';

// クオーツの「試す」の、解説・パルスの記録・比べる線・値（QTZ-11〜16、docs/architecture.md 5.21）。エンジンは tests/quartz-trial.test.ts、画面は tests/ui/quartz-lab.test.tsx。

const movement = sampleMovement('quartz-1');
const languages = Object.keys(LANGUAGES) as Language[];
const [ja, en] = [textsFor('ja', 'quartz'), textsFor('en', 'quartz')];
const always = (): boolean => true;
const FIRST = initialState(movement);
type Quartz = NonNullable<State['quartz']>;
const stateOf = (trial: Partial<Trial> = {}, quartz: Partial<Quartz> = {}): State => ({ ...FIRST, beat: 10, quartz: { ...quartzOf(FIRST), steps: 10, trial: { ...NO_TRIAL, ...trial }, ...quartz } });
const beatOf = (trial: Partial<Trial> = {}, quartz: Partial<Quartz> = {}): QuartzBeat => quartzBeat(movement, stateOf(trial, quartz));
/** 向きの合わないパルスを待っている状態 */
const REVERSED = { polarity: -1 } as const;
const make = (): QuartzPlayer => {
  const player = createPlayer(movement);
  player.setAnimated(false);
  return player;
};
const steps = (player: QuartzPlayer, count: number): void => {
  for (let i = 0; i < count; i += 1) player.step();
};
const told = (player: QuartzPlayer, text = ja): readonly string[] => {
  const { happening } = storyOf(player);
  return happening === null ? [] : tellHappening(happening, text);
};
/** 目盛りのすべての組み合わせ */
const GRID: readonly Trial[] = DRIVES.flatMap((drive) =>
  SNAGS.flatMap((snag) => [true, false].flatMap((alternate) => Array.from({ length: 121 }, (_, i): Trial => ({ battery: i % 11, load: Math.floor(i / 11), temperature: 25, drive, alternate, snag })))),
);

describe('段階の解説（QTZ-16）', () => {
  const doc = readFileSync(new URL('../docs/architecture.md', import.meta.url), 'utf8');
  const part = doc.slice(doc.indexOf('v1.8.0 では、段階の名前だけで決めず、計算した結果で文を選ぶ。'), doc.indexOf('**設定を変えたときの解説**'));
  const table = part.split('\n').flatMap((line) => {
    const cells = line.split('|').map((cell) => cell.trim());
    return cells.length === 6 && !['段階', '---'].includes(cells[1]!) ? [cells.slice(1, 5) as [phase: string, condition: string, ja: string, en: string]] : [];
  });
  const late = 0.12; // 揺れが止まった後
  /** 条件ごとの、段階の番号・ビート・（待つ段階なら）パルスの始まりからの時刻 */
  const CASES: Readonly<Record<string, readonly [stage: number, beat: QuartzBeat, after?: number]>> = {
    '押す 細い': [1, beatOf({ drive: 'narrow' })],
    '押す 向きが合わない': [1, beatOf({}, REVERSED)],
    '収まる 山を越えない': [2, beatOf({ drive: 'narrow', snag: 'light' })],
    '押し直す 回る': [3, beatOf({ drive: 'checked', snag: 'light' })],
    '押し直す 回らない': [3, beatOf({ drive: 'checked', snag: 'strong' })],
    '待つ まだ揺れている': [4, beatOf({ drive: 'checked', snag: 'strong' })],
    '待つ 空振りし、次は向きが合わない': [4, beatOf({ snag: 'strong' }), late],
    '待つ 空振りし、次は向きが合う': [4, beatOf({}, REVERSED), late],
    '待つ 回ったが、向きを入れ替えない': [4, beatOf({ alternate: false }), late],
    '押す 向きは合うが、山を越えない': [1, beatOf({ drive: 'narrow', snag: 'light' })],
    '押す 90° のすぐ手前で電圧が切れる（整数に丸めると 90°）': [1, beatOf({ battery: 5, load: 3 })],
    '収まる 180° をわずかに行き過ぎる（整数に丸めると 180°）': [2, beatOf({ battery: 3, load: 4 })],
    '収まる 回るが、行き過ぎない（輪列が重いとき）': [2, beatOf({ load: 5 })],
    '収まる 向きが合わない': [2, beatOf({}, REVERSED)],
    '収まる 補正がある。上の文に続けて書く': [2, beatOf({ drive: 'checked' })],
    '待つ 空振りし、次は向きが合うが、いまの設定では回らない': [4, beatOf({ battery: 10 }, REVERSED), late],
  };

  it('設計書の 2 つの表の、どの場合の文も、そのとおりに出る', () => {
    expect(table.map(([phase, condition]) => `${phase} ${condition}`)).toEqual(Object.keys(CASES));
    for (const [phase, condition, japanese, english] of table) {
      const [stage, beat, after] = CASES[`${phase} ${condition}`]!;
      const scene = quartzScene(movement, beat, stage, after === undefined ? undefined : beat.segments[1]!.from + after);
      expect([tellScene(scene, ja), tellScene(scene, en)]).toEqual([expect.stringContaining(japanese), expect.stringContaining(english)]);
    }
  });

  it('待つ段階では、揺れている間も、空振りしたことと次のパルスのことを書く。揺れが止まったら「止まりました」に替わる', () => {
    const beat = beatOf({ drive: 'checked', snag: 'strong' });
    const { from } = beat.segments[4]!;
    const start = beat.segments[1]!.from;
    expect(beat.pulse.settledAt).toBeGreaterThan(from - start);
    const at = (seconds: number): string => tellScene(quartzScene(movement, beat, 4, seconds), ja);
    expect(at(from)).toBe(`${ja.pulse.swinging}${ja.pulse.stayed(true)}${ja.pulse.next.misaligned}`);
    expect(at(start + beat.pulse.settledAt)).toBe(`${ja.pulse.stayed(true)}${ja.pulse.next.misaligned}`);
    const usual = beatOf();
    expect(tellScene(quartzScene(movement, usual, 4), ja)).toBe(`${ja.pulse.stopped}${ja.pulse.next.reversed}`);
  });

  it('すべての組み合わせで、文と計算が食い違わない。押し直すビートの「収まる」には「空振り」と書かない', () => {
    const seen = new Set<string>();
    for (const trial of GRID) {
      for (const aligned of [true, false]) {
        const beat = beatOf(trial, aligned ? {} : REVERSED);
        const { push, pulse, segments } = beat;
        const tale = (stage: number) => quartzScene(movement, beat, stage);
        const [drive, settle, redrive, rest] = [tale(1), tale(2), tale(3), tale(4)];
        for (const each of [drive, settle, redrive, rest]) seen.add(each.tale);
        if (drive.tale === 'over') expect([push.aligned, pulse.step, pulse.overAt! <= push.width / 32768]).toEqual([true, 1, true]);
        if (drive.tale === 'coast') expect([push.aligned, pulse.step, pulse.overAt! > push.width / 32768, drive.cut < 90]).toEqual([true, 1, true, true]);
        if (drive.tale === 'short') expect([push.aligned, pulse.first.farthest < 90, drive.farthest]).toEqual([true, true, pulse.first.farthest]);
        if (drive.tale === 'back') expect([push.aligned, pulse.step, Math.round(drive.pushed) > 0]).toEqual([false, 0, true]);
        expect(settle.tale === 'settle').toBe(pulse.step === 1 && !pulse.resent);
        // 丸める前の角度と合うことを書く
        if (drive.tale === 'over' || drive.tale === 'coast') expect(/切れ/.test(tellScene(drive, ja))).toBe(pulse.first.cut < 90);
        expect(tellScene(drive, ja)).not.toContain('90° まで');
        if (settle.tale === 'settle') {
          const words = tellScene(settle, ja);
          expect([settle.beyond, words.includes('行き過ぎずに'), words.includes('わずかに'), words.includes('180° まで')]).toEqual([pulse.farthest > 180, pulse.farthest <= 180, pulse.farthest > 180 && pulse.farthest < 180.5, false]);
        }
        expect(tellScene(settle, ja).includes('（空振り）')).toBe(pulse.step === 0 && !pulse.resent);
        // 見た電流と、送り直したことが合う
        if ('watched' in settle && settle.watched !== null) expect(settle.watched.seen > TURNED_CURRENT).toBe(!pulse.resent);
        if (segments[3]!.seconds > 0) expect(redrive).toMatchObject({ tale: 'redrive', turns: pulse.step === 1 });
        if (rest.tale !== 'rest') throw new Error('待つ段階の場面が違います');
        const next = quartzBeat(movement, beat.next);
        expect([rest.turned, rest.next]).toEqual(pulse.step === 1 ? [true, next.push.aligned ? 'reversed' : 'same'] : [false, !next.push.aligned ? 'misaligned' : next.pulse.step === 1 ? 'aligned' : 'weak']);
        if (rest.next === 'misaligned') expect(next.pulse.step).toBe(0);
      }
    }
    expect([...seen].sort()).toEqual(['back', 'coast', 'fall', 'over', 'redrive', 'rest', 'return', 'settle', 'short']);
  });
});

describe('設定を変えたことの解説（QTZ-16）', () => {
  it('この後どうなるかは、先に 40 ビート動かした結果と合う。どの組み合わせでも、4 ビート目からは同じ結果が続く', () => {
    const { outlook: t } = ja.trial.told;
    const kinds = new Map<string, Trial>();
    /** 結果の並びと、その文 */
    const SENTENCES: readonly (readonly [RegExp, (missed: string) => string])[] = [
      [/^o+$/, () => t.turns], [/^ro+$/, () => t.saved], [/^r+$/, () => t.resends], [/^x+$/, () => t.never('1')], [/^[or]x+$/, () => t.once('1')],
      [/^x+[or]x+$/, (missed) => t.onceLate(missed, '1')], [/^x+o+$/, (missed) => t.late(missed, missed)], [/^x+r+$/, (missed) => t.lateResends(missed, missed)],
    ];
    for (const trial of GRID) {
      for (const aligned of [true, false]) {
        const state = stateOf(trial, aligned ? {} : REVERSED);
        const { steady, missed, turned, resent, draw } = outlookOf(movement, state);
        let results = '';
        const currents: number[] = [];
        for (let [i, each] = [0, state]; i < 40; i += 1) {
          const beat = quartzBeat(movement, each);
          results += beat.pulse.step === 0 ? 'x' : beat.pulse.resent ? 'r' : 'o';
          if (i >= 4) currents.push(consumptionOf(movement, beat).current);
          each = beat.next;
        }
        // ずっと続く電流は、4 ビート目からの平均と合う。回らない時計では、向きの合うパルスと合わないパルスが交互に来る
        expect(draw.current / (currents.reduce((sum, value) => sum + value) / currents.length)).toBeCloseTo(1, 9);
        const mark = { turns: 'o', resends: 'r', misses: 'x' }[steady];
        expect(results.slice(3)).toBe(mark.repeat(37));
        const first = results.slice(0, results.length - (new RegExp(`${mark}+$`).exec(results)?.[0].length ?? 0));
        const count = (which: RegExp): number => first.match(which)?.length ?? 0;
        expect([missed, turned, resent]).toEqual([count(/x/g), count(/[or]/g), count(/r/g)]);
        expect(first.length).toBeLessThan(AHEAD / 2);
        const [, sentence] = SENTENCES.find(([shape]) => shape.test(results))!;
        expect([results, tellHappening(trialChanged(movement, { type: 'battery', value: trial.battery }, state, false), ja)[1]]).toEqual([results, sentence(String(/^x*/.exec(results)![0].length))]);
        kinds.set(`${steady} ${missed} ${turned} ${resent}`, trial);
      }
    }
    // 出てくる場合の、すべて。文は、このどれにも合う
    expect([...kinds.keys()].sort()).toEqual([
      'misses 0 0 0', 'misses 0 1 0', 'misses 0 1 1', 'misses 1 1 0', 'misses 1 1 1',
      'resends 0 0 0', 'resends 1 0 0', 'resends 2 0 0',
      'turns 0 0 0', 'turns 0 1 1', 'turns 1 0 0', 'turns 2 0 0',
    ]);
    expect(new Set(Object.values(t).map((each) => (typeof each === 'string' ? each : each('2', '2')))).size).toBe(Object.keys(t).length);
  });

  it('この後どうなるかの文は、場合ごとに、辞書とは別に書いた文と同じ。英語の単数と複数も合う', () => {
    const late = (count: number): readonly [string, string] => [`計算では、${count} 回空振りして、針が ${count} 秒遅れます。`, `By the calculation, the rotor misses ${count} step${count > 1 ? 's' : ''}, so the hands fall ${count} s behind.`];
    const falling = ['針は、1 秒ごとに 1 秒ずつ遅れていきます。', 'The hands then fall behind by one second every second.'];
    const cases: readonly (readonly [state: State, results: string, ja: string, en: string])[] = [
      [stateOf(), 'oooooo', '計算では、この後も 1 秒に 1 回ずつ回ります。', 'By the calculation, the rotor keeps turning once a second.'],
      [stateOf({ drive: 'checked', snag: 'light' }), 'rooooo', '計算では、パルスを 1 回送り直すので、針は遅れません。その後は、送り直さずに回ります。', 'By the calculation, one pulse is sent again, so the hands lose nothing. After that the rotor turns without help.'],
      [stateOf({}, REVERSED), 'xooooo', `${late(1)[0]}その後は、また 1 秒に 1 回ずつ回ります。`, `${late(1)[1]} After that it turns once a second again.`],
      [stateOf({ snag: 'strong' }), 'xxoooo', `${late(2)[0]}その後は、また 1 秒に 1 回ずつ回ります。`, `${late(2)[1]} After that it turns once a second again.`],
      [stateOf({ drive: 'checked', battery: 4 }), 'rrrrrr', '計算では、初めの細いパルスでは回らず、毎回、太いパルスを送り直して回ります。', 'By the calculation, the short pulse never turns the rotor, so the circuit sends a long one every time.'],
      [stateOf({ drive: 'checked', battery: 4 }, REVERSED), 'xrrrrr', `${late(1)[0]}その後は、毎回、太いパルスを送り直して回ります。`, `${late(1)[1]} After that the circuit sends a long pulse every time.`],
      [stateOf({ drive: 'checked', battery: 4, snag: 'strong' }), 'xxrrrr', `${late(2)[0]}その後は、毎回、太いパルスを送り直して回ります。`, `${late(2)[1]} After that the circuit sends a long pulse every time.`],
      [stateOf({ alternate: false }), 'oxxxxx', `計算では、あと 1 回だけ回り、その後は回りません。${falling[0]}`, `By the calculation, the rotor turns only once more. ${falling[1]}`],
      [stateOf({ alternate: false, snag: 'strong' }), 'xoxxxx', `計算では、1 回空振りした後に、1 回だけ回り、その後は回りません。${falling[0]}`, `By the calculation, the rotor misses 1 step, then turns only once more. ${falling[1]}`],
      [stateOf({ battery: 10 }), 'xxxxxx', `計算では、この後は回りません。${falling[0]}`, 'By the calculation, the rotor no longer turns. The hands fall behind by one second every second.'],
    ];
    for (const [state, results, japanese, english] of cases) {
      let shape = '';
      for (let [i, each] = [0, state]; i < results.length; i += 1) {
        const { pulse, next } = quartzBeat(movement, each);
        shape += pulse.step === 0 ? 'x' : pulse.resent ? 'r' : 'o';
        each = next;
      }
      const happening = trialChanged(movement, { type: 'battery', value: 0 }, state, false);
      expect([shape, tellHappening(happening, ja)[1], tellHappening(happening, en)[1]]).toEqual([results, japanese, english]);
    }
  });

  const change = (...changes: readonly TrialChange[]): QuartzPlayer => {
    const player = make();
    for (const each of changes) player.setTrial(each);
    return player;
  };

  it('変えたこと、この後どうなるか、ふつうのときとの違い、どこを見るとよいかを、計算の値で書く', () => {
    const { told: t } = ja.trial;
    const [usual, narrow] = [drawText(usualDraw(movement, FIRST), ja), drawText(consumptionOf(movement, beatOf({ drive: 'narrow' })), ja)];
    expect(usual).toEqual(['2.48 µA', '1.3 年']);
    expect(told(change({ type: 'drive', value: 'narrow' }))).toEqual([t.drive.narrow('3.9'), t.outlook.turns, `平均の電流は ${narrow[0]}、新しい電池での持ちは ${narrow[1]}です（ふつうの設定では ${usual[0]}、${usual[1]}）。`, t.look.uses]);
    expect(told(change({ type: 'battery', value: 4 }))).toEqual([t.battery('4', '1.25 V', '1.55 V'), t.outlook.turns, expect.stringContaining('1.82 µA'), t.look.current]);
    expect(told(change({ type: 'drive', value: 'narrow' }, { type: 'battery', value: 4 }))).toEqual([t.battery('4', '1.25 V', '1.55 V'), t.outlook.never('1'), t.look.current]);
    expect(told(change({ type: 'drive', value: 'checked' }, { type: 'battery', value: 4 }))).toEqual([t.battery('4', '1.25 V', '1.55 V'), t.outlook.resends, expect.stringContaining('2.56 µA'), t.look.current]);
    expect(told(change({ type: 'load', value: 3 }))[0]).toBe('輪列の重さを 3 にしました。ローターの軸で測った重さは 174 nN·m です（ふつうは 30 nN·m）。');
    expect(told(change({ type: 'snag', value: 'strong' }))).toEqual([t.snag.strong('600 nN·m'), t.outlook.late('2', '2'), expect.stringContaining('平均の電流は 2.48 µA'), t.look.current]);
    expect(told(change({ type: 'drive', value: 'checked' }, { type: 'snag', value: 'light' }))).toEqual([t.snag.light('250 nN·m'), t.outlook.saved, expect.stringContaining('1.1 µA'), t.look.current]);
    expect(told(change({ type: 'alternate', value: false }))).toEqual([t.alternate.off, t.outlook.once('1'), t.look.way]);
    // 温度は、回り方に関わらない
    expect(told(change({ type: 'temperature', value: 10 }))).toEqual([t.temperature('10', '-0.66 秒/日'), t.warm('25')]);
    expect(told(change({ type: 'temperature', value: 10 }, { type: 'load', value: 1 }, { type: 'temperature', value: 25 }))).toEqual([t.temperature('25', '0.00 秒/日')]);
  });

  it('「ふつうに戻す」は、遅れの残ることを書く。パルスの後に変えたときは、次のビートから効くと書く', () => {
    const { told: t } = ja.trial;
    const player = change({ type: 'snag', value: 'strong' });
    steps(player, 2);
    expect(quartzOf(player.record.state).lost).toBe(2);
    player.goToStage(2);
    player.setTrial({ type: 'load', value: 2 });
    expect(told(player)[1]).toBe(t.later);
    expect(told(player)[2]).toBe(t.outlook.turns);
    player.step();
    player.setTrial({ type: 'reset' });
    expect(told(player)).toEqual([t.reset, t.keepsLost('2'), t.outlook.turns]);
    expect(ja.controls.sync).toBe('実時間'); // 文の中の名前
    expect(t.keepsLost('2')).toContain(`「${ja.controls.sync}」`);
    expect([t.look.uses.includes(`「${ja.energy.title.split('（')[0]}」`), t.look.way.includes(`「${ja.stage.names.drive}」`)]).toEqual([true, true]);
    expect([en.trial.told.keepsLost('2').includes(en.controls.sync), en.trial.told.look.uses.includes(en.fit.valueNames.energy), en.trial.told.look.way.includes(en.stage.names.drive)]).toEqual([true, true, true]);
  });

  it('パルスの後に変えて取りやめたら、終わったビートの引っかかりを、これからのことに入れない', () => {
    const { told: t } = ja.trial;
    // 押し直して回ったビートの後で、強く引っかけて、取りやめる
    const saved = change({ type: 'drive', value: 'checked' }, { type: 'snag', value: 'light' });
    saved.goToStage(4);
    saved.setTrial({ type: 'snag', value: 'strong' });
    expect(told(saved).slice(0, 3)).toEqual([t.snag.strong('600 nN·m'), t.later, t.outlook.late('2', '2')]);
    saved.setTrial({ type: 'snag', value: 'none' });
    expect(told(saved)).toEqual([t.snag.none, t.later, t.outlook.turns, expect.stringContaining('1.1 µA')]);
    // もう空振りしたビートの後で、設定を変えて戻す。これからの空振りは、向きの合わない 1 回だけ
    const missed = change({ type: 'snag', value: 'strong' });
    missed.goToStage(4);
    missed.setTrial({ type: 'battery', value: 10 });
    expect(told(missed)[2]).toBe(t.outlook.never('1'));
    missed.setTrial({ type: 'reset' });
    expect(told(missed)).toEqual([t.reset, t.keepsLost('1'), t.later, t.outlook.late('1', '1')]);
    steps(missed, 3);
    expect(quartzOf(missed.record.state).lost).toBe(2);
  });

  it('待っている設定があるまま、数えるところへ戻って変えても、次のビートから効くと書く', () => {
    const { told: t } = ja.trial;
    const player = make();
    player.goToStage(2);
    player.setTrial({ type: 'snag', value: 'strong' });
    player.goToStage(0);
    expect(trialShown(player)).toEqual({ trial: { ...NO_TRIAL, snag: 'strong' }, waiting: true });
    player.setTrial({ type: 'load', value: 1 });
    expect([trialShown(player), told(player)[1], told(player)[2]]).toEqual([{ trial: { ...NO_TRIAL, snag: 'strong', load: 1 }, waiting: true }, t.later, t.outlook.late('2', '2')]);
    steps(player, 4);
    expect(pulseRecord(player).marks).toEqual(['turned', 'missed', 'missed', 'turned']);
  });

  it('待っていた設定を元に戻してから、同じつまみを続けて動かしても、次のビートから効くと書く', () => {
    const player = make();
    player.goToStage(4);
    player.setTrial({ type: 'battery', value: 2 });
    player.goToStage(0);
    player.setTrial({ type: 'battery', value: 0 });
    expect(trialShown(player)).toEqual({ trial: NO_TRIAL, waiting: false });
    const { position } = player.record;
    player.setTrial({ type: 'battery', value: 3 });
    expect([player.record.position, player.record.cause, trialShown(player)]).toEqual([position, { type: 'trial', change: { type: 'battery', value: 3 }, late: true }, { trial: { ...NO_TRIAL, battery: 3 }, waiting: true }]);
    expect(quartzOf(player.record.state)).toMatchObject({ next: { battery: 3 } });
    expect(quartzOf(player.record.state).trial).toBeUndefined();
    expect(told(player)[1]).toBe('いまのビートはそのまま続け、次のビートから効きます。');
  });

  it('でたらめに選んだ 300 通りで、両方の言語で、値の抜けた文が出ない', () => {
    const random = randomNumbers(18);
    for (let i = 0; i < 300; i += 1) {
      const trial = { ...GRID[Math.floor(random() * GRID.length)]!, temperature: -10 + 5 * Math.floor(random() * 15) };
      const player = make();
      if (random() < 0.5) player.goToStage(Math.floor(random() * 3));
      for (const type of (['drive', 'battery', 'load', 'alternate', 'snag', 'temperature'] as const).slice(0, 5 + Math.round(random()))) player.setTrial({ type, value: trial[type] } as TrialChange);
      if (random() < 0.3) steps(player, 3);
      for (const language of languages) {
        const text = textsFor(language, 'quartz');
        for (const sentence of [tellScene(storyOf(player).scene, text), ...told(player, text)]) expect(sentence).not.toMatch(/undefined|NaN|null|\[object|Infinity/);
      }
    }
  });

  it('動いている間に変えたら、変えたことを出しておく。位置が進んでも、文は変わらない', () => {
    const player = make();
    player.setAnimated(true);
    player.run();
    player.advance(0.3, always);
    player.setTrial({ type: 'battery', value: 4 });
    const before = told(player);
    expect(before[0]).toContain('1.25 V');
    for (let i = 0; i < 100; i += 1) player.advance(0.1, always);
    expect([player.motion, told(player)]).toEqual(['run', before]);
  });
});

describe('まとめて進めた後と、1 ビート終えた後（QTZ-12・QTZ-13）', () => {
  it('まとめて進めたぶんの電気・空振り・押し直しは、1 ビートずつ数えたものと合う', () => {
    const random = randomNumbers(19);
    for (let i = 0; i < 120; i += 1) {
      const trial = GRID[Math.floor(random() * GRID.length)]!;
      const late = random() < 0.3 ? { next: GRID[Math.floor(random() * GRID.length)]! } : {};
      const from = stateOf(trial, { ...(random() < 0.5 ? REVERSED : {}), ...late });
      const beats = 1 + Math.floor(random() * 300);
      const sum = { battery: 0, charge: 0, missed: 0, resent: 0 };
      let state = from;
      for (let n = 0; n < beats; n += 1) {
        const beat = quartzBeat(movement, state);
        const { battery, current } = consumptionOf(movement, beat);
        sum.battery += battery;
        sum.charge += current;
        sum.missed += 1 - beat.pulse.step;
        sum.resent += beat.pulse.resent ? 1 : 0;
        state = beat.next;
      }
      const many = pulsedMany(movement, [from], state) as Extract<QuartzHappening, { kind: 'pulses' }>;
      expect([many.beats, many.missed, many.resent, many.lost]).toEqual([beats, sum.missed, sum.resent, quartzOf(state).lost]);
      expect(many.battery / sum.battery).toBeCloseTo(1, 10);
      expect(many.used / (sum.charge / (28e-3 * 3600))).toBeCloseTo(1, 10);
    }
  });

  it('過去から進めて、設定を変えた記録や、針を合わせた記録を通っても、通ったとおりに数える', () => {
    const skip = (player: QuartzPlayer, seconds: number) => {
      player.skip(seconds);
      while (player.motion === 'skip') player.advance(1, always);
      const { happening } = storyOf(player);
      return happening as Extract<QuartzHappening, { kind: 'pulses' }>;
    };
    const first = make();
    first.step();
    first.setTrial({ type: 'battery', value: 10 });
    first.step();
    first.seek(0);
    expect(skip(first, 60)).toMatchObject({ beats: 60, missed: 59, resent: 0, lost: 59, steady: false });
    // でたらめな操作の記録を作り、初めに戻って進める。1 ビートずつ足したものと比べる
    const random = randomNumbers(20);
    let [passed, missed] = [0, 0];
    for (let i = 0; i < 40; i += 1) {
      const player = make();
      for (let n = 0; n < 12; n += 1) {
        const turn = random();
        if (turn < 0.5) steps(player, 1 + Math.floor(random() * 3));
        else if (turn < 0.65) player.goToStage([0, 1, 2, 4][Math.floor(random() * 4)]!);
        else if (turn < 0.8) player.sync(Math.floor(random() * 86_400_000), false);
        else {
          const trial = GRID[Math.floor(random() * GRID.length)]!;
          const type = (['battery', 'load', 'drive', 'alternate', 'snag'] as const)[Math.floor(random() * 5)]!;
          player.setTrial({ type, value: trial[type] } as TrialChange);
        }
        player.pause();
      }
      const { position } = player.record;
      player.seek(0);
      const many = skip(player, 60);
      expect(player.record.position).toBeGreaterThan(position);
      const sum = { beats: 0, battery: 0, missed: 0, resent: 0 };
      // 初めに操作の記録があれば、そこを通り過ぎてから、進めた数を数え始める
      const [start] = player.skippedThrough!;
      const all = player.recentBeats(1e9).map(({ state }) => state);
      const states = all.slice(all.indexOf(start!));
      for (const [at, state] of states.slice(0, -1).entries()) {
        if (states[at + 1]!.beat === state.beat) {
          passed += 1;
          continue;
        }
        const beat = quartzBeat(movement, state);
        sum.beats += 1;
        sum.battery += consumptionOf(movement, beat).battery;
        sum.missed += 1 - beat.pulse.step;
        sum.resent += beat.pulse.resent ? 1 : 0;
      }
      missed += sum.missed;
      expect([many.beats, many.missed, many.resent]).toEqual([sum.beats, sum.missed, sum.resent]);
      expect(many.battery / sum.battery).toBeCloseTo(1, 10);
    }
    expect([passed > 40, missed > 40]).toEqual([true, true]);
  });

  it('「変わりません」は、電気の使い方も温度も、ずっと同じだったときだけ', () => {
    const skip = (player: QuartzPlayer): string => {
      player.skip(60);
      while (player.motion === 'skip') player.advance(1, always);
      return told(player).join('');
    };
    expect(skip(make())).toContain(ja.pulse.unchanged);
    const narrow = make();
    narrow.setTrial({ type: 'drive', value: 'narrow' });
    expect(skip(narrow)).toContain(ja.pulse.unchanged);
    // 初めのビートだけが違う: パルスの後に変えた、1 回だけ引っかけた（太いパルスなので、空振りしない）
    for (const change of [{ type: 'drive', value: 'narrow' }, { type: 'temperature', value: 60 }] as const) {
      const player = make();
      player.goToStage(1);
      player.setTrial(change);
      expect(skip(player)).not.toContain(ja.pulse.unchanged);
    }
    const snagged = make();
    snagged.setTrial({ type: 'snag', value: 'light' });
    expect([skip(snagged).includes(ja.pulse.unchanged), pulseRecord(snagged).marks.every((mark) => mark === 'turned')]).toEqual([false, true]);
  });

  it('1 日進めても、すぐに求まり、空振りした回数と遅れを書く', () => {
    const player = make();
    player.setTrial({ type: 'alternate', value: false });
    player.skip(86_400);
    while (player.motion === 'skip') player.advance(1, always);
    const lines = told(player).join('');
    expect([lines.includes('86,400 ビート進めました'), lines.includes('そのうち 86,399 回は空振りでした。'), lines.includes('86,399 秒遅れています')]).toEqual([true, true, true]);
    expect(lines).not.toContain(ja.pulse.unchanged);
  });

  it('空振りと押し直しのビートを終えたら、そう書く。押し直したビートの電気は、ふつうの電圧と重さの細いパルスの、軽く引っかけると 3.2 倍、強くなら 3.7 倍', () => {
    const player = make();
    player.setTrial({ type: 'drive', value: 'checked' });
    player.setTrial({ type: 'snag', value: 'light' });
    player.step();
    const { battery, copper, load } = consumptionOf(movement, beatOf({ drive: 'checked', snag: 'light' }));
    // 何と比べた倍率かは、辞書とは別に書いた文で確かめる
    const usual = consumptionOf(movement, beatOf({ drive: 'narrow' })).battery;
    expect([battery / usual, consumptionOf(movement, beatOf({ drive: 'checked', snag: 'strong' })).battery / usual]).toEqual([expect.closeTo(3.2, 1), expect.closeTo(3.7, 1)]);
    const resent = 'パルスを 1 回送り直したので、ふつうの電圧と重さで、細いパルスだけを出すときの 3.2 倍の電気を使いました。';
    expect(told(player)).toEqual([ja.pulse.done(withUnit(battery, 'J'), withUnit(copper, 'J'), withUnit(load, 'J')), ja.happening.secondHand({ degrees: '6', backwards: false }), resent]);
    expect(told(player, en)[2]).toBe('The pulse was sent again once, so the beat used 3.2× the energy of a single short pulse at the usual voltage and load.');
    player.setTrial({ type: 'snag', value: 'strong' });
    player.step();
    expect(told(player)).toEqual([expect.stringContaining('ローターは回らず（空振り）'), ja.pulse.doneResent('3.7'), ja.pulse.lost('1')]);
  });
});

describe('パルスの記録（QTZ-14）', () => {
  const marks = (player: QuartzPlayer): string => pulseRecord(player).marks.map((mark) => ({ turned: 'o', missed: 'x', resent: 'r' })[mark]).join('');

  it('回った・空振り・押し直して回ったを、古い順に並べる。いまのビートは、待つ段階に入ったら加わる', () => {
    const player = make();
    expect(pulseRecord(player)).toEqual({ marks: [], resent: 0, lost: 0 });
    steps(player, 2);
    player.setTrial({ type: 'snag', value: 'strong' });
    steps(player, 3);
    player.setTrial({ type: 'drive', value: 'checked' });
    player.setTrial({ type: 'snag', value: 'light' });
    for (const [stage, shown] of [[1, 'ooxxo'], [2, 'ooxxo'], [3, 'ooxxo'], [4, 'ooxxor']] as const) {
      player.goToStage(stage);
      expect(marks(player)).toBe(shown);
    }
    player.step();
    expect(marks(player)).toBe('ooxxor');
    expect(pulseRecord(player)).toMatchObject({ resent: 1, lost: 2 });
    // 送り直しても回らなかったものは × で、押し直しの回数には入る
    player.setTrial({ type: 'snag', value: 'strong' });
    player.goToStage(4);
    expect([marks(player), pulseRecord(player).resent, pulseRecord(player).lost]).toEqual(['ooxxorx', 2, 3]);
  });

  it('パルスの前で「実時間」を何度押しても、60 ビートぶんを出す', () => {
    const player = make();
    player.setTrial({ type: 'snag', value: 'strong' });
    for (let i = 0; i < 60; i += 1) {
      for (let n = 0; n < 2; n += 1) {
        player.moveTo(0.15);
        player.sync(36_000_125, false);
        player.pause();
      }
      steps(player, 1);
    }
    expect([player.record.state.beat, player.record.position, marks(player)]).toEqual([60, 181, `xx${'o'.repeat(58)}`]);
  });

  it('針の遅れは、「待つ」に入ったら増える。戻れば減る。解説の「残ります」も、同じ値（QTZ-12・QTZ-14）', () => {
    const { told: t } = ja.trial;
    const player = make();
    player.setTrial({ type: 'snag', value: 'strong' });
    player.goToStage(1);
    player.setTrial({ type: 'reset' }); // 引っかかりは、もう使ったので、変わらない
    player.setTrial({ type: 'load', value: 1 });
    player.setTrial({ type: 'reset' });
    const shown = () => [lostAt(player), pulseRecord(player).lost, told(player).find((line) => line.includes('残ります')) ?? null];
    for (const [stage, lost] of [[0, 0], [1, 0], [2, 0], [4, 1], [2, 0], [4, 1]] as const) {
      player.goToStage(stage);
      expect([stage, ...shown()]).toEqual([stage, lost, lost, lost === 0 ? null : t.keepsLost('1')]);
    }
    // 境目の直前・ちょうど・直後
    const { from } = player.beat.segments[4]!;
    for (const [seconds, lost] of [[from - 1e-6, 0], [from, 1], [from + 1e-6, 1]] as const) {
      player.moveTo(shareAt(player.beat, seconds));
      expect([player.seconds, lostAt(player)]).toEqual([expect.closeTo(seconds, 9), lost]);
    }
    player.step();
    expect(lostAt(player)).toBe(1);
  });

  it('位置を戻しても、枝分かれしても、先の記録を含まない', () => {
    const player = make();
    steps(player, 3);
    player.setTrial({ type: 'snag', value: 'strong' });
    steps(player, 4);
    expect(marks(player)).toBe('oooxxoo');
    player.seek(2);
    expect([marks(player), pulseRecord(player).lost]).toEqual(['oo', 0]);
    player.setTrial({ type: 'alternate', value: false });
    steps(player, 2);
    expect(marks(player)).toBe('ooox');
  });

  it('60 ビートまで。URL で開いた直後は空で、進めたぶんだけ増える', () => {
    const player = make();
    player.setTrial({ type: 'snag', value: 'strong' });
    steps(player, 100);
    expect(marks(player)).toBe('o'.repeat(RECORDED));
    const { opening, look, problem } = openShared(shareText('quartz-1', player, { ...fresh('both').look, mode: 'lab' }, 'both', 'fit')!, 'both');
    expect([look.mode, problem]).toEqual(['lab', null]);
    const other = createPlayer(movement, { opening });
    other.setAnimated(false);
    expect([marks(other), pulseRecord(other).lost]).toEqual(['', 2]);
    steps(other, 2);
    expect(marks(other)).toBe('oo');
  });

  it('「実時間」で合わせると、針の遅れは 0 に戻る。パルスの後に合わせたビートも、1 つに数える', () => {
    const player = make();
    player.setTrial({ type: 'snag', value: 'strong' });
    steps(player, 3);
    player.goToStage(4);
    expect(marks(player)).toBe('xxoo');
    player.sync(3_600_500, false);
    expect([marks(player), pulseRecord(player).lost]).toEqual(['xxoo', 0]);
    // パルスの前に合わせたら、そのビートはまだ終わっていない
    player.sync(3_600_100, false);
    expect(marks(player)).toBe('xxoo');
  });

  it('印は 30 個ずつ 2 段で、いちばん新しいものが右下', () => {
    const at = (index: number, count: number) => placeOfMark(index, count, 1, 1).map((value) => value - 0.5);
    expect([at(0, RECORDED), at(PER_ROW - 1, RECORDED), at(PER_ROW, RECORDED), at(RECORDED - 1, RECORDED)]).toEqual([[0, 0], [29, 0], [0, 1], [29, 1]]);
    expect([at(0, 1), at(0, 31)]).toEqual([[29, 1], [29, 0]]);
  });
});

describe('電流の線の比べ方（QTZ-14）', () => {
  it('電圧も重さもふつうで、向きの合うビートは、向きの合わないパルスと比べる。ほかは、同じ出し方の、ふつうのときと比べる', () => {
    for (const drive of DRIVES) {
      const usual = beatOf({ drive });
      expect(comparedWave(movement, usual)).toEqual({ dashed: { ...usual.push, aligned: false, resend: null }, against: 'reversed', reach: WAVE });
      for (const [trial, quartz] of [[{ battery: 1 }, {}], [{ load: 1 }, {}], [{ snag: 'light' }, {}], [{}, REVERSED]] as const) {
        const beat = beatOf({ drive, ...trial }, quartz);
        expect(comparedWave(movement, beat)).toEqual({ dashed: usual.push, against: 'usual', reach: beat.pulse.resent ? WAVE * 2 : WAVE });
      }
    }
    // 温度と、入れ替えるかどうかは、そのビートの電流に関わらない
    for (const trial of [{ temperature: 60 }, { alternate: false }]) expect(comparedWave(movement, beatOf(trial)).against).toBe('reversed');
  });

  it('電池と重さが 0・5・10 の、どの組み合わせの線も、図の縦の幅に収まる（すべての目盛りの電流は quartz-grid.ts）。押し直すビートでは、横軸が 62.5 ミリ秒', () => {
    const done = new Set<unknown>();
    let [least, most] = [0, 0];
    for (const trial of GRID) {
      if (trial.battery % 5 !== 0 || trial.load % 5 !== 0) continue;
      for (const quartz of [{}, REVERSED]) {
        const { push, pulse } = beatOf(trial, quartz);
        if (done.has(pulse)) continue;
        done.add(pulse);
        const { reach } = comparedWave(movement, { push, pulse });
        for (const { current } of waveOf(movement, push, reach)) [least, most] = [Math.min(least, current), Math.max(most, current)];
      }
    }
    expect([plotAt({ at: 0, current: least })[1] <= PLOT.zero + 8, plotAt({ at: 0, current: most })[1] >= PLOT.top - 5]).toEqual([true, true]);
    const beat = beatOf({ drive: 'checked', snag: 'light' });
    const wave = waveOf(movement, beat.push, WAVE * 2);
    expect([wave.at(-1)!.at, plotAt(wave.at(-1)!, WAVE * 2)[0]]).toEqual([0.0625, PLOT.right]);
    // 送り直したパルスは、31.25 ミリ秒から始まる
    expect([wave.find(({ at, current }) => at > 0.031 && current > 100e-6)!.at > 0.03125, wave.some(({ at, current }) => at > 0.02 && at < 0.031 && current > 50e-6)]).toEqual([true, false]);
  });
});

describe('欄に出す値（QTZ-11・QTZ-14）', () => {
  it('つまみには、次のパルスの設定を出す。引っかけるボタンは、そのパルスが始まったら、押していないところに戻る', () => {
    const player = make();
    player.setTrial({ type: 'snag', value: 'light' });
    expect(trialShown(player)).toEqual({ trial: { ...NO_TRIAL, snag: 'light' }, waiting: false });
    player.goToStage(1);
    expect(trialShown(player)).toEqual({ trial: NO_TRIAL, waiting: false });
    player.setTrial({ type: 'snag', value: 'light' }); // もう一度押すと、次のビートにも効く
    expect(trialShown(player)).toEqual({ trial: { ...NO_TRIAL, snag: 'light' }, waiting: true });
    player.setTrial({ type: 'snag', value: 'none' });
    expect(trialShown(player)).toEqual({ trial: NO_TRIAL, waiting: false });
  });

  it('つまみの横の値と、変えてある設定の名前', () => {
    const effects = (trial: Partial<Trial>) => (['battery', 'load', 'temperature'] as const).map((dial) => dialEffect(movement, { ...NO_TRIAL, ...trial }, dial, ja));
    expect(effects({})).toEqual(['1.55 V', '30 nN·m', '0.00 秒/日']);
    expect(effects({ battery: 4, load: 3, temperature: 10 })).toEqual(['1.25 V', '174 nN·m', '-0.66 秒/日']);
    // 引っかかりは、輪列の重さのつまみには入れない
    expect(effects({ snag: 'strong' })[1]).toBe('30 nN·m');
    const player = make();
    expect(trialNames(player, ja)).toEqual([]);
    for (const [type, value] of [['battery', 4], ['load', 3], ['temperature', DIAL_RANGE.temperature.least], ['drive', 'checked'], ['alternate', false], ['snag', 'light']] as const) player.setTrial({ type, value } as TrialChange);
    expect(trialNames(player, ja)).toEqual(['電池の減り 4', '輪列の重さ 3', '-10°C', '細いパルス＋補正', '向きを入れ替えない', '軽い引っかかり']);
    expect(new Set(trialNames(player, en)).size).toBe(6);
  });

  it('ふつうの設定と、いまの設定の、電流と持ちを並べる。変えていなければ出さない', () => {
    const player = make();
    const shown = () => drawsOf(player)?.map((draw) => drawText(draw, ja)) ?? null;
    expect(shown()).toBeNull();
    // 1 回だけの引っかかりは、ずっと続く値を変えない。ビートの値（計測）は、送り直したぶん増える
    player.setTrial({ type: 'snag', value: 'light' });
    expect(shown()).toBeNull();
    player.setTrial({ type: 'drive', value: 'checked' });
    expect(shown()).toEqual([['2.48 µA', '1.3 年'], ['1.1 µA', '2.9 年']]);
    expect(drawText(inspect(movement, player.record.state).consumption, ja)).toEqual(['3.55 µA', '0.9 年']);
    // 電圧が 1.2 V より低いと、持ちは出せない
    player.setTrial({ type: 'battery', value: 10 });
    expect(shown()!.map(([, years]) => years)).toEqual(['1.3 年', '—']);
    // パルスの後に変えても、次のビートからの値を出す
    player.setTrial({ type: 'reset' });
    player.goToStage(2);
    player.setTrial({ type: 'drive', value: 'narrow' });
    expect([shown(), trialShown(player).waiting]).toEqual([[['2.48 µA', '1.3 年'], ['1.1 µA', '2.9 年']], true]);
  });

  it('部品の値は、変えたものだけ、いまの値とふつうの値を並べる', () => {
    const player = make();
    const value = (key: Parameters<typeof partDetails>[2], label: string): string => partDetails(player, inspect(movement, player.record.state), key, ja).facts.find((fact) => fact.label === label)!.value;
    const { labels } = ja.part;
    const all = () => [value('battery', labels.voltage), value('circuit', labels.pulse), value(bodyKey(movement.rotorBody), labels.rotorLoad), value('crystal', labels.daily)];
    expect(all()).toEqual(['1.55 V（資料）', '7.8 ミリ秒（水晶の 256 回ぶん）（資料）', '30 nN·m（仮）', '0.00 秒/日（25°C）']);
    for (const [type, set] of [['battery', 4], ['load', 3], ['temperature', 10], ['drive', 'narrow']] as const) player.setTrial({ type, value: set } as TrialChange);
    expect(all()).toEqual(['1.25 V（ふつうは 1.55 V（資料））', '3.9 ミリ秒（水晶の 128 回ぶん）（ふつうは 7.8 ミリ秒（水晶の 256 回ぶん）（資料））', '174 nN·m（ふつうは 30 nN·m（仮））', '-0.66 秒/日（10°C）']);
    expect([digits(1.254), fixed(-0.661, 2)]).toEqual(['1.25', '-0.66']);
  });
});
