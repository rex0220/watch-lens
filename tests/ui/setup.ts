import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';

// 画面を動かすテストの準備（docs/architecture.md 5.18）。happy-dom に無いものを足し、時刻はテストが進める。
// 後ろを操作できないこと・Esc・窓の大きさは、ここでは分からないので、本物の Chrome で見る。

/** 描画の時刻（ミリ秒）。`frame` を呼ぶまで止まっている。cost は、時刻を 1 回読むたびに過ぎる時間で、計算に使う時間を表す */
const clock = { now: 0, spent: 0, cost: 0 };
/** テストの「いま」。この日の 10 時 8 分 */
const TODAY = new Date(2026, 0, 5, 10, 8, 0).getTime();
const frames = new Map<number, FrameRequestCallback>();
let booked = 0;

/** 描画を 1 回進める。計算が長引いていたら、終わった時刻に描く（時刻は後戻りしない） */
export function frame(milliseconds = 16): void {
  clock.now += Math.max(milliseconds, clock.spent);
  clock.spent = 0;
  const due = [...frames.values()];
  frames.clear();
  act(() => {
    for (const draw of due) draw(clock.now);
  });
}
/** 予約された描画の数 */
export const bookings = (): number => frames.size;
/** 予約された描画があるか */
export const isBooked = (): boolean => bookings() > 0;
export function resetClock(cost = 0): void {
  frames.clear();
  Object.assign(clock, { now: 0, spent: 0, cost });
}
/** 途中から、計算に使う時間を替える */
export const setCost = (cost: number): void => void (clock.cost = cost);

/** 全画面を使えるブラウザーか。使えるときは、頼めばすぐに全画面になる */
export const fullscreen = { allowed: true, element: null as Element | null };
function setFullscreen(element: Element | null): Promise<void> {
  fullscreen.element = element;
  document.dispatchEvent(new Event('fullscreenchange'));
  return Promise.resolve();
}

/** 2 枚の図の色を足して重ねられるブラウザーか（`plus-lighter`） */
export const blending = { allowed: true };
/** 消灯の防止の札。画面を隠すか、`letGo` を呼ぶと、ブラウザーが手放す */
class Hold extends EventTarget {
  released = false;
  release(): Promise<void> {
    if (!this.released) {
      this.released = true;
      this.dispatchEvent(new Event('release'));
    }
    return Promise.resolve();
  }
}
/** 消灯の防止。allowed でなければ断る。holds は、渡した札の全部 */
export const waking = { allowed: true, asked: 0, holds: [] as Hold[] };
/** いま持っている札の数 */
export const held = (): number => waking.holds.filter(({ released }) => !released).length;
/** ブラウザーが、札を手放す（省電力など） */
export const letGo = (): void => act(() => waking.holds.forEach((hold) => void hold.release()));
const askHold = (): Promise<Hold> => {
  waking.asked += 1;
  if (!waking.allowed) return Promise.reject(new DOMException('断る', 'NotAllowedError'));
  const hold = new Hold();
  waking.holds.push(hold);
  return Promise.resolve(hold);
};

/** 画面を隠すか、戻す（ほかのタブを見る、など） */
export function hide(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  if (hidden) letGo();
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
}

/** 本物のブラウザーは、`<dialog>` の close を、閉じた後の別の仕事として届ける。ためておき、`deliverClose` で届ける */
const closing: HTMLDialogElement[] = [];
export function deliverClose(): void {
  act(() => {
    for (const element of closing.splice(0)) element.dispatchEvent(new Event('close'));
  });
}

// happy-dom は、`history.replaceState` でも hashchange を出す（本物のブラウザーは出さない）ので、届く前に止める。`visit` が出すものには、oldURL が無い
addEventListener('hashchange', (event) => {
  if (event.oldURL !== '') event.stopImmediatePropagation();
});

/** コピーした URL */
export const copied: string[] = [];

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  resetClock();
  copied.length = 0;
  Object.assign(fullscreen, { allowed: true, element: null });
  blending.allowed = true;
  Object.assign(waking, { allowed: true, asked: 0, holds: [] });
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: askHold } });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  vi.stubGlobal('CSS', { supports: (property: string, value: string) => property === 'mix-blend-mode' && value === 'plus-lighter' && blending.allowed });
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now + (clock.spent += clock.cost));
  vi.spyOn(Date, 'now').mockImplementation(() => TODAY + clock.now);
  vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback): number => {
    frames.set((booked += 1), draw);
    return booked;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => void frames.delete(id));
  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, get: () => fullscreen.allowed },
    fullscreenElement: { configurable: true, get: () => fullscreen.element },
    exitFullscreen: { configurable: true, value: () => setFullscreen(null) },
  });
  Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: () => setFullscreen(document.documentElement) });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) } });
  vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute('open');
    closing.push(this);
  });
  vi.spyOn(console, 'error');
});

afterEach(() => {
  // 遅れて届いても、案内が開いているかも、フォーカスも変わらない
  const now = (): readonly unknown[] => [document.querySelector('dialog'), document.activeElement];
  const before = now();
  deliverClose();
  expect(now()).toEqual(before);
  cleanup();
  // React の知らせ（鍵の重なりや、誤った入れ子など）が、1 つも無い
  expect(vi.mocked(console.error).mock.calls).toEqual([]);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
