import type { Text } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { SPEEDS, type Speed } from '../model/player';

/** 速さを選ぶ欄。 */
export function SpeedSelect({ player, act, text: { controls: t } }: Pick<PlayerHandle, 'player' | 'act'> & { readonly text: Text }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      {t.speed}
      <select
        value={player.speed}
        disabled={player.behind}
        onChange={({ target }) => act((p) => p.setSpeed(Number(target.value) as Speed))}
        className="rounded border border-line bg-raised px-2 py-1.5 font-mono text-sm text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        {SPEEDS.map((speed) => (
          <option key={speed} value={speed}>
            {t.speeds[speed]}
          </option>
        ))}
      </select>
    </label>
  );
}
