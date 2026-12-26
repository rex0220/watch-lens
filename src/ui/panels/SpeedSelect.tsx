import type { Text } from '../../text';
import type { PlayerHandle } from '../hooks/use-player';
import { speedsOf } from '../model/player';

/** 速さを選ぶ欄。 */
export function SpeedSelect({ player, act, text: { controls: t } }: Pick<PlayerHandle, 'player' | 'act'> & { readonly text: Text }) {
  const speeds = speedsOf(player.movement);
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      {t.speed}
      <select
        value={player.speed}
        disabled={player.behind}
        onChange={({ target }) => {
          const next = speeds.find((speed) => String(speed) === target.value);
          if (next !== undefined) act((p) => p.setSpeed(next));
        }}
        className="rounded border border-line bg-raised px-2 py-1.5 font-mono text-sm text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        {speeds.map((speed) => (
          <option key={speed} value={speed}>
            {t.speeds[speed]}
          </option>
        ))}
      </select>
    </label>
  );
}
