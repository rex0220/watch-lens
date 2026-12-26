import { breakable, clockJumped, type Faults, jumpingOf, jumpsAt, type Knob, KNOBS, type MechanicalMovement, type Movement, type State } from '../../engine';
import { conditionOf, effectsOf, type Jumps } from '../../explain';
import { conditionText, effectTexts, type Text } from '../../text';
import { digits } from '../../text/format';
import { spinningAt, teethBlurred } from './whirl';
import type { MechanicalPlayer, Player } from './player';
import { bodyKey, gearsOf, type PartKey } from './parts';

// 「試す」の欄に出す値（LAB-01〜12、docs/architecture.md 5.17）。DOM を使わない。

/** 目盛りの横に出す、何が変わったか */
export function effectOf(movement: MechanicalMovement, faults: Faults | undefined, knob: Knob, { lab: { effects: t } }: Text): string {
  return faults === undefined || faults[knob] === 0 ? t.none : t[knob](effectTexts(effectsOf(movement, faults)));
}

/** 歯の欠けた歯車の名前。欠けていなければ null */
export function brokenGear(movement: MechanicalMovement, faults: Faults | undefined, text: Text): string | null {
  const driver = faults?.tooth == null ? undefined : breakable(movement).find(({ mesh }) => mesh === faults.tooth?.mesh);
  return driver === undefined ? null : text.name(movement.bodies[driver.body]?.name ?? '');
}

/** いまある故障の、短い名前の一覧。故障が無ければ、空 */
export function faultNames(movement: Movement, faults: Faults | undefined, text: Text): readonly string[] {
  if (faults === undefined || movement.kind === 'quartz') return [];
  const { lab: t } = text;
  const gear = brokenGear(movement, faults, text);
  return [
    ...KNOBS.flatMap((knob) => (faults[knob] === 0 ? [] : [t.level(t.knobs[knob], faults[knob])])),
    ...(gear === null ? [] : [t.broken(gear)]),
    ...(['fork', 'click'] as const).flatMap((part) => (faults[part] ? [t.removed[part]] : [])),
  ];
}

/** 故障の前と、いまの、振り角と日差（LAB-11）。前の時計が分からなければ「—」 */
export function comparison({ movement, healthy, record }: MechanicalPlayer, text: Text): string {
  const [before, after] = [healthy === null ? null : conditionOf(movement, healthy.state), conditionOf(movement, record.state)];
  return text.lab.compare(conditionText(before, text), conditionText(after, text));
}

/** 歯の欠けたところで、いままでに飛んだ回数と、針の飛んだ量（LAB-08）。歯が欠けていなければ null */
export function jumpsSoFar(movement: MechanicalMovement, state: State, turned: bigint): (Jumps & { readonly moves: boolean }) | null {
  const jumping = jumpingOf(movement, state);
  return jumping === null ? null : { count: Number(jumpsAt(movement, state, turned)), seconds: clockJumped(movement, state, turned), moves: jumping.hands.length > 0 };
}

/** 歯を描けないほど速く回っている歯車の、実際の速さ。いつもは空 */
export function whirlOf(player: Player, text: Text): string {
  const { movement, pose } = player;
  if (pose.spinning === 0 || movement.kind === 'quartz') return '';
  return movement.bodies
    .filter((body) => {
      const teeth = Math.max(0, ...gearsOf(body).map((gear) => gear.teeth), ...(body.index === movement.escapeBody ? [movement.escapement.wheel.teeth] : []));
      return teeth > 0 && teethBlurred(movement, body.index, teeth, pose, player);
    })
    .map(({ index, name }) => ({ name: text.name(name), speed: spinningAt(movement, index, pose) }))
    .sort((a, b) => b.speed - a.speed)
    .map(({ name, speed }) => `${name} ${digits(speed)}`)
    .join(text.part.and);
}

/** 歯を欠く歯車を選ぶ欄の初め。図で選んである歯車か、いちばん早く飛ぶ、ガンギ車の手前の歯車 */
export function gearToBreak(movement: MechanicalMovement, selected: PartKey | null): number {
  const gears = breakable(movement);
  return gears.find(({ body }) => bodyKey(body) === selected)?.mesh ?? gears.at(-1)?.mesh ?? 0;
}
