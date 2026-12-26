import { beatsLeft, type MechanicalBeat, type MechanicalMovement, type MechanicalReading, type Movement, poseAt, type Ratio, ratio, type Reading, toNumber } from '../../engine';
import type { Text } from '../../text';
import { controlShape, hammerLifted, leverLifted } from './control';
import { digits, fixed, orLess, span, withUnit } from '../../text/format';
import { slips } from './look';
import { bodyOf, gearsOf, isRemoved, type PartKey, shownName } from './parts';
import { quartzDetails } from './quartz-details';
import { spinningAt } from './whirl';
import type { MechanicalPlayer, Player, QuartzPlayer } from './player';

// 選んだ部品の値（UI-08、docs/architecture.md 5.6）。機構の値と、計算の結果から作る。

export interface Fact {
  readonly label: string;
  readonly value: string;
}

/** 歯車 1 つと、噛み合う相手 1 つ。相手が無ければ partner は null */
export interface GearFact {
  readonly key: string;
  readonly teeth: string;
  readonly module: string;
  readonly diameter: string;
  readonly partner: { readonly name: string; readonly ratio: string; readonly distance: string } | null;
}

export interface PartDetails {
  readonly name: string;
  readonly facts: readonly Fact[];
  readonly gears: readonly GearFact[];
  readonly note: string | null;
}

const NONE = '—';
/** テンプのいちばん速いところを探すときの、1 ビートの分け方。分けた間での見落としは、10 万分の 4 ほど */
const SAMPLES = 200;

/** 1 ビートの中の、テンプのいちばん速いときの速さ（度/秒）。 */
export const fastest = (movement: MechanicalMovement, beat: MechanicalBeat): number =>
  Math.max(...Array.from({ length: SAMPLES + 1 }, (_, i) => Math.abs(poseAt(movement, beat, (beat.seconds * i) / SAMPLES).balanceVelocity)));

/** ゼンマイが turns だけほどけるのにかかる時間（秒）。公称の振動数で数える */
const runningSeconds = ({ unwindPerBeat, beatsPerHour }: MechanicalMovement, turns: number): number => (turns / toNumber(unwindPerBeat)) * (3600 / beatsPerHour);

/** 歯の数の比（80 と 10 なら 8 : 1）。 */
function ratioText(teeth: number, partner: number): string {
  const { num, den }: Ratio = ratio(teeth, partner);
  return `${num} : ${den}`;
}

function gearFacts(movement: Movement, key: PartKey, text: Text): readonly GearFact[] {
  const t = text.part;
  const base = ({ id, teeth, module }: { readonly id: string; readonly teeth: number; readonly module: number }) => ({
    key: id,
    teeth: t.teeth(teeth),
    module: `${digits(module)} mm`,
    diameter: `${digits(teeth * module)} mm`,
  });
  if (key === 'ratchet' && movement.kind === 'mechanical') return [{ ...base(movement.winding.ratchet), partner: null }];
  const body = bodyOf(movement, key);
  if (body === null) return [];
  return gearsOf(body).flatMap((gear): readonly GearFact[] => {
    const links = movement.meshes.flatMap(({ gears, bodies: ends, distance }) => {
      const side = gears.findIndex(({ id }) => id === gear.id);
      const [other, end] = [gears[1 - side], ends[1 - side]];
      if (side < 0 || other === undefined || end === undefined) return [];
      const name = t.partner(text.name(movement.bodies[end]?.name ?? ''), other.teeth);
      return [{ ...base(gear), key: JSON.stringify([gear.id, other.id]), partner: { name, ratio: ratioText(gear.teeth, other.teeth), distance: `${digits(distance)} mm` } }];
    });
    return links.length > 0 ? links : [{ ...base(gear), partner: null }];
  });
}

type Labelled = Readonly<Partial<Record<keyof Text['part']['labels'], string>>>;
const factsOf = (list: Labelled, { part: { labels } }: Text): readonly Fact[] => Object.entries(list).map(([label, value]) => ({ label: labels[label as keyof typeof labels], value }));
const torqueText = (value: number | null): string => (value === null ? NONE : withUnit(value, 'N·m'));

/** 選んだ部品の値を並べる。reading は、いまの記録のもの。 */
export function partDetails(player: Player, reading: Reading, key: PartKey, text: Text): PartDetails {
  if (player.kind === 'quartz') {
    if (reading.kind === 'mechanical') throw new Error('機構と値の種類が違います');
    return quartzPart(player, reading, key, text);
  }
  if (reading.kind === 'quartz') throw new Error('機構と値の種類が違います');
  return mechanicalPart(player, reading, key, text);
}

/** 1 回転の時間と向き、速さ、トルク、付いている針。どの軸にもある値 */
function axleFacts(movement: Movement, reading: Reading, key: PartKey, text: Text): Labelled {
  const t = text.part;
  const body = bodyOf(movement, key);
  if (body === null) throw new RangeError('部品がありません');
  const { index, rate, parts } = body;
  const now = reading.bodies[index];
  const perBeat = Math.abs(toNumber(rate));
  // 二番車の軸には、分針でなく、分針の付いた筒カナがはまっている（5.20）
  const cannon = movement.path.includes(index) && gearsOf(body).some((gear) => slips(movement, gear));
  const hands = parts.flatMap((part) => (part.type === 'hand' ? [cannon && part.kind === 'minute' ? t.onCannon(t.hands.minute) : t.hands[part.kind]] : []));
  return {
    ...(perBeat === 0 ? {} : { turn: t.turn(span(3600 / movement.beatsPerHour / perBeat, text.span), t.direction(rate.num > 0n)) }),
    speed: text.parts.perMinute(digits((now?.turnsPerSecond ?? 0) * 60)),
    torque: torqueText(now?.torque ?? null),
    ...(hands.length === 0 ? {} : { hands: hands.join(t.and) }),
  };
}

/** クオーツの部品（5.21） */
function quartzPart(player: QuartzPlayer, reading: Extract<Reading, { kind: 'quartz' }>, key: PartKey, text: Text): PartDetails {
  const { movement, record } = player;
  const own = quartzDetails(player, reading, key, text);
  const body = bodyOf(movement, key);
  const axle = body === null ? {} : axleFacts(movement, reading, key, text);
  const note = own !== null ? own.note : body !== null && movement.path.includes(body.index) ? text.part.notes.quartzTrain : text.part.notes.outside;
  return { name: shownName(movement, key, text, record.state.faults), facts: factsOf({ ...axle, ...own?.values }, text), gears: gearFacts(movement, key, text), note };
}

function mechanicalPart({ movement, beat, record, pose }: MechanicalPlayer, reading: MechanicalReading, key: PartKey, text: Text): PartDetails {
  const t = text.part;
  const { faults } = record.state;
  const { escapement, winding, spring, beatsPerHour } = movement;
  const degrees = (value: number): string => `${digits(value)}°`;
  const time = (seconds: number): string => span(seconds, text.span);
  const facts = (list: Labelled): readonly Fact[] => factsOf(list, text);
  const result = (list: readonly Fact[], note: string | null = null): PartDetails => ({ name: shownName(movement, key, text, faults), facts: list, gears: gearFacts(movement, key, text), note });

  /** 部品を外した後か。いつもの送りを前提にした値は、当てはまらない（5.17） */
  const loose = record.state.train !== undefined;
  const join = (...notes: readonly (string | null)[]): string | null => notes.filter((each) => each !== null).join(text.lang === 'ja' ? '' : ' ') || null;

  // 戻せるかは、部品ごとに決まる。開いた後に自分で外した部品は、いつでも戻せる（5.19）
  if (isRemoved(key, faults)) {
    const loss = record.losses.find(({ part }) => part === key);
    return result([], loss === undefined ? t.notes.removedForGood : t.notes.removed(text.lab.restore[loss.part]));
  }
  switch (key) {
    case 'ratchet':
      return result(
        facts({
          winding: t.direction(winding.sense > 0),
          ...(loose ? {} : { tooth: time(runningSeconds(movement, 1 / winding.ratchet.teeth)) }),
          torque: torqueText(reading.springTorque),
        }),
        faults?.click === true ? t.notes.ratchetFree : t.notes.ratchet,
      );
    case 'click':
      return result(facts({ stops: t.direction(winding.sense < 0) }), t.notes.click);
    case 'fork': {
      const { travel, unlockAngle, liftAngle } = escapement.fork;
      const { efficiency } = reading.escapement;
      return result(
        facts({ travel: degrees(travel), unlock: degrees(unlockAngle), impulse: degrees(liftAngle - unlockAngle), efficiency: `${digits(efficiency * 100)}%` }),
        t.notes.fork,
      );
    }
    case 'balance':
      return result(
        facts({
          frequency: t.frequency(beatsPerHour.toLocaleString('en-US'), digits(beatsPerHour / 7200)),
          amplitude: `${fixed(reading.amplitude, 1)}°`,
          fastest: beat === null ? NONE : text.parts.perSecond(digits(fastest(movement, beat))),
          inertia: `${digits(escapement.balance.inertia * 1e10)} mg·cm²`,
          quality: digits(reading.escapement.quality),
          stiffness: withUnit(reading.escapement.stiffness, 'N·m/rad'),
        }),
        faults === undefined || faults.magnet === 0 ? t.notes.balance : t.notes.magnetized,
      );
  }
  const { control } = movement;
  const shape = controlShape(movement);
  if (control !== null && shape !== null) {
    const pushes = record.state.stopwatch?.pushes ?? 0;
    switch (key) {
      case 'column':
        return result(
          facts({ columns: t.columnCount(shape.column.columns), pushes: t.pushCount(pushes.toLocaleString('en-US')), step: degrees(shape.column.step) }),
          t.notes.column,
        );
      case 'hammer':
        return result(facts({ now: t.hammer[hammerLifted(pushes) ? 'lifted' : 'pressing'], travel: degrees(Math.abs(shape.hammer.lift)) }), t.notes.hammer);
      case 'lever':
        return result(facts({ now: t.lever[leverLifted(pushes) ? 'lifted' : 'pressing'], travel: degrees(Math.abs(shape.lever.lift)), kick: t.kick(digits(control.lever.kick)) }), t.notes.lever);
    }
  }
  const body = bodyOf(movement, key);
  if (body === null) throw new RangeError('部品がありません');
  const { index, rate, parts, slipsOn } = body;
  const perBeat = Math.abs(toNumber(rate));
  const now = reading.bodies[index];
  // 二番車の軸には、分針でなく、分針の付いた筒カナがはまっている（5.20）
  const cannon = movement.path.includes(index) && gearsOf(body).some((gear) => slips(movement, gear));
  const hands = parts.flatMap((part) => (part.type === 'hand' ? [cannon && part.kind === 'minute' ? t.onCannon(t.hands.minute) : t.hands[part.kind]] : []));
  const remaining = toNumber(reading.remaining);
  /** 部品を外してからの、衝撃の無い 1 件か。平均でなく、いまの速さを出す */
  const free = beat !== null && beat.spin !== null;
  const turnsPerSecond = free ? Math.sign(Number(rate.num)) * spinningAt(movement, index, pose) : (now?.turnsPerSecond ?? 0);
  /** 残りの時間（秒）。歯が欠けていれば、次から飛ぶぶんも数える。部品を外していれば、いつもの送りでは動かないので、出さない */
  const left = loose ? null : faults?.tooth == null ? runningSeconds(movement, remaining) : (beatsLeft(movement, record.state) * 3600) / beatsPerHour;
  const turns = orLess(remaining, 3, text.less);
  const note = slipsOn !== null ? t.notes.heart : now?.torque !== null ? null : control === null ? join(t.notes.outside, free ? t.notes.driven : null) : t.notes.counter;
  return result(
    facts({
      ...(perBeat === 0 ? {} : { turn: t.turn(time(3600 / beatsPerHour / perBeat), t.direction(rate.num > 0n)) }),
      [free ? 'speedNow' : 'speed']: text.parts.perMinute(digits(turnsPerSecond * 60)),
      torque: torqueText(now?.torque ?? null),
      ...(hands.length === 0 ? {} : { hands: hands.join(t.and) }),
      ...(slipsOn === null ? {} : { carrier: text.name(movement.bodies[slipsOn]?.name ?? '') }),
      ...(index !== movement.springBody
        ? {}
        : {
            full: t.reserve(digits(spring.turns), time(runningSeconds(movement, spring.turns))),
            left: left === null ? text.meters.reserveText(turns, spring.turns) : t.reserve(turns, time(left)),
          }),
      ...(index !== movement.escapeBody
        ? {}
        : {
            wheel: t.wheel(escapement.wheel.teeth, `${digits(escapement.wheel.diameter)} mm`),
            ...(loose ? {} : { perBeat: degrees(perBeat * 360), drop: degrees(escapement.fork.drop) }),
          }),
    }),
    faults === undefined || perBeat === 0 ? note : join(note, index === movement.springBody ? t.notes.healthyBarrel : t.notes.healthy),
  );
}
