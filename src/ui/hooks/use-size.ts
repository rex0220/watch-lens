import { useCallback, useState } from 'react';
import type { Size } from '../model/marks';

/** 置いた場所の大きさ（ピクセル）。まだ分からなければ null */
export function useSize(): readonly [size: Size | null, measure: (element: Element | null) => (() => void) | undefined] {
  const [size, setSize] = useState<Size | null>(null);
  const measure = useCallback((element: Element | null) => {
    if (element === null) return undefined;
    const observer = new ResizeObserver(() => {
      const { width, height } = element.getBoundingClientRect();
      setSize((before) => (before?.width === width && before.height === height ? before : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [size, measure];
}
