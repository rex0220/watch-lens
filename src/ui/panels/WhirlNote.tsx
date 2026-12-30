import type { Text } from '../../text';
import { whirlOf } from '../model/lab';
import type { Player } from '../model/player';

/** 歯を描けないほど速く回っている歯車の、実際の速さ（5.17）。図の隅にまとめて出す。いつもは、何も出さない。 */
export function WhirlNote({ player, text, className = '' }: { readonly player: Player; readonly text: Text; readonly className?: string }) {
  const list = whirlOf(player, text);
  return list === '' ? null : <p className={`rounded bg-panel/85 px-1.5 text-xs text-changed tabular-nums ${className}`}>{text.lab.whirl(list)}</p>;
}
