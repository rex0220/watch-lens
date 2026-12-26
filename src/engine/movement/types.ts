import type { StopReason } from '../beat';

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

/** 電池（クオーツ。5.21）。 */
export interface Battery {
  readonly id: string;
  readonly type: 'battery';
  /** 電圧（V） */
  readonly voltage: number;
  /** 容量（mAh） */
  readonly capacity: number;
  readonly diameter: number;
  readonly position: Spot;
}

/** 水晶。温度が turnover のとき、いちばん速く振れる。ずれは `coefficient × (温度 − turnover)²`（ppm）。 */
export interface Crystal {
  readonly id: string;
  readonly type: 'crystal';
  /** 1 秒に振れる回数。回路の 15 段で割って、ちょうど 1 秒に 1 回になる数だけ */
  readonly frequency: number;
  readonly turnover: number;
  readonly coefficient: number;
  readonly position: Spot;
  readonly length: number;
  readonly diameter: number;
  /** 長いほうの辺の向き（度。右が 0°、時計回り） */
  readonly angle: number;
}

/** 水晶の振動を数えて、1 秒に 1 回、コイルに電圧をかける回路。 */
export interface Circuit {
  readonly id: string;
  readonly type: 'circuit';
  /** 電圧をかける長さを、水晶の振動の数で表したもの */
  readonly pulse: number;
  /** 回路がいつも使う電流（A） */
  readonly current: number;
  readonly position: Spot;
  /** 1 辺の長さ */
  readonly size: number;
}

export interface Coil {
  readonly id: string;
  readonly type: 'coil';
  /** 巻き数。計算には使わない */
  readonly turns: number;
  readonly resistance: number;
  readonly inductance: number;
  /** 磁石との結び付き（N·m/A）。磁石がコイルの磁力と直角のとき、電流 1 A で生じる力 */
  readonly coupling: number;
  readonly position: Spot;
  readonly length: number;
  readonly diameter: number;
}

export interface Stator {
  readonly id: string;
  readonly type: 'stator';
  /** ローターの磁石を、止まる向きへ引く力の、いちばん強いところ（N·m） */
  readonly detent: number;
  /** 止まる向き（度）。コイルの磁力の向きから、ローターの回る向きに測る */
  readonly rest: number;
}

/** 2 極の磁石の付いたローター。 */
export interface Rotor {
  readonly id: string;
  readonly type: 'rotor';
  readonly inertia: number;
  readonly diameter: number;
  /** 空気と軸の抵抗（N·m·s/rad） */
  readonly drag: number;
  /** 輪列の重さ（N·m）。ローターの軸で測る */
  readonly load: number;
}

export type Part = Mainspring | Gear | EscapeWheel | PalletFork | Balance | Click | Hand | HeartCam | ColumnWheel | Hammer | StopLever | Battery | Crystal | Circuit | Coil | Stator | Rotor;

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

/** 電池・水晶・回路・コイル・ステーター・ローターの組（この順）。angle は、ローターから見て、コイルを置く向き。 */
export interface MotorLink {
  readonly type: 'motor';
  readonly parts: readonly [string, string, string, string, string, string];
  readonly angle: number;
}

export type Connection = Fixed | Mesh | EscapementLink | WindingLink | Slip | StopwatchLink | MotorLink;

/** 形の検査を通った機構。 */
export interface MovementDefinition {
  readonly name: string;
  readonly beatsPerHour: number;
  /** 針の示す初めの時刻（0 時からの秒数） */
  readonly startSeconds: number;
  readonly parts: readonly Part[];
  readonly connections: readonly Connection[];
}

/**
 * JSON の中の場所。項目の名前と、配列の番号（0 から）を、外側から並べたもの。空なら、JSON ぜんたい。
 * `['parts', 3, 'teeth']` は項目、`['parts', 3]` は部品、`['connections', 2]` は接続。
 */
export type Path = readonly (string | number)[];

/** 項目 1 つに入れられる値（`fields.ts` の表） */
export type Rule =
  | { readonly kind: 'integer'; readonly min: number; readonly max: number }
  | { readonly kind: 'between'; readonly min: number; readonly max: number }
  /** min より大きく、max 以下 */
  | { readonly kind: 'above'; readonly min: number; readonly max: number }
  /** 0 以上 360 未満の、向き（度） */
  | { readonly kind: 'angle' }
  /** 決まった値だけ */
  | { readonly kind: 'only'; readonly value: number }
  /** 図の上の場所。数 2 つで、どちらも −most〜most */
  | { readonly kind: 'spot'; readonly most: number }
  | { readonly kind: 'hand' };

/** 値が合わないときに、期待するもの */
export type Expected =
  | Rule
  /** 空でない文字、most 文字まで、使えない文字を含まない文字 */
  | { readonly kind: 'text' }
  | { readonly kind: 'short'; readonly most: number }
  | { readonly kind: 'plain' }
  | { readonly kind: 'time' }
  /** 部品か接続の数の上限 */
  | { readonly kind: 'most'; readonly most: number }
  /** 接続に書く部品の数。named は、名前を付けるだけなら 1 つでもよい、2 つ以上 */
  | { readonly kind: 'ends'; readonly count: number | 'named' }
  /** ほかの項目 field（いまの値は value）より小さく。by があれば、そのぶん以上 */
  | { readonly kind: 'less'; readonly field: 'liftAngle' | 'high'; readonly value: number; readonly by: number | null }
  /** ガンギ車の歯の間隔の半分（度）より小さく */
  | { readonly kind: 'half-pitch'; readonly limit: number }
  /** 360 − liftAngle / 2（度）以下 */
  | { readonly kind: 'free-swing'; readonly limit: number }
  /** クオーツでは、1 秒に 1 回 */
  | { readonly kind: 'quartz-beats' };

/** 部品を決まった順でつなぐ接続の型 */
export type PartSet = 'escapement' | 'winding' | 'stopwatch' | 'motor';
/** 力の道の端 */
export type DriveEnd = 'spring' | 'escape' | 'rotor' | 'minute';

/** 種類のほかに、値を持たないもの */
type Plain<C extends string> = C extends string ? { readonly code: C } : never;
/** 見つかったこと。文は持たず、文を作るのに要る値だけを持つ（AD-46）。文は `src/text/` が作る。 */
export type Problem =
  // 形の検査（parse）
  | Plain<'wrong-format' | 'wrong-version' | 'missing-field' | 'unknown-field' | 'mixed-kinds'>
  | { readonly code: 'wrong-type'; readonly expected: 'movement' | 'list' | 'part' | 'connection' | 'ids' | 'id' }
  | { readonly code: 'unknown-type'; readonly of: 'part' | 'connection' }
  | { readonly code: 'out-of-range'; readonly expected: Expected }
  /** id: 同じ ID の部品、hand: 同じ種類の針、part: 1 つの接続に同じ部品、mesh: 同じ噛み合い、slip: ハートカムが 2 つの軸に */
  | { readonly code: 'duplicate'; readonly of: 'id' | 'slip'; readonly id: string }
  | { readonly code: 'duplicate'; readonly of: 'hand' | 'part' | 'mesh' }
  | { readonly code: 'unknown-part'; readonly id: string }
  | { readonly code: 'not-a-gear'; readonly id: string }
  /** loose: 軸に留められない部品、axis: ハートカムをはめられない部品、ratchet: 角穴車を輪列につないだ */
  | { readonly code: 'wrong-part'; readonly why: 'loose' | 'axis' | 'ratchet'; readonly id: string }
  /** 接続の nth 番目（1 から）の部品の型が違う */
  | { readonly code: 'wrong-part'; readonly why: 'order'; readonly nth: number; readonly expected: Part['type'] }
  /** slip: 摩擦のつながりの 2 つ目がハートカムでない、apart: ハートカムがどこにもはまっていない */
  | { readonly code: 'wrong-part'; readonly why: 'slip' | 'apart' }
  | { readonly code: 'module-mismatch'; readonly modules: readonly [number, number] }
  | { readonly code: 'wrong-count'; readonly of: 'part'; readonly type: Part['type']; readonly count: number; readonly stopwatch: boolean }
  | { readonly code: 'wrong-count'; readonly of: 'connection'; readonly type: PartSet }
  | { readonly code: 'wrong-count'; readonly of: 'hand'; readonly hand: HandKind; readonly stopwatch: boolean }
  | { readonly code: 'not-a-stopwatch'; readonly why: 'hour' | 'start' }
  | { readonly code: 'not-a-stopwatch'; readonly why: 'part'; readonly type: Part['type'] }
  // グラフの計算（compile）
  | Plain<'locked' | 'unsolved-motor' | 'over-turn' | 'no-step' | 'wrong-step'>
  /** hands: 力の届かない針。図に出ない */
  | { readonly code: 'unreached'; readonly hands: readonly HandKind[] }
  | { readonly code: 'two-names'; readonly names: readonly string[] }
  /** gap: 2 通りに決まる位置の差（mm）、allowed: 許す差 */
  | { readonly code: 'misplaced'; readonly gap: number; readonly allowed: number }
  | { readonly code: 'not-driven'; readonly from: DriveEnd; readonly to: DriveEnd }
  /** axis: はめる軸が違う、hand: 針が 1 本でない、unreached: はまる軸に力が届かない */
  | { readonly code: 'wrong-slip'; readonly why: 'axis' | 'hand' | 'unreached' }
  | { readonly code: 'multiple-paths'; readonly from: DriveEnd; readonly to: DriveEnd }
  // 時計としての検査（review.ts と、図に頼るものは画面の figure-check.ts）
  | Plain<'stopwatch-parts' | 'hands-only'>
  /** missing: 分針が無い、unreached: 分針に力が届かない */
  | { readonly code: 'no-minute'; readonly why: 'missing' | 'unreached' }
  | { readonly code: 'too-large'; readonly of: 'parts' | 'connections' | 'teeth'; readonly count: number; readonly most: number }
  /** times: 本来の何倍の速さか。daily: 1 日に進む秒数。12 時間以上ずれるなら null */
  | { readonly code: 'hand-speed'; readonly hand: 'minute'; readonly times: number; readonly daily: number | null }
  /** times: 分針に対して、本来の何倍の速さか。逆に回れば負 */
  | { readonly code: 'hand-speed'; readonly hand: 'hour' | 'second'; readonly times: number }
  /** distance: 分針の軸からの長さ（mm） */
  | { readonly code: 'off-center'; readonly hand: 'hour' | 'second'; readonly distance: number }
  /** 計算の誤差を確かめた範囲（ENG-05）の外。1 時間の振動数 */
  | { readonly code: 'out-of-accuracy'; readonly of: 'beats'; readonly value: number; readonly min: number; readonly max: number }
  /** 同じく、振り角（度）。after: まだ落ち着いていなければ、そこまでに動かしたビートの数 */
  | { readonly code: 'out-of-accuracy'; readonly of: 'amplitude'; readonly value: number; readonly after: number | null; readonly min: number; readonly max: number }
  /** seconds: 動き始めてから、止まるまでの時間（秒）。初めから動かなければ 0。amplitude: 止まる前の振り角（度） */
  | { readonly code: 'stops'; readonly reason: StopReason; readonly seconds: number; readonly amplitude: number }
  /** 途中で止まるかを確かめていない。quality: 振り角の落ち着くまでが長い、long: 動く時間がとても長い */
  | { readonly code: 'unsure'; readonly why: 'quality' | 'long' }
  /** 輪を閉じる噛み合い。teeth: 歯と谷の位置がずれる（shift は歯 1 枚を 1 とした長さ）、level: 2 つの歯車を同じ高さに置けない */
  | { readonly code: 'uneven-mesh'; readonly why: 'teeth'; readonly shift: number }
  | { readonly code: 'uneven-mesh'; readonly why: 'level' };
export type DiagnosticCode = Problem['code'];

export type Diagnostic = Problem & {
  /** error: 誤り、unsupported: 回るが計算できない、warning: 動かせるが気になる点 */
  readonly severity: 'error' | 'unsupported' | 'warning';
  /** 場所。1 つ目が、直すときに見る主な場所で、残りは関わる部品 */
  readonly where: readonly [Path, ...Path[]];
};
