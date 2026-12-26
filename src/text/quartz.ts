import type { Turning } from '../explain';
import type { Text } from './index';
import { TURNING_JA } from './ja';

// クオーツのときだけ、画面の辞書から替える文（docs/architecture.md 5.21）。機械式のときに出る文は、元の辞書のまま変えない。

/** 辞書の一部。替えるところだけを書く */
export type Partly<T> = { readonly [K in keyof T]?: T[K] extends (...args: never[]) => unknown ? T[K] : T[K] extends object ? Partly<T[K]> : T[K] };

export const jaQuartz: Partly<Text> = {
  controls: { syncNote: '針を合わせ、回路にもいまの時刻で数え直させて、実際の速さで動かします。' },
  stage: { names: { rest: '待つ' }, fullNames: { rest: '待つ' } },
  happening: {
    hands: (time, turning) => `針を ${time} に合わせ、回路に、秒を数え直させました。次のパルスは、その次の秒の変わり目に始まります。${TURNING_JA[turning]}`,
  },
  watch: {
    views: { escapement: 'モーター', both: '文字盤とモーター' },
    labels: {
      skeleton: '時計の図。輪列に、文字盤の目盛りと針を重ねる。電池からモーターまでと、ローターから分針の車まで、力の伝わる歯車を色で示す',
      train: '輪列とモーターの図。ローターから分針の車まで、力の伝わる歯車を色で示す',
    },
    layers: { main: '輪列' },
    orbit: { model: '層の高さと部品の厚みは、噛み合う順に並べた模式で、実物の寸法ではありません。ローターがいちばん奥で、力は手前へ伝わります。' },
  },
  fit: { figureNames: { escapement: 'モーター' }, valueNames: { energy: '電気の使い道' } },
  meters: { beatsNote: () => '1 ビートは 1 秒', gearsNote: '水晶が正確なときの、分針のずれ' },
  energy: { title: '電気の使い道（いまの 1 ビート）' },
  parts: {
    note: 'ローターから分針の車へ、上から順に力が伝わります',
    speedNote: '角度と速さは時計回りが正で、速さは平均です。トルクは、ローターの軸で決めた輪列の重さ（仮の値）を、歯数の比と噛み合いの効率で、各軸に直したものです。力は、先の軸ほど遅く、強くなります。',
  },
  lab: { valueNames: { sound: 'パルスの記録', energy: '電気の使い道' } },
  share: { tooFar: 'ビート数が 10 億を超えているか、経過した時間が 20 億秒を超えているので、URL を作れません。' },
  footer: '電気とモーターの値は、資料の値、寸法からの見積もり、桁を合わせた仮の値を組み合わせたもので、特定の機種のものではありません。モーターの図は、大きさの比を変えた模式図です。',
};

const TURNING_EN_QUARTZ: Readonly<Record<Turning, string>> = {
  works: 'While the hands are set, the cannon pinion slips, and the motion work turns with the hands (see “Exploded” in “Overlay”).',
  cannon: 'While the hands are set, the cannon pinion slips and turns with them.',
  hands: 'In this movement only the hands are set; no gear turns. A hand whose gear ratio does not match the minute hand stays wrong.',
};

export const enQuartz: Partly<Text> = {
  controls: { syncNote: 'Sets the hands and makes the circuit count again from the current time, then runs at real speed.' },
  stage: { names: { rest: 'Wait' }, fullNames: { rest: 'Wait' } },
  happening: {
    hands: (time, turning) => `The hands were set to ${time}, and the circuit started counting the second again. The next pulse begins as the next second does. ${TURNING_EN_QUARTZ[turning]}`,
  },
  watch: {
    views: { escapement: 'Motor', both: 'Dial and motor' },
    labels: {
      skeleton: 'Drawing of the watch: the gear train and the motor with the dial marks and hands on top. The gears that carry the force, from the rotor to the wheel of the minute hand, are colored',
      train: 'Drawing of the gear train and the motor. The gears that carry the force, from the rotor to the wheel of the minute hand, are colored',
    },
    layers: { main: 'Gear train' },
    orbit: { model: 'The heights and thicknesses are schematic: the layers follow the order in which the gears mesh, not real dimensions. The rotor is at the very back, and the force travels toward the dial.' },
  },
  fit: { figureNames: { escapement: 'Motor' }, valueNames: { energy: 'Power use' } },
  meters: { beatsNote: () => 'one beat is one second', gearsNote: 'of the minute hand, with a perfect crystal' },
  energy: { title: 'Where the power goes (this beat)' },
  parts: {
    note: 'The force travels from the rotor down to the wheel of the minute hand',
    speedNote:
      'Angles and speeds are positive clockwise, and speeds are averages. The torque is the load of the gear train, set at the rotor (a placeholder) and converted by the gear ratios and the mesh efficiency. Each arbor along the way turns more slowly and more strongly.',
  },
  lab: { valueNames: { sound: 'Pulses', energy: 'Power use' } },
  share: { tooFar: 'No URL can be made beyond one billion beats or two billion seconds.' },
  footer: 'The electrical and motor values combine data sheets, estimates from the dimensions and placeholders of a realistic order of magnitude; they do not describe one real movement. The drawing of the motor is schematic, with changed proportions.',
};

/** 元の辞書に、替える文を重ねる。 */
export function replaced<T extends object>(base: T, changes: Partly<T>): T {
  return Object.fromEntries(
    Object.entries(base).map(([key, value]) => {
      const change = (changes as Readonly<Record<string, unknown>>)[key];
      const deeper = typeof change === 'object' && change !== null && typeof value === 'object' && value !== null;
      return [key, change === undefined ? value : deeper ? replaced(value as object, change as object) : change];
    }),
  ) as T;
}
