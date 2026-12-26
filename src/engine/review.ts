import type { Forecast } from './forecast';
import { DIAL_SECONDS, handBody, isPaced, paceOf, settingOf } from './hands';
import { compileMovement, type MechanicalMovement, type Movement } from './movement/compile';
import { parseMovement } from './movement/parse';
import type { Diagnostic, HandKind, MovementDefinition, Part, Path, Problem } from './movement/types';
import { type Consumption, consumptionOf, quartzBeat } from './quartz';
import { multiply, ratio, toNumber } from './ratio';
import { DAY, initialState } from './state';

// 利用者の作った機構の検査（BLD-05・09・11・16、docs/architecture.md 5.22）。モデルの機構では、何も知らせない。
// 長く動かさないと分からないもの（振り角、途中で止まるか）は、forecast の結果から、別に知らせる。

/** 動かせる大きさ。モデルは部品 25、歯 573 まで */
export const MOST = { parts: 100, connections: 200, teeth: 10_000 } as const;
/** 計算の誤差を確かめた範囲（ENG-05） */
const CHECKED = { beats: [18_000, 36_000], amplitude: [180, 320] } as const;
export const SURE_AMPLITUDE = CHECKED.amplitude;
/** 分針の軸と同じ中心とみなす長さ（mm）。軸の位置の検査（3.3）と同じ */
export const SAME_CENTER = 0.01;
/** ストップウォッチにだけ使う部品 */
const FOR_STOPWATCH: ReadonlySet<Part['type']> = new Set(['heart_cam', 'column_wheel', 'hammer', 'stop_lever']);

type Report = (severity: Diagnostic['severity'], problem: Problem, ...where: readonly Path[]) => void;
function collector(): { readonly found: Diagnostic[]; readonly report: Report } {
  const found: Diagnostic[] = [];
  return { found, report: (severity, problem, ...where) => void found.push({ severity, ...problem, where: [where[0] ?? [], ...where.slice(1)] }) };
}

/** 部品の場所。順番は、書いた順 */
export const partPath = ({ parts }: MovementDefinition, is: (part: Part) => boolean): readonly Path[] => parts.flatMap((part, index) => (is(part) ? [['parts', index]] : []));
/** 針の場所 */
export const handPath = (definition: MovementDefinition, kind: HandKind): readonly Path[] => partPath(definition, (part) => part.type === 'hand' && part.kind === kind);

/** 形だけで分かること。ストップウォッチの部品があれば、ほかは調べない */
function reviewDefinition(definition: MovementDefinition): readonly Diagnostic[] {
  const { found, report } = collector();
  const { parts, connections } = definition;
  const extra = partPath(definition, ({ type }) => FOR_STOPWATCH.has(type));
  if (extra.length > 0) {
    report('unsupported', { code: 'stopwatch-parts' }, ...extra);
    return found;
  }
  const counts = {
    parts: parts.length,
    connections: connections.length,
    teeth: parts.reduce((sum, part) => sum + (part.type === 'gear' || part.type === 'escapement_wheel' ? part.teeth : 0), 0),
  };
  for (const of of ['parts', 'connections', 'teeth'] as const) {
    if (counts[of] > MOST[of]) report('unsupported', { code: 'too-large', of, count: counts[of], most: MOST[of] }, [of === 'connections' ? of : 'parts']);
  }
  if (handPath(definition, 'minute').length === 0) report('unsupported', { code: 'no-minute', why: 'missing' }, ['parts']);
  return found;
}

/** 歯車の比だけで決まる、分針のずれ。times は本来の何倍の速さか、daily は 1 日に進む秒数で、12 時間以上ずれるなら null。1 時間にちょうど 1 回転するなら、ぜんたいが null */
export function gearDrift(movement: Movement): { readonly times: number; readonly daily: number | null } | null {
  if (isPaced(movement)) return null;
  const pace = paceOf(movement);
  // 小数に直すと 1 になる比もあるので、分数のまま 1 を引く
  const ahead = pace.num - pace.den;
  const near = 2n * (ahead < 0n ? -ahead : ahead) < pace.den;
  return { times: toNumber(pace), daily: near ? toNumber(ratio(ahead * BigInt(DAY), pace.den)) : null };
}

/** 針の速さ・中心・針合わせと、振動数 */
function reviewMovement(definition: MovementDefinition, movement: Movement): readonly Diagnostic[] {
  const { found, report } = collector();
  const { bodies } = movement;
  const bodyOf = (kind: HandKind) => bodies[handBody(movement, kind)];
  const minute = bodyOf('minute');
  if (minute === undefined) return found;
  if (minute.rate.num === 0n) {
    report('unsupported', { code: 'no-minute', why: 'unreached' }, ...handPath(definition, 'minute'));
    return found;
  }
  const drift = gearDrift(movement);
  if (drift !== null) report('warning', { code: 'hand-speed', hand: 'minute', ...drift }, ...handPath(definition, 'minute'));
  for (const hand of ['hour', 'second'] as const) {
    const body = bodyOf(hand);
    if (body === undefined || body.rate.num === 0n) continue; // 力が届かなければ、compile が知らせる
    const times = multiply(multiply(body.rate, ratio(minute.rate.den, minute.rate.num)), ratio(DIAL_SECONDS[hand], DIAL_SECONDS.minute));
    if (times.num !== times.den) report('warning', { code: 'hand-speed', hand, times: toNumber(times) }, ...handPath(definition, hand));
  }
  const away = Math.hypot(bodyOf('hour')?.position?.x ?? 0, bodyOf('hour')?.position?.y ?? 0);
  if (away > SAME_CENTER) report('warning', { code: 'off-center', hand: 'hour', distance: away }, ...handPath(definition, 'hour'));
  if (settingOf(movement) === null) report('warning', { code: 'hands-only' }, ...handPath(definition, 'minute'));
  const [min, max] = CHECKED.beats;
  const { kind, beatsPerHour: value } = movement;
  if (kind === 'mechanical' && !(value >= min && value <= max)) report('warning', { code: 'out-of-accuracy', of: 'beats', value, min, max }, ['beatsPerHour']);
  return found;
}

export type CheckResult =
  | { readonly ok: true; readonly definition: MovementDefinition; readonly movement: Movement; readonly warnings: readonly Diagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/** 外から来た機構を検査して、動かせる時計にする。「作る」・ファイル・貼り付け・URL は、どれもここを通す（BLD-16）。 */
export function checkMovement(json: unknown): CheckResult {
  const parsed = parseMovement(json);
  if (!parsed.ok) return parsed;
  const { definition } = parsed;
  const shape = reviewDefinition(definition);
  if (shape.some(({ code }) => code === 'stopwatch-parts')) return { ok: false, diagnostics: shape };
  const compiled = compileMovement(definition);
  if (!compiled.ok) return { ok: false, diagnostics: [...compiled.diagnostics, ...shape] };
  const { movement } = compiled;
  const all = [...shape, ...reviewMovement(definition, movement), ...compiled.warnings];
  return all.some(({ severity }) => severity !== 'warning') ? { ok: false, diagnostics: all } : { ok: true, definition, movement, warnings: all };
}

/** 公称の振動数で、beats ビート動く時間（秒） */
const secondsFor = ({ beatsPerHour }: Movement, beats: number): number => (beats * 3600) / beatsPerHour;

/** 動かしてみて分かったこと。機械式だけ */
export function reviewForecast(definition: MovementDefinition, movement: MechanicalMovement, { amplitude, after, settled, end }: Forecast): readonly Diagnostic[] {
  const { found, report } = collector();
  const balance = partPath(definition, ({ type }) => type === 'balance');
  const [min, max] = CHECKED.amplitude;
  const spring = partPath(definition, ({ type }) => type === 'mainspring');
  // ほどけ切るのは、ふつうの終わり方。ただし、満巻きでも 1 ビートに足りなければ、動き出さない
  if (end !== null && (end.reason !== 'mainspring-empty' || end.beat === 0)) {
    const works = partPath(definition, ({ type }) => type === 'mainspring' || type === 'pallet_fork' || type === 'escapement_wheel');
    report('warning', { code: 'stops', reason: end.reason, seconds: secondsFor(movement, end.beat), amplitude: end.amplitude }, ...(end.reason === 'mainspring-empty' ? spring : [...balance, ...works]));
  }
  if (end === null) report('warning', { code: 'unsure', why: settled ? 'long' : 'quality' }, ...(settled ? spring : balance));
  if (amplitude !== null && !(amplitude >= min && amplitude <= max)) report('warning', { code: 'out-of-accuracy', of: 'amplitude', value: amplitude, after: settled ? null : after, min, max }, ...balance);
  return found;
}

/** 針の 1 回転の時間（秒） */
export interface HandPeriod {
  readonly kind: HandKind;
  /** 力が届かず、回らなければ null */
  readonly seconds: number | null;
  /** 時計回りでなければ真 */
  readonly backwards: boolean;
}
/** 機構の値（BLD-06）。振り角と日差、途中で止まる時間は、forecast で別に求める */
export interface Spec {
  /** 付いている針。時針・分針・秒針の順 */
  readonly hands: readonly HandPeriod[];
  /** 満巻きから、ほどけ切るまでの計算上の時間（秒）。クオーツでは null */
  readonly unwinding: number | null;
  /** 1 秒ごとの電気の使い道。機械式では null */
  readonly consumption: Consumption | null;
}
export function specOf(movement: Movement): Spec {
  const hands = (['hour', 'minute', 'second'] as const).flatMap((kind): HandPeriod[] => {
    const rate = movement.bodies[handBody(movement, kind)]?.rate;
    if (rate === undefined) return [];
    const seconds = rate.num === 0n ? null : Math.abs(toNumber(multiply(ratio(rate.den, rate.num), ratio(3600, movement.beatsPerHour))));
    return [{ kind, seconds, backwards: rate.num < 0n }];
  });
  if (movement.kind === 'quartz') return { hands, unwinding: null, consumption: consumptionOf(movement, quartzBeat(movement, initialState(movement))) };
  const { fullTeeth, teethPerBeat } = movement.winding;
  return { hands, unwinding: secondsFor(movement, toNumber(multiply(ratio(fullTeeth), ratio(teethPerBeat.den, teethPerBeat.num)))), consumption: null };
}
