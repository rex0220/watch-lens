import { useEffect } from 'react';

/** 打ちかけの文字がある間だけ、そのことを知らせる。欄が消えたときも、打ちかけは無くなったことにする。tell は、描くたびに変わらない関数にする */
export function usePending(pending: boolean, tell: (pending: boolean) => void): void {
  useEffect(() => {
    if (!pending) return;
    tell(true);
    return () => tell(false);
  }, [pending, tell]);
}
