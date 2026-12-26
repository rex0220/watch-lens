// クオーツの実験の設定（QTZ-11、docs/architecture.md 5.21、AD-44）。機構でなく状態に持ち、エンジンの中で電圧と重さに直す。
// 目盛りと値の対応は、仮の値（GEN-04）。回るか回らないかの境目からは、離してある。

/** パルスの出し方。wide: 太い、narrow: 細い、checked: 細い＋補正。順番は、共有 URL に書く番号でもあるので、変えない */
export const DRIVES = ['wide', 'narrow', 'checked'] as const;
export type Drive = (typeof DRIVES)[number];
/** 1 回だけ引っかける強さ。none は、引っかけない。順番は、共有 URL に書く番号でもある */
export const SNAGS = ['none', 'light', 'strong'] as const;
export type Snag = (typeof SNAGS)[number];
/** 動かしている間に、途中の値を通るつまみ。続けて動かした記録は、1 件にまとめる */
export const DIALS = ['battery', 'load', 'temperature'] as const;
export type Dial = (typeof DIALS)[number];

/** 実験の設定。すべて初めの値なら、状態は項目ごと持たない。 */
export interface Trial {
  /** 電池の減りと、輪列の重さの目盛り（0〜10） */
  readonly battery: number;
  readonly load: number;
  /** 温度（°C） */
  readonly temperature: number;
  readonly drive: Drive;
  /** パルスの向きを、1 回ごとに入れ替えるか */
  readonly alternate: boolean;
  /** 次に始まるパルスのビートだけに効く */
  readonly snag: Snag;
}

export const NO_TRIAL: Trial = Object.freeze({ battery: 0, load: 0, temperature: 25, drive: 'wide', alternate: true, snag: 'none' });

/** つまみの範囲と、きざみ */
export const DIAL_RANGE: Readonly<Record<Dial, { readonly least: number; readonly most: number; readonly step: number }>> = {
  battery: { least: 0, most: 10, step: 1 },
  load: { least: 0, most: 10, step: 1 },
  temperature: { least: -10, most: 60, step: 5 },
};

/** 電池の減り 1 目盛りで下がる電圧（V）、輪列の重さ 1 目盛りと、引っかかりで足す重さ（N·m） */
const VOLTAGE_STEP = 0.074;
const LOAD_STEP = 48e-9;
const SNAG_LOAD: Readonly<Record<Snag, number>> = { none: 0, light: 250e-9, strong: 600e-9 };

/** 設定の変え方。reset は、すべて初めの値に戻す */
export type TrialChange =
  | { readonly [K in keyof Trial]: { readonly type: K; readonly value: Trial[K] } }[keyof Trial]
  | { readonly type: 'reset' };

const KEYS = Object.keys(NO_TRIAL) as readonly (keyof Trial)[];
export const isSameTrial = (a: Trial, b: Trial): boolean => KEYS.every((key) => a[key] === b[key]);

/** 画面で選べる値だけか。 */
export function isTrial({ drive, alternate, snag, ...dials }: Trial): boolean {
  return (
    DRIVES.includes(drive) &&
    typeof alternate === 'boolean' &&
    SNAGS.includes(snag) &&
    DIALS.every((dial) => {
      const { least, most, step } = DIAL_RANGE[dial];
      return Number.isInteger(dials[dial]) && dials[dial] >= least && dials[dial] <= most && (dials[dial] - least) % step === 0;
    })
  );
}

/** 型にある項目だけを写して凍結する。-0 は 0 にそろえる。 */
export const frozenTrial = ({ battery, load, temperature, drive, alternate, snag }: Trial): Trial =>
  Object.freeze({ battery: battery + 0, load: load + 0, temperature: temperature + 0, drive, alternate, snag });

/** そのビートを終えた後の設定。引っかけるのは、1 回だけ */
export const spentTrial = (trial: Trial): Trial => (trial.snag === 'none' ? trial : { ...trial, snag: 'none' });

/** 設定を変えたもの。選べない値なら例外 */
export function changedTrial(trial: Trial, change: TrialChange): Trial {
  if (change.type === 'reset') return NO_TRIAL;
  const next = { ...trial, [change.type]: change.value };
  if (!isTrial(next)) throw new RangeError('実験の設定に、選べない値があります');
  return next;
}

/** 変えることを写して凍結する。履歴に残しても、後から変わらない。 */
export function frozenTrialChange(change: TrialChange): TrialChange {
  if (change.type === 'reset') return Object.freeze({ type: 'reset' });
  return Object.freeze({ type: change.type, value: typeof change.value === 'number' ? change.value + 0 : change.value }) as TrialChange;
}

/** 設定から決まる、電池の電圧（V）と輪列の重さ（N·m）。どちらも、初めの値からの差 */
export const trialEffect = ({ battery, load, snag }: Trial): { readonly drop: number; readonly added: number } => ({
  drop: VOLTAGE_STEP * battery,
  added: LOAD_STEP * load + SNAG_LOAD[snag],
});
