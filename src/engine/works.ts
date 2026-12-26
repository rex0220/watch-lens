import { radians } from './angle';
import type { Faults } from './faults';
import type { Escapement, MechanicalMovement } from './movement/compile';

// 故障を当てた、機構の値（docs/architecture.md 5.17、AD-28）。エンジンの中だけで使い、外へ出さない。
// 型を MechanicalMovement と分けてあるので、公開の関数にもう一度渡して、二重に当ててしまうことは無い。

/** 歯の欠けた歯車。その歯車が 1 歯ぶん回る間のビート数は den ÷ num。 */
export interface Gap {
  /** 歯車の付いた軸 */
  readonly body: number;
  readonly teeth: bigint;
  readonly num: bigint;
  readonly den: bigint;
  /** 通った歯がこの数に届いたとき、初めて飛ぶ */
  readonly at: bigint;
  /** 軸ごとに、欠けた噛み合いより香箱の側で、一緒に飛ぶか */
  readonly springSide: readonly boolean[];
}

export interface Works {
  readonly escapement: Escapement;
  /** アンクルの中心の、テンプのつり合いの位置からのずれ δ（ラジアン）。アンクルとガンギ車の側は、テンプの角度からこれを引いて計算する */
  readonly offset: number;
  /** 香箱のトルクを 1 としたときの、軸ごとのトルク */
  readonly torqueRatios: readonly (number | null)[];
  readonly gap: Gap | null;
}

/** 力の道の、香箱から数えて mesh 番目の噛み合いで、力を出す側の歯車。無ければ null。 */
export function driverAt({ path, meshes, bodies }: MechanicalMovement, mesh: number): { readonly body: number; readonly gear: string; readonly teeth: number; readonly link: number } | null {
  const [from, to] = [path[mesh], path[mesh + 1]];
  if (from === undefined || to === undefined || bodies[from] === undefined) return null;
  const link = meshes.findIndex((each) => each.bodies.includes(from) && each.bodies.includes(to));
  const gear = meshes[link]?.gears[meshes[link].bodies[0] === from ? 0 : 1];
  return gear === undefined ? null : { body: from, gear: gear.id, teeth: gear.teeth, link };
}

/** 噛み合いを 1 つ外したときに、香箱とつながったままの軸。 */
function springSideOf({ bodies, meshes, springBody }: MechanicalMovement, without: number): readonly boolean[] {
  const reached = new Set([springBody]);
  // 足した軸も、続けてたどる
  for (const at of reached) {
    for (const [index, link] of meshes.entries()) {
      if (index !== without && link.bodies.includes(at)) for (const body of link.bodies) reached.add(body);
    }
  }
  return bodies.map(({ index }) => reached.has(index));
}

function gapOf(movement: MechanicalMovement, { tooth }: Faults): Gap | null {
  if (tooth === null) return null;
  const driver = driverAt(movement, tooth.mesh);
  const rate = driver === null ? undefined : movement.bodies[driver.body]?.rate;
  if (driver === null || rate === undefined) throw new RangeError('力の道に、その噛み合いはありません');
  const teeth = BigInt(driver.teeth);
  return { body: driver.body, teeth, num: (rate.num < 0n ? -rate.num : rate.num) * teeth, den: rate.den, at: BigInt(tooth.at), springSide: springSideOf(movement, driver.link) };
}

// 目盛り 1 つぶんの変わり方。どれも仮の値（GEN-04）
/** 輪列の油切れで、噛み合い 1 つごとに失う割合 */
export const TRAIN_LOSS = 0.04;
/** ツメの油切れで、衝撃の効率の減る割合。解放の抵抗は、その逆数倍になる */
export const PALLET_LOSS = 0.07;
/** テンプの軸の油切れで、摩擦の増える割合 */
export const BALANCE_DRAG = 0.5;
/** 磁気帯びで、ヒゲゼンマイの強くなる割合 */
export const MAGNET_STIFFNESS = 0.002;

/** 触らない値は、計算し直さずに写す。1 を掛けるだけでも、最後の桁が変わることがある（5.17）。 */
function escapementWith(base: Escapement, { palletOil, balanceOil, magnet }: Faults): Escapement {
  let changed = base;
  if (palletOil > 0) {
    const kept = 1 - PALLET_LOSS * palletOil;
    changed = { ...changed, impulseRatio: base.impulseRatio * kept, fork: { ...base.fork, unlockRatio: base.fork.unlockRatio / kept } };
  }
  if (balanceOil === 0 && magnet === 0) return changed;
  const { inertia } = base.balance;
  const stiffness = magnet === 0 ? base.stiffness : base.stiffness * (1 + MAGNET_STIFFNESS * magnet);
  const omega0 = magnet === 0 ? base.omega0 : Math.sqrt(stiffness / inertia);
  // 磁気だけなら、摩擦は変えない。Q を固定して計算し直すと、摩擦まで変わってしまう
  const damping = balanceOil === 0 ? base.damping : base.damping * (1 + BALANCE_DRAG * balanceOil);
  const gamma = balanceOil === 0 ? base.gamma : damping / (2 * inertia);
  return { ...changed, stiffness, omega0, damping, gamma, omegaD: Math.sqrt(omega0 ** 2 - gamma ** 2) };
}

function solve(movement: MechanicalMovement, faults: Faults): Works {
  const { bodies, path, escapement } = movement;
  const share = 1 - TRAIN_LOSS * faults.trainOil;
  return Object.freeze({
    escapement: escapementWith(escapement, faults),
    offset: radians(faults.beatError),
    torqueRatios: bodies.map(({ index, torqueRatio }) => (torqueRatio === null || faults.trainOil === 0 ? torqueRatio : torqueRatio * share ** path.indexOf(index))),
    gap: gapOf(movement, faults),
  });
}

const sound = new WeakMap<MechanicalMovement, Works>();
const faulty = new WeakMap<MechanicalMovement, WeakMap<Faults, Works>>();

/** エンジンが自分で写して凍結した故障。後から変わらないことが確かなので、当てた値を覚えておける */
const kept = new WeakSet<Faults>();

/** 状態に持たせる故障。型にある項目を 1 つずつ写して凍結する。もう写したものなら、同じものを返す（`worksOf` の鍵になる）。 */
export function keptFaults(faults: Faults): Faults {
  if (kept.has(faults)) return faults;
  const { trainOil, palletOil, balanceOil, magnet, beatError, tooth, fork, click } = faults;
  const copy: Faults = Object.freeze({
    trainOil: trainOil + 0, // -0 を 0 にそろえる
    palletOil: palletOil + 0,
    balanceOil: balanceOil + 0,
    magnet: magnet + 0,
    beatError: beatError + 0,
    tooth: tooth === null ? null : Object.freeze({ mesh: tooth.mesh + 0, at: tooth.at + 0 }),
    fork,
    click,
  });
  kept.add(copy);
  return copy;
}

/** 状態の故障を当てた値。同じ故障（状態の中で使い回す値）なら、作ったものを使い回す。 */
export function worksOf(movement: MechanicalMovement, faults: Faults | undefined): Works {
  if (faults === undefined) {
    let works = sound.get(movement);
    if (works === undefined) {
      const { escapement, bodies } = movement;
      works = Object.freeze({ escapement, offset: 0, torqueRatios: bodies.map(({ torqueRatio }) => torqueRatio), gap: null });
      sound.set(movement, works);
    }
    return works;
  }
  let known = faulty.get(movement);
  if (known === undefined) faulty.set(movement, (known = new WeakMap()));
  let works = known.get(faults);
  if (works === undefined) {
    works = solve(movement, faults);
    if (kept.has(faults)) known.set(faults, works); // 後から変わりうる値の結果は、覚えない
  }
  return works;
}
