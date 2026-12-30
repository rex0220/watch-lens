import { SAMPLE_IDS, type SampleId, sampleMovement } from '../../samples';
import { type EnjoyView, isStopwatch, type Stance } from './look';
import { FACING, FIRST_ORBITS } from './orbit';
import type { Facing } from './turntable';

// 「眺める」のデモの、場面と数え方（DEM-01〜03、docs/architecture.md 5.23）。時刻は受け取る。DOM を使わない。

/** 自動で替わる表示の 1 つ */
interface Scene {
  readonly view: EnjoyView;
  readonly stance: Stance;
}
/** 1 つのモデルで見せる場面。この順に替える */
export const SCENES = [
  { view: 'dial', stance: 'front' },
  { view: 'skeleton', stance: 'front' },
  { view: 'escapement', stance: 'front' },
  { view: 'skeleton', stance: 'solid' },
  { view: 'skeleton', stance: 'spread' },
] as const satisfies readonly Scene[];
/** 回るモデル。一覧の順で、時刻の無いストップウォッチは入れない（DEM-02） */
export const DEMO_IDS: readonly SampleId[] = SAMPLE_IDS.filter((id) => !isStopwatch(sampleMovement(id)));

/** その見方の、初めの姿。いつも文字盤の側から、初めの向きと離し方で見せる */
export const firstFacing = (stance: Stance): Facing => ({ stance, back: false, orbit: stance === 'front' ? FACING : FIRST_ORBITS[stance] });

/** デモのいまの場所。scene は SCENES の番号 */
export interface Spot {
  readonly model: SampleId;
  readonly scene: number;
}
/** 始める場所。いまのモデルの文字盤から。回らない機構を見ていたら、一覧の初めのモデルから。model は、公開しているモデルでなければ null */
export const firstSpot = (model: SampleId | null): Spot => ({ model: model !== null && DEMO_IDS.includes(model) ? model : DEMO_IDS[0]!, scene: 0 });
/** 次の場所。leap なら、残りの場面を飛ばして、次のモデルへ移る */
export function nextSpot({ model, scene }: Spot, leap: boolean): Spot {
  if (!leap && scene + 1 < SCENES.length) return { model, scene: scene + 1 };
  return { model: DEMO_IDS[(DEMO_IDS.indexOf(model) + 1) % DEMO_IDS.length]!, scene: 0 };
}

/** 切り替えの間隔（秒） */
export const INTERVALS = [15, 30, 60] as const;
export type Interval = (typeof INTERVALS)[number];
export const FIRST_INTERVAL: Interval = 30;
/** 書いてある間隔。ほかの値なら null */
export const intervalOf = (text: string | null): Interval | null => INTERVALS.find((each) => String(each) === text) ?? null;

/** アドレスの `?demo` で頼まれたこと（DEM-10） */
export interface Asked {
  /** URL に書いてある間隔。書いていなければ null で、覚えている間隔にする */
  readonly interval: Interval | null;
  /** 間隔の書き方が違うか。初めの間隔にして、知らせる */
  readonly wrong: boolean;
}
/** アドレスの `?` から後ろを、`demo` の値と、ほかの指定に分ける。ほかの指定は、文字も順も変えない */
function divide(search: string): { readonly values: readonly string[]; readonly rest: string } {
  const values: string[] = [];
  const kept: string[] = [];
  for (const part of search === '' ? [] : search.replace(/^\?/, '').split('&')) {
    // 頭に `&` を付けないと、`?demo` という名前の `?` が落ち、`demo` と取り違える
    const [entry] = new URLSearchParams(`&${part}`);
    if (entry?.[0] === 'demo') values.push(entry[1]);
    else kept.push(part);
  }
  return { values, rest: kept.length === 0 ? '' : `?${kept.join('&')}` };
}
/** `?demo` で開いたページか。search は `location.search`。書いていなければ null */
export function askedDemo(search: string): Asked | null {
  const { values } = divide(search);
  if (values.length === 0) return null;
  const [value] = values;
  if (values.length === 1 && value === '') return { interval: null, wrong: false };
  const interval = values.length === 1 ? intervalOf(value!) : null;
  return interval === null ? { interval: FIRST_INTERVAL, wrong: true } : { interval, wrong: false };
}
/** `demo` だけを除いた、アドレスの `?` から後ろ。コピーする URL に使う */
export const withoutDemo = (search: string): string => divide(search).rest;

/** 前の図に次の図を重ねて替える長さ（秒） */
export const FADE = 1.5;
/** 重ね始めてから milliseconds たったときの、重ねる割合（0〜1）。初めと終わりをゆっくりにする */
const shareAt = (milliseconds: number): number => {
  const part = Math.min(1, milliseconds / (FADE * 1000));
  return part * part * (3 - 2 * part);
};

/** 描画 1 回の知らせ */
export interface Drawn {
  /** 描画の時刻（ミリ秒） */
  readonly at: number;
  /** この描画の前か後で、時計がいまの時刻に追い付いている途中か */
  readonly behind: boolean;
  /** 時計が止まったか */
  readonly stopped: boolean;
}

/** デモの時間。間隔と、重ねる動きの時間を、別に数える */
export interface Counter {
  /** 初めから数える。前の描画の時刻も忘れる */
  begin(): void;
  /** 場面が替わった。間隔を数え直す。fading なら、重ねる動きも始める */
  turn(fading: boolean): void;
  /** 時刻 at に、間隔を替えた。その時から数え直すが、重ねる動きは続ける */
  restart(at: number): void;
  /** 画面を隠したか、戻した。次の描画では、時刻を置き直すだけにする */
  pause(): void;
  /** 重ねる動きを打ち切る */
  settle(): void;
  /**
   * 描画のたびに、時計を進めた後に呼ぶ。share は重ねる割合で、重ねていなければ null、終わった描画では 1。
   * next は、次の場面（scene）か、次のモデル（model）へ替えるか。替えたら、turn を呼ぶ
   */
  draw(drawn: Drawn, interval: number): { readonly share: number | null; readonly next: 'scene' | 'model' | null };
}

export function createCounter(): Counter {
  /** 前に知らせを受けた時刻（ミリ秒）。モデルが替わっても続く */
  let before: number | null = null;
  /** この場面で数えた時間（ミリ秒） */
  let passed = 0;
  /** 間隔を替えた時刻（ミリ秒）。それより前は、間隔に数えない */
  let since = -Infinity;
  /** 重ね始めてからの時間（ミリ秒）。重ねていなければ null */
  let faded: number | null = null;
  return {
    begin() {
      before = null;
      passed = 0;
      faded = null;
    },
    turn(fading) {
      passed = 0;
      faded = fading ? 0 : null;
    },
    restart(at) {
      passed = 0;
      since = at;
    },
    pause() {
      before = null;
    },
    settle() {
      faded = null;
    },
    draw({ at, behind, stopped }, interval) {
      // 上限は付けない。描画の遅い機械で、間隔が延びてしまう
      const from = before ?? at;
      const elapsed = Math.max(0, at - from);
      before = at;
      let share: number | null = null;
      if (faded !== null) {
        faded += elapsed;
        share = shareAt(faded);
        if (share === 1) faded = null;
      }
      // 止まったかを先に見る。追い付きながら止まった描画が、その時計の最後の知らせになる
      if (stopped) return { share, next: 'model' };
      if (behind) return { share, next: null };
      passed += Math.max(0, at - Math.max(from, since));
      return { share, next: passed >= interval * 1000 ? 'scene' : null };
    },
  };
}
