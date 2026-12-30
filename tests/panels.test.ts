import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { inspect } from '../src/engine';
import { MECHANICAL_IDS, sampleMovement } from '../src/samples';
import { TEXTS } from '../src/text';
import { createTurn, type Turn } from '../src/ui/hooks/use-orbit';
import { dialOf } from '../src/ui/model/dial';
import { createPlayer, type MechanicalPlayer } from '../src/ui/model/player';
import { FRONT, type Shown } from '../src/ui/model/turntable';
import { ControlPanel } from '../src/ui/panels/ControlPanel';
import { DialFace } from '../src/ui/panels/DialParts';
import { EnjoyScreen } from '../src/ui/panels/EnjoyScreen';
import { MeterValues } from '../src/ui/panels/MetersPanel';
import { StagePanel } from '../src/ui/panels/StagePanel';
import { stillDemo } from './still-demo';

// 画面の部品を HTML にして確かめる（付録 B.21）。操作と描画の時刻は通らないので、それらは Chrome で確かめる。

// 図の向きを読むフックは、ブラウザーの中でしか使えないので、いまの向きをそのまま返すものに替える
vi.mock('../src/ui/hooks/use-orbit', async (original) => ({
  ...(await original<typeof import('../src/ui/hooks/use-orbit')>()),
  useShown: <T>({ table }: Turn, pick: (shown: Shown) => T): T => pick(table.shown),
}));

const { ja } = TEXTS;
const always = () => true;
const nothing = (): void => {};
const make = (id: (typeof MECHANICAL_IDS)[number] = 'stopwatch-1'): MechanicalPlayer => {
  const player = createPlayer(sampleMovement(id));
  player.setAnimated(false);
  player.setSpeed(1);
  return player;
};
const handle = (player: MechanicalPlayer) => ({ player, act: nothing, sync: nothing, watch: () => nothing, open: nothing, text: ja });
const stagePanel = (player: MechanicalPlayer): string => renderToStaticMarkup(createElement(StagePanel, handle(player)));
/** 「眺める」。向きを変える動きは使わない。全画面かどうかを初めに調べるので、その間だけ代わりを置く */
const enjoyScreen = (player: MechanicalPlayer): string => {
  const turn = createTurn(FRONT);
  vi.stubGlobal('document', { fullscreenElement: null });
  try {
    return renderToStaticMarkup(createElement(EnjoyScreen, { ...handle(player), view: 'skeleton', onView: nothing, turn, onLab: nothing, other: ja, demo: stillDemo(player, { turn, text: ja }), onDemo: nothing, quiet: { current: false } }));
  } finally {
    vi.unstubAllGlobals();
  }
};
const controlPanel = (player: MechanicalPlayer): string => renderToStaticMarkup(createElement(ControlPanel, handle(player)));
/** 名前が label のボタンの、開くタグ */
const button = (html: string, label: string): string => {
  const found = [...html.matchAll(/<button[^>]*>(?:(?!<\/button>).)*/g)].map(([each]) => each).filter((each) => each.endsWith(`>${label}`));
  expect([label, found.length]).toEqual([label, 1]);
  return found[0]!;
};

describe('目盛りの向き（UI-09・SWT-01）', () => {
  /** 描いた目盛りの輪ごとの、線の向き。文字盤、小さな文字盤の順 */
  const rings = (id: (typeof MECHANICAL_IDS)[number]): number[][] => {
    const movement = sampleMovement(id);
    const html = renderToStaticMarkup(createElement('svg', null, createElement(DialFace, { dial: dialOf(movement), movement, solid: true, text: ja })));
    return [...html.matchAll(/<g transform="translate\([^"]*" stroke="currentColor">(.*?)<\/g>/g)].map(([, lines = '']) => [...lines.matchAll(/rotate\(([^)]*)\)/g)].map(([, angle]) => Number(angle)));
  };

  it('ストップウォッチ: 60 秒計は 1/5 秒が 1.2°、30 分計は 1 分が 12°。どちらも 1 周にわたる', () => {
    const [seconds, minutes, ...rest] = rings('stopwatch-1');
    expect(rest).toEqual([]);
    expect(seconds).toEqual(Array.from({ length: 300 }, (_, i) => expect.closeTo(i * 1.2, 9)));
    expect(minutes).toEqual(Array.from({ length: 30 }, (_, i) => expect.closeTo(i * 12, 9)));
  });

  it('時計: 1 分（1 秒）の目盛りが 6° おきに 60 本', () => {
    for (const id of MECHANICAL_IDS.filter((each) => each !== 'stopwatch-1')) {
      const found = rings(id);
      expect(found.length).toBeGreaterThan(0);
      for (const ring of found) expect([id, ring]).toEqual([id, Array.from({ length: 60 }, (_, i) => expect.closeTo(i * 6, 9))]);
    }
  });
});

describe('計測と操作の欄（SWT-04・SWT-05・UI-06）', () => {
  it('差の内訳は、丸めた値だと書く。足して合わないことがあるため（B.21 の A-5）', () => {
    const player = make();
    player.press('start');
    player.advance(0.0013, always);
    player.press('stop');
    for (const [text, note] of [[ja, '丸め'], [TEXTS.en, 'rounded']] as const) {
      const html = renderToStaticMarkup(createElement(MeterValues, { player, reading: inspect(player.movement, player.record.state), text }));
      // −0.0016 秒と +0.0003 秒を足すと、−0.0013 秒
      for (const value of ['-0.001', '-0.002', '0.000']) expect(html).toContain(value);
      expect(html).toContain(note);
    }
  });

  it('途中で止めたビートのつまみは、右端で、表示の終わりの時刻に着く（B.21 の B-4）', () => {
    const player = make();
    /** 読み上げる文。画面に見える文も同じ */
    const text = (): string => {
      const [, spoken, seen] = controlPanel(player).match(/id="within"[^>]*aria-valuetext="([^"]*)"[^>]*>\s*<span[^>]*>([^<]*)</)!;
      expect(seen).toBe(spoken);
      return spoken!;
    };
    player.press('start');
    const whole = (player.beat!.seconds * 1000).toFixed(2);
    expect(text()).toBe(ja.controls.withinText('0.00', whole));
    player.advance(0.05, always);
    player.press('stop');
    player.stepBack();
    expect([player.share, text()]).toEqual([1, ja.controls.withinText('50.00', '50.00')]);
    player.moveTo(0);
    expect(text()).toBe(ja.controls.withinText('0.00', '50.00'));
  });

  it('戻れる段階が無ければ「前の段階」を選べない。選べるときは、押すと必ず動く（B.21 の B-5）', () => {
    const at = (player: MechanicalPlayer) => [player.record.position, player.seconds];
    const check = (player: MechanicalPlayer, can: boolean): void => {
      expect(button(stagePanel(player), ja.stage.previous).includes('disabled=""')).toBe(!can);
      const before = at(player);
      player.previousStage();
      expect(JSON.stringify(at(player)) !== JSON.stringify(before)).toBe(can);
    };
    const timer = make();
    check(timer, false);
    timer.press('start');
    timer.pause();
    check(timer, false);
    timer.advance(1, always);
    timer.run();
    timer.advance(0.05, always);
    timer.pause();
    check(timer, true);
    // 時計でも、初めに巻いただけなら、戻る段階が無い
    const clock = make('small-second-1');
    clock.run();
    clock.advance(1000, always);
    clock.pause();
    check(clock, true);
    // ビートのちょうど初めにいても、前のビートがあれば戻れる
    clock.seek(clock.latest);
    expect(clock.seconds).toBe(0);
    check(clock, true);
    clock.reset();
    clock.sync(0);
    clock.pause();
    check(clock, false);
  });

  it('計っているところを Pause したら、過去の記録でも、画面の時間だけを止めていると書く（SWT-06。B.21 の B-6）', () => {
    const player = make();
    /** 「学ぶ」でも「眺める」でも同じ */
    const told = (): boolean => {
      const [learn, enjoy] = [stagePanel, enjoyScreen].map((screen) => screen(player).includes(ja.controls.timing.paused));
      expect(enjoy).toBe(learn);
      return learn!;
    };
    player.press('start');
    player.advance(1, always);
    expect(told()).toBe(false);
    player.pause();
    expect(told()).toBe(true);
    player.press('stop');
    expect(told()).toBe(false);
    // 記録を移っただけなら、書かない
    player.seek(2);
    expect([player.action, told()]).toEqual(['stop', false]);
    player.run();
    player.advance(0.1, always);
    expect(told()).toBe(false);
    player.pause();
    expect([player.record.position < player.latest, told()]).toEqual([true, true]);
    player.stepBack();
    expect(told()).toBe(false);
  });
});
