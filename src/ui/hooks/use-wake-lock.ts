import { useEffect, useRef, useState } from 'react';

// デモの間、画面を消灯させない（DEM-09、docs/architecture.md 5.23）。ブラウザーの Screen Wake Lock を使う。

/** ブラウザーから受け取る、消灯の防止の札。返すまで、画面が消えない */
export type Hold = Pick<WakeLockSentinel, 'released' | 'release' | 'addEventListener'>;

interface Keeper {
  /** 頼む。頼んでいる間、持っている間、画面が隠れている間は、何もしない。ただし、人が押したとき（pressed）は、押さずに頼んだものの返事を待たずに、頼み直す */
  readonly ask: (pressed?: boolean) => void;
  /** 持っていれば返す。頼んでいる途中のものは、届いてから返す */
  readonly drop: () => void;
}

/**
 * 札を 1 枚だけ持つ。request は頼む関数で、使えないブラウザーなら null。tell には、防げなくなったら true、防げたら false を渡す。自分で返したときと、画面が隠れて手放されたときは、知らせない。
 * 頼んでから届くまでの間に、止めたり、また始めたりできるので、頼んだものを番号で見分ける。
 */
export function createKeeper(request: (() => Promise<Hold>) | null, isHidden: () => boolean, tell: (failed: boolean) => void): Keeper {
  /** 頼むたびと、返すたびに進める番号 */
  let turn = 0;
  /** 返事を待っている頼み */
  let asking: 'pressed' | 'unpressed' | null = null;
  let held: Hold | null = null;
  const giveBack = (hold: Hold): void => void hold.release().catch(() => {});

  const receive = (hold: Hold): void => {
    held = hold;
    hold.addEventListener('release', () => {
      if (held !== hold) return;
      held = null;
      // 画面が隠れて手放されたのなら、戻ったときにまた頼む
      if (!isHidden()) tell(true);
    });
    tell(false);
  };
  return {
    ask(pressed = false) {
      if (held !== null || isHidden() || asking === 'pressed' || (asking === 'unpressed' && !pressed)) return;
      if (request === null) return tell(true);
      const mine = (turn += 1);
      asking = pressed ? 'pressed' : 'unpressed';
      request().then(
        (hold) => {
          if (mine !== turn) return giveBack(hold);
          asking = null;
          if (hold.released) tell(true);
          else receive(hold);
        },
        () => {
          if (mine !== turn) return;
          asking = null;
          tell(true);
        },
      );
    },
    drop() {
      turn += 1;
      asking = null;
      const hold = held;
      held = null;
      if (hold !== null) giveBack(hold);
    },
  };
}

/** `wakeLock` の無いブラウザーと、`https` でないページでは、null */
const requestOf = ({ wakeLock }: { readonly wakeLock?: WakeLock }): (() => Promise<Hold>) | null => (wakeLock === undefined ? null : () => wakeLock.request('screen'));

/**
 * wanted の間、画面を消灯させない。戻り値は、防げていないか。
 * 断られてもすぐには頼み直さない。次に頼むのは、画面に戻ったとき、scene が替わったとき、何か押したとき。Safari は、頼むのが、人が押した直後でないと、初めの 1 回を断る。
 */
export function useWakeLock(wanted: boolean, scene: string): boolean {
  const [failed, setFailed] = useState(false);
  const keeper = useRef<Keeper | null>(null);
  useEffect(() => {
    if (!wanted) return;
    const made = createKeeper(requestOf(navigator), () => document.hidden, setFailed);
    keeper.current = made;
    const { ask, drop } = made;
    const see = (): void => (document.hidden ? drop() : ask());
    const press = (): void => ask(true);
    document.addEventListener('visibilitychange', see);
    // 押したことで全画面になると、「押した直後」が使われてしまうことがあるので、ボタンより先に受ける
    document.addEventListener('click', press, true);
    document.addEventListener('keydown', press, true);
    return () => {
      document.removeEventListener('visibilitychange', see);
      document.removeEventListener('click', press, true);
      document.removeEventListener('keydown', press, true);
      drop();
      keeper.current = null;
      setFailed(false);
    };
  }, [wanted]);
  // 始めたときも、ここで頼む
  useEffect(() => keeper.current?.ask(), [wanted, scene]);
  return failed;
}
