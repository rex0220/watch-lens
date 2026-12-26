import { type Gear, type Movement, settingFraction, settingOf } from '../../engine';
import { bodyKey, carriesForce, isControlKey, isPowerKey, type PartKey } from './parts';

// 画面の見え方（docs/architecture.md 5.6・5.14・5.17）。見本を替えても保つ。

/** 表示の切り替え（LAB-01） */
export const MODES = ['learn', 'lab', 'build', 'enjoy'] as const;
export type Mode = (typeof MODES)[number];

/** ストップウォッチか。ボタンがあり、時刻が無い */
export const isStopwatch = (movement: Movement): boolean => movement.kind === 'mechanical' && movement.control !== null;
/** 「試す」に出せないモデルか。ストップウォッチだけ（LAB-12） */
export const barsLab = isStopwatch;
/** 別のモデルを選んだ後の表示。「試す」に出せないモデルなら、「学ぶ」に移る */
export const modeAfter = (mode: Mode, movement: Movement): Mode => (mode === 'lab' && barsLab(movement) ? 'learn' : mode);

/** 表示のボタンを押したときに、すること。 */
export interface Switching {
  /** 次の表示 */
  readonly mode: Mode;
  /** 「試す」を選べないモデルなので、わけを出すか（LAB-12） */
  readonly barred: boolean;
  /** 「眺める」に入る（enter）か、出る（leave）か。「学ぶ」と「試す」の間（null）では、時計に何もしない（LAB-01）。「作る」に入ると、画面は時計を止める（5.22） */
  readonly enjoy: 'enter' | 'leave' | null;
}

/** 表示のボタンを押したときに、何をするかを決める（5.17 の表）。 */
export function switchMode(mode: Mode, next: Mode, movement: Movement): Switching {
  if (next === 'lab' && barsLab(movement)) return { mode, barred: true, enjoy: null };
  return { mode: next, barred: false, enjoy: next === mode ? null : next === 'enjoy' ? 'enter' : mode === 'enjoy' ? 'leave' : null };
}

/** 時計の図の見え方。重ねる（輪列に針と目盛り）、輪列だけ、文字盤だけ */
export const VIEWS = ['skeleton', 'train', 'dial'] as const;
export type View = (typeof VIEWS)[number];

/** 図に出す層。重なる順ではなく、選ぶ欄に並べる順 */
export const LAYERS = ['main', 'escapement', 'motor', 'power', 'motion', 'control', 'winding', 'force', 'names', 'sizes'] as const;
export type Layer = (typeof LAYERS)[number];
export type Layers = Readonly<Record<Layer, boolean>>;
/** 機械式だけにある層と、クオーツだけにある層 */
const MECHANICAL_ONLY: readonly Layer[] = ['escapement', 'control', 'winding'];
const QUARTZ_ONLY: readonly Layer[] = ['motor', 'power'];
/** この機構にある層。日の裏は時計だけ、ボタンのしくみはストップウォッチだけにある */
export const layersIn = (movement: Movement): readonly Layer[] => {
  const absent: readonly Layer[] = movement.kind === 'quartz' ? MECHANICAL_ONLY : [...QUARTZ_ONLY, movement.control === null ? 'control' : 'motion'];
  return LAYERS.filter((layer) => !absent.includes(layer));
};
export const INITIAL_LAYERS: Layers = { main: true, escapement: true, motor: true, power: true, motion: false, control: true, winding: true, force: true, names: true, sizes: true };

/** 時計の図の見方（UI-12・5.15）。「文字盤」の見え方と、脱進機の拡大図は、正面だけ */
export const STANCES = ['front', 'solid', 'spread'] as const;
export type Stance = (typeof STANCES)[number];
/** 「分解」の層は、別に持つ。離すと重ならず、時針につながる道が見えるので、初めは日の裏も出す */
export const SPREAD_LAYERS: Layers = { ...INITIAL_LAYERS, motion: true };
export interface LayerSets {
  readonly usual: Layers;
  readonly spread: Layers;
}
export const FIRST_LAYERS: LayerSets = { usual: INITIAL_LAYERS, spread: SPREAD_LAYERS };
/** いまの見方で使う層は、どちらか */
export const layerSide = (stance: Stance): keyof LayerSets => (stance === 'spread' ? 'spread' : 'usual');

/** 「眺める」の見え方（UI-11）。`escapement` は、クオーツではモーターの拡大図を指す（5.21） */
export const ENJOY_VIEWS = [...VIEWS, 'escapement', 'both'] as const;
export type EnjoyView = (typeof ENJOY_VIEWS)[number];
/** 「眺める」では、文字と矢印を出さない */
const PLAIN = { force: false, names: false, sizes: false } as const;
export const ENJOY_LAYERS: Layers = { ...INITIAL_LAYERS, ...PLAIN };
export const ENJOY_SPREAD_LAYERS: Layers = { ...SPREAD_LAYERS, ...PLAIN };

/** 「学ぶ」の配置（5.14）。1 画面に収めるか、全部を縦に並べるか */
export const LAYOUTS = ['fit', 'all'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const isLayout = (value: unknown): value is Layout => LAYOUTS.some((layout) => layout === value);
/** 「1 画面」で大きく見る図。`escapement` は、クオーツではモーターの拡大図を指す（5.21） */
export const FIGURES = ['both', 'watch', 'escapement'] as const;
export type Figure = (typeof FIGURES)[number];
/** 「1 画面」で、1 つずつ出す値 */
export const VALUES = ['part', 'force', 'energy', 'meters'] as const;
export type Values = (typeof VALUES)[number];
/** 「試す」の「1 画面」で、1 つずつ出す値（5.17）。`sound` は、クオーツではパルスの記録を指す（5.21） */
export const LAB_VALUES = ['sound', 'energy', 'part'] as const;
export type LabValues = (typeof LAB_VALUES)[number];

/** 歯車を描く層。力の道から分かれた歯車は、時計では日の裏、ストップウォッチでは 30 分計で、ボタンのしくみに入れる */
export const layerOfGear = (movement: Movement, gear: Gear): Layer => (carriesForce(movement, gear) ? 'main' : movement.kind === 'quartz' || movement.control === null ? 'motion' : 'control');

/** 針を合わせるとき、輪列を残して滑る歯車か（5.20・5.22）。分針の軸にある筒カナと、その先の日の裏の歯車。針だけを合わせる機構では、どれも滑らない */
export const slips = (movement: Movement, gear: Gear): boolean => settingOf(movement)?.gears.has(gear.id) ?? false;
/** 針だけを hands ミリ秒進めたぶん、滑る歯車が余分に回った角度（度） */
export const settingAngle = (movement: Movement, index: number, hands: number): number => settingFraction(movement, index, hands) * 360;
/** 軸 index の歯車を描く角度に、足すぶん（度）。滑らない歯車では 0 */
export const slippedAngle = (movement: Movement, gear: Gear, index: number, hands: number): number => (slips(movement, gear) ? settingAngle(movement, index, hands) : 0);

/** 部品を描く層。ガンギ車の軸は、カナが表輪列に、本体が脱進機にある。ローターの軸は、カナが輪列に、磁石がモーターにある */
function layersOf(movement: Movement, key: PartKey): readonly Layer[] {
  if (movement.kind === 'quartz') {
    if (isPowerKey(key)) return [key === 'coil' || key === 'stator' ? 'motor' : 'power'];
    if (key === bodyKey(movement.rotorBody)) return ['main', 'motor'];
    return [movement.path.some((index) => bodyKey(index) === key) ? 'main' : 'motion'];
  }
  const { path, escapeBody, control } = movement;
  if (key === 'ratchet' || key === 'click') return ['winding'];
  if (key === 'fork' || key === 'balance') return ['escapement'];
  if (isControlKey(key)) return ['control'];
  if (key === bodyKey(escapeBody)) return ['main', 'escapement'];
  return [path.some((index) => bodyKey(index) === key) ? 'main' : control === null ? 'motion' : 'control'];
}

/** 選んだ部品が見えるように、いま見ている側の、その層を出す。もう片方は変えない。 */
export function revealing(movement: Movement, sets: LayerSets, stance: Stance, key: PartKey): LayerSets {
  const side = layerSide(stance);
  const hidden = layersOf(movement, key).filter((layer) => !sets[side][layer]);
  return hidden.length === 0 ? sets : { ...sets, [side]: { ...sets[side], ...Object.fromEntries(hidden.map((layer) => [layer, true])) } };
}
