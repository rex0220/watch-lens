import { useCallback, useState } from 'react';
import { isLayout, type Layout } from '../model/look';
import { recall, remember } from './settings';

/** 「学ぶ」の配置（UI-01）。初めは「1 画面」で、選んだら覚える。 */
export function useLayout(): readonly [Layout, (layout: Layout) => void] {
  const [layout, setLayout] = useState<Layout>(() => {
    const saved = recall('layout');
    return isLayout(saved) ? saved : 'fit';
  });
  const choose = useCallback((next: Layout): void => {
    remember('layout', next);
    setLayout(next);
  }, []);
  return [layout, choose];
}
