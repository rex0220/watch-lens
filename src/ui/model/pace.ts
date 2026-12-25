import type { Player } from './player';

// 描画と操作の時刻から、再生を進める秒数を決める（docs/architecture.md 5.4・5.5・5.16）。時刻は受け取る。
// date は外の時計（`Date.now()`）、frame は描画の時刻（`performance.now()`）。どちらもミリ秒。

/** 1 回の描画で進める時間の上限（秒）。ほかのタブから戻ったときに、一気に進めない。外の時計の差で進めるときは使わない */
const MAX_FRAME = 0.1;

export interface Pace {
  /** 外の時計の差で進めるとき、ここまで進めた時刻 */
  readonly reached: number;
  /** 描画を始める */
  start(frame: number): void;
  /** 描画のたびに進める */
  draw(date: number, frame: number, keepGoing: () => boolean): void;
  /** 操作の前に呼ぶ。外の時計の差で進めていれば、押したときまでの時間を進め切る */
  operate(date: number, frame: number, keepGoing: () => boolean): void;
}

export function createPace(player: Player, date: number): Pace {
  let reached = date;
  let drawn = 0;
  /** 外の時計で、前に進めてから過ぎた秒数。パソコンの時計が戻されたら 0（AD-17） */
  const passed = (now: number): number => {
    const seconds = Math.max(0, now - reached) / 1000;
    reached = now;
    return seconds;
  };
  return {
    get reached() {
      return reached;
    },
    start(frame) {
      drawn = frame;
    },
    draw(now, frame, keepGoing) {
      // 描画の時刻は、直前の操作で読んだ時刻より前のことがある。基準を前へ戻すと、そのぶんを次の描画で 2 度数える
      const next = Math.max(drawn, frame);
      const elapsed = Math.min((next - drawn) / 1000, MAX_FRAME);
      drawn = next;
      player.advance(player.motion === 'live' ? passed(now) : elapsed, keepGoing);
    },
    operate(now, frame, keepGoing) {
      // 進めていなくても、押した時刻は覚えておく。この操作で動き出したら、そこから進める
      const elapsed = passed(now);
      // 決まった速さの Run へ替わっても、押すまでの時間を、次の描画で 2 度数えない
      if (player.motion === 'live' || player.motion === 'idle') drawn = frame;
      // 「ストップ」を待っている間は、過ぎた時間を足さない。ここで進めると、Pause より先に「ストップ」が決まることがある
      if (player.motion === 'live' && !player.stopping) player.advance(elapsed, keepGoing);
    },
  };
}
