/** 計算できないわけ。pulse: 決まった刻みでは、モーターのパルスを計算できない、train: 自由に回る輪列が速すぎて、ビートを数えられない */
export type UncomputableReason = 'pulse' | 'train';

/** 値の範囲の中でも、計算できない機構と設定がある（docs/architecture.md 5.22）。変える前に試し、起きたら、何も変えずにわけを出す。 */
export class Uncomputable extends RangeError {
  readonly why: UncomputableReason;

  constructor(why: UncomputableReason, message: string) {
    super(message);
    this.name = 'Uncomputable';
    this.why = why;
  }
}

/** 求める値。計算できなければ null。ほかの例外は、そのまま投げる */
export function whenComputable<T>(work: () => T): T | null {
  try {
    return work();
  } catch (error) {
    if (error instanceof Uncomputable) return null;
    throw error;
  }
}
