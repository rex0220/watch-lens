import type { Player } from '../model/player';
import { STRIKES } from '../model/sounds';
import { createSchedule } from './schedule';
import { type Voice, wave } from './voices';

// チクタクの音を鳴らす（docs/architecture.md 5.8・5.14）。

/** スピーカーまでの遅れがこれより変わったら（出力先を替えたときなど）、予約し直す（秒）。小さなゆれは、予約の側で少しずつ直る */
const SHIFT = 0.03;
/** 鳴り始めるまでの時間がこれより短い音は、もう鳴ったものとみなし、止めない（秒）。音はまとめて作られるので、調べてから止めるまでの間に鳴り始めることがある */
const EDGE = 0.02;
/** 前の時計の音を、次の時計の最初の音の手前で消す長さ（秒） */
const SOFT = 0.01;

/** 種類 1 つぶんの、鳴らせる音。鍵は、入りヅメの側（0）か出ヅメの側（1）かと、3 つの音のどれか */
const buffersOf = (context: AudioContext, voice: Voice): ReadonlyMap<string, AudioBuffer> =>
  new Map(
    ([0, 1] as const).flatMap((side) =>
      STRIKES.map((kind) => {
        const data = wave(voice, kind, side, context.sampleRate);
        const buffer = context.createBuffer(1, data.length, context.sampleRate);
        buffer.getChannelData(0).set(data);
        return [`${side}/${kind}`, buffer] as const;
      }),
    ),
  );

export interface Ticker {
  /** 音を出せるようにする。ブラウザーは、利用者が何か押すまで音を出させないので、押したときに呼ぶ */
  unlock(): void;
  /** 音の種類を替える。予約してある、まだ鳴っていない音は、同じ時刻の新しい音に差し替える */
  choose(voice: Voice): void;
  /** 描画のたびに呼ぶ。動いていれば、少し先までの音を予約する。operated なら、予約を取り消してからにする。時計が替わったら、前の時計の音は、次の時計の最初の音までに消す（AD-55） */
  follow(player: Player, operated: boolean): void;
  /** まだ鳴っていない音を取り消す */
  cancel(): void;
  close(): void;
}

/** open は、音を出す部品を作る関数。テストで差し替える */
export function createTicker(open: () => AudioContext = () => new AudioContext()): Ticker {
  const schedule = createSchedule();
  let context: AudioContext | null = null;
  let voice: Voice = 'wrist';
  let buffers: ReadonlyMap<string, AudioBuffer> = new Map();
  /** いまの時計の音を通す、音量の部品。まだ何も予約していなければ null */
  let volume: GainNode | null = null;
  /** 前の時計の、音量の部品と、0 になる時刻。まだ決めていなければ Infinity */
  const leaving = new Map<GainNode, number>();
  /** 予約した音の、鳴らし始める時刻と通し番号と、buffers の鍵 */
  const waiting = new Map<AudioBufferSourceNode, { readonly at: number; readonly order: number; readonly key: string }>();
  /** 鳴らし始めた、最後の音の通し番号。遅れの大きい出力先では、図より先に鳴らし始めるので、予約し直すときに二度鳴らさない */
  let started = -1;
  let followed: Player | null = null;
  /** 前の描画でのビート数 */
  let reached = 0;
  /** 前の描画での、ストップウォッチのボタンを押した回数。時計なら 0 */
  let pushed = 0;
  /** 予約を始めたときの、スピーカーまでの遅れ（秒）。出し始めの少しの間は 0 と読める */
  let assumed = 0;

  /** この時刻までに鳴り始める音には、手を付けない。音が止められている間は、鳴り始めることが無い */
  const settledUntil = (audio: AudioContext): number => audio.currentTime + (audio.state === 'running' ? EDGE : 0);
  const cancel = (): void => {
    for (const [node, { at, order }] of waiting) {
      if (context !== null && at > settledUntil(context)) node.stop();
      else started = Math.max(started, order);
    }
    waiting.clear();
    schedule.reset();
  };
  const book = (audio: AudioContext, at: number, order: number, key: string): void => {
    const node = audio.createBufferSource();
    node.buffer = buffers.get(key) ?? null;
    if (volume === null) {
      volume = audio.createGain();
      volume.connect(audio.destination);
    }
    node.connect(volume);
    node.onended = () => {
      // 取り消した音と、差し替えた音は、もう waiting に無い
      if (waiting.delete(node)) started = Math.max(started, order);
    };
    waiting.set(node, { at, order, key });
    node.start(at);
  };
  /** 残っている前の時計の音を、at までに消す。もっと早く消えるものは、そのままにする */
  const hush = (audio: AudioContext, at: number): void => {
    for (const [each, end] of leaving) {
      if (end <= at) continue;
      const from = Math.max(audio.currentTime, at - SOFT);
      each.gain.cancelScheduledValues(0);
      each.gain.setValueAtTime(Math.min(1, (end - from) / SOFT), from); // 消え始めていたら、その音量から
      each.gain.linearRampToValueAtTime(0, at);
      leaving.set(each, at);
    }
  };
  return {
    unlock() {
      if (context === null) {
        const made = open();
        context = made;
        // 描画が止まっている間に、端末の側で止められることもある
        made.onstatechange = () => {
          if (made === context && made.state !== 'running') cancel();
        };
        buffers = buffersOf(made, voice);
      }
      // 端末の側で止められていることもある（電話など）。動かせなければ、次に押したときにまた試す
      if (context.state !== 'running') context.resume().catch(() => {});
    },
    choose(next) {
      if (next === voice) return;
      voice = next;
      if (context === null) return;
      buffers = buffersOf(context, voice);
      // 次の描画を待って予約し直すと、その間の音が抜ける
      for (const [node, { at, order, key }] of new Map(waiting)) {
        if (at <= settledUntil(context)) continue;
        node.stop();
        waiting.delete(node);
        book(context, at, order, key);
      }
    },
    cancel,
    follow(player, operated) {
      const { motion, behind, beat, record, seconds, speed } = player;
      const pushes = record.state.stopwatch?.pushes ?? 0;
      const running = (motion === 'run' || motion === 'live') && beat !== null;
      const audio = context;
      const silent = audio === null || audio.state !== 'running';
      const changed = player !== followed;
      if (operated || changed || !running || behind) cancel();
      if (changed && volume !== null) {
        leaving.set(volume, Infinity);
        volume = null;
      }
      for (const [each, end] of leaving) {
        if (audio === null || audio.currentTime <= end) continue;
        each.disconnect();
        leaving.delete(each);
      }
      // 前のビートへ戻した後や、時計を作り直した後や、ストップウォッチを同じビートから始め直した後は、同じところをもう一度鳴らしてよい。止めただけなら、鳴らし始めた音はもう鳴らさない。
      // ビートの中の割合は見ない。巻くとビートの長さが変わり、戻していなくても少し減ることがある
      if (changed || record.state.beat < reached || pushes !== pushed) started = -1;
      reached = record.state.beat;
      pushed = pushes;
      followed = player;
      if (!running || behind || silent || audio.currentTime < 0.1) return; // 初めの 0.1 秒は、音の時計の進みがそろわない
      const delay = audio.outputLatency || 0;
      if (Math.abs(delay - assumed) > SHIFT) {
        cancel();
        assumed = delay;
      }
      const strikes = schedule.next({ coming: player.coming(), seconds, speed, now: audio.currentTime, delay });
      for (const { beat: count, kind, at } of strikes) {
        const order = count * STRIKES.length + STRIKES.indexOf(kind);
        if (order <= started) continue;
        hush(audio, at);
        book(audio, at, order, `${count % 2}/${kind}`);
      }
    },
    close() {
      cancel();
      for (const each of [...leaving.keys(), ...(volume === null ? [] : [volume])]) each.disconnect();
      leaving.clear();
      volume = null;
      void context?.close();
      context = null;
    },
  };
}
