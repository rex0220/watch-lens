import type { Movement } from '../../engine';
import type { Text } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { type Speed, speedsOf } from '../model/player';
import { Even } from './Button';

interface SpeedFieldProps {
  readonly kind: Movement['kind'];
  readonly speed?: Speed;
  readonly disabled?: boolean;
  readonly onSpeed?: (speed: Speed) => void;
  readonly text: Text;
}

function SpeedField({ kind, speed = 1, disabled = false, onSpeed, text: { controls: t } }: SpeedFieldProps) {
  const speeds = speedsOf({ kind });
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      {t.speed}
      <select
        value={speed}
        disabled={disabled}
        onChange={({ target }) => {
          const next = speeds.find((each) => String(each) === target.value);
          if (next !== undefined) onSpeed?.(next);
        }}
        className="rounded border border-line bg-raised px-2 py-1.5 font-mono text-sm text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        {speeds.map((each) => (
          <option key={each} value={each}>
            {t.speeds[each]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** 速さを選ぶ欄。even なら、機械式とクオーツの、広いほうの幅にそろえる（「眺める」。AD-54） */
export function SpeedSelect({ player, act, even = false, text }: Pick<PlayerHandle, 'player' | 'act'> & { readonly even?: boolean; readonly text: Text }) {
  const { kind } = player.movement;
  const field = <SpeedField kind={kind} speed={player.speed} disabled={player.behind} onSpeed={(next) => act((p) => p.setSpeed(next))} text={text} />;
  return even ? <Even spare={<SpeedField kind={kind === 'quartz' ? 'mechanical' : 'quartz'} text={text} />}>{field}</Even> : field;
}
