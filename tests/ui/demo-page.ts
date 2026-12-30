import { act, fireEvent } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { SAMPLE_IDS, type SampleId, sampleMovement } from '../../src/samples';
import { TEXTS, textsFor } from '../../src/text';
import { button, choose, press, show } from './page';
import { frame } from './setup';

// 「眺める」のデモを画面全体で動かすテストの、読み取り方と動かし方（5.23）。
// テストの「いま」は、描画の時計が 0 のとき、10 時 8 分 0 秒。

export const t = TEXTS.ja;
export const { enjoy } = t;
export const { views, stances } = t.watch;
/** 重なりの長さ（秒） */
export const FADE = 1.5;

/** 図の層。残像があれば、先に来る */
export const sheets = (): readonly HTMLElement[] => [...document.querySelector('main')!.firstElementChild!.children] as HTMLElement[];
const isGhost = (sheet: HTMLElement): boolean => sheet.hasAttribute('inert');
/** いまの図の層 */
export function front(): HTMLElement {
  const found = sheets().filter((sheet) => !isGhost(sheet));
  expect(found).toHaveLength(1);
  return found[0]!;
}
/** 残像の層。無ければ null */
export const ghost = (): HTMLElement | null => sheets().find(isGhost) ?? null;
/** 図の中身。自動で付く ID は、出た順に付け直す */
export function drawing(sheet: HTMLElement = front()): string {
  const ids = new Map<string, string>();
  return sheet.innerHTML.replace(/_r_[0-9a-z]+_/g, (id) => ids.get(id) ?? ids.set(id, `_id${ids.size}_`).get(id)!);
}
/** 指で押せるもののうち、いま選んであるもの */
export const chosen = (name: string): string => {
  const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
  return select.options[select.selectedIndex]!.textContent;
};
export const header = (): HTMLSelectElement => document.querySelector<HTMLSelectElement>('header select')!;
export const model = (): string => [...header().querySelectorAll('option')].find(({ selected }) => selected)!.textContent;
export const place = (): readonly string[] => [model(), chosen(t.watch.view), chosen(t.watch.stance)];
export const isOn = (): boolean => button(enjoy.demo).getAttribute('aria-pressed') === 'true';
/** seconds 秒、each ミリ秒おきの描画で進める */
export const run = (seconds: number, each = 250): void => {
  for (let left = seconds * 1000; left > 0; left -= each) frame(Math.min(each, left));
};
/** 「眺める」を開き、15 秒おきにする */
export const enter = (sample: SampleId | null = null, start: Parameters<typeof show>[0] = {}): void => {
  localStorage.setItem('watch-lens-demo', '15');
  show(start);
  if (sample !== null) choose(sample);
  press(t.modes.enjoy);
};
/** デモを始める。初めの描画は時刻を置くだけなので、すぐに 1 回描いて、そこから数えさせる */
export const startDemo = (): void => {
  press(enjoy.demo);
  frame(0);
};
/** デモを始めて、始めの重なりを終える */
export const begin = (sample: SampleId | null = null): void => {
  enter(sample);
  startDemo();
  run(FADE);
};
/** モデルの名前。日本語の画面では、機構の名前と同じ */
export const nameOf = (sample: SampleId): string => sampleMovement(sample).name;
/** 動く時計のモデルの名前。一覧の順 */
export const names = SAMPLE_IDS.filter((id) => id !== 'stopwatch-1').map(nameOf);
/** 1 つのモデルの場面。見え方と見方 */
export const scenesOf = (name: string): readonly (readonly [string, string, string])[] => [
  [name, views.dial, stances.front],
  [name, views.skeleton, stances.front],
  [name, name === nameOf('quartz-1') ? textsFor('ja', 'quartz').watch.views.escapement : views.escapement, stances.front],
  [name, views.skeleton, stances.solid],
  [name, views.skeleton, stances.spread],
];
export const finger = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', target: Element, more: object = {}): void =>
  void fireEvent[type](target, { pointerId: 1, isPrimary: true, button: 0, buttons: type === 'pointerUp' ? 0 : 1, clientX: 100, clientY: 100, ...more });
/** マウスで押す */
export const tap = (target: Element): void => {
  finger('pointerDown', target);
  finger('pointerUp', target);
  fireEvent.click(target);
};
/** 図で、いちばん手前の svg */
export const svg = (): Element => front().querySelector('svg')!;
export const angleOf = (hand: 'hour' | 'minute' | 'second', sheet = front()): number => Number(/rotate\(([^)]*)\)/.exec(sheet.querySelector(`[data-hand="${hand}"]`)!.closest('g[transform*="rotate"]')!.getAttribute('transform')!)![1]);
/** 描画の時計で seconds 秒のときの、分針の向き（10 時 8 分から） */
export const minuteAt = (seconds: number): number => (48 + seconds / 10) % 360;
/** 「動きを減らす」の設定。後から替えられる */
export const calmly = (first: boolean): ((matches: boolean) => void) => {
  const { matchMedia } = window;
  const heard = new Set<() => void>();
  const calm = { matches: first, addEventListener: (_: string, listen: () => void) => heard.add(listen), removeEventListener: (_: string, listen: () => void) => heard.delete(listen) };
  vi.stubGlobal('matchMedia', (query: string) => (query.includes('reduced-motion') ? calm : matchMedia(query)));
  return (matches) => {
    calm.matches = matches;
    act(() => heard.forEach((listen) => listen()));
  };
};
export const arrive = (): Promise<void> => act(async () => void (await new Promise((done) => setImmediate(done))));
/** 後から届く結果で、そうなるまで待つ */
export async function until(done: () => boolean): Promise<void> {
  for (let count = 0; !done(); count += 1) {
    if (count > 5000) throw new Error('届きません');
    await arrive();
  }
}
