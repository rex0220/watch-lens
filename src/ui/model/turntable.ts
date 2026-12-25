import type { Stance } from './look';
import { between, bounded, FACING, FIRST_ORBITS, type Lens, lensOf, type Orbit } from './orbit';

// 図の向き（docs/architecture.md 5.15）。時間は外から進める。DOM を使わない。

/** 切り替えにかける時間（秒） */
export const SWING = 0.4;
/** 向きが変わらなくなってから、止まったとみなすまで（秒） */
export const SETTLE = 0.15;
/** 1 ピクセル引いたときに回る角度（度） */
export const PULL = 0.4;

/** いま見せている向き。変わるたびに、新しい値になる */
export interface Shown {
  readonly stance: Stance;
  /** 裏ぶたの側から見ているか。「立体」と「分解」で共通 */
  readonly back: boolean;
  readonly orbit: Orbit;
  readonly lens: Lens;
  /** 向きが変わっているところか。名前は、止まってから置く */
  readonly turning: boolean;
}

/** 見方と、裏ぶたの側から見ているかと、向き。切り替えの途中でない、行き先の姿 */
export interface Facing {
  readonly stance: Stance;
  readonly back: boolean;
  readonly orbit: Orbit;
}

/** 正面。初めの見方 */
export const FRONT: Facing = { stance: 'front', back: false, orbit: FACING };

export interface Turntable {
  readonly shown: Shown;
  /** 切り替えが終わったときの姿。共有 URL に書く */
  readonly facing: Facing;
  /** 時間を進める必要があるか */
  readonly moving: boolean;
  /** 「正面・立体・分解」を切り替える。向きは、それぞれが覚えておく */
  enter(stance: Stance, animated: boolean): void;
  /** つまみ。範囲の外なら、範囲に収める */
  turn(change: Partial<Orbit>): void;
  /** 図を引く。引いた向き（画面のピクセル。右と下が正）に、手前の側が動く */
  drag(right: number, down: number): void;
  /** 表と裏を替える */
  flip(): void;
  /** 初めの向きと、表の側に戻す */
  restore(animated: boolean): void;
  /** 動きを付けずに、その姿にする。使っていない見方の向きは、初めに戻す（共有 URL。5.19） */
  face(facing: Facing): void;
  advance(seconds: number): void;
}

type Turned = Exclude<Stance, 'front'>;

export function createTurntable(): Turntable {
  const orbits: Record<Turned, Orbit> = { ...FIRST_ORBITS };
  /** 切り替えの途中なら、動き始めの向きと、動き始めてからの時間。行き先は、いまの見方の orbits */
  let swing: { readonly from: Orbit; readonly passed: number } | null = null;
  /** 向きが最後に変わってからの時間 */
  let still = Infinity;
  let shown: Shown = { stance: 'front', back: false, orbit: FACING, lens: lensOf(FACING, false), turning: false };

  const goalOf = (stance: Stance): Orbit => (stance === 'front' ? FACING : orbits[stance]);
  const show = (stance: Stance, back: boolean): void => {
    const goal = goalOf(stance);
    const share = swing === null ? 1 : swing.passed / SWING;
    const orbit = swing === null ? goal : between(swing.from, goal, share * share * (3 - 2 * share));
    shown = { stance, back, orbit, lens: lensOf(orbit, back), turning: swing !== null || still < SETTLE };
  };
  /** いまの見方の行き先を変える。animated なら、いまの向きから動かす */
  const go = (stance: Stance, back: boolean, animated: boolean): void => {
    swing = animated && stance !== 'front' ? { from: shown.orbit, passed: 0 } : null;
    still = swing === null ? Infinity : 0;
    show(stance, back);
  };
  const turn = (change: Partial<Orbit>): void => {
    const { stance, back, orbit: now } = shown;
    if (stance === 'front') return;
    const angled = change.yaw !== undefined || change.pitch !== undefined;
    // 切り替えの途中なら、いまの向きから続ける。変えていないもの（層の間か、角度）は、動き終わるまで続ける
    const { yaw, pitch } = angled ? now : orbits[stance];
    const goal = bounded({ yaw, pitch, gap: orbits[stance].gap, ...change });
    orbits[stance] = goal;
    if (swing !== null) {
      const { from, passed } = swing;
      swing = { from: { ...(angled ? goal : from), gap: change.gap === undefined ? from.gap : goal.gap }, passed };
    }
    still = 0;
    show(stance, back);
  };
  return {
    get shown() {
      return shown;
    },
    get facing() {
      const { stance, back } = shown;
      return { stance, back, orbit: goalOf(stance) };
    },
    get moving() {
      return shown.turning;
    },
    enter(stance, animated) {
      if (stance !== shown.stance) go(stance, shown.back, animated);
    },
    turn,
    drag(right, down) {
      const { yaw, pitch } = shown.orbit;
      turn({ yaw: yaw + PULL * right, pitch: pitch - PULL * down });
    },
    flip() {
      // 途中の向きを通らないので、名前もすぐに置ける
      still = Infinity;
      show(shown.stance, !shown.back);
    },
    restore(animated) {
      const { stance } = shown;
      if (stance === 'front') return;
      orbits[stance] = FIRST_ORBITS[stance];
      go(stance, false, animated);
    },
    face({ stance, back, orbit }) {
      Object.assign(orbits, FIRST_ORBITS);
      if (stance !== 'front') orbits[stance] = bounded(orbit);
      go(stance, back, false);
    },
    advance(seconds) {
      if (!shown.turning) return;
      if (swing === null) still += seconds;
      else {
        const passed = swing.passed + seconds;
        swing = passed < SWING ? { ...swing, passed } : null;
        still = 0;
      }
      show(shown.stance, shown.back);
    },
  };
}
