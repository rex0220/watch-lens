// 機構 JSON の型（docs/architecture.md 3.2）。長さは mm、トルクは N·m、角度は度。

export interface Mainspring {
  readonly id: string;
  readonly type: 'mainspring';
  /** 満巻きの巻き数 */
  readonly turns: number;
  readonly torqueFull: number;
  readonly torqueEmpty: number;
}

export interface Gear {
  readonly id: string;
  readonly type: 'gear';
  readonly teeth: number;
  readonly module: number;
}

export interface EscapeWheel {
  readonly id: string;
  readonly type: 'escapement_wheel';
  readonly teeth: number;
  /** 歯先の直径 */
  readonly diameter: number;
}

export type HandKind = 'hour' | 'minute' | 'second';

export interface Hand {
  readonly id: string;
  readonly type: 'hand';
  readonly kind: HandKind;
}

export type Part = Mainspring | Gear | EscapeWheel | Hand;

/** 同軸の固定。つながった部品は一緒に回る。 */
export interface Fixed {
  readonly type: 'fixed';
  /** 軸の名前 */
  readonly name?: string;
  readonly parts: readonly string[];
}

/** 噛み合い。angle は、parts の 1 つ目から見て 2 つ目を置く向き（12 時が 0°、時計回り）。 */
export interface Mesh {
  readonly type: 'mesh';
  readonly parts: readonly [string, string];
  readonly angle: number;
  readonly efficiency: number;
}

export type Connection = Fixed | Mesh;

/** 形の検査を通った機構。 */
export interface MovementDefinition {
  readonly name: string;
  readonly beatsPerHour: number;
  /** 針の示す初めの時刻（0 時からの秒数） */
  readonly startSeconds: number;
  readonly parts: readonly Part[];
  readonly connections: readonly Connection[];
}

export type DiagnosticCode =
  // 形の検査（parse）
  | 'wrong-format'
  | 'wrong-version'
  | 'wrong-type'
  | 'missing-field'
  | 'unknown-field'
  | 'unknown-type'
  | 'out-of-range'
  | 'duplicate'
  | 'unknown-part'
  | 'not-a-gear'
  | 'module-mismatch'
  | 'wrong-count'
  // グラフの計算（compile）
  | 'two-names'
  | 'locked'
  | 'misplaced'
  | 'not-driven'
  | 'multiple-paths'
  | 'unreached';

export interface Diagnostic {
  /** error: 誤り、unsupported: 回るが計算できない、warning: 動かせるが気になる点 */
  readonly severity: 'error' | 'unsupported' | 'warning';
  readonly code: DiagnosticCode;
  /** JSON の経路（parse）か、部品の ID（compile） */
  readonly where: string;
  readonly message: string;
}
