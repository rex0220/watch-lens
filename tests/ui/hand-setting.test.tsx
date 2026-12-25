import { act, cleanup, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SampleId } from '../../src/samples';
import { TEXTS } from '../../src/text';
import { button, choose, press, settle, shared, show } from './page';
import { frame } from './setup';

// 針を合わせるとき、日の裏の歯車も針と一緒に回る（UI-10、docs/architecture.md 5.20）。テストの「いま」は 10 時 8 分で、モデルの初めの時刻と同じ。

const { watch } = TEXTS.ja;
const angleOf = (element: Element | null | undefined): number => {
  const [, angle] = /rotate\(([^)]*)\)/.exec(element?.getAttribute('transform') ?? '') ?? [];
  if (angle === undefined) throw new Error('向きがありません');
  return Number(angle);
};
/** 角度の差（-180〜180°） */
const apart = (to: number, from: number): number => ((((to - from + 540) % 360) + 360) % 360) - 180;
const hand = (kind: 'hour' | 'minute' | 'second'): number => angleOf(document.querySelector(`[data-hand="${kind}"]`)?.closest('g[transform*="rotate"]'));
/** 正面の図で、選んだ部品の輪郭の向き */
const outline = (gear: string): number => angleOf(document.querySelector(`[data-outline="${gear}"]`)?.parentElement);
const layer = (name: string): void => {
  press(watch.layersLabel);
  fireEvent.click([...document.querySelectorAll('label')].find(({ textContent }) => textContent === name)!.querySelector('input')!);
  press(watch.layersLabel);
};
/** 図で、回して描いている部品（歯車など）。立体と分解では、1 枚ごとに面と側面がある */
const wheels = (): readonly Element[] => [...document.querySelectorAll('g[transform*="rotate("] > g[data-part]')].map(({ parentElement }) => parentElement!);
/** 速すぎて、歯の代わりに輪を描いているか */
const isBlurred = (wheel: Element): boolean => wheel.querySelector('[data-blurred]')?.getAttribute('display') === 'inline';
/** 「いま」を、初めの時刻（10 時 8 分 0 秒）から、ずらす。時計を動かす前に呼ぶ */
const later = (seconds: number): void => {
  const today = vi.mocked(Date.now).getMockImplementation()!;
  vi.mocked(Date.now).mockImplementation(() => today() + seconds * 1000);
};
/** 時計を hours 時間進める。いまの時刻に合わせると、同じだけ針が戻る */
const ahead = (hours: number): void => {
  for (let i = 0; i < hours; i += 1) {
    press('1 時間');
    settle();
  }
};
const frames = (count: number): void => {
  for (let i = 0; i < count; i += 1) frame();
};
/** 「視差効果を減らす」の設定。後から替えられる */
const calmly = (first: boolean): ((matches: boolean) => void) => {
  const { matchMedia } = window;
  const heard = new Set<() => void>();
  const calm = { matches: first, addEventListener: (_: string, listen: () => void) => heard.add(listen), removeEventListener: (_: string, listen: () => void) => heard.delete(listen) };
  vi.stubGlobal('matchMedia', (query: string) => (query.includes('reduced-motion') ? calm : matchMedia(query)));
  return (matches) => {
    calm.matches = matches;
    act(() => heard.forEach((listen) => listen()));
  };
};

describe('「実時間」を押したときの図（UI-10・UI-12）', () => {
  it('正面: 筒車と時針、筒カナと分針が一緒に回り、二番車は輪列の送りだけ', () => {
    show();
    layer(watch.layers.motion);
    press('筒車');
    ahead(5);
    const start = { hour: hand('hour'), wheel: outline('hour-wheel') };
    press('実時間');
    frame(0);
    expect(Math.abs(apart(hand('hour'), start.hour))).toBeLessThan(0.1);
    const seen: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      frames(10);
      expect(apart(hand('hour') - outline('hour-wheel'), start.hour - start.wheel)).toBeCloseTo(0, 6);
      seen.push(apart(hand('hour'), start.hour));
    }
    // 逆回しで、少しずつ 5 時間ぶん（150°）戻る
    for (let i = 1; i < seen.length; i += 1) expect(seen[i]!).toBeLessThan(seen[i - 1]!);
    frames(100);
    expect(apart(hand('hour'), start.hour)).toBeCloseTo(-150, 0);
    press('Pause');
    settle();
    // 部品を替えて、二番車の軸を見る
    press('二番車');
    const center = () => ({ wheel: outline('center-wheel'), pinion: outline('center-pinion'), cannon: outline('cannon-pinion'), minute: hand('minute') });
    press('Reset');
    ahead(5);
    const before = center();
    press('実時間');
    frames(60);
    const after = center();
    expect(Math.abs(apart(after.wheel, before.wheel))).toBeLessThan(0.2);
    expect(apart(after.pinion - after.wheel, before.pinion - before.wheel)).toBeCloseTo(0, 6);
    expect(apart(after.cannon - after.minute, before.cannon - before.minute)).toBeCloseTo(0, 6);
    expect(Math.abs(apart(after.cannon, before.cannon))).toBeGreaterThan(5);
  });

  it.each(['正面', '立体', '分解'] as const)('%s: 日の裏の歯車が、針と同じ比で回る。描画が遅くて歯を描けないときは、その歯車だけを輪にする', (stance) => {
    show();
    press(stance);
    settle();
    if (stance !== '分解') layer(watch.layers.motion); // 「分解」では、初めから出ている
    ahead(5);
    const all = wheels();
    const before = all.map(angleOf);
    const start = { hour: hand('hour'), minute: hand('minute') };
    press('実時間');
    // 分針の回転が半周を超えないうちに比べる
    frames(20);
    const turned = apart(hand('hour'), start.hour);
    expect(turned).toBeLessThan(-0.5);
    expect(turned).toBeGreaterThan(-14);
    expect(apart(hand('minute'), start.minute)).toBeCloseTo(12 * turned, 3);
    // 筒車（時針と同じ）、筒カナ（分針と同じ）、日の裏車と日の裏カナ（逆向き）が回る
    const ratios = all.map((wheel, i) => Math.round((apart(angleOf(wheel), before[i]!) / turned) * 100) / 100);
    const like = (ratio: number): number => ratios.filter((each) => each === ratio).length;
    expect(like(1)).toBeGreaterThan(0);
    expect(like(12)).toBeGreaterThan(0);
    expect(like(-4)).toBeGreaterThan(0); // 筒カナ 10 枚 → 日の裏車 30 枚
    expect(all.some(isBlurred)).toBe(false);
    // いちばん速いあたりを、毎秒 20 回で描く。歯の送りの速い筒カナと日の裏車だけが、輪になる
    frames(60);
    frame(50);
    frame(50);
    expect(new Set(ratios.filter((_, i) => isBlurred(all[i]!)))).toEqual(new Set([12, -4]));
    frames(200);
    expect(all.some(isBlurred)).toBe(false);
  });

  it('アンクルを外した時計で、描画も遅いと、輪列の回転と足して、分針を薄い円にする', () => {
    later(5 * 3600);
    show();
    press('試す');
    press('アンクルを外す');
    press('実時間');
    const fast = (): boolean => isBlurred(document.querySelector('[data-hand="minute"]')!);
    const seen: boolean[] = [];
    for (let i = 0; i < 50; i += 1) {
      frame(100);
      seen.push(fast());
    }
    expect([seen[0], seen.slice(8, 24).includes(true), seen.at(-1)]).toEqual([false, true, false]);
  });

  it('秒針は、押したときに、いまの秒に合う（P38）。時針と分針は、まだ回っている', () => {
    later(25);
    show();
    ahead(5);
    const start = hand('hour');
    press('実時間');
    frame(0);
    expect(apart(hand('second'), 25 * 6)).toBeCloseTo(0, 0);
    frames(60);
    // 1 秒足らずの間に、輪列の送りで 6° 近く進むだけ
    expect(apart(hand('second'), 25 * 6)).toBeGreaterThan(4);
    expect(apart(hand('second'), 25 * 6)).toBeLessThan(7);
    expect(apart(hand('hour'), start)).toBeGreaterThan(-60);
  });

  it('動きを減らす設定では、結果だけを出す。動きの途中で有効にすると、その場で終わり、戻しても続かない', () => {
    calmly(true);
    show();
    ahead(5);
    const start = hand('hour');
    press('実時間');
    frame(0);
    expect(apart(hand('hour'), start)).toBeCloseTo(-150, 1);
    cleanup();

    const calm = calmly(false);
    show();
    ahead(5);
    press('実時間');
    frames(30);
    expect(Math.abs(apart(hand('hour'), start))).toBeLessThan(30);
    calm(true);
    frame();
    const ended = hand('hour');
    expect(apart(ended, start)).toBeCloseTo(-150, 0);
    calm(false);
    frames(5);
    expect(apart(hand('hour'), ended)).toBeCloseTo(0, 1);
  });

  it('「眺める」に入ったときも同じ動きを見せる（P40）。動いたままモデルを替えたときは、見せない', () => {
    later(3 * 3600); // 替えたモデルでも、針の動く差を作る
    show();
    ahead(5);
    const start = hand('hour');
    press('眺める');
    frames(30);
    const middle = apart(hand('hour'), start);
    expect(middle).toBeLessThan(-0.5);
    expect(middle).toBeGreaterThan(-30);
    frames(200);
    expect(apart(hand('hour'), start)).toBeCloseTo(-60, 0);
    choose('sweep-second-1' satisfies SampleId);
    for (const count of [0, 30, 60]) {
      frames(count);
      expect(apart(hand('hour'), 30 * (13 + 8 / 60))).toBeCloseTo(0, 0);
    }
  });

  it('動きの途中で「眺める」を出ても、飛ばずに続く', () => {
    show();
    ahead(5);
    const start = hand('hour');
    press('眺める');
    frames(30);
    const middle = apart(hand('hour'), start);
    press('学ぶ');
    frame(0);
    expect(apart(hand('hour'), start)).toBeCloseTo(middle, 0);
    frames(200);
    expect(apart(hand('hour'), start)).toBeCloseTo(-150, 0);
  });

  it('止めた時計の「角度」は、動きの途中でも図と同じで、終わった後も残らない', () => {
    show({ layout: 'all' });
    ahead(5);
    press('実時間');
    frames(20);
    press('Pause');
    const row = (): readonly string[] => [...[...document.querySelectorAll('tr')].find(({ textContent }) => textContent.startsWith('筒車'))!.querySelectorAll('td, th')].map(({ textContent }) => textContent);
    const [middle] = [row()];
    expect(middle.join()).toContain('動いている');
    settle();
    expect(row()).not.toEqual(middle);
    expect(row().join()).toContain('止まっている');
  });

  it('途中でコピーした URL は、合わせた先の針を開く（SHR-01）', async () => {
    show();
    ahead(5);
    const start = hand('hour');
    press('実時間');
    frames(20);
    press('Pause');
    const hash = await shared();
    cleanup();
    show({ hash });
    frame(0);
    expect(apart(hand('hour'), start)).toBeCloseTo(-150, 0);
    expect(await shared()).toBe(hash);
    expect(button('実時間').disabled).toBe(false);
  });
});
