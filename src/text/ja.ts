import type { ButtonAction, Dial, Drive, Knob, Lost, Phase, Restored, StopReason } from '../engine';
import type { Turning } from '../explain';

// 画面の文（docs/architecture.md 5.7）。英語の辞書（en.ts）は、これと同じ鍵と引数を持つ。
// 数値は、書き方をそろえるため、文字にしてから渡す。

/** 目盛りの故障で変わる値（explain の Effects） */
export type EffectKey = 'mesh' | 'train' | 'impulse' | 'unlock' | 'friction' | 'stiffness' | 'offset';
/** パルスの記録の印（5.21）。resent は、押し直して回ったもの */
export type PulseMark = 'turned' | 'missed' | 'resent';

/** 1 ビートでの秒針の動き。degrees は、進んだ角度（度） */
export interface HandMove {
  readonly degrees: string;
  /** 反時計回りに回るか（歯車のつなぎ方で決まる。5.22） */
  readonly backwards: boolean;
}
const moves = (hand: HandMove | null): string => (hand === null ? '' : hand.backwards ? `秒針は、逆に ${hand.degrees}° 回ります。` : `秒針は ${hand.degrees}° 進みます。`);

/** 針を合わせるときに、針と一緒に回る歯車 */
export const TURNING_JA: Readonly<Record<Turning, string>> = {
  works: '合わせるときは、筒カナが滑り、日の裏の歯車も針と一緒に回ります（「重ねる」の「分解」で見えます）。',
  cannon: '合わせるときは、筒カナが滑り、針と一緒に回ります。',
  hands: 'この機構では、針だけを合わせ、歯車は回しません。分針と比の合わない針は、合わないままです。',
};

const STOPPED: Readonly<Record<StopReason, string>> = {
  held: 'レバーがテンプの縁を押さえているので、止まっています。',
  'mainspring-empty': 'ゼンマイがほどけきって、止まりました。「1 巻き巻く」で、また動きます。',
  'unlock-not-reached': 'テンプの振れが小さく、振り石がアンクルに届かないので、止まっています。',
  'unlock-blocked': 'テンプの勢いが足りず、ツメを歯から外せないので、止まりました。',
  'impulse-incomplete': 'ガンギ車の押す力が足りず、テンプが衝撃の途中で折り返すので、止まりました。',
  'out-of-model': 'この計算では扱えない動きになるので、止めました（振り石がアンクルの外側に当たる、振りが小さくなってガンギ車の歯が落ち切る前にテンプが折り返す、など）。',
  'run-down': 'ゼンマイの力が無くなり、テンプの振りもおさまったので、止まりました（振り石がアンクルに触れる角度より小さくなったら、おさまったとみなします）。',
};

export const ja = {
  lang: 'ja',
  title: 'Watch Lens — 時計を 1 ビートずつのぞく',
  tagline: 'See inside every tick.',
  language: '言語',
  /** 機構 JSON に書かれた、部品と見本の名前。JSON の名前は日本語なので、そのまま出す */
  name: (written: string) => written,
  less: (least: string) => `${least} 未満`,
  span: {
    seconds: (value: string) => `${value} 秒`,
    minutes: (value: string) => `${value} 分`,
    hours: (value: string) => `${value} 時間`,
    days: (value: string) => `${value} 日`,
  },
  sample: 'モデル',
  /** モデルの一覧の、見出し */
  sampleKinds: { mechanical: '機械式', quartz: 'クオーツ', own: '自分の機構', shared: '共有された機構' },
  /** 自分の機構と共有された機構の、一覧での名前。写したモデルと同じ名前のことが多いので、見分けられるようにする */
  machine: { own: (name: string) => `${name}（自分の機構）`, shared: (name: string) => `${name}（共有された機構）` },
  mode: '画面の種類',
  modes: { learn: '学ぶ', lab: '試す', build: '作る', enjoy: '眺める' },
  layout: '配置',
  layouts: { fit: '1 画面', all: '全部並べる' },
  controls: {
    title: '操作',
    run: '▶ Run',
    pause: '⏸ Pause',
    stepBack: 'Step Back',
    step: 'Step',
    reset: 'Reset',
    speed: '速度',
    speeds: { 1: '実際の速さ', 0.1: '1/10 の速さ', 0.02: '1/50 の速さ', stretch: '引き伸ばす' },
    skip: '進める',
    skips: { 10: '10 秒', 60: '1 分', 600: '10 分', 3600: '1 時間', 21_600: '6 時間', 86_400: '1 日' },
    wind: '1 巻き巻く',
    sync: '実時間',
    syncNote: '針をいまの時刻に合わせ、実際の速さで動かします。',
    catching: '追い付いています…（Pause でやめられます）',
    windRefused: 'これ以上は巻けません。満巻きまで、角穴車の 1 歯ぶんの余裕がありません（ゼンマイがほどけると、また巻けます）。',
    windNoClick: 'コハゼが無いので、巻けません。角穴車を回しても、手を離すとほどけてしまいます。',
    /** 計算できないので、設定を変えなかったか、進めるのをやめた（5.22） */
    refused: {
      pulse: 'この機構では、その設定のときのモーターの動きを計算できません。計算できるところで止めています。',
      train: 'この機構では、輪列が速く回りすぎて、計算できません。計算できるところで止めています。',
    },
    skipping: (percent: number) => `計算しています… ${percent}%（Pause でやめられます）`,
    history: '履歴',
    historyText: (at: number, oldest: number, latest: number) => `記録 ${at}（${oldest}〜${latest}）`,
    latest: '最新へ',
    past: '過去を表示中',
    within: '1 ビートの中',
    withinText: (at: string, whole: string) => `${at} / ${whole} ミリ秒`,
    /** ストップウォッチで、ボタンと取り違えやすい操作の説明 */
    timing: {
      pause: '画面の時間だけを止めます。テンプは止めません。計るのをやめるのは「ストップ」です。',
      reset: 'モデルを初めの状態に戻します。針を 0 に戻すのは「0 に戻す」です。',
      paused: 'Pause で、画面の時間だけを止めています。テンプは押さえていません。計るのをやめるなら「ストップ」を押します。',
    },
    more: 'ほかの操作',
  },
  stage: {
    title: 'いまの段階',
    choose: '段階を選ぶ',
    previous: '前の段階',
    next: '次の段階',
    /** 過去の位置から進めて、前の時計に戻した記録の手前で止まったとき（5.19） */
    takesBack: '履歴では、この後で時計を戻しています。Run か Step で、戻した先の時計に移ります。',
    /** 後の 4 つは、クオーツの段階 */
    names: { rest: '静止', unlock: '解放', impulse: '衝撃', drop: '落下', hold: '静止', count: '数える', drive: '押す', settle: '収まる', redrive: '押し直す' } satisfies Record<Phase, string>,
    /** 読み上げの名前。2 つの「静止」を区別する */
    fullNames: { rest: '解放の前の静止', unlock: '解放', impulse: '衝撃', drop: '落下', hold: '落下の後の静止', count: '数える', drive: '押す', settle: '収まる', redrive: '押し直す' } satisfies Record<Phase, string>,
    /** 引き伸ばしているときの、いまの段階の倍率（QTZ-07） */
    stretched: (times: string) => `実際の約 ${times} 倍に延ばして表示`,
    hurried: (times: string) => `実際の約 ${times} 倍の速さで表示`,
    nearlyReal: 'ほぼ実際の速さで表示',
    real: '実際の速さで表示',
  },
  pallets: { entry: '入りヅメ', exit: '出ヅメ' },
  /** クオーツの場面（5.21）。width と over はミリ秒 */
  pulse: {
    count: (frequency: string, count: string) =>
      `回路が、水晶の振動を数えています。${frequency} 回で 1 秒です（次のパルスまで、この段階の初めから ${count} 回）。コイルに電流は流れず、ローターは、磁石とステーターが引き合う力で止まっています。`,
    drive: (width: string, over: string) =>
      `コイルに ${width} ミリ秒だけ電圧をかけ、ローターを押しています。${over} ミリ秒で、止まっていた向きから 90° の山を越えます。その先は、次に止まる向きへ、磁石の力でも引かれます。`,
    settle: (farthest: string, hand: HandMove | null) =>
      `電池からコイルへの電圧を切りました。コイルには、まだ少しの間、電流が流れます。ローターは ${farthest}° まで行き過ぎ、揺れながら 180° に収まります。${moves(hand)}`,
    /** 計算した結果で選ぶ文（5.21 の表）。角度は、止まっていた向きから */
    coast: (width: string, cut: string) => `コイルに ${width} ミリ秒だけ電圧をかけています。${cut}° まで回ったところで電圧が切れ、その先は、勢いで 90° の山を越えます。`,
    /** 丸めると 90° になるが、まだ越えていないところで切れたとき */
    coastNear: (width: string) => `コイルに ${width} ミリ秒だけ電圧をかけています。90° の山のすぐ手前で電圧が切れ、その先は、勢いで越えます。`,
    short: (width: string, farthest: string) => `コイルに ${width} ミリ秒だけ電圧をかけて、ローターを押しています。けれど、力が足りず、${farthest}° までしか回りません。90° の山は越えられません。`,
    back: (pushed: string) => `パルスの向きが、ローターの向きと合っていません。ローターは逆へ ${pushed}° 押されて、戻ります。`,
    /** 丸めると 180° になるが、わずかに行き過ぎるとき */
    settleSlight: (hand: HandMove | null) =>
      `電池からコイルへの電圧を切りました。コイルには、まだ少しの間、電流が流れます。ローターは 180° をわずかに行き過ぎてから、180° に収まります。${moves(hand)}`,
    settleShort: (hand: HandMove | null) => `電池からコイルへの電圧を切りました。コイルには、まだ少しの間、電流が流れます。ローターは、行き過ぎずに 180° で止まります。${moves(hand)}`,
    /** final は、このビートで、もう押し直さないか */
    fall: (farthest: string, final: boolean) => `電圧を切りました。ローターは ${farthest}° までしか回らず、90° の山を越えられません。元の向きに引き戻されます${final ? '（空振り）' : ''}。`,
    return: (pushed: string, final: boolean) => `電圧を切りました。逆へ ${pushed}° 押されたローターが、元の向きに戻ります${final ? '（空振り）' : ''}。`,
    /** 補正の回路が見る電流。from と until はミリ秒 */
    watched: (from: string, until: string, seen: string, limit: string, turned: boolean) =>
      `回路は、この後の ${from}〜${until} ミリ秒の間に出る、逆向きの電流を見ます。今回は ${seen} で、${limit} を超え${turned ? 'たので、回ったと見なします' : 'ないので、回らなかったと見なします'}。`,
    redrive: (turns: boolean) => `回路が、コイルの電流から、回らなかったと見分けました。同じ向きに、太いパルスを送り直してい${turns ? 'ます。今度は、山を越えます' : 'ますが、それでも回りません'}。`,
    stopped: 'ローターは止まりました。',
    swinging: 'ローターは、まだ揺れています。まもなく止まります。',
    /** second は、秒針があるか */
    stayed: (second: boolean) => `ローターは回らず、${second ? '秒針' : '針'}は元の目盛りのままです。`,
    /** 次のパルス。初めの 2 つは回った後、後の 3 つは空振りの後 */
    next: {
      reversed: '次のパルスは、逆の向きに流します。同じ向きのままでは、押し戻すだけで回りません。',
      same: '次のパルスも同じ向きなので、押し戻すだけで回りません。',
      misaligned: '次のパルスは向きが合わないので、もう 1 回、空振りします。',
      aligned: '次のパルスは、向きが合います。',
      weak: '次のパルスは向きが合いますが、いまの設定では、それでも回りません。',
    },
    /** 1 ビート終えたことと、まとめて進めたこと */
    done: (battery: string, copper: string, load: string) => `1 ビート終わりました。電池から出た ${battery} のうち、${copper} はコイルの熱になり、輪列を回したのは ${load} です。`,
    doneMissed: (battery: string, copper: string, second: boolean) => `1 ビート終わりました。ローターは回らず（空振り）、${second ? '秒針' : '針'}は進みませんでした。電池から出た ${battery} のうち、${copper} はコイルの熱になりました。`,
    doneResent: (times: string) => `パルスを 1 回送り直したので、ふつうの電圧と重さで、細いパルスだけを出すときの ${times} 倍の電気を使いました。`,
    /** count は、空振りの数。秒数と違うとき（分針の速さが違う機構）だけ書く */
    lost: (seconds: string, count: string | null = null) => `針は、空振りで ${seconds} 秒遅れています${count === null ? '' : `（${count} 回ぶん）`}。`,
    skipped: (beats: string, battery: string, used: string) => `${beats} ビート進めました。その間に電池から出た電気は ${battery} で、新しい電池の ${used}% です。`,
    unchanged: '電気の使い方も日差も、変わりません。',
    skippedMissed: (count: string) => `そのうち ${count} 回は空振りでした。`,
    skippedResent: (count: string) => `そのうち ${count} 回は、パルスを送り直しました。`,
  },
  /** クオーツの実験（QTZ-11〜16、5.21）。数値は、どれも文字にしてから渡す */
  trial: {
    title: '実験',
    dials: { battery: '電池の減り', load: '輪列の重さ', temperature: '温度（°C）' } satisfies Record<Dial, string>,
    drive: 'パルスの出し方',
    drives: { wide: '太い', narrow: '細い', checked: '細い＋補正' } satisfies Record<Drive, string>,
    alternate: 'パルスの向き',
    alternates: { on: '1 回ごとに入れ替える', off: '入れ替えない' },
    snag: '次に 1 回だけ引っかける',
    snags: { light: '軽く', strong: '強く' },
    reset: 'ふつうに戻す',
    later: '次のビートから効きます。',
    /** 平均の電流と、新しい電池での持ち */
    compare: (usual: readonly [string, string], now: readonly [string, string]) => `ふつう ${usual[0]}・${usual[1]} → いま ${now[0]}・${now[1]}`,
    provisional: '目盛りと値の対応は、仮の値です。電池の電圧は、時間がたっても変わりません。実物では、ほぼ平らに続き、終わりに急に下がります。',
    /** 変えてある設定の、短い名前 */
    names: {
      level: (name: string, level: string) => `${name} ${level}`,
      battery: '電池の減り',
      load: '輪列の重さ',
      temperature: (celsius: string) => `${celsius}°C`,
      drives: { wide: '太いパルス', narrow: '細いパルス', checked: '細いパルス＋補正' } satisfies Record<Drive, string>,
      same: '向きを入れ替えない',
      snags: { light: '軽い引っかかり', strong: '強い引っかかり' },
    },
    notice: (names: string) => `実験中: ${names}`,
    /** 変えたことの解説（QTZ-16） */
    told: {
      battery: (level: string, voltage: string, usual: string) => `電池の減りを ${level} にしました。電圧は ${voltage} です（ふつうは ${usual}）。`,
      load: (level: string, load: string, usual: string) => `輪列の重さを ${level} にしました。ローターの軸で測った重さは ${load} です（ふつうは ${usual}）。`,
      temperature: (celsius: string, rate: string) => `温度を ${celsius}°C にしました。水晶の振動が変わり、日差は ${rate} になります。回り方は、変わりません。`,
      /** turnover は、いちばん速く振れる温度。温度で変わらない水晶なら null */
      warm: (turnover: string | null) => (turnover === null ? 'この水晶は、温度で変わりません。' : `${turnover}°C から離れると、寒くても暑くても遅れます。`),
      drive: {
        wide: (width: string) => `パルスを、太く（${width} ミリ秒）しました。`,
        narrow: (width: string) => `パルスを、細く（${width} ミリ秒）しました。`,
        checked: (width: string) => `パルスを細く（${width} ミリ秒）し、回らなかったと見分けたら、太いパルスを送り直すようにしました。`,
      } satisfies Record<Drive, unknown>,
      alternate: { on: 'パルスの向きを、1 回ごとに入れ替えるようにしました。', off: 'パルスの向きを、入れ替えないようにしました。' },
      snag: {
        none: '引っかけるのを、取りやめました。',
        light: (added: string) => `次の 1 ビートだけ、輪列を軽く引っかけます。ローターの軸で測った重さが、${added} 増えます。`,
        strong: (added: string) => `次の 1 ビートだけ、輪列を強く引っかけます。ローターの軸で測った重さが、${added} 増えます。`,
      },
      reset: '設定を、すべてふつうに戻しました。',
      keepsLost: (seconds: string, count: string | null = null) => `空振り${count === null ? '' : ` ${count} 回`}で遅れた ${seconds} 秒は、残ります。「実時間」を押すと、合わせられます。`,
      later: 'いまのビートはそのまま続け、次のビートから効きます。',
      /** この後どうなるか */
      outlook: {
        turns: '計算では、この後も 1 秒に 1 回ずつ回ります。',
        saved: '計算では、パルスを 1 回送り直すので、針は遅れません。その後は、送り直さずに回ります。',
        late: (count: string, seconds: string) => `計算では、${count} 回空振りして、針が ${seconds} 秒遅れます。その後は、また 1 秒に 1 回ずつ回ります。`,
        resends: '計算では、初めの細いパルスでは回らず、毎回、太いパルスを送り直して回ります。',
        lateResends: (count: string, seconds: string) => `計算では、${count} 回空振りして、針が ${seconds} 秒遅れます。その後は、毎回、太いパルスを送り直して回ります。`,
        /** each は、1 回の空振りで遅れる秒数 */
        once: (each: string) => `計算では、あと 1 回だけ回り、その後は回りません。針は、1 秒ごとに ${each} 秒ずつ遅れていきます。`,
        onceLate: (count: string, each: string) => `計算では、${count} 回空振りした後に、1 回だけ回り、その後は回りません。針は、1 秒ごとに ${each} 秒ずつ遅れていきます。`,
        never: (each: string) => `計算では、この後は回りません。針は、1 秒ごとに ${each} 秒ずつ遅れていきます。`,
      },
      /** 平均の電流と、新しい電池での持ち。求められなければ null */
      draw: (now: readonly [current: string, years: string | null], usual: readonly [current: string, years: string | null]) =>
        `平均の電流は ${now[0]}${now[1] === null ? '' : `、新しい電池での持ちは ${now[1]}`}です（ふつうの設定では ${[usual[0], ...(usual[1] === null ? [] : [usual[1]])].join('、')}）。`,
      /** どこを見るとよいか */
      look: {
        current: 'モーターの図の、コイルの電流の線に、ふつうのときの線が破線で重なります。',
        uses: '「電気の使い道」で、コイルの熱がどう変わるかを比べられます。',
        way: '「押す」で、ローターがどちらへ動くかを見てください。',
      },
    },
  },
  /** パルスの記録（QTZ-14） */
  record: {
    title: 'パルスの記録',
    marks: { turned: '回った', missed: '空振り', resent: '押し直して回った' } satisfies Record<PulseMark, string>,
    label: (limit: number, counts: Readonly<Record<PulseMark, number>>) => `新しいほうから ${limit} ビートまでの、パルスの記録。回った ${counts.turned}、空振り ${counts.missed}、押し直して回った ${counts.resent}`,
    old: '古い',
    now: '新しい',
    resent: '押し直し',
    resentText: (count: string) => `${count} 回`,
    note: (limit: number) => `1 つの印が 1 ビートで、いまの位置までの ${limit} ビートを出します。押し直しの回数も、この間のものです。針の遅れは、最後に針を合わせてから、空振りで進まなかった秒数です。温度による進み遅れは入れず、日差に出します。`,
  },
  /** いまの場面。holding は歯を止めていたツメ、catching は次の歯を受けるツメ、ms はその段階の長さ */
  scene: {
    /** kicked は、レバーにはじかれて動き出したところか */
    rest: (holding: string, from: string, ms: string, kicked: boolean) =>
      `${kicked ? `レバーにはじかれたテンプが、${from}° のところから` : `テンプが ${from}° の折り返しから`}戻ってきます。ガンギ車は${holding}に止められ、輪列も止まって、針を進めていません。ゼンマイの力は、ガンギ車まで来て待っています。この段階は ${ms} ミリ秒で、振り石がアンクルに触れると終わります。`,
    unlock: (holding: string, work: string, ms: string) =>
      `振り石がアンクルを押し、${holding}をガンギ車の歯から外します。テンプは、この仕事に ${work} 使います。この段階は ${ms} ミリ秒で、歯がツメの斜面を押し始めると終わります。`,
    impulse: (holding: string, work: string, ms: string) =>
      `外れた歯が${holding}の斜面を押し、アンクルを通してテンプを押します。テンプは ${work} もらいます。この段階は ${ms} ミリ秒で、歯がツメを離れると終わります。`,
    drop: (holding: string, catching: string, ms: string) =>
      `歯が${holding}を離れ、輪列がガンギ車を回します。この間、テンプは押されていません。この段階は ${ms} ミリ秒で、次の歯が${catching}に当たると終わります。`,
    hold: (catching: string, to: string, ms: string) => `${catching}が次の歯を受け止め、輪列は止まりました。テンプは振れ続けます。この段階は ${ms} ミリ秒で、テンプが ${to}° に着いて折り返すと終わります。`,
    /** アンクルかコハゼを外した後の 1 件。speed は、ガンギ車の速さ（回転/秒） */
    free: {
      spinning: (speed: readonly [string, string]) => `アンクルが無いので、輪列は止められずに回り、ゼンマイがほどけていきます。ガンギ車の速さは、この間に毎秒 ${speed[0]} → ${speed[1]} 回転です（回るときの抵抗は仮の値）。`,
      empty: 'ゼンマイがほどけきったので、輪列は止まっています。',
      'no-click': 'コハゼが無いので、ゼンマイはほどけきり、輪列を押す力がありません。',
      balance: (from: string, to: string, ms: string) => `テンプは衝撃をもらえず、摩擦だけでしだいに小さく振れます。${from}° の折り返しから、次の折り返しの ${to}° まで、${ms} ミリ秒です。`,
    },
    stopped: STOPPED,
    /** レバーが押さえているときの、次の動き */
    next: {
      start: '「スタート」を押すと、レバーが離れ、テンプをはじいて動き出します。',
      empty: 'ゼンマイがほどけきっているので、「スタート」を押しても動き出しません。先に巻いてください。',
      zero: '「0 に戻す」を押すと、ハンマーが 2 本の針を 0 へ戻します。',
    },
    stoppedNote: '実物のテンプは、この後もしばらく揺れてから止まります。その揺れは計算していないので、最後に折り返した姿で止めています。',
  },
  /** いまの状態になったわけ */
  happening: {
    beat: (gained: string, unlock: string, friction: string, change: string) =>
      `1 ビート終わりました。テンプは衝撃で ${gained} もらい、解放に ${unlock}、摩擦に ${friction} 使いました（差し引き ${change}）。`,
    kicked: (energy: string) => `このビートの初めに、レバーにはじかれて ${energy} もらっています。`,
    freeBeat: (friction: string) => `テンプが次の折り返しに着きました。衝撃は無く、摩擦で ${friction} 失いました。`,
    secondHand: ({ degrees, backwards }: HandMove) => (backwards ? `秒針は、逆に ${degrees}° 回りました。` : `秒針は ${degrees}° 進みました。`),
    /** seconds が null なら、飛ぶ針が無い */
    jumped: (count: string, seconds: string | null) => `この間に、歯の欠けたところで ${count} 回飛び、${seconds === null ? 'ゼンマイが余分にほどけました（針は飛びません）' : `針が ${seconds} 秒ぶん余分に進みました`}。`,
    skip: (beats: string, reserve: readonly [string, string], amplitude: readonly [string, string]) =>
      `${beats} ビート進めました。ゼンマイの残量は ${reserve[0]} → ${reserve[1]} 巻き、振り角は ${amplitude[0]}° → ${amplitude[1]}° になりました。`,
    skipRate: (before: string, after: string) => `日差は ${before} → ${after} 秒/日です。`,
    weakened: 'ゼンマイの力が弱まり、テンプが 1 ビートにもらう仕事が減ったので、振り角も下がりました。',
    wind: (teeth: number, turns: string, reserve: readonly [string, string], torque: readonly [string, string]) =>
      `角穴車を ${teeth} 歯（${turns} 巻き）回して、ゼンマイを巻きました。残量は ${reserve[0]} → ${reserve[1]} 巻き、トルクは ${torque[0]} → ${torque[1]} です。時計の時間は進みません。コハゼが角穴車の歯にかかり、ゼンマイが逆にほどけるのを止めています。`,
    /** turning は、針と一緒に回る歯車、second は、秒針があるか */
    hands: (time: string, turning: Turning, second: boolean) => `針を ${time} に合わせました。${TURNING_JA[turning]}${second ? '秒針も合わせますが、実物のこのしくみではできません。' : ''}`,
    start: (angle: string, energy: string, first: string) =>
      `レバーが離れるときに、${angle}° のところで止まっていたテンプをはじきました。はじいたエネルギーは ${energy}、最初の振り角は ${first}° です（はじく強さは仮の値です）。`,
    softened: 'そのままの強さでは振れすぎるので、はじく強さを弱めています。',
    settling: '振り角が落ち着くまでは、針が少し進んだり遅れたりします。',
    startEmpty: 'レバーは離れましたが、ゼンマイがほどけきっているので、動き出しません。',
    stop: (stage: string, angle: string, moving: string, kept: string) =>
      `${stage}の途中、${angle}° のところで、レバーがテンプの縁を押さえました。止めた動きのエネルギーは ${moving}、ヒゲゼンマイに残ったエネルギーは ${kept} です。`,
    stopTurned: (angle: string, kept: string) => `折り返しの ${angle}° で、レバーがテンプの縁を押さえました。ヒゲゼンマイに残ったエネルギーは ${kept} です。`,
    measured: (time: string) => `計った時間（針の読み）は ${time} です。`,
    betweenMarks: '衝撃の途中で止めたので、秒針は目盛りの間にあります。',
    offMarks: '前に、衝撃の途中で止めて 0 に戻したので、秒針は目盛りの間にあります。',
    zero: (second: string, minute: string) =>
      `ハンマーが 2 つのハートカムを押して、秒針を${second}、分針を${minute} 回し、0 に戻しました。針は摩擦ではまっているだけなので、輪列とテンプは動いていません。時計の時間も進みません。`,
    /** clockwise が null なら、回っていない */
    turned: (degrees: string, clockwise: boolean | null) => `${clockwise === null ? '' : clockwise ? '時計回りに' : '反時計回りに'} ${degrees}°`,
    /** 故障を変えたこと（LAB-11）。何を変えたか、の後に、どこを見るとよいか */
    fault: {
      /** set は、機構の何が変わったか。up と down は、落ち着いたときに、前の目盛りよりどちらへ動くか（付録 C.16 で確かめた向き） */
      knobs: {
        trainOil: {
          set: (level: number, value: Readonly<Record<EffectKey, string>>) => `輪列の油切れを ${level} にしました。噛み合い 1 つごとに力が ${value.mesh} 倍に減り、ガンギ車に届く力は、油のあるときの ${value.train} 倍です。`,
          up: 'テンプのもらう仕事が減るので、落ち着くと、振り角が小さくなります。日差は、振り角が大きいうちはあまり変わらず、小さくなるほど、遅れる向きに動きます。',
          down: (was: number) => `前の ${was} より弱いので、落ち着くと、振り角は ${was} のときより大きくなります。`,
        },
        palletOil: {
          set: (level: number, value: Readonly<Record<EffectKey, string>>) => `ツメの油切れを ${level} にしました。衝撃の効率が ${value.impulse} 倍、解放の抵抗が ${value.unlock} 倍です。`,
          up: '落ち着くと、振り角が小さくなり、日差は遅れる向きに動きます。強くすると、ツメを歯から外せなくなって止まります。',
          down: (was: number) => `前の ${was} より弱いので、落ち着くと、振り角は ${was} のときより大きくなり、日差は進む向きに動きます。`,
        },
        balanceOil: {
          set: (level: number, value: Readonly<Record<EffectKey, string>>) => `テンプの軸の油切れを ${level} にしました。摩擦が ${value.friction} 倍です。`,
          up: 'もらう仕事はほとんど変わらないので、使う仕事がそれと同じになるところまで振り角が小さくなり、日差は遅れる向きに動きます。もらう仕事が減る「輪列の油切れ」と、「エネルギー」の表で比べられます。',
          down: (was: number) => `前の ${was} より弱いので、落ち着くと、振り角は ${was} のときより大きくなり、日差は進む向きに動きます。`,
        },
        magnet: {
          set: (level: number, value: Readonly<Record<EffectKey, string>>) => `ヒゲゼンマイの磁気帯びを ${level} にしました。巻きがくっついて、効く長さが短くなり、ヒゲゼンマイの強さが ${value.stiffness} 倍です。`,
          up: '振り角はほとんど変わらずに、日差が大きく進む向きに動きます。',
          down: (was: number) => `前の ${was} より弱いので、日差は遅れる向きに動きます。振り角は、ほとんど変わりません。`,
        },
        beatError: {
          set: (level: number, value: Readonly<Record<EffectKey, string>>) => `片振りを ${level} にしました。アンクルの中心が、テンプのつり合う位置から ${value.offset}° ずれています。`,
          up: '振り角は変わらず、日差も、振り角が小さくなければほとんど変わりません。チクとタクの間隔がそろわなくなり、タイムグラファーの点の列が 2 本に分かれます。',
          down: (was: number) => `前の ${was} より弱いので、チクとタクの間隔のずれは小さくなり、タイムグラファーの 2 本の点の列が近づきます。`,
        },
      } satisfies Record<Knob, unknown>,
      removed: (name: string) => `「${name}」を 0 に戻しました。`,
      /** 止まっているときと、衝撃をもらっていないとき */
      still: 'いまは止まっているので、振り角も日差も動きません。',
      noImpulse: 'テンプは衝撃をもらっていないので、日差は出ません。',
      /** every が null なら、いつもの送りでないので、間隔は決まらない */
      tooth: (gear: string, every: string | null) => `${gear}の歯を 1 枚欠きました。欠けたところに来るたびに${every === null ? '' : `（約 ${every}ごと）`}、香箱の側が 1 歯ぶん飛びます。`,
      jumpingHands: (hands: string, seconds: string) => `飛ぶのは${hands}で、1 回に ${seconds} 秒ぶん進みます。`,
      unheard: 'チクタクの音は変わらないので、タイムグラファーでは分かりません。「針の飛び」と時計の時刻を見てください。',
      noHands: '針は飛びませんが、ゼンマイが余分にほどけるので、動く時間が短くなります。',
      trainStill: '輪列が止まっているので、いまは飛びません。',
      fork: {
        removed: 'アンクルを外しました。',
        spinning: '歯を止めるものが無いので、輪列が回り続け、ゼンマイがほどけます。',
        empty: 'ゼンマイがほどけきっているので、輪列は回りません。',
        'no-click': 'ゼンマイの力はもう無いので、輪列は回り出しません。',
        caution: '実物では、ゼンマイを巻いたままアンクルを外すと部品を傷めるおそれがあるので、先にゼンマイをほどきます。',
      },
      click: {
        removed: 'コハゼを外しました。',
        unwound: 'ゼンマイが一気にほどけ、角穴車が戻りました。',
        empty: 'ゼンマイは、もうほどけきっていました。巻くことも、できなくなりました。',
      },
      /** 値が無ければ「—」 */
      compare: (before: readonly [amplitude: string, rate: string], after: readonly [amplitude: string, rate: string]) =>
        `故障の前の振り角は ${before[0]}、日差は ${before[1]} でした。いまは ${after[0]} と ${after[1]} です。`,
      settling: '落ち着くまでは、値が動くことがあります。',
      sound: '故障は、すべて無くなりました。',
    },
    /** 前の時計に戻したこと（5.19）。戻る先は、外した瞬間とは限らないので、「直前」とは書かない */
    restore: {
      back: {
        fork: 'アンクルを外す前の時計に戻しました。',
        click: 'コハゼを外す前の時計に戻しました。',
        tooth: '歯を欠く前の時計に戻しました。',
        all: '故障を入れる前の時計に戻しました。',
      } satisfies Record<Restored, string>,
      others: { knobs: 'ほかの故障は、いまの強さでかけ直しました。', parts: 'ほかの故障は、かけ直しました。' },
      compare: (before: readonly [amplitude: string, rate: string], after: readonly [amplitude: string, rate: string]) =>
        `戻す前の振り角は ${before[0]}、日差は ${before[1]} でした。いまは ${after[0]} と ${after[1]} です。`,
    },
    open: (name: string, beat: string) => `共有された URL から、${name}の ${beat} ビート目の状態を開きました。`,
  },
  watch: {
    heading: (movement: string) => `時計（${movement}）`,
    view: '見え方',
    views: { skeleton: '重ねる', train: '輪列', dial: '文字盤', escapement: '脱進機', both: '文字盤と脱進機' },
    labels: {
      skeleton: '時計の図。輪列に、文字盤の目盛りと針を重ねる。香箱からガンギ車まで、力の伝わる歯車を色で示す',
      train: '輪列の図。香箱からガンギ車まで、力の伝わる歯車を色で示す',
      dial: '文字盤と針の図',
    },
    layersLabel: '図に出すもの',
    layers: { main: '表輪列', escapement: '脱進機', motor: 'モーター', power: '電池と回路', motion: '日の裏', control: 'ボタンのしくみ', winding: '巻き上げ', force: '力の道', names: '名前', sizes: '寸法' },
    side: '文字盤の側から見た図です。裏ぶたの側から見た輪列とは、左右が逆になります。',
    stance: '見る向き',
    stances: { front: '正面', solid: '立体', spread: '分解' },
    stanceLabels: {
      front: '時計を正面から見た図',
      solid: '時計を斜めから見た図。歯車の重なる順と、軸でつながる歯車が分かる',
      spread: '時計を斜めから見て、層の間を広げた図。噛み合う歯車は、同じ層に並ぶ',
    },
    orbit: {
      open: '図の向き',
      yaw: '左右',
      pitch: '上下',
      gap: '離す',
      degrees: (value: string) => `${value}°`,
      flip: '裏から',
      reset: '向きを戻す',
      hint: '図を引いても回せます。',
      sides: { front: '文字盤の側から見た図です。', back: '裏ぶたの側から見た図です。' },
      model: '層の高さと部品の厚みは、噛み合う順に並べた模式で、実物の寸法ではありません。角穴車は、実物では裏ぶたの側にあるものが多いです。',
      control: 'ストップウォッチのボタンのしくみも、実物では裏ぶたの側にあるものが多いです。',
    },
  },
  /** 「1 画面」の、図と値の欄 */
  fit: {
    figures: '図',
    figure: '大きく見る図',
    figureNames: { both: '並べる', watch: '時計', escapement: '脱進機' },
    values: '値',
    value: '出す値',
    valueNames: { part: '部品の値', force: '力の通り道', energy: 'エネルギー', meters: '計測' },
  },
  winding: { ratchet: '角穴車', click: 'コハゼ' },
  /** クオーツの、電気の部品とモーター（5.21） */
  motor: {
    title: 'モーターと回路',
    label: 'モーターの拡大図。水晶、2 で割る回路の 15 段の灯り、コイル、ステーター、ローター',
    names: { battery: '電池', crystal: '水晶', circuit: '回路', coil: 'コイル', stator: 'ステーター' },
    rotor: 'ローター',
    /** 図の中の短い文字 */
    vibrations: (count: string) => `毎秒 ${count} 回`,
    stages: (count: number) => `2 で割る ${count} 段`,
    perSecond: '1 秒に 1 回',
    current: (value: string) => `電流 ${value}`,
    turned: (degrees: string) => `${degrees}° 回った`,
    wave: 'コイルの電流（µA）',
    waveUp: '上が、このパルスの向き',
    solid: '実線 このパルス',
    dashed: '破線 逆向きのとき（空振り）',
    dashedUsual: '破線 ふつうのとき',
    noDashed: 'ふつうのときは計算できません',
    /** 補正の回路が、回ったかを見ている時間 */
    watching: '見分ける',
    milliseconds: (value: string) => `${value} ms`,
    dialNote: (count: string) => `${count} Hz`,
    lampNote: '灯りは、数えた数を 2 進で表したものです。塗ったものが 1、枠だけが 0、斜線は、速すぎて見分けられない段です。',
  },
  /** ストップウォッチのボタンと、そのしくみ */
  button: {
    column: 'コラムホイール',
    hammer: 'ハンマー',
    lever: 'レバー',
    actions: { start: 'スタート', stop: 'ストップ', zero: '0 に戻す' } satisfies Record<ButtonAction, string>,
    notes: {
      start: 'レバーを離してテンプをはじき、計り始めます。画面の時間も動き出します。',
      stop: 'レバーでテンプを押さえて、計るのをやめます。Pause は画面の時間を止めるだけで、テンプは止めません。',
      zero: 'ハンマーで 2 本の針を 0 へ戻します。Reset は、モデルを初めの状態に戻す、別の操作です。',
    } satisfies Record<ButtonAction, string>,
  },
  escapement: {
    title: '脱進機とテンプ',
    label: '脱進機の拡大図。ガンギ車、アンクル、テンプ、ヒゲゼンマイ',
    wheel: 'ガンギ車',
    fork: 'アンクル',
    balance: 'テンプ',
    hairspring: 'ヒゲゼンマイ',
    jewel: '振り石',
    /** 図の中の短い名前 */
    pallets: { entry: '入りヅメ', exit: '出ヅメ' },
  },
  meters: {
    title: '計測',
    time: '時計の時刻',
    ahead: '実時間との差',
    aheadText: (value: string) => `${value} 秒`,
    aheadNote: '合わせてからの進み（＋）と遅れ（−）',
    elapsed: (time: string) => `動き始めから ${time}`,
    /** 故障のあるときだけ出す */
    faults: '故障',
    faultsText: (count: number) => `あり（${count} つ）`,
    /** 実験の設定を変えてあるときと、空振りで針が遅れているときだけ出す（5.21） */
    trial: '実験',
    lost: '針の遅れ',
    lostText: (seconds: string, count: string | null = null) => `${seconds} 秒${count === null ? '' : `（${count} 回）`}`,
    lostNote: '針を合わせてから、空振りのぶん',
    amplitude: '振り角',
    rate: '日差',
    rateText: (value: string) => `${value} 秒/日`,
    rateNote: 'いまのビートの長さから',
    /** 分針が 1 時間に 1 回転しない機構だけに出す（5.22）。日差とは、足し合わせられない */
    gears: '歯車の比によるずれ',
    /** 1 日に 12 時間以上ずれるとき */
    gearsTimes: (times: string) => `${times} 倍の速さ`,
    gearsNote: 'テンプが正確なときの、分針のずれ',
    /** 片振りがあると、長いビートと短いビートが交互に来る */
    ratePairNote: 'いまと次のビートの、平均の長さから',
    reserve: 'ゼンマイの残量',
    reserveText: (left: string, full: number) => `${left} / ${full} 巻き`,
    beats: 'ビート数',
    /** クオーツ */
    rateMonth: (value: string, celsius: string) => `30 日で ${value} 秒。水晶の振動数から（${celsius}°C）`,
    voltage: '電池の電圧',
    average: '平均の電流',
    averageNote: 'いまの 1 ビートから',
    life: '新しい電池での持ち',
    lifeText: (years: string) => `${years} 年`,
    lifeNote: 'この電流が続いた場合の計算',
    beatsNote: (perHour: string) => `${perHour} 振動/時`,
    /** ストップウォッチ */
    measured: '計った時間',
    measuredNote: '針の読み',
    ran: 'テンプの動いていた時間',
    ranNote: '0 に戻してから',
    difference: '計った時間の差',
    differenceText: (value: string) => `${value} 秒`,
    differenceNote: (ticking: string, rate: string) => `針のきざみのぶん ${ticking} 秒、テンプの進み・遅れ ${rate} 秒（どれも丸めた値）`,
    none: '—',
  },
  energy: {
    title: 'テンプのエネルギー（いまの 1 ビート）',
    kick: 'はじかれて得たエネルギー',
    impulse: '衝撃で得た仕事',
    unlock: '解放に使った仕事',
    friction: '摩擦の損失',
    change: 'テンプのエネルギーの増減',
    /** ratio が null なら、比べる仕事が無い */
    residual: (ratio: string | null, kicked: boolean) => `表示は丸めているので、最後の桁は合わないことがあります。${ratio === null ? '' : `丸める前の値の差は、${kicked ? 'はじかれたエネルギーと衝撃の仕事の和' : '衝撃の仕事'}の ${ratio} 倍（計算の誤差）です。`}摩擦は差し引きでなく、動きから別に求めています。`,
    stopped: '止まっているので、出入りはありません。',
    /** クオーツの、電気の使い道（QTZ-04） */
    battery: '電池から出た電気',
    copper: 'コイルの熱',
    drag: '空気と軸の抵抗',
    load: '輪列を回した仕事',
    circuit: '回路が使った電気',
    remainder: (ratio: string) => `表示は丸めているので、最後の桁は合わないことがあります。丸める前の合計の差は、電池から出た電気の ${ratio} 倍（止まる向きにそろえるときに捨てるぶんと、計算の誤差）です。`,
  },
  /** 選んだ部品の値 */
  part: {
    title: '部品の値',
    choose: '部品を選ぶ',
    hint: '図の部品を押すか、上の名前を選ぶと、歯数や速さなどの値が出ます。図には、直径と中心距離を書き込みます。',
    clear: '選ぶのをやめる',
    teeth: (count: number) => `${count} 歯`,
    partner: (name: string, teeth: number) => `${name}（${teeth} 歯）`,
    columns: { teeth: '歯数', module: 'モジュール', diameter: '直径', partner: '噛み合う相手', ratio: '歯数の比', distance: '中心距離' },
    gearNote: '直径は、歯の噛み合うところで測ったもの（歯数 × モジュール）です。',
    direction: (clockwise: boolean): string => (clockwise ? '時計回り' : '反時計回り'),
    hands: { hour: '時針', minute: '分針', second: '秒針' },
    /** 二番車の軸にはまった筒カナに付く針（5.20） */
    onCannon: (hand: string) => `${hand}（筒カナに付く）`,
    and: '、',
    labels: {
      turn: '1 回転',
      speed: '平均の速さ',
      /** アンクルかコハゼを外した後 */
      speedNow: 'いまの速さ',
      torque: 'トルク',
      hands: '付いている針',
      full: '満巻き',
      left: '残り',
      winding: '巻くときの向き',
      tooth: '1 歯巻くと動く時間',
      stops: '止めている向き',
      wheel: '歯',
      perBeat: '1 ビートに回る角度',
      drop: 'そのうち落下の角度',
      travel: '振れる角度',
      unlock: '解放の間のテンプの角度',
      impulse: '衝撃の間のテンプの角度',
      efficiency: '衝撃の効率',
      frequency: '振動数',
      amplitude: '振り角',
      fastest: 'いちばん速いとき',
      inertia: '慣性モーメント',
      quality: 'Q 値',
      stiffness: 'ヒゲゼンマイの強さ',
      columns: '柱',
      pushes: '押した回数',
      step: '1 回押すと回る角度',
      now: 'いま',
      kick: 'はじく強さ',
      carrier: '摩擦ではまっている相手',
      /** クオーツ */
      voltage: '電圧',
      capacity: '容量',
      average: '平均の電流',
      life: '新しい電池での持ち',
      diameter: '直径',
      vibration: '振動数',
      turnover: 'いちばん速く振れる温度',
      coefficient: '温度による変わり方',
      daily: '日差',
      pulse: 'パルスの幅',
      stages: '2 で割る段の数',
      idle: 'いつも使う電流',
      windings: '巻き数',
      resistance: '抵抗',
      inductance: 'インダクタンス',
      coupling: '磁石との結び付き',
      currentNow: 'いまの電流',
      detent: '止まりの強さ',
      rest: '止まる向き',
      turned: 'このビートで回った角度',
      rotorDrag: '空気と軸の抵抗',
      rotorLoad: '輪列の重さ',
    },
    /** 値の出どころ（GEN-04） */
    source: { data: (value: string) => `${value}（資料）`, estimate: (value: string) => `${value}（見積もり）`, assumed: (value: string) => `${value}（仮）` },
    restAngle: (degrees: string) => `コイルの磁力の向きから ${degrees}°`,
    pulseWidth: (ms: string, count: string) => `${ms} ミリ秒（水晶の ${count} 回ぶん）`,
    /** その温度での日差 */
    dailyAt: (rate: string, celsius: string) => `${rate}（${celsius}°C）`,
    /** 実験で変えた値と、ふつうの値 */
    changed: (value: string, usual: string) => `${value}（ふつうは ${usual}）`,
    turn: (time: string, direction: string) => `${time}（${direction}）`,
    reserve: (turns: string, time: string) => `${turns} 巻き（${time}）`,
    wheel: (teeth: number, diameter: string) => `${teeth} 歯、歯先の直径 ${diameter}`,
    frequency: (perHour: string, hertz: string) => `${perHour} 振動/時（${hertz} Hz）`,
    columnCount: (count: number) => `${count} 本`,
    pushCount: (count: string) => `${count} 回`,
    hammer: { pressing: '2 つのハートカムを押している', lifted: 'ハートカムから離れている' },
    lever: { pressing: 'テンプの縁を押さえている', lifted: 'テンプから離れている' },
    kick: (degrees: string) => `摩擦が無ければ ${degrees}° 振れる勢い（仮の値）`,
    notes: {
      ratchet: '香箱の軸に付いていて、巻くときだけ回ります。トルクは、ゼンマイが軸をほどこうとする力です。',
      click: '角穴車の歯にかかり、ゼンマイが逆にほどけるのを止めています。歯に当たる向きと支点を計算に入れていないので、コハゼにかかる力は求めていません。',
      fork: '効率は、ガンギ車が衝撃でした仕事のうち、テンプに届く割合です。この計算では、途中の損失をここにまとめています。',
      balance: 'ヒゲゼンマイの強さは、慣性モーメントと振動数から求めた値です。Q 値が大きいほど、振動が減りにくくなります。',
      outside: '日の裏は、針の重さと摩擦を考えていないので、トルクがありません。',
      /** アンクルかコハゼを外した時計の、日の裏に付ける（5.20） */
      driven: 'いまの速さに、針を合わせるために回す動きは入れていません。',
      counter: '30 分計は、針の重さと摩擦を考えていないので、トルクがありません。',
      column: 'ボタンを押すたびに、歯 1 つぶん回ります。つめは、柱に乗ると持ち上がり、柱の間に来ると落ちます。次の動きは、この向きだけで決まります。',
      hammer: '2 つの平らな面で、2 つのハートカムを同時に押します。ハートカムは、どの向きから押されても、谷が面を向くまで回ります。',
      lever: 'テンプの縁を押さえて止め、離れるときにテンプをはじきます。はじかないと、止めた位置によっては動き出せません。はじく強さは、実機の値ではなく、仮の値です。',
      /** 故障があるとき、機構の値に付ける */
      healthy: '1 回転の時間は、故障の無いときの値です。',
      healthyBarrel: '1 回転と満巻きの時間は、故障の無いときの値です。',
      magnetized: 'ヒゲゼンマイの強さには、磁気帯びで強くなったぶんも入っています。振動数は、故障の無いときの値です。Q 値が大きいほど、振動が減りにくくなります。',
      ratchetFree: '香箱の軸に付いています。コハゼが無いので、巻いてもゼンマイがすぐに逆にほどけ、巻けません。',
      /** button は、戻すボタンの名前 */
      removed: (button: string) => `外してあります。「${button}」で、外す前の時計に戻ります。`,
      /** 故障の前の時計が書かれていない URL から、開いたとき */
      removedForGood: '開いた URL に、外す前の時計が書かれていないので、この部品は戻せません。「故障の無い時計を開く」で始め直します。',
      /** クオーツ */
      battery: '持ちは、この電流が続いた場合の、新しい電池での計算です。いまの電池の残りではありません。電圧は、時間がたっても変わらないものとし、電池の中の抵抗は入れていません。電圧は「試す」で下げられます。',
      /** turnover は、いちばん速く振れる温度。温度で変わらない水晶なら null */
      crystal: (turnover: string | null) =>
        `この振動が、時計の拍になります。${turnover === null ? '変わり方が 0 なので、温度で進み遅れは変わりません。' : `${turnover}°C でちょうど合うように調整した時計とし、そこから離れると、寒くても暑くても遅れます。`}温度は「試す」で変えられます。`,
      circuit: '水晶の振動を 2 で割ることを 15 回くり返し、1 秒に 1 回にします。ふつうは、そのたびに、コイルへ流す向きを入れ替えます。入れ替えないようにも、「試す」でできます。',
      coil: '電流を流すと磁力が出て、ステーターを通ってローターに届きます。インダクタンスは、実物では鉄心の磁気の飽和で変わりますが、この計算では一定としています。',
      stator: 'コイルの磁力をローターへ導きます。電流の無いときは、ローターの磁石と引き合って、決まった 2 つの向きのどちらかに止めます。止まる向きが、コイルの磁力の向きから傾いているので、回る向きが決まります。',
      rotor: '2 極の磁石に、カナ（小さい歯車）が付いています。1 秒に半回転します。時計の図では、白い丸のある側が N 極です。',
      quartzTrain: 'トルクは、ローターの軸で決めた輪列の重さを、歯数の比と噛み合いの効率（仮の値）で直したものです。先の軸ほど、遅く、強くなります。',
      sources: '（資料）は資料の値、（見積もり）は寸法からの見積もり、（仮）は桁を合わせた仮の値です。',
      heart: '針とハートカムの付いた軸です。輪列の軸に摩擦ではまっていて、ふだんは一緒に回り、ハンマーに押されると、この軸だけが回ります。摩擦の大きさは、この計算では求めていません。',
    },
  },
  parts: {
    title: '力の通り道と、部品の動き',
    note: '香箱からテンプへ、上から順に力が伝わります',
    columns: { name: '部品', state: 'いま', torque: 'トルク', angle: '角度', speed: '速さ' },
    states: { turning: '動いている', pushing: '押して待つ', still: '止まっている', removed: '外した' },
    outside: (from: string) => `日の裏（${from}から分かれて、針を動かします）`,
    counter: (from: string) => `30 分計と針（${from}から分かれて、2 本の針を動かします）`,
    perMinute: (value: string) => `${value} 回転/分`,
    perSecond: (value: string) => `${value} °/秒`,
    speedNote: '歯車の角度と速さは時計回りが正で、速さは公称の振動数での平均です。アンクルとテンプはガンギ車の回る向きが正で、速さはこの瞬間の値です。アンクルのトルクは、この計算では求めていません。',
    /** アンクルかコハゼを外した後 */
    speedNowNote: '歯車の角度と速さは時計回りが正で、アンクルとテンプはガンギ車の回る向きが正です。速さは、どれもこの瞬間の値で、針を合わせるために回す動きは入れていません。',
  },
  /** 「試す」（LAB-01〜12）。数値は、どれも文字にしてから渡す */
  lab: {
    faults: '故障',
    knobs: { trainOil: '油切れ: 輪列', palletOil: '油切れ: ツメ', balanceOil: '油切れ: テンプの軸', magnet: 'ヒゲの磁気帯び', beatError: '片振り' } satisfies Record<Knob, string>,
    /** 目盛りの横に出す、何が変わったか */
    effects: {
      none: 'なし',
      trainOil: (value: Readonly<Record<EffectKey, string>>) => `届く力 ${value.train} 倍`,
      palletOil: (value: Readonly<Record<EffectKey, string>>) => `衝撃 ${value.impulse} 倍`,
      balanceOil: (value: Readonly<Record<EffectKey, string>>) => `摩擦 ${value.friction} 倍`,
      magnet: (value: Readonly<Record<EffectKey, string>>) => `強さ ${value.stiffness} 倍`,
      beatError: (value: Readonly<Record<EffectKey, string>>) => `中心が ${value.offset}° ずれ`,
    },
    parts: '部品',
    remove: { fork: 'アンクルを外す', click: 'コハゼを外す' },
    /** 外した部品の短い名前。戻せないときは、ボタンにも出す */
    removed: { fork: 'アンクルなし', click: 'コハゼなし' },
    restore: { fork: 'アンクルを戻す', click: 'コハゼを戻す', tooth: '歯を戻す' } satisfies Record<Lost, string>,
    gear: '歯を欠く歯車',
    breakTooth: '歯を 1 枚欠く',
    broken: (gear: string) => `${gear}の歯欠け`,
    leave: '故障の前へ戻る',
    renew: '故障の無い時計を開く',
    renewNote: '開いた URL に、故障を入れる前の時計が書かれていないので、同じモデルを、満巻きの初めの状態で開きます。',
    /** 振り角と日差。前の値が分からなければ「—」 */
    compare: (before: readonly [string, string], after: readonly [string, string]) => `故障の前 ${before[0]}・${before[1]} → いま ${after[0]}・${after[1]}`,
    settling: '（落ち着くまで動く）',
    provisional: '効き目の強さは、仮の値です。「戻す」は、部品を外す前の時計に戻します。',
    level: (name: string, level: number) => `${name} ${level}`,
    /** 読み上げる、つまみの値 */
    valueText: (level: number, effect: string) => `${level}、${effect}`,
    /** 外した部品の名前 */
    withoutPart: (name: string) => `${name}（外した）`,
    barred: '故障の実験は、時計でできます。ストップウォッチには、故障を入れられません。',
    notice: (faults: string) => `故障あり: ${faults}`,
    open: '「試す」で見る',
    whirl: (list: string) => `速すぎて歯を描けない歯車（実際の速さ、毎秒の回転数）: ${list}`,
    values: '計測と値',
    value: '出す値',
    valueNames: { sound: '音', energy: 'エネルギー', part: '部品の値' },
  },
  timegrapher: {
    title: 'タイムグラファー',
    rate: '日差（音）',
    amplitude: '振り角（音）',
    degrees: (value: string) => `${value}°`,
    beatError: '片振り',
    milliseconds: (value: string) => `${value} ms`,
    jumps: '針の飛び',
    noJumps: 'なし',
    jumpsText: (count: string, seconds: string | null) => (seconds === null ? `${count} 回（針は飛ばない）` : `${count} 回、${seconds} 秒`),
    silence: {
      start: 'まだ 3 ビートの音がそろっていません。',
      changed: '故障を変えたか、時計を戻したか、巻いた直後です。3 ビートの音がそろうと、値が出ます。',
      stopped: '止まっているので、音がしません。',
      'no-standard': '満巻きでも動き出さない機構なので、器械に入れる値（音の間にテンプの振れる角度）が決まらず、測れません。',
      'no-fork': 'アンクルが無いので、音がしません。',
      'no-click': '輪列を押す力が無いので、音がしません。',
    },
    chart: (seconds: number) => `音の時刻の、公称の振動数からのずれ。右端がいまで、左端が ${seconds} 秒前。上へ行くほど進み、下へ行くほど遅れ`,
    early: (ms: number) => `+${ms} ms`,
    late: (ms: number) => `−${ms} ms`,
    ago: (seconds: number) => `${seconds} 秒前`,
    now: 'いま',
    changedHere: '故障を変えた',
    legend: { entry: '入りヅメの音', exit: '出ヅメの音' },
    strikes: '直前の 1 ビートの 3 つの音',
    names: { unlock: '解放', impulse: '衝撃', hold: '落下の終わり' },
    after: (name: string, ms: string) => `${name} ${ms} ms`,
    /** lift は、1 つ目から 3 つ目の音までにテンプの振れる角度 */
    note: (lift: string) =>
      `振り角（音）は、1 つ目から 3 つ目の音までにテンプが ${lift}° 振れるとみなした推定です。故障があると、この角度が実際とずれるので、「計測」の振り角とは違ってきます（入れた直後ほど外れます）。実物の器械も同じです。3 つの音の時刻は計算の値で、波の形と大きさは模式です。`,
    jumpsNote: '針の飛びは、歯が 1 枚抜けたぶんを、時間 0 で飛ぶとみなしています。音には出ないので、タイムグラファーでは分かりません。',
  },
  /** 「眺める」の操作 */
  enjoy: {
    label: '時計を眺める',
    sound: '♪ 音',
    voice: '音の種類',
    voices: { wrist: '腕時計', pocket: '懐中時計', alarm: '目覚まし時計', wall: '柱時計', soft: 'やわらかい音' },
    soundNote: '音色と大きさは、合成した仮のものです。',
    fullscreen: '全画面',
    leaveFullscreen: '全画面をやめる',
    demo: 'デモ',
    demoNote: '見え方とモデルを、順に替えて見せます。時計は初めの状態から始まり、いまの履歴・故障・実験の設定は残りません。音・全画面・間隔のほかを操作すると、切り替えが止まります。',
    interval: '切り替えの間隔',
    intervals: { 15: '15 秒ごと', 30: '30 秒ごと', 60: '60 秒ごと' },
    dimming: 'しばらくすると、画面が消えることがあります。',
    wrongInterval: 'URL の demo には、15・30・60 のどれか 1 つを書きます。30 秒ごとで始めました。',
  },
  share: {
    copy: 'URL をコピー',
    copied: 'いまの状態と見え方の URL をコピーしました。',
    manual: 'コピーできませんでした。この欄の URL を選んで、コピーしてください。',
    field: 'いまの状態と見え方の URL',
    tooFar: 'ビート数が 10 億を超えているので、URL を作れません。',
    /** 自分の機構と、共有された機構 */
    preparing: 'URL を準備しています…',
    tooLarge: 'この機構は大きくて、URL に収まりません。「作る」で、ファイルに書き出してください。',
    cannotPack: 'このブラウザーでは、機構を入れた URL を作れません。「作る」で、ファイルに書き出してください。',
    close: '閉じる',
    problems: {
      unreadable: '共有された URL を読めませんでした（途中で切れたか、書き換えられています）。初めの状態を出しています。',
      newer: '共有された URL は、この画面より新しい版で作られています。ページを読み込み直してください。初めの状態を出しています。',
      'unknown-sample': '共有された URL のモデルが、この画面にはありません。初めの状態を出しています。',
      impossible: '共有された URL の値が、この時計ではありえない組み合わせです。初めの状態を出しています。',
      unbuildable: '共有された URL の機構が、検査を通りません。初めの状態を出しています。',
      'cannot-unpack': 'このブラウザーでは、機構の入った URL を開けません。初めの状態を出しています。',
    },
  },
  footer: '寸法と物理の値は、桁を合わせた仮の値で、実機の測定値ではありません。脱進機の図は、寸法を見やすく整えた模式図です。',
};
