import type { Gear } from '../../engine';
import { polar, SCALE } from '../model/geometry';

/** 歯の欠けたところを囲む輪（5.17）。いつもの大きさの図では、1 枚の欠けは見つけにくい。歯車と一緒に回す。index は、欠けた歯の番号（`missingTooth`） */
export function GapMark({ gear: { teeth, module }, index }: { readonly gear: Gear; readonly index: number }) {
  const [x, y] = polar((teeth * module * SCALE) / 2, (360 / teeth) * index);
  return <circle data-gap="" cx={x} cy={y} r={2.6 * module * SCALE} fill="none" stroke="var(--color-changed)" strokeWidth={0.9} pointerEvents="none" />;
}
