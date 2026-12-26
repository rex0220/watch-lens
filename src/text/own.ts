import type { Movement } from '../engine';
import type { Language, Text } from './index';
import type { Partly } from './quartz';

// 自分の機構と、共有された機構のときだけ、画面の辞書から替える文（docs/architecture.md 5.22）。
// 部品の値は、利用者が入れたものなので、モデルの出典（資料・見積もり・仮）を付けない（BLD-08・GEN-04）。

const same = (value: string): string => value;
const ja: Partly<Text> = {
  part: { source: { data: same, estimate: same, assumed: same } },
  lab: { renewNote: '開いた URL に、故障を入れる前の時計が書かれていないので、同じ機構を、満巻きの初めの状態で開きます。' },
};
const en: Partly<Text> = {
  part: { source: { data: same, estimate: same, assumed: same } },
  lab: { renewNote: 'The URL you opened does not say what the watch was like before the faults, so this opens the same movement fully wound, in its initial state.' },
};

export const OWN_TEXTS: Readonly<Record<Language, Readonly<Record<Movement['kind'], Partly<Text>>>>> = {
  ja: {
    mechanical: { ...ja, footer: '寸法と物理の値は、この機構で設定したものです。脱進機の図は、寸法を見やすく整えた模式図です。' },
    quartz: {
      part: {
        ...ja.part,
        notes: {
          quartzTrain: 'トルクは、ローターの軸で決めた輪列の重さを、歯数の比と噛み合いの効率で直したものです。先の軸ほど、遅く、強くなります。',
          sources: '計算で求めるもののほかは、この機構で設定した値です。',
        },
      },
      parts: { speedNote: '角度と速さは時計回りが正で、速さは平均です。トルクは、ローターの軸で決めた輪列の重さを、歯数の比と噛み合いの効率で、各軸に直したものです。力は、先の軸ほど遅く、強くなります。' },
      footer: '電気とモーターの値は、この機構で設定したものです。モーターの図は、大きさの比を変えた模式図です。',
    },
  },
  en: {
    mechanical: { ...en, footer: 'Dimensions and physical values are the ones set in this movement. The drawing of the escapement is schematic.' },
    quartz: {
      part: {
        ...en.part,
        notes: {
          quartzTrain: 'The torque is the load of the gear train, set at the rotor and converted by the gear ratios and the mesh efficiency. Each arbor along the way turns more slowly and more strongly.',
          sources: 'Apart from calculated results, these are the values set in this movement.',
        },
      },
      parts: {
        speedNote:
          'Angles and speeds are positive clockwise, and speeds are averages. The torque is the load of the gear train, set at the rotor and converted by the gear ratios and the mesh efficiency. Each arbor along the way turns more slowly and more strongly.',
      },
      footer: 'The electrical and motor values are the ones set in this movement. The drawing of the motor is schematic, with changed proportions.',
    },
  },
};
