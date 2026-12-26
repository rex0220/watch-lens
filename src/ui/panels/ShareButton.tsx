import { useEffect, useRef, useState } from 'react';
import type { Text } from '../../text';
import type { AddressRefusal } from '../hooks/use-shared';
import type { Player } from '../model/player';

/** player は、コピーしたときの時計。見本を替えたら、前の時計の知らせは出さない */
type Outcome = { readonly player: Player } & ({ readonly kind: 'copied' } | { readonly kind: 'refused'; readonly why: AddressRefusal } | { readonly kind: 'manual'; readonly address: string });

/** 「コピーしました」を出しておく時間（ミリ秒） */
const NOTICE = 5000;

interface ShareButtonProps {
  readonly player: Player;
  /** いまの状態と見え方の URL。作れなければ、そのわけ */
  readonly addressNow: () => { readonly address: string } | AddressRefusal;
  /** 機構を縮めているところか。終わるまで押せない（5.22） */
  readonly preparing?: boolean;
  readonly text: Text;
}

/** 「URL をコピー」（SHR-01・SHR-03）。押したときの状態と見え方の URL を作る。 */
export function ShareButton({ player, addressNow, preparing = false, text }: ShareButtonProps) {
  const t = text.share;
  const refusals: Readonly<Record<AddressRefusal, string>> = { 'too-far': t.tooFar, 'too-large': t.tooLarge, preparing: t.preparing, 'cannot-pack': t.cannotPack };
  const [last, setOutcome] = useState<Outcome | null>(null);
  const outcome = last?.player === player ? last : null;
  /** コピーを頼んだ回数。前に頼んだものが後から終わっても、知らせを上書きしない */
  const asked = useRef(0);
  useEffect(() => {
    if (outcome?.kind !== 'copied') return;
    const timer = setTimeout(() => setOutcome(null), NOTICE);
    return () => clearTimeout(timer);
  }, [outcome]);
  const copy = async (): Promise<void> => {
    if (player.behind) return;
    const turn = (asked.current += 1);
    const show = (next: Outcome): void => {
      if (turn === asked.current) setOutcome(next);
    };
    const made = addressNow();
    if (typeof made === 'string') {
      show({ player, kind: 'refused', why: made });
      return;
    }
    const { address } = made;
    try {
      await navigator.clipboard.writeText(address);
      show({ player, kind: 'copied' });
    } catch {
      show({ player, kind: 'manual', address });
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={player.behind || preparing} onClick={() => void copy()} className="rounded border border-line px-2.5 py-1 text-sm font-semibold text-ink enabled:hover:bg-raised disabled:cursor-not-allowed disabled:text-faint">
        {t.copy}
      </button>
      <span role="status" className="text-sm text-muted">
        {preparing ? t.preparing : outcome === null ? '' : outcome.kind === 'copied' ? t.copied : outcome.kind === 'refused' ? refusals[outcome.why] : t.manual}
      </span>
      {outcome?.kind === 'manual' ? (
        <input
          readOnly
          aria-label={t.field}
          value={outcome.address}
          onFocus={({ target }) => target.select()}
          className="w-64 rounded border border-line bg-raised px-2 py-1 font-mono text-xs text-ink"
        />
      ) : null}
    </div>
  );
}
