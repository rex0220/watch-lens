import type { MechanicalMovement, Movement } from './movement/compile';
import { checkKind, frozenState, type State } from './state';
import { teethPassed } from './train';
import { driverAt } from './works';

// 故障の実験（LAB-02〜06、docs/architecture.md 5.17）。故障は機構でなく状態に持つ（AD-27）。

/** 強さを変えられる故障。順番は、共有 URL に書く順でもあるので、変えない */
export const KNOBS = ['trainOil', 'palletOil', 'balanceOil', 'magnet', 'beatError'] as const;
/** 輪列・ツメ・テンプの軸の油切れ、ヒゲゼンマイの磁気帯び、片振り */
export type Knob = (typeof KNOBS)[number];
/** 目盛りの上限。0 は故障なし */
export const MAX_LEVEL = 10;

/** 欠けた歯。 */
export interface MissingTooth {
  /** 力の道の噛み合いの番号（香箱から 0、1、…）。その噛み合いで、力を出す側の歯車の歯が欠けている */
  readonly mesh: number;
  /** その噛み合いを通った歯が、この数に届いたとき、初めて飛ぶ */
  readonly at: number;
}

/** 故障。1 つも無ければ、状態は項目ごと持たない。 */
export interface Faults extends Readonly<Record<Knob, number>> {
  readonly tooth: MissingTooth | null;
  /** 外したか */
  readonly fork: boolean;
  readonly click: boolean;
}

export type RemovablePart = 'fork' | 'click';

/** 故障の変え方。欠けた歯と外した部品は、その場では付け直せない。外す前の時計に戻す（P19・P30。session.ts の restore） */
export type FaultChange =
  | { readonly type: 'knob'; readonly knob: Knob; readonly level: number }
  | { readonly type: 'tooth'; readonly mesh: number }
  | { readonly type: 'remove'; readonly part: RemovablePart };

export const NO_FAULTS: Faults = Object.freeze({ trainOil: 0, palletOil: 0, balanceOil: 0, magnet: 0, beatError: 0, tooth: null, fork: false, click: false });

export const isLevel = (value: number): boolean => Number.isInteger(value) && value >= 0 && value <= MAX_LEVEL;
export const hasFault = (faults: Faults): boolean => faults.tooth !== null || faults.fork || faults.click || KNOBS.some((knob) => faults[knob] !== 0);

export interface Breakable {
  /** 力の道の噛み合いの番号 */
  readonly mesh: number;
  /** 歯車の付いた軸と、歯車の ID、歯の数 */
  readonly body: number;
  readonly gear: string;
  readonly teeth: number;
  /** `movement.meshes` の番号 */
  readonly link: number;
}

/** 歯を欠くことのできる歯車。力の道の噛み合いの順（香箱から）。歯が 1 枚だけの歯車は、欠くと歯が無くなるので入れない（5.22） */
export const breakable = (movement: MechanicalMovement): readonly Breakable[] =>
  movement.path.slice(1).flatMap((_, mesh) => {
    const driver = driverAt(movement, mesh);
    return driver === null || driver.teeth === 1 ? [] : [{ mesh, ...driver }];
  });

/** 変えることを写して凍結する。履歴に残しても、後から変わらない。 */
export function frozenChange(change: FaultChange): FaultChange {
  switch (change.type) {
    case 'knob':
      return Object.freeze({ type: 'knob', knob: change.knob, level: change.level + 0 }); // -0 を 0 にそろえる
    case 'tooth':
      return Object.freeze({ type: 'tooth', mesh: change.mesh + 0 });
    case 'remove':
      return Object.freeze({ type: 'remove', part: change.part });
  }
}

/** 状態の故障を変える。変わらなければ、同じ状態を返す。 */
export function changeFault(movement: Movement, state: State, change: FaultChange): State {
  checkKind(movement, state);
  if (movement.kind === 'quartz') throw new Error('クオーツには、機械式の故障を入れられません');
  if (movement.control !== null) throw new Error('ストップウォッチには、故障を入れられません');
  const now = state.faults ?? NO_FAULTS;
  switch (change.type) {
    case 'knob': {
      if (!isLevel(change.level)) throw new RangeError(`故障の強さは、0〜${MAX_LEVEL} の整数にしてください`);
      if (now[change.knob] === change.level) return state;
      const { faults: _, ...rest } = state;
      const faults = { ...now, [change.knob]: change.level };
      return frozenState(hasFault(faults) ? { ...rest, faults } : rest);
    }
    case 'tooth': {
      if (now.tooth !== null) return state; // 1 度に 1 枚だけ
      const driver = driverAt(movement, change.mesh);
      if (driver === null) throw new RangeError('力の道に、その噛み合いはありません');
      if (driver.teeth === 1) throw new RangeError('歯が 1 枚だけの歯車は、欠くことができません');
      // すぐに 1 回目が見られるように、次の次の歯とする
      return frozenState({ ...state, faults: { ...now, tooth: { mesh: change.mesh, at: Number(teethPassed(movement, state, driver)) + 2 } } });
    }
    case 'remove': {
      if (now[change.part]) return state;
      const train = state.train ?? { beat: state.beat, progress: 0, speed: 0 };
      // 力が無くなれば、輪列はその場で止まる。惰性の回転は計算しない
      return frozenState({ ...state, faults: { ...now, [change.part]: true }, train: change.part === 'click' ? { ...train, speed: 0 } : train });
    }
  }
}
