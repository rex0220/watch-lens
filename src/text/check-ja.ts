import type { DiagnosticCode, DriveEnd, Expected, FieldOf, HandKind, Part, PartSet, Problem, StopReason } from '../engine';
import { digits, fixed, longSpan, orLess, shown, span } from './format';
import { ja } from './ja';

// 機構の検査の文（docs/architecture.md 5.22、AD-46）。英語の辞書（check-en.ts）は、これと同じ形を持つ。
// エンジンの診断は値だけを持ち、文は、ここで初めて作る。

/** 診断の種類ごとに、文を作る関数。種類が増えて文が無ければ、型の検査で見つかる */
export type Tell = { readonly [C in DiagnosticCode]: (problem: Extract<Problem, { readonly code: C }>) => string };
/** 部品の型ごとの、項目の名前 */
export type FieldNames = { readonly [T in Part['type']]: Readonly<Record<FieldOf<T>, string>> };

const TYPES: Readonly<Record<Part['type'], string>> = {
  mainspring: 'ゼンマイ',
  gear: '歯車',
  escapement_wheel: 'ガンギ車',
  pallet_fork: 'アンクル',
  balance: 'テンプ',
  click: 'コハゼ',
  hand: '針',
  heart_cam: 'ハートカム',
  column_wheel: 'コラムホイール',
  hammer: 'ハンマー',
  stop_lever: 'テンプを止めるレバー',
  battery: '電池',
  crystal: '水晶',
  circuit: '回路',
  coil: 'コイル',
  stator: 'ステーター',
  rotor: 'ローター',
};
const SETS: Readonly<Record<PartSet, string>> = {
  escapement: 'ガンギ車・アンクル・テンプの組',
  winding: 'ゼンマイ・角穴車・コハゼの組',
  stopwatch: 'コラムホイール・ハンマー・レバーの組',
  motor: '電池・水晶・回路・コイル・ステーター・ローターの組',
};
const ENDS: Readonly<Record<DriveEnd, string>> = { spring: 'ゼンマイ', escape: 'ガンギ車', rotor: 'ローター', minute: '分針' };
const HANDS: Readonly<Record<HandKind, string>> = { hour: '時針', minute: '分針', second: '秒針' };
/** 満巻きの時計が、動き出さないか、ほどけ切る前に止まるわけ */
const STOPS: Readonly<Record<StopReason, string>> = {
  held: 'レバーがテンプを押さえています。',
  'mainspring-empty': 'ゼンマイの巻きが、1 ビートを動かすのに足りません。', // 動き出さないときだけ使う
  'unlock-not-reached': 'テンプの振れが小さく、振り石がアンクルに届きません。',
  'unlock-blocked': 'テンプの勢いが足りず、ツメを歯から外せません。',
  'impulse-incomplete': 'ガンギ車の押す力が足りず、テンプが衝撃の途中で折り返します。',
  'out-of-model': 'この計算では扱えない動きになります（振れが大きすぎて振り石がアンクルの外側に当たる、小さすぎてガンギ車の歯が落ち切る前にテンプが折り返す、など）。',
  'run-down': 'ゼンマイの力が無くなり、テンプの振りもおさまります。',
};
/** 1 日のずれ */
const drift = (seconds: number): string => (Math.abs(seconds) < 0.05 ? '0.1 秒未満' : longSpan(Math.abs(seconds), ja.span, Math.abs(seconds) < 60 ? 1 : 0));

function expectedText(expected: Expected): string {
  switch (expected.kind) {
    case 'integer':
      return `${expected.min} 以上 ${expected.max} 以下の整数にしてください。`;
    case 'between':
      return `${expected.min} 以上 ${expected.max} 以下の数にしてください。`;
    case 'above':
      return `${expected.min} より大きく ${expected.max} 以下の数にしてください。`;
    case 'angle':
      return '0 以上 360 未満の数にしてください。';
    case 'only':
      return `${expected.value} にしてください。`;
    case 'spot':
      return `−${expected.most} 以上 ${expected.most} 以下の数 2 つ（mm）にしてください。`;
    case 'hand':
      return '"hour"・"minute"・"second" のどれかにしてください。';
    case 'text':
      return '空でない文字列にしてください。';
    case 'short':
      return `${expected.most} 文字までにしてください。`;
    case 'plain':
      return '改行などの制御文字、文字の向きを変える文字、壊れた文字は使えません。';
    case 'time':
      return '"時:分:秒" の時刻にしてください。';
    case 'most':
      return `${expected.most} 個までにしてください。`;
    case 'ends':
      return `部品は ${expected.count === 'named' ? '2 つ以上（名前を付けるだけなら 1 つでもよい）' : `${expected.count} つ`}にしてください。`;
    case 'less':
      return `${expected.field}（${expected.value}）より${expected.by === null ? '' : ` ${expected.by} 以上`}小さくしてください。`;
    case 'half-pitch':
      return `ガンギ車の歯の間隔の半分（${expected.limit} 度）より小さくしてください。`;
    case 'free-swing':
      return `360 − liftAngle / 2（${expected.limit} 度）以下にしてください。`;
    case 'quartz-beats':
      return 'クオーツでは、3600（1 秒に 1 回）にしてください。';
  }
}

const tell: Tell = {
  'wrong-format': () => '形式は "watch-lens-movement" にしてください。',
  'wrong-version': () => '読める版は 1 だけです。',
  'wrong-type': ({ expected }) =>
    ({
      movement: '機構の JSON は、オブジェクトにしてください。',
      list: '配列にしてください。',
      part: '部品は、オブジェクトにしてください。',
      connection: '接続は、オブジェクトにしてください。',
      ids: '部品の ID の配列にしてください。',
      id: '部品の ID（空でない文字列）にしてください。',
    })[expected],
  'missing-field': () => '項目がありません。',
  'unknown-field': () => '知らない項目です。',
  'unknown-type': ({ of }) => (of === 'part' ? '知らない部品の型です。' : '知らない接続の型です。'),
  'out-of-range': ({ expected }) => expectedText(expected),
  duplicate: (problem) => {
    switch (problem.of) {
      case 'id':
        return `ID "${shown(problem.id)}" の部品が、2 つ以上あります。`;
      case 'slip':
        return `"${shown(problem.id)}" は、もう別の軸にはまっています。`;
      case 'hand':
        return '同じ種類の針は 1 本までです。';
      case 'part':
        return '同じ部品が 2 回書かれています。';
      case 'mesh':
        return '同じ噛み合いが 2 つあります。';
    }
  },
  'unknown-part': ({ id }) => `"${shown(id)}" という部品はありません。`,
  'not-a-gear': ({ id }) => `"${shown(id)}" は歯車ではありません。`,
  'wrong-part': (problem) => {
    switch (problem.why) {
      case 'loose':
        return `"${shown(problem.id)}" は、軸に留めて一緒に回す部品ではありません。`;
      case 'axis':
        return `"${shown(problem.id)}" は、ハートカムをはめる軸の部品ではありません。`;
      case 'ratchet':
        return `"${shown(problem.id)}" は角穴車なので、輪列の部品とはつなげません。`;
      case 'order':
        // 決まった順でつなぐ組に入る歯車は、角穴車だけ
        return `${problem.nth} つ目は、${problem.expected === 'gear' ? '角穴車' : TYPES[problem.expected]}（${problem.expected}）にしてください。`;
      case 'slip':
        return '2 つ目は、ハートカム（heart_cam）にしてください。';
      case 'apart':
        return 'ハートカムは、摩擦（slip）で軸にはめてください。';
    }
  },
  'module-mismatch': ({ modules: [first, second] }) => `モジュールが違うので噛み合いません（${first} と ${second}）。`,
  'wrong-count': (problem) => {
    switch (problem.of) {
      case 'part':
        return `${problem.stopwatch ? 'ストップウォッチでは、' : ''}${TYPES[problem.type]}（${problem.type}）は ${problem.count} つにしてください。`;
      case 'connection':
        return `${SETS[problem.type]}（${problem.type}）は 1 つにしてください。`;
      case 'hand':
        return `${problem.stopwatch ? 'ストップウォッチ' : 'クオーツ'}には、"${problem.hand}" の針が要ります。`;
    }
  },
  'not-a-stopwatch': (problem) => {
    switch (problem.why) {
      case 'hour':
        return 'ストップウォッチには、"hour" の針は付けられません。';
      case 'start':
        return 'ストップウォッチの初めの時刻は "00:00:00" にしてください。';
      case 'part':
        return `${TYPES[problem.type]}（${problem.type}）は、stopwatch の接続のある機構でだけ使えます。`;
    }
  },
  'mixed-kinds': () => '機械式の部品とクオーツの部品が、混ざっています。どちらかだけにしてください。',
  'two-names': ({ names }) => `1 つの軸に、名前が ${names.length} つあります（${names.map(shown).join('、')}）。`,
  locked: () => '回らない機構です。この噛み合いで、回転の比か向きが、ほかの道と食い違います。',
  misplaced: ({ gap, allowed }) => `軸の位置が合いません。この噛み合いで決まる位置と、ほかの道で決まる位置との差が、許す ${allowed} mm を ${(gap - allowed).toPrecision(2)} mm 超えます。`,
  'not-driven': ({ from, to }) => `${ENDS[from]}と${ENDS[to]}が、つながっていません。`,
  'wrong-slip': ({ why }) =>
    ({
      axis: 'ハートカムは、ほかの部品と一緒に回る軸に、摩擦ではめてください。',
      hand: 'ハートカムの軸には、針を 1 本だけ留めてください。',
      unreached: 'ハートカムのはまる軸に、力が届いていません。',
    })[why],
  'multiple-paths': ({ from, to }) => `未対応の機構です。${ENDS[from]}から${ENDS[to]}へ力の伝わる道が 2 本以上あり、負荷の分かれ方が決まりません。`,
  unreached: ({ hands }) => `力が届かない部品です。${hands.length === 0 ? '' : `${hands.map((hand) => HANDS[hand]).join('と')}は、図に出ません。`}`,
  'unsolved-motor': () =>
    '未対応の機構です。モーターの動きを、決まった刻みで計算すると、エネルギーの収支が合いません。コイルの抵抗とインダクタンス、ローターの慣性・抵抗・重さを見直してください。',
  'over-turn': () => '未対応の機構です。1 回のパルスで、ローターが半回転より多く回るか、逆へ回ります。',
  'no-step': () => 'ふつうのパルスで、ローターが回りません。電池の電圧、パルスの幅、コイル、輪列の重さを見直してください。',
  'wrong-step': () => '向きの逆のパルスで、ローターが回ってしまいます。磁石の止まる強さと向きを見直してください。',
  'stopwatch-parts': () => 'ストップウォッチの部品のある機構は、まだ動かせません。',
  'no-minute': ({ why }) => (why === 'missing' ? '分針がありません。時計の時刻は、分針で読みます。' : '分針に力が届いていないので、時刻を読めません。'),
  'too-large': ({ of, count, most }) => `大きすぎるので、動かせません。${{ parts: '部品の数', connections: '接続の数', teeth: '歯車とガンギ車の歯の合計' }[of]}は ${count.toLocaleString('en-US')} で、${most.toLocaleString('en-US')} までにしてください。`,
  'hand-speed': (problem) => {
    if (problem.hand !== 'minute') {
      const [name, times] = [HANDS[problem.hand], Math.abs(problem.times)];
      const speed = times === 1 ? '' : `分針に対して、本来の ${digits(times, 4)} 倍の速さです。`;
      return problem.times < 0 ? `${name}が、逆に回ります。${speed}` : `${name}が、分針と合いません。${speed}`;
    }
    const { times, daily } = problem;
    return `分針が、1 時間に 1 回転しません。${daily === null ? `本来の ${digits(times, 4)} 倍の速さです。` : `歯車の比だけで、時計は 1 日に ${drift(daily)}${daily > 0 ? '進みます' : '遅れます'}。`}`;
  },
  'off-center': ({ hand, distance }) => `${HANDS[hand]}の軸が、分針の軸から ${orLess(distance, 3, ja.less)} mm ずれています。`,
  'hands-only': () => `時計の針と、日の裏の歯車を、一緒に正しく回せません。「${ja.controls.sync}」では、針だけを合わせます。`,
  'out-of-accuracy': (problem) => {
    const { value, min, max } = problem;
    const swing = (after: number | null): string => (after === null ? `落ち着いた振り角（${fixed(value, 0)}°）` : `${after.toLocaleString('en-US')} ビート動かしたところの振り角（${fixed(value, 0)}°。まだ変わっています）`);
    const [what, unit] = problem.of === 'beats' ? [`振動数（毎時 ${value.toLocaleString('en-US')} 振動）`, ' 振動'] : [swing(problem.after), '°'];
    return `${what}が、計算の誤差を確かめた範囲（${min.toLocaleString('en-US')}〜${max.toLocaleString('en-US')}${unit}）の外です。日差などの値は、目安としてください。`;
  },
  stops: ({ reason, seconds, amplitude }) =>
    `${seconds === 0 ? '満巻きでも、動き出しません。' : `満巻きから ${span(seconds, ja.span)}ほどで、ほどけ切る前に止まります。止まる前の振り角は ${fixed(amplitude, 0)}° です。`}${STOPS[reason]}`,
  unsure: ({ why }) => (why === 'quality' ? 'ほどけ切る前に止まるかは、確かめていません。テンプの Q 値が大きく、振り角が落ち着くまでに長くかかります。' : 'ほどけ切る前に止まるかは、確かめていません。動く時間が、とても長い機構です。'),
  'uneven-mesh': (problem) =>
    problem.why === 'teeth'
      ? `噛み合いの輪が、ちょうど閉じません。この噛み合いで、歯と谷の位置が、歯 1 枚ぶんの ${digits(problem.shift * 100, 2)}% ずれます。本物では組めず、図では歯が重なって見えます。`
      : '噛み合いの輪の中で、この 2 つの歯車を同じ高さに置けません。立体の図では、離れて見えます。',
};

const fields: FieldNames = {
  mainspring: { turns: '満巻きの巻き数', torqueFull: '満巻きのトルク', torqueEmpty: 'ほどけ切ったときのトルク' },
  gear: { teeth: '歯数', module: 'モジュール' },
  escapement_wheel: { teeth: '歯数', diameter: '歯先の直径', inertia: '慣性モーメント（輪列ぶんを含む）' },
  pallet_fork: {
    liftAngle: '解放と衝撃の間のテンプの角度',
    unlockAngle: 'そのうち解放の角度',
    unlockRatio: '解放の抵抗の比',
    drop: '落下の角度',
    efficiency: '衝撃の効率',
    travel: '振れる角度',
  },
  balance: { inertia: '慣性モーメント', quality: 'Q 値', amplitude: '動き始めの振り角' },
  click: {},
  hand: { kind: '針の種類' },
  heart_cam: { low: '谷の半径', high: '山の半径' },
  column_wheel: { columns: '柱の数', diameter: '直径', position: '場所' },
  hammer: { position: '支点の場所', push: '押す向き', nose: 'つめの向き' },
  stop_lever: { position: '支点の場所', nose: 'つめの向き', swing: '振れる角度', kick: 'はじく強さ' },
  battery: { voltage: '電圧', capacity: '容量', diameter: '直径', position: '場所' },
  crystal: {
    frequency: '振動数',
    turnover: 'いちばん速く振れる温度',
    coefficient: '温度による変わり方',
    position: '場所',
    length: '長さ',
    diameter: '太さ',
    angle: '向き',
  },
  circuit: { pulse: 'パルスの幅（水晶の振動の数）', current: 'いつも使う電流', position: '場所', size: '1 辺の長さ' },
  coil: {
    turns: '巻き数',
    resistance: '抵抗',
    inductance: 'インダクタンス',
    coupling: '磁石との結び付き',
    position: '場所',
    length: '長さ',
    diameter: '太さ',
  },
  stator: { detent: '止まりの強さ', rest: '止まる向き' },
  rotor: { inertia: '慣性モーメント', diameter: '直径', drag: '空気と軸の抵抗', load: '輪列の重さ' },
};

export const checkJa = { types: TYPES, sets: SETS, fields, tell };
export type CheckTexts = typeof checkJa;
