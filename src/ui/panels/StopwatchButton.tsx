import type { ButtonAction } from '../../engine';
import type { Text } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { Button } from './Button';

const ACTIONS: readonly ButtonAction[] = ['start', 'stop', 'zero'];

/**
 * ストップウォッチのボタン（SWT-01・5.16）。名前は、次に押したときの動き。時計なら出さない。
 * 続けて押しても位置が動かないように、いちばん長い名前の幅にそろえる。
 */
export function StopwatchButton({ player, act, text: { button: t } }: Pick<PlayerHandle, 'player' | 'act'> & { readonly text: Text }) {
  const { action, behind, stopping } = player;
  if (action === null) return null;
  return (
    // 追い付いている間は「ストップ」だけを受け付け、押した後は、止まるまで待つ
    <Button tone="press" note={t.notes[action]} disabled={behind && (action !== 'stop' || stopping)} onClick={() => act((p) => p.press(action))}>
      <span className="grid text-center">
        {ACTIONS.map((each) => (
          <span key={each} className={`col-start-1 row-start-1 ${each === action ? '' : 'invisible'}`}>
            {t.actions[each]}
          </span>
        ))}
      </span>
    </Button>
  );
}
