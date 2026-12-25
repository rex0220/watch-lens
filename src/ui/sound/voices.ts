import type { StrikeKind } from '../model/sounds';

// チクタクの音の波形（docs/architecture.md 5.14）。DOM を使わない。
// 音色と大きさは、それらしく合成した仮のもので、録音でも計算の結果でもない。名前は、音色の目安。

/** 選べる音の種類。選ぶ欄に並べる順 */
export const VOICES = ['wrist', 'pocket', 'alarm', 'wall', 'soft'] as const;
export type Voice = (typeof VOICES)[number];
export const isVoice = (value: unknown): value is Voice => VOICES.some((voice) => voice === value);

/** 部品が 1 回当たる音: 大きさと、重ねる正弦波（周波数 Hz、減る速さ 秒） */
interface Hit {
  readonly level: number;
  readonly tones: readonly (readonly [hertz: number, decay: number])[];
}

interface Recipe {
  readonly hits: Readonly<Record<StrikeKind, Hit>>;
  /** 当たった瞬間の雑音の、大きさと減る速さ（秒） */
  readonly noise: readonly [level: number, decay: number];
  /** 立ち上がりの長さ（秒） */
  readonly attack: number;
  /** 入りヅメの側と、出ヅメの側の、音の高さ */
  readonly pitches: readonly [entry: number, exit: number];
  /** 長さ（秒）。いちばん長く残る正弦波が、聞こえなくなるまで */
  readonly length: number;
}

const RECIPES: Readonly<Record<Voice, Recipe>> = {
  // 小さな金属の、高く短い音。v1.0.0 の音のまま
  wrist: {
    hits: {
      unlock: { level: 0.45, tones: [[4300, 0.0016], [6900, 0.001], [1900, 0.004]] },
      impulse: { level: 0.25, tones: [[5200, 0.0012], [8100, 0.0008]] },
      hold: { level: 0.9, tones: [[3100, 0.0028], [5600, 0.0016], [1250, 0.009]] },
    },
    noise: [0.5, 0.0006],
    attack: 0.0001,
    pitches: [1, 0.93],
    length: 0.06,
  },
  // 大きめの部品と厚いケース。少し低く、短く響く
  pocket: {
    hits: {
      unlock: { level: 0.4, tones: [[2500, 0.003], [4100, 0.0018], [1050, 0.007]] },
      impulse: { level: 0.22, tones: [[3000, 0.002], [4700, 0.0013]] },
      hold: { level: 0.85, tones: [[1900, 0.006], [3350, 0.0035], [820, 0.014]] },
    },
    noise: [0.35, 0.0009],
    attack: 0.0001,
    pitches: [1, 0.9],
    length: 0.12,
  },
  // 薄い金属のケースが鳴る。雑音が多く、周波数の比がそろわない音が残る
  alarm: {
    hits: {
      unlock: { level: 0.32, tones: [[3400, 0.004], [5150, 0.0025], [1630, 0.009]] },
      impulse: { level: 0.24, tones: [[4200, 0.003], [6350, 0.002]] },
      hold: { level: 0.72, tones: [[2380, 0.014], [3710, 0.009], [1390, 0.02], [5230, 0.005]] },
    },
    noise: [0.9, 0.0018],
    attack: 0.0001,
    pitches: [1, 0.95],
    length: 0.16,
  },
  // 木の箱に響く、低い音。行きと帰りで高さが違う
  wall: {
    hits: {
      unlock: { level: 0.3, tones: [[820, 0.008], [1560, 0.005]] },
      impulse: { level: 0.15, tones: [[1100, 0.006], [2050, 0.003]] },
      hold: { level: 0.85, tones: [[430, 0.026], [930, 0.016], [1720, 0.007]] },
    },
    noise: [0.25, 0.0012],
    attack: 0.0004,
    pitches: [1, 0.82],
    length: 0.21,
  },
  // 角を丸めた、静かな音。雑音を入れない
  soft: {
    hits: {
      unlock: { level: 0.2, tones: [[980, 0.006]] },
      impulse: { level: 0.1, tones: [[1240, 0.005]] },
      hold: { level: 0.45, tones: [[700, 0.013], [1050, 0.008]] },
    },
    noise: [0, 0.001],
    attack: 0.002,
    pitches: [1, 0.89],
    length: 0.11,
  },
};

/** 1 つの音の波形。-1〜1 の値を、毎秒 rate 個で並べる。side は、入りヅメの側（0）か出ヅメの側（1） */
export function wave(voice: Voice, kind: StrikeKind, side: 0 | 1, rate: number): Float32Array<ArrayBuffer> {
  const { hits, noise, attack, pitches, length } = RECIPES[voice];
  const { level, tones } = hits[kind];
  const data = new Float32Array(Math.ceil(rate * length));
  let seed = 1;
  for (let i = 0; i < data.length; i += 1) {
    const at = i / rate;
    seed = (seed * 16807) % 2147483647;
    let value = ((seed / 2147483647) * 2 - 1) * noise[0] * Math.exp(-at / noise[1]);
    for (const [hertz, decay] of tones) value += (Math.sin(2 * Math.PI * hertz * pitches[side] * at) * Math.exp(-at / decay)) / tones.length;
    data[i] = value * level * Math.min(1, at / attack);
  }
  return data;
}
