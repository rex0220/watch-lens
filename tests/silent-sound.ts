import type { Player } from '../src/ui/model/player';
import { STRIKES } from '../src/ui/model/sounds';
import { createTicker } from '../src/ui/sound/ticker';

// 音を鳴らす部分のテストで使う、音の出ない部品（UI-11・5.8・5.14・AD-55）。

/** 音量の部品の代わり。決めた音量の移り変わりを書き留める */
export interface Volume {
  readonly steps: { readonly to: number; readonly at: number; readonly ramp: boolean }[];
  connected: boolean;
  /** どの音の部品（AudioContext）で作ったか */
  readonly made: number;
}
/** 時刻 at の音量 */
export function levelAt({ steps }: Volume, at: number): number {
  let [value, from] = [1, 0];
  for (const step of steps) {
    if (step.at > at) return step.ramp ? value + ((step.to - value) * (at - from)) / (step.at - from) : value;
    [value, from] = [step.to, step.at];
  }
  return value;
}

export interface Booked {
  readonly at: number;
  /** 予約した時刻 */
  readonly made: number;
  /** 鳴らす音。入りヅメの側（0）か出ヅメの側（1）かと、3 つの音のどれか */
  readonly voice: string;
  /** 鳴らす波形 */
  readonly data: Float32Array;
  /** 通した音量の部品 */
  readonly volume: Volume;
  stopped: boolean;
  /** 止めた時刻 */
  halted: number;
  ended: (() => void) | null;
}

/** 音を出す部品の代わり。予約と取り消しを書き留める。鳴り終わった音と、取り消した音は、後で onended を呼ぶ。rate は、1 秒の標本の数。波形を見ないテストでは、小さくすると速い */
export function silent(delay: number, rate = 48_000) {
  const log = {
    booked: [] as Booked[], volumes: [] as Volume[], made: 0, closed: 0, now: 0, delay, state: 'running', resumed: 0,
    tell: (): void => {},
    /** 調べてから、次に止めるまでに、音の時計が進む長さ（秒） */
    jump: 0,
  };
  const open = () => {
    log.made += 1;
    log.now = 0;
    let voices = 0;
    const { made } = log;
    const context = {
      createGain: () => {
        const volume: Volume = { steps: [], connected: false, made };
        log.volumes.push(volume);
        const step = (ramp: boolean) => (to: number, at: number) => void volume.steps.push({ to, at, ramp });
        return {
          volume,
          connect: () => void (volume.connected = true),
          disconnect: () => void (volume.connected = false),
          gain: { cancelScheduledValues: () => void volume.steps.splice(0), setValueAtTime: step(false), linearRampToValueAtTime: step(true) },
        };
      },
      onstatechange: null as (() => void) | null,
      get state() {
        return log.state;
      },
      resume: () => {
        log.resumed += 1;
        log.state = 'running';
        return Promise.resolve();
      },
      sampleRate: rate,
      get outputLatency() {
        return log.delay;
      },
      get currentTime() {
        return log.now;
      },
      createBuffer: (_: number, length: number) => {
        // 種類を替えると、また入りヅメの側から作る
        const voice = `${Math.floor(voices / STRIKES.length) % 2}/${STRIKES[voices % STRIKES.length]}`;
        voices += 1;
        const data = new Float32Array(length);
        return { voice, getChannelData: () => data };
      },
      createBufferSource: () => {
        const node = { buffer: null as { voice: string; getChannelData: () => Float32Array } | null, onended: null as (() => void) | null, connect, start, stop };
        let entry: Booked | null = null;
        let volume: Volume | null = null;
        function connect(to: { readonly volume: Volume }) {
          if (to.volume.made !== made || !to.volume.connected) throw new Error('閉じた部品につないでいます');
          ({ volume } = to);
        }
        function start(at: number) {
          if (entry !== null) throw new Error('同じ部品を 2 回は鳴らせません');
          if (volume === null) throw new Error('どこにもつないでいません');
          entry = { at, made: log.now, voice: node.buffer!.voice, data: node.buffer!.getChannelData(), volume, stopped: false, halted: Infinity, ended: () => node.onended?.() };
          log.booked.push(entry);
        }
        function stop() {
          if (entry === null) throw new Error('鳴らす前には止められません');
          log.now += log.jump;
          log.jump = 0;
          entry.stopped = true;
          entry.halted = log.now;
        }
        return node;
      },
      close: () => {
        log.closed += 1;
        return Promise.resolve();
      },
    };
    log.tell = () => context.onstatechange?.();
    return context as unknown as AudioContext;
  };
  return { log, open, ticker: createTicker(open) };
}
export type Box = ReturnType<typeof silent>;
/** 鳴り始めるまでの時間がこれより短い音は、止めない・差し替えない（5.14） */
export const EDGE = 0.02;

/** seconds 秒ぶん、毎秒 60 回の描画で動かす。 */
export function play(player: Player, { log, ticker }: Box, seconds: number, each = (): void => {}): void {
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    player.advance(1 / 60, () => true);
    log.now += 1 / 60;
    each();
    ticker.follow(player, false);
    for (const entry of log.booked) {
      if (entry.ended === null || (!entry.stopped && entry.at + 0.06 > log.now)) continue;
      entry.ended();
      entry.ended = null;
    }
  }
}
/** 音を出せるようにした後、音の時計が 1 秒進んだところ */
export const start = (delay: number, rate?: number): Box => {
  const box = silent(delay, rate);
  box.ticker.unlock();
  box.log.now = 1;
  return box;
};
/** まだ鳴っていない、取り消していない音 */
export const pending = ({ log }: Box) => log.booked.filter(({ at, stopped }) => at > log.now && !stopped);
/** そのうち、取り消せるもの */
export const later = (box: Box) => pending(box).filter(({ at }) => at > box.log.now + EDGE);
