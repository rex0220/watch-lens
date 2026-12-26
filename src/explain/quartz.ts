import {
  AHEAD,
  clockGained,
  type Consumption,
  consumptionOf,
  handBody,
  type HistoryRecord,
  isSameTrial,
  NO_TRIAL,
  type Quartz,
  type QuartzBeat,
  quartzBeat,
  type QuartzMovement,
  quartzOf,
  type QuartzPhase,
  quartzRate,
  type State,
  toNumber,
  type Trial,
  type TrialChange,
  trialEffect,
  trialOf,
  TURNED_CURRENT,
  usualPush,
  WATCHED,
  whenComputable,
  ZERO,
} from '../engine';

// クオーツで起きたことを、解説に使う値にする（docs/architecture.md 5.21）。文は、言語ごとの辞書（src/text/）が持つ。

/** 補正の回路が見たこと。from と until は、パルスの終わりからの秒、seen と limit は、パルスと逆向きの電流（A） */
export interface Watched {
  readonly from: number;
  readonly until: number;
  readonly seen: number;
  readonly limit: number;
}

/** 空振りしたときの、次のパルス。misaligned: 向きが合わない、aligned: 向きが合う、weak: 向きは合うが、いまの設定では回らない */
export type NextPulse = 'misaligned' | 'aligned' | 'weak';

/** いまの段階の場面。段階の名前だけでなく、計算した結果で分ける */
export type QuartzTale =
  /** 数える。1 秒の振動の数と、段階の初めから、次のパルスまでの数 */
  | { readonly tale: 'count'; readonly frequency: number; readonly count: number }
  /** 押す。電圧をかけている間に、90° の山を越える。over は、越えるまでの秒 */
  | { readonly tale: 'over'; readonly width: number; readonly over: number }
  /** 押す。電圧が cut 度で切れて、その後に、勢いで山を越える */
  | { readonly tale: 'coast'; readonly width: number; readonly cut: number }
  /** 押す。向きは合うが、farthest 度までしか回らない */
  | { readonly tale: 'short'; readonly width: number; readonly farthest: number }
  /** 押す。向きが合わず、逆へ pushed 度押される */
  | { readonly tale: 'back'; readonly pushed: number }
  /** 収まる。回った。beyond は、180° を行き過ぎるか */
  | { readonly tale: 'settle'; readonly farthest: number; readonly beyond: boolean; readonly secondHand: number; readonly watched: Watched | null }
  /** 収まる。山を越えない。final は、このビートで、もう押し直さないか */
  | { readonly tale: 'fall'; readonly farthest: number; readonly final: boolean; readonly watched: Watched | null }
  /** 収まる。逆へ押されたところから戻る */
  | { readonly tale: 'return'; readonly pushed: number; readonly final: boolean; readonly watched: Watched | null }
  | { readonly tale: 'redrive'; readonly turns: boolean }
  /** 待つ。swinging は、まだ揺れているか。回った後の次のパルスは、逆の向きか、同じ向き */
  | { readonly tale: 'rest'; readonly swinging: boolean; readonly turned: true; readonly next: 'reversed' | 'same' }
  | { readonly tale: 'rest'; readonly swinging: boolean; readonly turned: false; readonly second: boolean; readonly next: NextPulse };

export type QuartzScene = { readonly kind: 'quartz'; readonly phase: QuartzPhase } & QuartzTale;

/** 平均の電流（A）と、新しい電池での持ち（年）。電圧が低くて、資料の容量を使えなければ null */
export type Draw = Pick<Consumption, 'current' | 'years'>;

/** この後どうなるか。計算で先に進めて求める */
export interface Outlook {
  /** ずっと続く、1 ビートの結果。turns: 回る、resends: 毎回送り直して回る、misses: 回らない */
  readonly steady: 'turns' | 'resends' | 'misses';
  /** そうなるまでに、空振りする回数、回る回数、そのうち送り直す回数 */
  readonly missed: number;
  readonly turned: number;
  readonly resent: number;
  /** ずっと続くビートの、電気の使い方 */
  readonly draw: Draw;
}

/** 終えたビートと、まとめて進めたことと、設定を変えたこと */
export type QuartzHappening =
  /** 1 ビート終えた。電池から出たぶんと、そのうちコイルの熱になったぶんと、輪列を回したぶん（J） */
  | {
      readonly kind: 'pulse';
      readonly battery: number;
      readonly copper: number;
      readonly load: number;
      /** 秒針の進んだ角度（度）。逆に回れば負、空振りか、秒針が無ければ 0 */
      readonly secondHand: number;
      /** 秒針があるか */
      readonly second: boolean;
      readonly missed: boolean;
      /** 太いパルスを送り直したビートの電気が、送り直さないときの何倍か。送り直していないか、比べる値を計算できなければ null */
      readonly resent: number | null;
      /** 最後に針を合わせてからの、空振りの数と、1 回で針の遅れる秒数（分針が 1 時間に 1 回転するなら 1） */
      readonly lost: number;
      readonly pace: number;
    }
  /** まとめて進めた。used は、新しい電池の容量のうち、使った割合。missed と resent は、その間の、空振りと送り直しの回数。steady は、どのビートも、電気の使い方と日差が同じか */
  | {
      readonly kind: 'pulses';
      readonly beats: number;
      readonly battery: number;
      readonly used: number;
      readonly missed: number;
      readonly resent: number;
      readonly steady: boolean;
      readonly lost: number;
      readonly pace: number;
    }
  /** 実験の設定を変えた（QTZ-16） */
  | {
      readonly kind: 'trial';
      readonly change: TrialChange;
      /** いまのビートはそのまま続け、次のビートから効くか */
      readonly later: boolean;
      /** 変えた後の、電池の電圧（V）、輪列の重さ（N·m。引っかかりを入れない）、引っかかりで足す重さ、パルスの幅（秒）、日差（秒/日） */
      readonly voltage: number;
      readonly load: number;
      readonly snag: number;
      readonly width: number;
      readonly rate: number;
      /** 水晶のいちばん速く振れる温度（°C）。温度で変わらない水晶なら null */
      readonly turnover: number | null;
      readonly outlook: Outlook;
      /** ふつうの設定での値 */
      readonly usual: { readonly voltage: number; readonly load: number; readonly draw: Draw };
      /** 変えた後の設定が、すべてふつうか */
      readonly plain: boolean;
      readonly lost: number;
      readonly pace: number;
    };

/** 1 ビートで、秒針の進む角度（度）。逆に回れば負、秒針が無ければ 0 */
const secondHandOf = (movement: QuartzMovement, { pulse }: QuartzBeat): number => (pulse.step === 0 ? 0 : toNumber(movement.bodies[handBody(movement, 'second')]?.rate ?? ZERO) * 360);
const hasSecond = (movement: QuartzMovement): boolean => handBody(movement, 'second') >= 0;

/** 空振りした後の、次のパルス */
function nextPulse(movement: QuartzMovement, { next }: QuartzBeat): NextPulse {
  const { push, pulse } = quartzBeat(movement, next);
  return !push.aligned ? 'misaligned' : pulse.step === 1 ? 'aligned' : 'weak';
}

/** 段階ごとの場面。seconds は、いまのビートの中の時刻で、省けば段階の初め */
function taleOf(movement: QuartzMovement, beat: QuartzBeat, stage: number, seconds: number): QuartzTale {
  const { frequency } = movement.motor.crystal;
  const { push, pulse, segments } = beat;
  const { first, overAt, seen, resent } = pulse;
  const width = push.width / frequency;
  const watched = seen === null ? null : { ...WATCHED, seen, limit: TURNED_CURRENT };
  /** 初めのパルスで回ったか */
  const turned = pulse.step === 1 && !resent;
  switch (segments[stage]?.phase) {
    case 'count':
      return { tale: 'count', frequency, count: Math.round((segments[0]?.seconds ?? 0) * frequency) };
    case 'drive':
      if (!push.aligned) return { tale: 'back', pushed: -first.nearest };
      if (!turned || overAt === null) return { tale: 'short', width, farthest: first.farthest };
      return overAt <= width ? { tale: 'over', width, over: overAt } : { tale: 'coast', width, cut: first.cut };
    case 'settle':
      if (turned) return { tale: 'settle', farthest: pulse.farthest, beyond: pulse.farthest > 180, secondHand: secondHandOf(movement, beat), watched };
      return push.aligned ? { tale: 'fall', farthest: first.farthest, final: !resent, watched } : { tale: 'return', pushed: -first.nearest, final: !resent, watched };
    case 'redrive':
      return { tale: 'redrive', turns: pulse.step === 1 };
    case 'rest': {
      const swinging = seconds - (segments[1]?.from ?? 0) < pulse.settledAt;
      if (pulse.step === 0) return { tale: 'rest', swinging, turned: false, second: hasSecond(movement), next: nextPulse(movement, beat) };
      return { tale: 'rest', swinging, turned: true, next: quartzBeat(movement, beat.next).push.aligned ? 'reversed' : 'same' };
    }
    case undefined:
      throw new RangeError('段階がありません');
  }
}

export function quartzScene(movement: QuartzMovement, beat: QuartzBeat, stage: number, seconds: number = beat.segments[stage]?.from ?? 0): QuartzScene {
  const tale = taleOf(movement, beat, stage, seconds);
  return { kind: 'quartz', phase: beat.segments[stage]?.phase ?? 'count', ...tale };
}

/** before から 1 ビート終えたこと */
export function pulsed(movement: QuartzMovement, { state: before }: HistoryRecord): QuartzHappening {
  const beat = quartzBeat(movement, before);
  const { battery, copper, load } = consumptionOf(movement, beat);
  const { resent, step } = beat.pulse;
  /** 同じ出し方の、送り直さないとき。ふつうの電圧と重さの細いパルスだけを計算できない機構もあり、そのときは比べない */
  const usual = resent ? whenComputable(() => consumptionOf(movement, quartzBeat(movement, plainState(before, { ...NO_TRIAL, drive: beat.trial.drive }))).battery) : null;
  return { kind: 'pulse', battery, copper, load, secondHand: secondHandOf(movement, beat), second: hasSecond(movement), missed: step === 0, resent: usual === null ? null : battery / usual, lost: quartzOf(beat.next).lost, pace: clockGained(movement, 1) };
}

/** 同じ位置から、向きを合わせて、設定だけを替えた状態。値を比べるためだけに使う */
const plainState = (state: State, trial: Trial): State => {
  const { steps, from, lost } = quartzOf(state);
  return { ...state, quartz: { steps, polarity: steps % 2 === 0 ? 1 : -1, from, lost, trial } };
};

/** ふつうの設定で回るビートの、電気の使い方 */
export const usualDraw = (movement: QuartzMovement, state: State): Draw => consumptionOf(movement, quartzBeat(movement, plainState(state, NO_TRIAL)));

/** 同じ値なら、同じ結果になる。ローターとパルスの向きは、合うかどうかだけが効く */
const keyOf = ({ steps, polarity, trial, next }: Quartz): string => JSON.stringify([steps % 2 === 0 ? polarity : -polarity, trial, next]);

/** 同じ条件のビートと、その数 */
type Repeated = readonly [beat: QuartzBeat, times: number];

/** from から、設定を変えずに beats ビート進む間のビート。1 日は 86,400 ビートなので、1 つずつは計算せず、同じ条件のものをまとめて数える */
function repeatedFrom(movement: QuartzMovement, from: State, beats: number): readonly Repeated[] {
  const run: QuartzBeat[] = [];
  const places = new Map<string, number>();
  let loop = Infinity; // くり返しの初め
  for (let state = from; run.length < beats; ) {
    const key = keyOf(quartzOf(state));
    const place = places.get(key);
    if (place !== undefined) {
      loop = place;
      break;
    }
    places.set(key, run.length);
    const beat = quartzBeat(movement, state);
    run.push(beat);
    state = beat.next;
  }
  return run.map((beat, index) => [beat, index < loop ? 1 : Math.floor((beats - 1 - index) / (run.length - loop)) + 1]);
}

/**
 * まとめて進めたこと。through は、初めの状態と、途中で通った操作の記録（設定を変えた、針を合わせた）の後の状態。
 * 過去から進めると、記録に残っている操作を通る。初めの状態から計算し直すだけでは、その前と後を分けられない。
 */
export function pulsedMany(movement: QuartzMovement, through: readonly State[], to: State): QuartzHappening {
  const run = through.flatMap((from, index) => repeatedFrom(movement, from, (through[index + 1] ?? to).beat - from.beat));
  const total = { battery: 0, charge: 0, missed: 0, resent: 0 };
  for (const [beat, times] of run) {
    const { battery, current } = consumptionOf(movement, beat);
    total.battery += battery * times;
    total.charge += current * times;
    if (beat.pulse.step === 0) total.missed += times;
    if (beat.pulse.resent) total.resent += times;
  }
  const { battery, charge, missed, resent } = total;
  /** 同じなら、1 つにまとまる */
  const kinds = new Set(run.map(([beat]) => [consumptionOf(movement, beat).battery, beat.trial.temperature].join()));
  return {
    kind: 'pulses',
    beats: to.beat - (through[0] ?? to).beat,
    battery,
    used: charge / (movement.motor.battery.capacity * 3.6),
    missed,
    resent,
    steady: kinds.size <= 1,
    lost: quartzOf(to).lost,
    pace: clockGained(movement, 1),
  };
}

/** state から、この後どうなるか */
export function outlookOf(movement: QuartzMovement, state: State): Outlook {
  const beats: QuartzBeat[] = [];
  for (let each = state; beats.length < AHEAD; each = beats.at(-1)?.next ?? each) beats.push(quartzBeat(movement, each));
  const resultOf = ({ pulse }: QuartzBeat): Outlook['steady'] => (pulse.step === 0 ? 'misses' : pulse.resent ? 'resends' : 'turns');
  const results = beats.map(resultOf);
  const steady = results.at(-1) ?? 'misses';
  let settled = results.length;
  while (results[settled - 1] === steady) settled -= 1;
  const count = (...wanted: readonly Outlook['steady'][]): number => results.slice(0, settled).filter((result) => wanted.includes(result)).length;
  // 回らない時計では、向きの合うパルスと合わないパルスが交互に来るので、2 つを平均する
  const [a, b] = beats.slice(-2).map((beat) => consumptionOf(movement, beat)) as [Consumption, Consumption];
  const draw: Draw = { current: (a.current + b.current) / 2, years: a.years === null || b.years === null ? null : 2 / (1 / a.years + 1 / b.years) };
  return { steady, missed: count('misses'), turned: count('turns', 'resends'), resent: count('resends'), draw };
}

/** 水晶の、いちばん速く振れる温度（°C）。温度で変わらない水晶なら null */
export const turnoverOf = ({ motor: { crystal } }: QuartzMovement): number | null => (crystal.coefficient === 0 ? null : crystal.turnover);

/** 設定を変えたこと。state は、変えた後の状態。later は、次のビートから効くか。変えて元に戻すと、状態に残らないので、操作の記録から受け取る */
export function trialChanged(movement: QuartzMovement, change: TrialChange, state: State, later: boolean): QuartzHappening {
  /** 変えた設定の効くビートの初め */
  const start = later ? quartzBeat(movement, state).next : state;
  const trial = trialOf(quartzOf(start));
  const { push } = quartzBeat(movement, start);
  const usual = usualPush(movement, push);
  const { added: snag } = trialEffect({ ...NO_TRIAL, snag: trial.snag });
  return {
    kind: 'trial',
    change,
    later,
    voltage: push.voltage,
    load: push.load - snag,
    snag,
    width: push.width / movement.motor.crystal.frequency,
    rate: quartzRate(movement, trial.temperature),
    turnover: turnoverOf(movement),
    outlook: outlookOf(movement, start),
    usual: { voltage: usual.voltage, load: usual.load, draw: usualDraw(movement, state) },
    plain: isSameTrial(trial, NO_TRIAL),
    lost: quartzOf(state).lost,
    pace: clockGained(movement, 1),
  };
}
