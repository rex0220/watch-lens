import type { Player } from '../model/player';
import { createSchedule, type StrikeKind, STRIKES } from './schedule';

// チクタクの音を作って鳴らす（docs/architecture.md 5.8）。
// 音色と大きさは、それらしく合成した仮のもので、録音でも計算の結果でもない。

/** 音の大きさと、重ねる正弦波（周波数 Hz、減る速さ 秒） */
const VOICES: Readonly<Record<StrikeKind, { readonly level: number; readonly tones: readonly (readonly [hertz: number, decay: number])[] }>> = {
  unlock: { level: 0.45, tones: [[4300, 0.0016], [6900, 0.001], [1900, 0.004]] },
  impulse: { level: 0.25, tones: [[5200, 0.0012], [8100, 0.0008]] },
  hold: { level: 0.9, tones: [[3100, 0.0028], [5600, 0.0016], [1250, 0.009]] },
};
/** 入りヅメの側と、出ヅメの側の、音の高さ */
const PITCHES = [1, 0.93] as const;
/** スピーカーまでの遅れがこれより変わったら（出力先を替えたときなど）、予約し直す（秒）。小さなゆれは、予約の側で少しずつ直る */
const SHIFT = 0.03;

/** 減っていく正弦波に、ごく短い雑音を重ねた、小さな部品の当たる音。 */
function voice(context: AudioContext, kind: StrikeKind, pitch: number): AudioBuffer {
  const { level, tones } = VOICES[kind];
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(rate * 0.06), rate);
  const data = buffer.getChannelData(0);
  let seed = 1;
  for (let i = 0; i < data.length; i += 1) {
    const at = i / rate;
    seed = (seed * 16807) % 2147483647;
    let value = ((seed / 2147483647) * 2 - 1) * 0.5 * Math.exp(-at / 0.0006);
    for (const [hertz, decay] of tones) value += (Math.sin(2 * Math.PI * hertz * pitch * at) * Math.exp(-at / decay)) / tones.length;
    data[i] = value * level * Math.min(1, at / 0.0001);
  }
  return buffer;
}

export interface Ticker {
  /** 音を出せるようにする。ブラウザーは、利用者が何か押すまで音を出させないので、押したときに呼ぶ */
  unlock(): void;
  /** 描画のたびに呼ぶ。動いていれば、少し先までの音を予約する。operated なら、予約を取り消してからにする */
  follow(player: Player, operated: boolean): void;
  /** まだ鳴っていない音を取り消す */
  cancel(): void;
  close(): void;
}

/** open は、音を出す部品を作る関数。テストで差し替える */
export function createTicker(open: () => AudioContext = () => new AudioContext()): Ticker {
  const schedule = createSchedule();
  let context: AudioContext | null = null;
  let voices: ReadonlyMap<string, AudioBuffer> = new Map();
  /** 予約した音の、鳴らし始める時刻と通し番号 */
  const waiting = new Map<AudioBufferSourceNode, { readonly at: number; readonly order: number }>();
  /** 鳴らし始めた、最後の音の通し番号。遅れの大きい出力先では、図より先に鳴らし始めるので、予約し直すときに二度鳴らさない */
  let started = -1;
  let followed: Player | null = null;
  /** 予約を始めたときの、スピーカーまでの遅れ（秒）。出し始めの少しの間は 0 と読める */
  let assumed = 0;

  const cancel = (): void => {
    for (const [node, { at, order }] of waiting) {
      if (context !== null && at > context.currentTime) node.stop();
      else started = Math.max(started, order);
    }
    waiting.clear();
    schedule.reset();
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
        voices = new Map(PITCHES.flatMap((pitch, side) => (Object.keys(VOICES) as StrikeKind[]).map((kind) => [`${side}/${kind}`, voice(made, kind, pitch)] as const)));
      }
      // 端末の側で止められていることもある（電話など）。動かせなければ、次に押したときにまた試す
      if (context.state !== 'running') context.resume().catch(() => {});
    },
    cancel,
    follow(player, operated) {
      const { movement, motion, behind, beat, record, seconds, speed } = player;
      const running = (motion === 'run' || motion === 'live') && beat !== null;
      const audio = context;
      const silent = audio === null || audio.state !== 'running';
      const changed = player !== followed;
      if (operated || changed || !running || behind) cancel();
      // 止めた後や、時計を作り直した後は、同じところをもう一度鳴らしてよい
      if (!running || changed) started = -1;
      followed = player;
      if (!running || behind || silent || audio.currentTime < 0.1) return; // 初めの 0.1 秒は、音の時計の進みがそろわない
      const delay = audio.outputLatency || 0;
      if (Math.abs(delay - assumed) > SHIFT) {
        cancel();
        assumed = delay;
      }
      const strikes = schedule.next({ movement, count: record.state.beat, beat, seconds, speed, now: audio.currentTime, delay });
      for (const { beat: count, kind, at } of strikes) {
        const order = count * STRIKES.length + STRIKES.indexOf(kind);
        if (order <= started) continue;
        const node = audio.createBufferSource();
        node.buffer = voices.get(`${count % 2}/${kind}`) ?? null;
        node.connect(audio.destination);
        node.onended = () => {
          // 取り消した音は、もう waiting に無い
          if (waiting.delete(node)) started = Math.max(started, order);
        };
        waiting.set(node, { at, order });
        node.start(at);
      }
    },
    close() {
      cancel();
      void context?.close();
      context = null;
    },
  };
}
