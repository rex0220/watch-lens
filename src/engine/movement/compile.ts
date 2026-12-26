import { radians } from '../angle';
import { motorProblem, type MotorProblem } from '../motor';
import { absolute, equals, multiply, negate, type Ratio, ratio, ZERO } from '../ratio';
import type {
  Balance,
  Battery,
  Circuit,
  Click,
  Coil,
  ColumnWheel,
  Connection,
  Crystal,
  Diagnostic,
  DriveEnd,
  EscapeWheel,
  Fixed,
  Gear,
  Hammer,
  HandKind,
  HeartCam,
  Mainspring,
  Mesh,
  MotorLink,
  MovementDefinition,
  PalletFork,
  Part,
  Path,
  Problem,
  Rotor,
  Slip,
  Stator,
  StopLever,
  WindingLink,
} from './types';

/** 図の上の位置（mm）。x は右、y は下が正。 */
export interface Position {
  readonly x: number;
  readonly y: number;
}

/** 同軸に固定され、一緒に回る部品のまとまり（軸）。 */
export interface Body {
  readonly index: number;
  readonly name: string;
  readonly parts: readonly Part[];
  /** 1 ビートに回る量（回転）。クオーツでは、ローターの 1 歩に回る量。時計回りが正。力の届かない軸は 0 */
  readonly rate: Ratio;
  /** 力の道の初めの軸（香箱か、ローター）のトルクを 1 としたときの、この軸のトルク。力の道の外では null */
  readonly torqueRatio: number | null;
  /** 分針の軸（ストップウォッチでは秒針の軸、無ければガンギ車の軸）を原点とした位置。力の届かない軸は null */
  readonly position: Position | null;
  /** 摩擦ではまっている、元の軸の番号。0 に戻すときだけ、元の軸と別に回る（5.16）。はまっていなければ null */
  readonly slipsOn: number | null;
}

export interface MeshLink {
  readonly gears: readonly [Gear, Gear];
  /** gears のそれぞれが付いている軸の番号 */
  readonly bodies: readonly [number, number];
  readonly angle: number;
  readonly efficiency: number;
  /** 中心距離（mm） */
  readonly distance: number;
}

/** 脱進機とテンプ。角度はラジアン（docs/architecture.md 4.4）。 */
export interface Escapement {
  readonly wheel: EscapeWheel;
  readonly fork: PalletFork;
  readonly balance: Balance;
  /** ガンギ車から見て、アンクルとテンプを置く向き（度。12 時が 0°、時計回り） */
  readonly direction: number;
  /** 衝撃で、テンプにかかるトルク ÷ ガンギ車のトルク */
  readonly impulseRatio: number;
  /** 計算できる振り角の上限。超えると、振り石がアンクルの外側に当たる */
  readonly maxSwing: number;
  /** ヒゲゼンマイの強さ k（N·m/rad）と、摩擦の係数 c（N·m·s/rad） */
  readonly stiffness: number;
  readonly damping: number;
  /** 摩擦が無いときの角速度 ω0、減り方 γ、摩擦のあるときの角速度 ωd（1/秒） */
  readonly omega0: number;
  readonly gamma: number;
  readonly omegaD: number;
}

/** 巻き上げ。角穴車は香箱の軸に付き、輪列とは別に回る（docs/architecture.md 5.2）。 */
export interface Winding {
  readonly ratchet: Gear;
  readonly click: Click;
  /** 角穴車から見て、コハゼを置く向き（度。12 時が 0°、時計回り） */
  readonly direction: number;
  /** 巻くときに角穴車の回る向き。時計回りなら 1、反時計回りなら -1（香箱のほどける向きと同じ） */
  readonly sense: 1 | -1;
  /** 満巻きの巻き数を、角穴車の歯の数で表したもの */
  readonly fullTeeth: number;
  /** ゼンマイが 1 ビートにほどける量を、角穴車の歯の数で表したもの */
  readonly teethPerBeat: Ratio;
}

/** ハートカムの付いた針 */
export interface HeartAxis {
  readonly kind: 'second' | 'minute';
  readonly heart: HeartCam;
  /** 針とハートカムの軸の番号 */
  readonly body: number;
}

/** ストップウォッチの、ボタンのしくみ（docs/architecture.md 5.16）。 */
export interface Control {
  readonly columnWheel: ColumnWheel;
  readonly hammer: Hammer;
  readonly lever: StopLever;
  /** 秒針、分針の順 */
  readonly hearts: readonly [HeartAxis, HeartAxis];
}

/** 機械式にもクオーツにもあるもの（AD-37） */
interface Common {
  readonly name: string;
  readonly beatsPerHour: number;
  readonly startSeconds: number;
  readonly bodies: readonly Body[];
  readonly meshes: readonly MeshLink[];
  /** 力の通る軸の番号。機械式では、ゼンマイの軸からガンギ車の軸まで。クオーツでは、ローターの軸から分針の軸まで */
  readonly path: readonly number[];
}

/** 機械式の時計とストップウォッチ */
export interface MechanicalMovement extends Common {
  readonly kind: 'mechanical';
  readonly spring: Mainspring;
  readonly springBody: number;
  readonly winding: Winding;
  readonly escapement: Escapement;
  readonly escapeBody: number;
  /** ゼンマイが 1 ビートにほどける量（回転） */
  readonly unwindPerBeat: Ratio;
  /** ストップウォッチでなければ null */
  readonly control: Control | null;
}

/** クオーツの、電気の部品とモーター（5.21）。 */
export interface Motor {
  readonly battery: Battery;
  readonly crystal: Crystal;
  readonly circuit: Circuit;
  readonly coil: Coil;
  readonly stator: Stator;
  readonly rotor: Rotor;
  /** ローターから見て、コイルを置く向き（度。12 時が 0°、時計回り）。コイルの磁力は、これと直角の向きにローターを通る */
  readonly angle: number;
}

/** 針式のクオーツ（5.21） */
export interface QuartzMovement extends Common {
  readonly kind: 'quartz';
  readonly motor: Motor;
  /** ローターの軸の番号 */
  readonly rotorBody: number;
}

/** 計算の済んだ機構。中の値まで凍結してある。種類は `kind` で見分ける。 */
export type Movement = MechanicalMovement | QuartzMovement;

export type CompileResult =
  | { readonly ok: true; readonly movement: Movement; readonly warnings: readonly Diagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/** 位置のずれをここまで許す（mm）。向きを、丸めた度で書けるようにするため。 */
const PLACEMENT_TOLERANCE = 0.01;

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

/** 中心距離（MOV-06）。 */
export const centerDistance = (a: Gear, b: Gear): number => (a.module * (a.teeth + b.teeth)) / 2;

/** 回り続ける軸ではない部品 */
const OUTSIDE: ReadonlySet<Part['type']> = new Set(['pallet_fork', 'balance', 'click', 'column_wheel', 'hammer', 'stop_lever', 'battery', 'crystal', 'circuit', 'coil', 'stator']);

// 環境の言語で順が変わらないように、localeCompare は使わない
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const pairKey = (mesh: Mesh): string => JSON.stringify([...mesh.parts].sort(byText));

/** 脱進機の定義から、1 ビートの計算に使う値を求める。 */
function solveEscapement(wheel: EscapeWheel, fork: PalletFork, balance: Balance, direction: number, beatsPerHour: number): Escapement {
  // 摩擦の無いテンプが、1 ビートにちょうど半周期ぶん振れるように、ヒゲゼンマイの強さを決める
  const omega0 = (Math.PI * beatsPerHour) / 3600;
  const damping = (balance.inertia * omega0) / balance.quality;
  const gamma = omega0 / (2 * balance.quality);
  return {
    wheel,
    fork,
    balance,
    direction,
    impulseRatio: ((180 / wheel.teeth - fork.drop) / (fork.liftAngle - fork.unlockAngle)) * fork.efficiency,
    maxSwing: radians(360 - fork.liftAngle / 2),
    stiffness: balance.inertia * omega0 ** 2,
    damping,
    omega0,
    gamma,
    omegaD: Math.sqrt(omega0 ** 2 - gamma ** 2),
  };
}

/** クオーツの電気の部品とモーターを、接続に書かれた順に取り出す。 */
function solveMotor(parts: readonly Part[], { parts: ids, angle }: MotorLink): Motor {
  const [battery, crystal, circuit, coil, stator, rotor] = ids.map((id) => parts.find((part) => part.id === id));
  if (battery?.type !== 'battery' || crystal?.type !== 'crystal' || circuit?.type !== 'circuit' || coil?.type !== 'coil' || stator?.type !== 'stator' || rotor?.type !== 'rotor') {
    throw new Error('モーターの部品が違います（parseMovement が確かめる）');
  }
  return { battery, crystal, circuit, coil, stator, rotor, angle };
}

/** モーターを動かせないわけごとの、診断 */
const MOTOR_PROBLEMS: Readonly<Record<MotorProblem, readonly [severity: Diagnostic['severity'], problem: Problem]>> = {
  unsolved: ['unsupported', { code: 'unsolved-motor' }],
  'over-turn': ['unsupported', { code: 'over-turn' }],
  'no-step': ['error', { code: 'no-step' }],
  'wrong-step': ['error', { code: 'wrong-step' }],
};

/** 機構の定義から、軸ごとの回転・トルク・位置を求める（docs/architecture.md 3.3）。定義は parseMovement を通したもの。 */
export function compileMovement(definition: MovementDefinition): CompileResult {
  const diagnostics: Diagnostic[] = [];
  const report = (severity: Diagnostic['severity'], problem: Problem, ...where: readonly Path[]) => {
    diagnostics.push({ severity, ...problem, where: [where[0] ?? [], ...where.slice(1)] });
  };
  // 場所は、書かれた番号で返す。定義は、JSON に書いた順のまま
  const indexOf = new Map(definition.parts.map(({ id }, index) => [id, index]));
  const partPaths = (ids: Iterable<string>): readonly Path[] => [...ids].map((id) => ['parts', indexOf.get(id) ?? -1]);
  const linkPath = (link: Connection): Path => ['connections', definition.connections.indexOf(link)];

  // 書いた順で結果が変わらないように、並べ替えてから計算する（AD-11）
  const all = [...definition.parts].sort((a, b) => byText(a.id, b.id));
  const windingLink = definition.connections.find((c): c is WindingLink => c.type === 'winding');
  const ratchet = all.find((part): part is Gear => part.type === 'gear' && part.id === windingLink?.parts[1]);
  // アンクル・テンプ・コハゼとボタンのしくみは回り続ける軸ではなく、角穴車は輪列とは別に回るので、グラフに入れない
  const parts = all.filter((part) => part !== ratchet && !OUTSIDE.has(part.type));
  const partById = new Map(parts.map((part) => [part.id, part]));
  const fixed = definition.connections.filter((c): c is Fixed => c.type === 'fixed');
  const meshes = definition.connections
    .filter((c): c is Mesh => c.type === 'mesh')
    .sort((a, b) => byText(pairKey(a), pairKey(b)));

  // 1. 同軸の部品を、1 つの軸にまとめる
  const parent = new Map(parts.map((part) => [part.id, part.id]));
  const rootOf = (id: string): string => {
    let root = id;
    for (let next = parent.get(root); next !== undefined && next !== root; next = parent.get(root)) root = next;
    return root;
  };
  for (const { parts: ids } of fixed) {
    for (const id of ids) parent.set(rootOf(id), rootOf(ids[0] ?? id));
  }
  const groups = new Map<string, Part[]>();
  for (const part of parts) {
    const group = groups.get(rootOf(part.id));
    if (group === undefined) groups.set(rootOf(part.id), [part]);
    else group.push(part);
  }
  const bodyParts = [...groups.values()];
  const bodyOf = new Map(bodyParts.flatMap((group, index) => group.map((part) => [part.id, index] as const)));
  const namesOf = bodyParts.map(() => new Set<string>());
  for (const { name, parts: ids } of fixed) {
    if (name !== undefined) namesOf[bodyOf.get(ids[0] ?? '') ?? -1]?.add(name);
  }
  const names = bodyParts.map((group, index) => {
    const given = [...(namesOf[index] ?? [])].sort(byText);
    if (given.length > 1) {
      // 主な場所は、初めの名前と違う名前を付けた接続
      const named = fixed.filter(({ name, parts: ids }) => name !== undefined && bodyOf.get(ids[0] ?? '') === index);
      report('error', { code: 'two-names', names: given }, ...named.filter(({ name }) => name !== named[0]?.name).map(linkPath), ...partPaths(group.map((p) => p.id)));
    }
    return given[0] ?? group[0]?.id ?? '';
  });

  /** 噛み合いの場所。接続と、2 つの歯車 */
  const meshPaths = (link: MeshLink): readonly Path[] => {
    const mesh = meshes[links.indexOf(link)];
    return [...(mesh === undefined ? [] : [linkPath(mesh)]), ...partPaths(link.gears.map((g) => g.id))];
  };
  const links = meshes.map((mesh): MeshLink => {
    const [a, b] = mesh.parts.map((id) => partById.get(id)) as [Gear, Gear];
    return {
      gears: [a, b],
      bodies: [bodyOf.get(a.id) ?? -1, bodyOf.get(b.id) ?? -1],
      angle: mesh.angle,
      efficiency: mesh.efficiency,
      distance: centerDistance(a, b),
    };
  });
  /** 軸から出る噛み合い。[番号, こちら側が gears の何番目か] */
  const linksOf = bodyParts.map((): (readonly [link: number, side: 0 | 1])[] => []);
  for (const [index, link] of links.entries()) {
    linksOf[link.bodies[0]]?.push([index, 0]);
    linksOf[link.bodies[1]]?.push([index, 1]);
  }

  /**
   * start から噛み合いをたどる。`except` の噛み合いは通らない。
   * 初めて着いた軸では reach を、もう着いている軸に別の噛み合いから着いたら again を呼ぶ。着いた軸を返す。
   */
  type Visit = (link: MeshLink, side: 0 | 1, from: number, to: number) => void;
  const walk = (start: number, reach?: Visit, again?: Visit, except = -1): Set<number> => {
    const reached = new Set([start]);
    const used = new Set([except]);
    for (const from of reached) {
      for (const [index, side] of linksOf[from] ?? []) {
        const link = links[index];
        if (link === undefined || used.has(index)) continue;
        used.add(index);
        const to = link.bodies[side === 0 ? 1 : 0];
        if (reached.has(to)) again?.(link, side, from, to);
        else {
          reached.add(to);
          reach?.(link, side, from, to);
        }
      }
    }
    return reached;
  };

  const ofType = <T extends Part['type']>(type: T) => all.find((part): part is Extract<Part, { type: T }> => part.type === type);
  const linkOf = <T extends Connection['type']>(type: T) => definition.connections.find((c): c is Extract<Connection, { type: T }> => c.type === type);
  const [spring, escapeWheel, rotor] = [ofType('mainspring'), ofType('escapement_wheel'), ofType('rotor')];
  const [springBody, escapeBody, rotorBody] = [spring, escapeWheel, rotor].map((part) => (part === undefined ? -1 : (bodyOf.get(part.id) ?? -1))) as [number, number, number];
  // 摩擦ではまっている軸は、噛み合いを持たない。回転の比と位置は、元の軸と同じにする（5.16）
  const slipsOn = new Map<number, number>();
  for (const slip of definition.connections.filter((c): c is Slip => c.type === 'slip')) {
    const { parts: ids } = slip;
    const [axis, heart] = ids.map((id) => bodyOf.get(id) ?? -1) as [number, number];
    const others = (bodyParts[heart] ?? []).filter((part) => part.id !== ids[1]);
    if (axis === heart || bodyParts[axis]?.some((part) => part.type === 'heart_cam')) report('error', { code: 'wrong-slip', why: 'axis' }, linkPath(slip), ...partPaths(ids));
    else if (others.length !== 1 || others[0]?.type !== 'hand') report('error', { code: 'wrong-slip', why: 'hand' }, linkPath(slip), ...partPaths(ids));
    slipsOn.set(heart, axis);
  }
  const handBody = (kind: HandKind): number | undefined => {
    const hand = parts.find((part) => part.type === 'hand' && part.kind === kind);
    const body = hand === undefined ? undefined : bodyOf.get(hand.id);
    return body === undefined ? undefined : (slipsOn.get(body) ?? body);
  };

  // 2〜4. まとまりごとに回転の比を決め、2 通りに決まるところを探す（MOV-07）
  const rates = new Map<number, Ratio>();
  const other = (side: 0 | 1): 0 | 1 => (side === 0 ? 1 : 0);
  const passed = (link: MeshLink, side: 0 | 1, from: number): Ratio =>
    multiply(rates.get(from) ?? ZERO, ratio(-link.gears[side].teeth, link.gears[other(side)].teeth));
  const solveRates = (start: number, rate: Ratio): Set<number> => {
    rates.set(start, rate);
    return walk(
      start,
      (link, side, from, to) => rates.set(to, passed(link, side, from)),
      (link, side, from, to) => {
        if (equals(passed(link, side, from), rates.get(to) ?? ZERO)) return;
        report('error', { code: 'locked' }, ...meshPaths(link));
      },
    );
  };
  /**
   * 計算の始まりと、力の道の端（5.21）。機械式では、ガンギ車から比を決め、力は香箱からガンギ車へ伝わる。
   * クオーツでは、ローターから比を決め（1 歩に半回転）、力はローターから分針へ伝わる。
   */
  const ends: { readonly start: number; readonly rate: Ratio; readonly from: number; readonly to: number; readonly names: readonly [DriveEnd, DriveEnd] } =
    escapeWheel === undefined
      ? { start: rotorBody, rate: ratio(1, 2), from: rotorBody, to: handBody('minute') ?? rotorBody, names: ['rotor', 'minute'] }
      : { start: escapeBody, rate: ratio(1, 2 * escapeWheel.teeth), from: springBody, to: escapeBody, names: ['spring', 'escape'] };
  const drive = { from: ends.names[0], to: ends.names[1] };
  const main = solveRates(ends.start, ends.rate);
  const seen = new Set(main);
  const idsOf = (bodies: Iterable<number>): string[] =>
    [...bodies].flatMap((index) => (bodyParts[index] ?? []).map((part) => part.id)).sort(byText);

  // 5. 力の道の両端がつながっているか。力の届かないまとまりは、回らない
  if (!main.has(ends.from) || !main.has(ends.to)) {
    const wanted = [spring ?? rotor, escapeWheel ?? parts.find((part) => part.type === 'hand' && part.kind === 'minute')];
    report('error', { code: 'not-driven', ...drive }, ...partPaths(wanted.flatMap((part) => part?.id ?? [])));
  }
  const apart: number[] = []; // 計算の始まりの軸とつながらないまとまりの、始まりの軸
  for (const index of bodyParts.keys()) {
    if (seen.has(index) || slipsOn.has(index)) continue;
    apart.push(index);
    const group = solveRates(index, ratio(1));
    for (const body of group) {
      seen.add(body);
      rates.set(body, ZERO);
    }
    if (group.has(ends.from) || group.has(ends.to)) continue;
    const hands = [...group].flatMap((body) => (bodyParts[body] ?? []).flatMap((part) => (part.type === 'hand' ? [part.kind] : [])));
    report('warning', { code: 'unreached', hands }, ...partPaths(idsOf(group)));
  }

  for (const [heart, axis] of slipsOn) {
    if (!main.has(axis)) report('error', { code: 'wrong-slip', why: 'unreached' }, ...partPaths(idsOf([heart])));
    rates.set(heart, rates.get(axis) ?? ZERO);
  }

  // 全体の向きは、分針（無ければ秒針、どちらも無ければ計算の始まりの軸）が時計回りになるように決める
  const guide = [handBody('minute'), handBody('second')].find((body) => body !== undefined && main.has(body)) ?? ends.start;
  if ((rates.get(guide)?.num ?? 0n) < 0n) for (const [body, rate] of rates) rates.set(body, negate(rate));

  // 8. 位置（MOV-11）
  const positions = new Map<number, Position>();
  const placed = (link: MeshLink, side: 0 | 1, from: number): Position => {
    const base = positions.get(from) ?? { x: 0, y: 0 };
    const angle = radians(link.angle);
    const distance = side === 0 ? link.distance : -link.distance;
    return { x: base.x + distance * Math.sin(angle), y: base.y - distance * Math.cos(angle) };
  };
  // ちょうど 0.01 mm のずれを、小数の計算の誤差で断らないための余裕。誤差は、足す距離の大きさと回数で決まる
  const reach = links.reduce((sum, link) => sum + link.distance, 0);
  const limit = PLACEMENT_TOLERANCE + 1e-9 + 1e-15 * links.length * reach;
  const solvePositions = (origin: number): Set<number> => {
    positions.set(origin, { x: 0, y: 0 });
    return walk(
      origin,
      (link, side, from, to) => positions.set(to, placed(link, side, from)),
      (link, side, from, to) => {
        const [a, b] = [placed(link, side, from), positions.get(to)];
        if (from === to || b === undefined) return; // 同じ軸の中の噛み合いは、上で「回らない機構」になっている
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (gap <= limit) return;
        report('error', { code: 'misplaced', gap, allowed: PLACEMENT_TOLERANCE }, ...meshPaths(link));
      },
    );
  };
  const stopwatch = linkOf('stopwatch');
  const originBody = handBody(stopwatch === undefined ? 'minute' : 'second');
  solvePositions(originBody !== undefined && main.has(originBody) ? originBody : ends.start);
  // 力の届かないまとまりは、矛盾だけを調べる。ほかのまとまりとの位置の関係は決まらない
  for (const start of apart) for (const body of solvePositions(start)) positions.delete(body);
  for (const [heart, axis] of slipsOn) {
    const position = positions.get(axis);
    if (position !== undefined) positions.set(heart, position);
  }

  const finish = (): CompileResult => ({ ok: false, diagnostics });
  if (diagnostics.some((d) => d.severity === 'error')) return finish();

  // 6. 力の道。どれか 1 つの噛み合いを外してもつながるなら、道が 2 本以上ある（MOV-09）
  const cameBy = new Map<number, readonly [link: MeshLink, side: 0 | 1, from: number]>();
  walk(ends.from, (link, side, from, to) => cameBy.set(to, [link, side, from]));
  const steps: { link: MeshLink; side: 0 | 1; to: number }[] = [];
  for (let at = ends.to; at !== ends.from; ) {
    const came = cameBy.get(at);
    if (came === undefined) throw new Error('道が見つかりません');
    steps.unshift({ link: came[0], side: came[1], to: at });
    at = came[2];
  }
  const shared = steps.find(({ link }) => walk(ends.from, undefined, undefined, links.indexOf(link)).has(ends.to));
  if (shared !== undefined) {
    report('unsupported', { code: 'multiple-paths', ...drive }, ...meshPaths(shared.link));
    return finish();
  }

  // 7. 道に沿ったトルク（MOV-05）
  const torqueRatios = new Map([[ends.from, 1]]);
  let torque = 1;
  for (const { link, side, to } of steps) {
    torque *= (link.gears[other(side)].teeth / link.gears[side].teeth) * link.efficiency;
    torqueRatios.set(to, torque);
  }

  const bodies = bodyParts.map(
    (group, index): Body => ({
      index,
      name: names[index] ?? group[0]?.id ?? '',
      parts: group,
      rate: rates.get(index) ?? ZERO,
      torqueRatio: torqueRatios.get(index) ?? null,
      position: positions.get(index) ?? null,
      slipsOn: slipsOn.get(index) ?? null,
    }),
  );
  const common = {
    name: definition.name,
    beatsPerHour: definition.beatsPerHour,
    startSeconds: definition.startSeconds,
    bodies,
    meshes: links,
    path: [ends.from, ...steps.map((step) => step.to)],
  };
  const motor = linkOf('motor');
  if (motor !== undefined) {
    const movement: QuartzMovement = deepFreeze({ kind: 'quartz', ...common, motor: solveMotor(all, motor), rotorBody });
    // 9. モーター（QTZ-02）。ふつうのパルスで、1 歩ずつ進むか
    const problem = motorProblem(movement);
    if (problem === null) return { ok: true, warnings: diagnostics, movement };
    report(...MOTOR_PROBLEMS[problem], linkPath(motor), ...partPaths(motor.parts));
    return finish();
  }

  const [fork, balance, click, link, windingLinked] = [ofType('pallet_fork'), ofType('balance'), ofType('click'), linkOf('escapement'), linkOf('winding')];
  if (!spring || !escapeWheel || !fork || !balance || !link || !ratchet || !click || !windingLinked) {
    throw new Error('ゼンマイ・巻き上げ・脱進機が要ります（parseMovement が確かめる）');
  }
  const heartOf = (kind: 'second' | 'minute'): HeartAxis => {
    const body = bodies.find((each) => each.parts.some((part) => part.type === 'hand' && part.kind === kind));
    const heart = body?.parts.find((part): part is HeartCam => part.type === 'heart_cam');
    if (body === undefined || heart === undefined) throw new Error('針にハートカムがありません（parseMovement と、上の検査が確かめる）');
    return { kind, heart, body: body.index };
  };
  const [columnWheel, hammer, lever] = [ofType('column_wheel'), ofType('hammer'), ofType('stop_lever')];
  const control: Control | null =
    stopwatch === undefined || !columnWheel || !hammer || !lever ? null : { columnWheel, hammer, lever, hearts: [heartOf('second'), heartOf('minute')] };
  const springRate = rates.get(springBody) ?? ZERO;
  const unwindPerBeat = absolute(springRate);
  return {
    ok: true,
    warnings: diagnostics,
    movement: deepFreeze({
      kind: 'mechanical',
      ...common,
      spring,
      springBody,
      winding: {
        ratchet,
        click,
        direction: windingLinked.angle,
        sense: springRate.num < 0n ? -1 : 1,
        fullTeeth: spring.turns * ratchet.teeth,
        teethPerBeat: multiply(unwindPerBeat, ratio(ratchet.teeth)),
      },
      escapement: solveEscapement(escapeWheel, fork, balance, link.angle, definition.beatsPerHour),
      escapeBody,
      unwindPerBeat,
      control,
    }),
  };
}
