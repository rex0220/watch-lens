import { beatFrom, initialState, type MechanicalMovement } from '../../engine';
import type { Player } from './player';
import { soundsIn, STRIKES } from './sounds';

// タイムグラファー（LAB-07、docs/architecture.md 5.17、AD-30）。
// 音の時刻と、故障の無い見本から決まる値だけを使う。計算した振り角や、故障の内容は使わない。

/** 図に出す長さ（秒） */
export const SPAN = 30;
/** 図の縦の、基準からのずれの上限（ミリ秒）。超えたら、反対側へ折り返す */
export const REACH = 5;

/** 実物の器械に、前もって入れる値。 */
export interface Standard {
  /** 公称の 1 ビート（秒） */
  readonly nominal: number;
  /** 1 つ目から 3 つ目の音までに、テンプの振れる角度（度）。故障の無い、満巻きの 1 ビート目から求める */
  readonly lift: number;
  /** 故障の無い 1 ビート目の、1 つ目の音の時刻（秒）。図の 0 の高さにする */
  readonly first: number;
}

/** 満巻きでも動き出さない機構では、決められないので null */
export function standardOf(movement: MechanicalMovement): Standard | null {
  const beat = beatFrom(movement, initialState(movement));
  if (typeof beat === 'string') return null;
  const angleAt = (at: string): number => beat.segments.find(({ phase }) => phase === at)?.angle ?? 0;
  const [from, , to] = STRIKES;
  return { nominal: 3600 / movement.beatsPerHour, lift: (Math.abs(angleAt(to) - angleAt(from)) * 180) / Math.PI, first: soundsIn(beat)[0]?.at ?? 0 };
}

/** 1 ビートの間に聞こえた音。 */
export interface Tick {
  /** 何ビート目か。偶数なら、入りヅメの側 */
  readonly beat: number;
  /** 聞こえた音の時刻（動き始めからの秒数）。1〜3 個 */
  readonly at: readonly number[];
  /** このビートの初めに、音の変わる操作（故障を変えた、前の時計に戻した、巻いた）があったか */
  readonly changed: boolean;
}

export interface Listening {
  readonly ticks: readonly Tick[];
  /** いちばん新しい音より後に、音の変わる操作があったか。次の音が鳴るまで、前の値を出さないようにする */
  readonly changed: boolean;
  /** 故障を変えた時刻と、前の時計に戻した時刻（動き始めからの秒数） */
  readonly changes: readonly number[];
  /** いまの時刻（動き始めからの秒数） */
  readonly now: number;
}

/** いまの位置から SPAN 秒さかのぼって、音を拾う。 */
export function listen(player: Player): Listening {
  const { movement, beat: playing, seconds } = player;
  const records = player.recent(SPAN);
  const now = player.record.state.elapsed + seconds;
  const ticks: Tick[] = [];
  const changes: number[] = [];
  let changed = false;
  for (const [index, { cause, state }] of records.entries()) {
    const faulted = cause.type === 'fault' || cause.type === 'restore';
    if (faulted || cause.type === 'wind') changed = true;
    if (faulted && state.elapsed > now - SPAN) changes.push(state.elapsed);
    const next = records[index + 1];
    if (next !== undefined && next.cause.type !== 'beat') continue; // 次は操作で、時計は進んでいない
    const beat = next === undefined ? playing : beatFrom(movement, state);
    if (beat === null || typeof beat === 'string') continue;
    const until = next === undefined ? seconds : beat.seconds;
    const at = soundsIn(beat).flatMap((sound) => (sound.at <= until ? [state.elapsed + sound.at] : []));
    if (at[0] === undefined || at[0] <= now - SPAN) continue;
    ticks.push({ beat: state.beat, at, changed });
    changed = false;
  }
  return { ticks, changed, changes, now };
}

/** 値の出ないわけ。 */
export type Silence =
  /** 始まったばかりで、3 ビートに足りない */
  | 'start'
  /** 故障を変えたか、巻いたばかり */
  | 'changed'
  | 'stopped'
  /** 満巻きでも動き出さない機構で、器械に入れる値が決まらない */
  | 'no-standard'
  /** アンクルか、コハゼを外した */
  | 'no-fork'
  | 'no-click';

export interface Measurement {
  /** 日差（秒/日）、片振り（秒）、振り角（度）。求められなければ null */
  readonly rate: number | null;
  readonly beatError: number | null;
  readonly amplitude: number | null;
  /** どれかが求められないわけ。すべて求められれば null */
  readonly silence: Silence | null;
}

/** 3 つの音のそろった、いちばん新しいビート。その後に、音の変わる操作があれば、もう前の時計の音なので null。 */
export function wholeTick({ ticks, changed }: Pick<Listening, 'ticks' | 'changed'>): Tick | null {
  const index = ticks.map(({ at }) => at.length === STRIKES.length).lastIndexOf(true);
  return changed || ticks.slice(index + 1).some((tick) => tick.changed) ? null : (ticks[index] ?? null);
}

/** 音の時刻から、3 つの値を求める。 */
export function measureTicks(heard: Pick<Listening, 'ticks' | 'changed'>, { nominal, lift }: Standard): Omit<Measurement, 'silence'> & { readonly silence: 'start' | 'changed' | null } {
  const { ticks } = heard;
  const whole = wholeTick(heard);
  const [first, , last] = whole?.at ?? [];
  const amplitude = first === undefined || last === undefined ? null : lift / 2 / Math.sin((Math.PI * (last - first)) / (2 * nominal));
  const none = (silence: 'start' | 'changed') => ({ rate: null, beatError: null, amplitude, silence });
  if (heard.changed) return none('changed');
  const [a, b, c] = ticks.slice(-3);
  if (a === undefined || b === undefined || c === undefined || b.beat !== a.beat + 1 || c.beat !== b.beat + 1) return none(ticks.some(({ changed }) => changed) ? 'changed' : 'start');
  if (b.changed || c.changed) return none('changed');
  const [x, y, z] = [a.at[0] ?? 0, b.at[0] ?? 0, c.at[0] ?? 0];
  return { rate: ((2 * nominal) / (z - x) - 1) * 86_400, beatError: Math.abs(y - x - (z - y)) / 2, amplitude, silence: null };
}

const UNKNOWN = { rate: null, beatError: null, amplitude: null } as const;

/** いまの時計の音から、3 つの値を求める。音がしていなければ、わけだけを返す。 */
export function measureSounds({ record: { state }, stopped }: Player, listening: Listening, standard: Standard | null): Measurement {
  if (standard === null) return { ...UNKNOWN, silence: 'no-standard' };
  const quiet: Silence | null = state.faults?.fork === true ? 'no-fork' : state.faults?.click === true ? 'no-click' : stopped === null ? null : 'stopped';
  return quiet === null ? measureTicks(listening, standard) : { ...UNKNOWN, silence: quiet };
}

export interface Dot {
  /** 横の位置。いまが 1、SPAN 秒前が 0 */
  readonly x: number;
  /** 縦の位置（ミリ秒）。早い音ほど上（正）。−REACH 以上 REACH 未満に折り返してある */
  readonly y: number;
  /** 入りヅメの側の音か */
  readonly entry: boolean;
}

/** 図の点。1 ビートの 1 つ目の音の、公称の振動数からのずれ。基準は動き始めに決めるので、時間がたっても、点は横へ動くだけ。 */
export function dotsOf({ ticks, now }: Listening, { nominal, first }: Standard): readonly Dot[] {
  return ticks.flatMap(({ beat, at: [at] }) => {
    if (at === undefined) return [];
    const early = (beat * nominal + first - at) * 1000;
    const y = ((((early + REACH) % (2 * REACH)) + 2 * REACH) % (2 * REACH)) - REACH;
    return [{ x: 1 - (now - at) / SPAN, y, entry: beat % 2 === 0 }];
  });
}
