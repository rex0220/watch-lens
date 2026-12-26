import type { HandKind, Rule } from '../engine';

// 「作る」の画面の文（docs/architecture.md 5.22）。英語の辞書（build-en.ts）は、これと同じ形を持つ。検査の文は check-ja.ts にある。

const number = (value: number): string => (Math.abs(value) >= 1000 ? value.toLocaleString('en-US') : String(value));
const HANDS: Readonly<Record<HandKind, string>> = { hour: '時針', minute: '分針', second: '秒針' };

export const buildJa = {
  controls: '機構の操作',
  run: '▶ この機構を動かす',
  /** 動かせないときに、わけへ移るボタン */
  why: '動かせないわけを見る',
  undo: '元に戻す',
  redo: 'やり直す',
  copyFrom: '写すもの',
  copy: '写す',
  /** いま動かしている、自分の機構か共有された機構 */
  running: (name: string) => `いまの機構: ${name}`,
  save: 'ファイルに書き出す',
  load: 'ファイルから読む',

  figure: '時計の図',
  /** 検査を通らない間、図の上に出す */
  stale: '図は、検査を通った、最後の機構です。',
  /** 上に続ける。JSON を読めて、部品の一覧が出ているとき */
  pick: '部品は一覧から選んでください。',
  noFigure: '検査を通ると、ここに図が出ます。',
  edit: '機構の中身',
  tabs: { parts: '部品', json: 'JSON', ask: 'AI に頼む' },

  parts: {
    choose: '変える部品を選ぶ',
    whole: '時計ぜんたい',
    /** 検査の知らせの場所。部品か接続の全部 */
    all: '部品の一覧',
    links: '接続の一覧',
    movement: '機構ぜんたい',
    /** 名前の無い、または型の分からない部品 */
    nth: (n: number) => `${n} 番目の部品`,
    /** 噛み合う相手で呼ぶ歯車の名前 */
    gear: '歯車',
    ratchet: '角穴車',
    meshing: (partners: string) => `${partners}と噛み合う歯車`,
    and: '・',
    /** その軸の歯車どうしを区別しないで呼ぶときの、軸の名前 */
    onAxis: (gear: string, axis: string) => `${gear}（${axis}の軸）`,
    withId: (name: string, id: string) => `${name}〔${id}〕`,
    /** 同じ ID の部品が、ほかにもあるとき */
    sameId: (id: string, n: number) => `${id}、${n} 番目の部品`,
    mesh: (one: string, two: string) => `噛み合い: ${one} → ${two}`,
    /** 決まった部品をつなぐ接続と、同じ軸のつながり */
    connections: { fixed: '同じ軸の部品のつながり', slip: '摩擦のつながり', escapement: 'アンクルとテンプの置き方', winding: 'コハゼの置き方', stopwatch: 'ストップウォッチの組', motor: 'コイルの置き方' } as Readonly<Record<string, string>>,
    link: (n: number) => `${n} 番目の接続`,
    hands: HANDS,
    nothing: '変えられる値は、ありません。',
    /** 部品の中の項目 */
    field: (part: string, field: string) => `${part} › ${field}`,
  },
  fields: {
    name: '機構の名前',
    beatsPerHour: '振動数（1 時間のビート数）',
    start: '初めの時刻（時:分:秒）',
    version: 'JSON の形式の版',
    angle: '向き',
    efficiency: '噛み合いの効率',
    x: '横の位置（右が正）',
    y: '縦の位置（下が正）',
    withUnit: (name: string, unit: string) => `${name}（${unit}）`,
    /** 入れられる範囲 */
    range: (rule: Rule): string => {
      switch (rule.kind) {
        case 'integer':
          return `${number(rule.min)}〜${number(rule.max)} の整数`;
        case 'between':
          return `${number(rule.min)}〜${number(rule.max)}`;
        case 'above':
          return `${number(rule.min)} より大きく ${number(rule.max)} まで`;
        case 'angle':
          return '0 以上 360 未満';
        case 'only':
          return '変えられません';
        case 'spot':
          return `−${number(rule.most)}〜${number(rule.most)}`;
        case 'hand':
          return '';
      }
    },
    startRange: '00:00:00〜23:59:59',
    nameRange: (most: number) => `${most} 文字まで`,
    fixed: '変えられません',
    more: (part: string) => `${part}の歯を 1 枚増やす`,
    fewer: (part: string) => `${part}の歯を 1 枚減らす`,
    /** モジュールを変えると、一緒に変わる歯車の数（自分を含む） */
    together: (count: number) => `噛み合う歯車 ${count} 枚を、一緒に変えます。`,
    /** 角度の測り方 */
    angleNote: { mesh: (one: string, two: string) => `${one}から見て、${two}を置く向き。12 時が 0°、時計回り。`, other: '12 時が 0°、時計回り。' },
    broken: 'JSON を読めないので、欄で変えられません。JSON を直してください。',
    openJson: 'JSON を開く',
    unwritable: 'この値は、JSON で直してください。',
  },
  json: {
    label: '機構 JSON',
    note: '1 つの部品と 1 つの接続を、1 行に書きます。書き換えると、すぐに検査して、欄と図に出します。',
  },
  /** AI に渡す説明の欄。説明そのものは ask-ai-ja.ts */
  ask: {
    note: 'お使いの AI に、機構 JSON を書いてもらうための説明です。コピーして貼ってください。この画面からは、どこにも送りません。',
    steps: [
      '「説明をコピー」を押し、AI の入力欄に貼ります。初めの「お願い:」の下に、作りたい時計や、変えたいところを書きます。',
      '返ってきた JSON をコピーし、「JSON を貼るところを開く」を押して貼ります。いまの作りかけと入れ替わります。「元に戻す」で戻せます。',
      '検査でエラーが出たら、もう一度「説明をコピー」を押して AI に渡します。いまの機構と、検査の結果が入ります。',
    ],
    copy: '説明をコピー',
    copied: 'コピーしました。',
    manual: 'コピーできませんでした。下の文を選んで、コピーしてください。',
    paste: 'JSON を貼るところを開く',
    label: 'AI に渡す説明',
  },

  check: {
    title: '検査',
    ok: '○ 動かせます',
    warned: (count: number) => `△ 動かせます（注意 ${count} 件）`,
    refused: (count: number) => `✕ 動かせません（${count} 件）`,
    unread: '✕ 動かせません（JSON を読めません）',
    /** 検査は通っているが、書きかけの欄がある */
    unfinished: '… 入力の途中なので、まだ動かせません',
    /** 読み上げる、動かせるかどうか */
    able: 'この機構は、動かせます。',
    unable: 'この機構は、動かせません。',
    waiting: '入力の途中なので、まだ動かせません。',
    severity: { error: 'エラー', unsupported: '未対応', warning: '注意' },
    clean: '知らせることは、ありません。',
    list: '検査の結果',
    more: (count: number) => `ほか ${count.toLocaleString('en-US')} 件`,
    related: (names: string) => `関わる所: ${names}`,
    at: (line: number, column: number) => `${line} 行 ${column} 桁`,
    trouble: {
      empty: '何も書かれていません。',
      end: 'JSON の終わりが足りません。閉じる括弧か引用符を確かめてください。',
      syntax: 'JSON の書き方が違います。前後の「,」「:」や引用符、括弧を確かめてください。',
      deep: '入れ子が深すぎます。',
      duplicate: (name: string) => `同じ名前の項目 "${name}" が 2 つあります。`,
      large: (size: string, most: string) => `大きすぎるので、調べられません（${size}）。${most} までにしてください。`,
    },
    center: (hand: string) => `${hand}を中心にそろえる`,
    centered: (hand: string, module: readonly [string, string], gears: string, angle: readonly [string, string]) =>
      `${hand}の軸を、中心にそろえました。${gears}のモジュールを ${module[0]} から ${module[1]} に、噛み合いの向きを ${angle[0]}° から ${angle[1]}° に変えました。`,
  },

  spec: {
    title: '機構の値',
    now: 'いま',
    rows: {
      hour: '時針の 1 回転',
      minute: '分針の 1 回転',
      second: '秒針の 1 回転',
      running: '満巻きから止まるまで',
      unwinding: 'ほどけ切るまで（計算上）',
      amplitude: '満巻きの振り角',
      rate: 'そのときの日差',
      energy: '1 秒に使う電気',
      current: '平均の電流',
    },
    none: '—',
    noHand: '針がありません',
    still: '回りません',
    backwards: (time: string) => `${time}（逆回り）`,
    working: '計算しています…',
    unsure: '確かめていません',
    /** 満巻きでも動き出さない */
    stopped: '動き出しません',
    noRate: '求められません',
    /** まだ落ち着いていない値 */
    unsettled: (value: string, beats: string) => `${value}（${beats} ビート動かした値。まだ変わっています）`,
    differs: '（違う）',
    noBase: '比べるモデルはありません（共有された機構を写したか、写したモデルが分かりません）。',
    otherKind: (name: string) => `写した「${name}」とは、機械式とクオーツの種類が違うので、並べて比べません。`,
  },

  notices: {
    copied: (name: string) => `「${name}」を写しました。前の作りかけには、「元に戻す」で戻せます。`,
    /** 写した・読んだものが、いまの作りかけと同じで、何も変わらなかった */
    same: (name: string) => `「${name}」は、いまの作りかけと同じです。`,
    loaded: (name: string) => `「${name}」を読みました。前の作りかけには、「元に戻す」で戻せます。`,
    tooLarge: (most: string) => `ファイルが大きすぎるので、読みませんでした。${most} までです。`,
    notText: 'ファイルを、UTF-8 の文字として読めませんでした。作りかけは、変えていません。',
    unreadableFile: 'ファイルを読めませんでした。作りかけは、変えていません。',
    failed: 'この変更は、ブラウザーに保存できていません。閉じる前に、ファイルに書き出してください。',
    unreadable: 'ブラウザーに保存してある作りかけを、読めませんでした。消さずに残していますが、ここで値を変えると、新しい作りかけに置き換わります。',
    elsewhere: 'ほかのタブで、作りかけが変わりました。このタブの変更は、いまは保存していません。',
    adopt: '読み込む',
    keep: 'このタブの内容で保存する',
  },
};

export type BuildTexts = typeof buildJa;
