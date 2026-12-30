import type { Movement } from '../../engine';
import type { Text } from '../../text';
import { animated, type Turn, useShown } from '../hooks/use-orbit';
import { isStopwatch, STANCES } from '../model/look';
import { GAPS, LIMIT } from '../model/orbit';
import { Choices } from './Button';

interface StanceChoiceProps {
  readonly turn: Turn;
  /** 正面だけの図か（文字盤、脱進機かモーターの拡大図） */
  readonly flat: boolean;
  readonly text: Text;
}

/** 「正面・立体・分解」（UI-12）。focusable なら、選べないときも、フォーカスを受ける（「眺める」。AD-54） */
export function StanceChoice({ turn, flat, focusable = false, text: { watch: t } }: StanceChoiceProps & { readonly focusable?: boolean }) {
  const stance = useShown(turn, (shown) => shown.stance);
  return (
    <Choices
      label={t.stance}
      current={flat ? 'front' : stance}
      choices={STANCES.map((key) => ({ key, label: t.stances[key] }))}
      disabled={flat && !focusable}
      fixed={flat && focusable}
      onChoose={(next) => turn.act((table) => table.enter(next, animated()))}
    />
  );
}

/** 図の向きを変えるつまみと、図の注（UI-12）。正面のときは出さない。 */
export function OrbitControls({ turn, text }: { readonly turn: Turn; readonly text: Text }) {
  const { stance, orbit, back } = useShown(turn, (shown) => shown);
  const t = text.watch.orbit;
  if (stance === 'front') return null;
  const slider = (key: 'yaw' | 'pitch' | 'gap', least: number, most: number, said: string) => (
    <label className="flex items-center gap-1.5 text-sm text-muted">
      {t[key]}
      <input
        type="range"
        min={least}
        max={most}
        step={1}
        value={Math.round(orbit[key])}
        aria-valuetext={said}
        onChange={({ target }) => turn.act((table) => table.turn({ [key]: target.valueAsNumber }))}
        className="w-28 accent-accent"
      />
    </label>
  );
  const degrees = (value: number): string => t.degrees(String(Math.round(value)));
  const button = 'rounded border px-2.5 py-1 text-sm font-semibold';
  return (
    <div role="group" aria-label={t.open} className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {slider('yaw', -LIMIT, LIMIT, degrees(orbit.yaw))}
      {slider('pitch', -LIMIT, LIMIT, degrees(orbit.pitch))}
      {stance === 'spread' ? slider('gap', GAPS.least, GAPS.most, `${Math.round((100 * (orbit.gap - GAPS.least)) / (GAPS.most - GAPS.least))}%`) : null}
      <button
        type="button"
        aria-pressed={back}
        onClick={() => turn.act((table) => table.flip())}
        className={`${button} ${back ? 'border-here bg-here/20 text-here underline underline-offset-4' : 'border-line text-ink hover:bg-raised'}`}
      >
        {t.flip}
      </button>
      <button type="button" onClick={() => turn.act((table) => table.restore(animated()))} className={`${button} border-line text-ink hover:bg-raised`}>
        {t.reset}
      </button>
    </div>
  );
}

/** 図の注。どちらの側から見た図かと、模式であること */
export function FigureNote({ movement, turn, flat, text: { watch: t }, className }: StanceChoiceProps & { readonly movement: Movement; readonly className: string }) {
  const stance = useShown(turn, (shown) => shown.stance);
  const back = useShown(turn, (shown) => shown.back);
  const { sides, model, control, hint } = t.orbit;
  const schematic = isStopwatch(movement) ? [model, control] : [model];
  const lines = flat || stance === 'front' ? [t.side] : [sides[back ? 'back' : 'front'], ...schematic, hint];
  return (
    <p className={`text-xs text-muted ${className}`}>
      {lines.map((line) => (
        <span key={line} className="mr-1.5">
          {line}
        </span>
      ))}
    </p>
  );
}
