// 機構 JSON の型（docs/architecture.md 3.2・4.2）。長さは mm、トルクは N·m、慣性は kg·m²、角度は度。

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
  /** ガンギ車の軸で見た、輪列ぶんを含む慣性。落下の時間に使う */
  readonly inertia: number;
}

export interface PalletFork {
  readonly id: string;
  readonly type: 'pallet_fork';
  /** 振り石がアンクルに触れている間に、テンプが回る角度 */
  readonly liftAngle: number;
  /** liftAngle のうち、解放に使う角度 */
  readonly unlockAngle: number;
  /** 解放でテンプにかかる抵抗の、ガンギ車のトルクに対する比 */
  readonly unlockRatio: number;
  /** 落下でガンギ車が回る角度 */
  readonly drop: number;
  /** 衝撃でガンギ車のした仕事のうち、テンプに届く割合 */
  readonly efficiency: number;
  /** アンクルの振れる角度。図だけに使う */
  readonly travel: number;
}

export interface Balance {
  readonly id: string;
  readonly type: 'balance';
  readonly inertia: number;
  /** 振動の減りにくさ（Q 値） */
  readonly quality: number;
  /** 動き始めの振り角 */
  readonly amplitude: number;
}

/** コハゼ。角穴車の歯にかかり、ゼンマイが香箱の軸を逆に回してほどけるのを止める。 */
export interface Click {
  readonly id: string;
  readonly type: 'click';
}

/** ハートカム。軸に摩擦ではまり、押されると、谷が押した側を向くまで回る。半径は、谷の low から山の high まで（5.16）。 */
export interface HeartCam {
  readonly id: string;
  readonly type: 'heart_cam';
  readonly low: number;
  readonly high: number;
}

/** 図の上の場所（mm）。原点は秒針の軸で、x は右、y は下が正 */
export type Spot = readonly [x: number, y: number];

/** コラムホイール。ボタンを押すたびに、柱 1 本ぶんの 3 分の 1 だけ回る。 */
export interface ColumnWheel {
  readonly id: string;
  readonly type: 'column_wheel';
  /** 柱の数。歯の数は、この 3 倍 */
  readonly columns: number;
  /** 柱の外側の直径 */
  readonly diameter: number;
  readonly position: Spot;
}

/** ハンマー。2 つのハートカムを同時に押す。position は支点。 */
export interface Hammer {
  readonly id: string;
  readonly type: 'hammer';
  readonly position: Spot;
  /** 押し切ったときの、面の押す向き（度。12 時が 0°、時計回り） */
  readonly push: number;
  /** つめが柱に乗る場所の、コラムホイールの中心から見た向き（度） */
  readonly nose: number;
}

/** テンプを止めるレバー。position は支点。 */
export interface StopLever {
  readonly id: string;
  readonly type: 'stop_lever';
  readonly position: Spot;
  /** つめが柱に乗る場所の、コラムホイールの中心から見た向き（度） */
  readonly nose: number;
  /** 止めるときと離れるときで、レバーの振れる角度（度） */
  readonly swing: number;
  /** はじく強さ。つり合いの位置ではじいたときに、テンプの振れる角度（度） */
  readonly kick: number;
}

export type HandKind = 'hour' | 'minute' | 'second';

export interface Hand {
  readonly id: string;
  readonly type: 'hand';
  readonly kind: HandKind;
}

export type Part = Mainspring | Gear | EscapeWheel | PalletFork | Balance | Click | Hand | HeartCam | ColumnWheel | Hammer | StopLever;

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

/** ガンギ車・アンクル・テンプの組（この順）。angle は、ガンギ車から見て、ほかの 2 つを置く向き。 */
export interface EscapementLink {
  readonly type: 'escapement';
  readonly parts: readonly [string, string, string];
  readonly angle: number;
}

/** ゼンマイ・角穴車・コハゼの組（この順）。angle は、角穴車から見て、コハゼを置く向き。 */
export interface WindingLink {
  readonly type: 'winding';
  readonly parts: readonly [string, string, string];
  readonly angle: number;
}

/** 摩擦のつながり（1 つ目の軸に、2 つ目のハートカムがはまる）。ふだんは一緒に回り、押されると滑る。 */
export interface Slip {
  readonly type: 'slip';
  readonly parts: readonly [string, string];
}

/** コラムホイール・ハンマー・テンプを止めるレバーの組（この順）。 */
export interface StopwatchLink {
  readonly type: 'stopwatch';
  readonly parts: readonly [string, string, string];
}

export type Connection = Fixed | Mesh | EscapementLink | WindingLink | Slip | StopwatchLink;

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
  | 'wrong-part'
  | 'module-mismatch'
  | 'wrong-count'
  | 'not-a-stopwatch'
  // グラフの計算（compile）
  | 'two-names'
  | 'locked'
  | 'misplaced'
  | 'not-driven'
  | 'wrong-slip'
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
