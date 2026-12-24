import { type MouseEvent, type PointerEvent, useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { PartKey } from '../model/parts';
import { createTurntable, type Shown, type Turntable } from '../model/turntable';
import type { Selecting } from '../panels/Selectable';

// 図の向き（model/turntable.ts）を、描画の時刻と画面につなぐ。
// 向きが変わるたびに描き直すのは、useShown を使う部品だけ。歯の線は作り直さない（5.15）。

/** 1 回の描画で進める時間の上限（秒） */
const MAX_FRAME = 0.05;
/** これより短い動きは、部品を選ぶ操作とみなす（ピクセル） */
const SLOP = 4;

export interface Turn {
  readonly table: Turntable;
  readonly act: (change: (table: Turntable) => void) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

function createTurn(): Turn {
  const table = createTurntable();
  const listeners = new Set<() => void>();
  let frame = 0;
  let before = 0;
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  const next = (now: number): void => {
    table.advance(Math.min(Math.max(now - before, 0) / 1000, MAX_FRAME));
    before = now;
    tell();
    frame = table.moving ? requestAnimationFrame(next) : 0;
  };
  return {
    table,
    act(change) {
      change(table);
      tell();
      if (frame !== 0 || !table.moving) return;
      before = performance.now();
      frame = requestAnimationFrame(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** 向きは、画面を替えても保つ。ブラウザーには覚えない */
export const useTurn = (): Turn => useState(createTurn)[0];

/** 向きから読んだ値。変わったときだけ、使った部品を描き直す。 */
export const useShown = <T>({ table, subscribe }: Turn, read: (shown: Shown) => T): T => useSyncExternalStore(subscribe, () => read(table.shown));

/** 動きを減らす設定でなければ、向きを動かして見せる */
export const animated = (): boolean => !matchMedia('(prefers-reduced-motion: reduce)').matches;

const partAt = (target: EventTarget): string | null => (target instanceof Element ? (target.closest('[data-part]')?.getAttribute('data-part') ?? null) : null);

/**
 * 図を引いて回す。upright なら、タッチでは左右だけを受け付け、上下はページの送りに残す。
 * 引いた後の click は、部品を選ぶ操作にしない。押している間に少し動いて、部品の面と側面をまたいだら、押し始めた部品を選ぶ。
 */
export function useDrag({ act }: Turn, upright: boolean, onSelect: Selecting['onSelect']) {
  const held = useRef<{ readonly id: number; x: number; y: number; pulling: boolean } | null>(null);
  const pulled = useRef(false);
  const pressed = useRef<string | null>(null);
  const release = useCallback(() => {
    held.current = null;
  }, []);
  return {
    onPointerDown: ({ button, isPrimary, pointerId: id, clientX: x, clientY: y, target }: PointerEvent) => {
      pulled.current = false;
      pressed.current = partAt(target);
      held.current = button === 0 && isPrimary ? { id, x, y, pulling: false } : null;
    },
    onPointerMove: ({ pointerId, pointerType, buttons, clientX: x, clientY: y, currentTarget }: PointerEvent) => {
      const from = held.current;
      if (from === null || from.id !== pointerId) return;
      if (buttons === 0) return release(); // 図の外で離した
      const [right, down] = [x - from.x, y - from.y];
      if (!from.pulling) {
        if (Math.hypot(right, down) <= SLOP) return;
        from.pulling = true;
        pulled.current = true;
        currentTarget.setPointerCapture(pointerId);
      }
      from.x = x;
      from.y = y;
      act((table) => table.drag(right, upright && pointerType === 'touch' ? 0 : down));
    },
    onPointerUp: release,
    onPointerCancel: release,
    onClickCapture: (event: MouseEvent) => {
      const part = pressed.current;
      if (!pulled.current && (part === null || partAt(event.target) !== null)) return;
      event.stopPropagation();
      if (!pulled.current) onSelect?.(part as PartKey);
      pulled.current = false;
    },
    style: { touchAction: upright ? 'pan-y' : 'none' },
  } as const;
}
