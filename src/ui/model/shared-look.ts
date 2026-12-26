import type { Movement, State } from '../../engine';
import { isSampleId, type SampleId, sampleMovement } from '../../samples';
import { decodeOwn, decodeShare, encodeOwn, encodeShare, type LookText, type OwnRefusal, packedIn, readGroup, type Shared, type ShareProblem } from '../../share';
import { examine } from './examine';
import { barsLab, type Figure, FIGURES, FIRST_LAYERS, type LabValues, LAB_VALUES, type Layer, type Layers, type LayerSets, layerSide, layersIn, type Layout, type Mode, type Stance, type Values, VALUES, type View, VIEWS } from './look';
import { bounded, FIRST_ORBITS, GAPS, type Orbit } from './orbit';
import { type PartKey, partKeys } from './parts';
import { unpack } from './pack';
import type { Opening, Player } from './player';
import { type Machine, modelMachine } from './source';
import { type Facing, FRONT } from './turntable';

// 共有 URL と、図の見え方（SHR-02・SHR-03、docs/architecture.md 5.19・5.22・AD-35）。
// 開くときは、必ずここの arrive を通す（見本の URL なら openShared）。機構も時計の状態も見え方も、すべての検査を終えてから返す。

/** 初めに見せるモデル */
export const FIRST_SAMPLE: SampleId = 'small-second-1';

/** 共有 URL で再現する見え方。言語・配置・音・速さは入れない（P32）。「眺める」は対象にしない（P35） */
export interface SharedLook {
  readonly mode: Exclude<Mode, 'enjoy'>;
  readonly figure: Figure;
  readonly view: View;
  readonly facing: Facing;
  readonly layers: LayerSets;
  readonly selected: PartKey | null;
  readonly values: Values;
  readonly labValues: LabValues;
}

/** 故障か、実験の設定があるか。次のビートからの設定だけのときも */
const tried = ({ faults, quartz }: State): boolean => faults !== undefined || quartz?.trial !== undefined || quartz?.next !== undefined;
/** 初めの見え方。figure は、その窓の幅で、初めに見せる図 */
const firstLook = (state: State | undefined, figure: Figure): SharedLook => ({
  mode: state !== undefined && tried(state) ? 'lab' : 'learn',
  figure,
  view: 'skeleton',
  facing: FRONT,
  layers: FIRST_LAYERS,
  selected: null,
  values: 'part',
  labValues: 'sound',
});

const SHARED_MODES = ['learn', 'lab'] as const satisfies readonly Mode[];
const TURNED = ['solid', 'spread'] as const satisfies readonly Stance[];
/** `layers` の桁の順。機構の種類ごとに持つ。公開した後は変えない。層が増えたら、末尾に足す */
export const LAYER_DIGITS = {
  mechanical: ['main', 'escapement', 'motion', 'control', 'winding', 'force', 'names', 'sizes'],
  quartz: ['main', 'motor', 'power', 'motion', 'force', 'names', 'sizes'],
} as const satisfies Readonly<Record<Movement['kind'], readonly Layer[]>>;
const among = <T extends string>(list: readonly T[], value: string): value is T => list.some((each) => each === value);

/** 0.1 刻みに、0 に近いほうへ丸める。動かせる範囲（5.15）を出ない。-0 も、文字にすると 0 になる */
const trimmed = (value: number): number => Math.trunc(value * 10) / 10;
const tidy = ({ yaw, pitch, gap }: Orbit): Orbit => ({ yaw: trimmed(yaw), pitch: trimmed(pitch), gap: trimmed(gap) });
const sameOrbit = (a: Orbit, b: Orbit): boolean => a.yaw === b.yaw && a.pitch === b.pitch && a.gap === b.gap;

/** いま図に効いていて、初めと違うものだけを書く。figure と layout は、いまの窓のもの */
function writeLook(look: SharedLook, movement: Movement, state: State, figure: Figure, layout: Layout): LookText {
  const first = firstLook(state, figure);
  const { mode, view, selected } = look;
  const { stance, back, orbit } = look.facing;
  // 文字盤だけの見え方は、正面だけで、図に出すものも選べない
  const turned = view !== 'dial' && stance !== 'front';
  const side = layerSide(stance);
  const [layers, usual] = [look.layers[side], first.layers[side]];
  const inside = layersIn(movement);
  const { yaw, pitch, gap } = tidy(orbit);
  const [value, usualValue] = mode === 'lab' ? [look.labValues, first.labValues] : [look.values, first.values];
  const fit = layout === 'fit';
  return {
    ...(mode === first.mode ? {} : { mode }),
    ...(!fit || look.figure === first.figure ? {} : { figure: look.figure }),
    ...(view === first.view ? {} : { view }),
    ...(turned ? { stance, orbit: [yaw, pitch, gap].join() } : {}),
    ...(turned && back ? { back: '1' } : {}),
    ...(view === 'dial' || inside.every((layer) => layers[layer] === usual[layer]) ? {} : { layers: LAYER_DIGITS[movement.kind].map((layer) => Number(inside.includes(layer) ? layers[layer] : usual[layer])).join('') }),
    ...(selected === null ? {} : { pick: selected }),
    ...(!fit || value === usualValue ? {} : { value }),
  };
}

/** 見え方の文字を読む。書かれていないものは、初めのまま。値の書き方が違えば unreadable、ありえない値と組み合わせは impossible */
function readLook(text: LookText, movement: Movement, state: State, figure: Figure): SharedLook | ShareProblem {
  const first = firstLook(state, figure);
  const { mode = first.mode, view = first.view, stance, orbit: angles, back, layers: digits, pick, value } = text;
  const shown = text.figure ?? first.figure;
  if (!among(SHARED_MODES, mode) || !among(FIGURES, shown) || !among(VIEWS, view)) return 'unreadable';
  if ((stance !== undefined && !among(TURNED, stance)) || (back !== undefined && back !== '1')) return 'unreadable';
  if (mode === 'lab' && barsLab(movement)) return 'impossible';
  if (view === 'dial' && [stance, digits].some((each) => each !== undefined)) return 'impossible';
  if (stance === undefined && [angles, back].some((each) => each !== undefined)) return 'impossible';

  let facing = FRONT;
  if (stance !== undefined) {
    const orbit = angles === undefined ? FIRST_ORBITS[stance] : readGroup(angles, ['yaw', 'pitch', 'gap']);
    if (orbit === null) return 'unreadable';
    if (!sameOrbit(orbit, tidy(orbit)) || !sameOrbit(orbit, bounded(orbit)) || (stance === 'solid' && orbit.gap !== GAPS.least)) return 'impossible';
    facing = { stance, back: back === '1', orbit };
  }

  let { layers } = first;
  if (digits !== undefined) {
    const order: readonly Layer[] = LAYER_DIGITS[movement.kind];
    if (!/^[01]+$/.test(digits) || digits.length !== order.length) return 'unreadable';
    const side = layerSide(facing.stance);
    const read: Layers = { ...layers[side], ...Object.fromEntries(order.map((layer, index) => [layer, digits[index] === '1'])) };
    const inside = layersIn(movement);
    if (order.some((layer) => !inside.includes(layer) && read[layer] !== layers[side][layer])) return 'impossible';
    layers = { ...layers, [side]: read };
  }

  const selected = pick === undefined ? null : partKeys(movement).find((key) => key === pick);
  if (selected === undefined) return 'impossible';

  let { values, labValues } = first;
  if (value !== undefined) {
    if (mode === 'lab' ? among(LAB_VALUES, value) : among(VALUES, value)) {
      if (mode === 'lab') labValues = value as LabValues;
      else values = value as Values;
    } else return among([...VALUES, ...LAB_VALUES], value) ? 'impossible' : 'unreadable';
  }
  return { mode, figure: shown, view, facing, layers, selected, values, labValues };
}

/** 開いた後の、時計と見え方。problem は、開けなかったわけ。そのときは、初めのモデルを、初めの見え方で見せる */
export interface Opened {
  readonly sample: SampleId;
  readonly opening: Opening | undefined;
  readonly look: SharedLook;
  readonly problem: ShareProblem | null;
}

/** 何も書かれていないアドレスから始める。 */
export const fresh = (figure: Figure, problem: ShareProblem | null = null): Opened => ({ sample: FIRST_SAMPLE, opening: undefined, look: firstLook(undefined, figure), problem });

/** 読んだ値の、時計の状態と見え方 */
function see({ state, place, clean, look: written = {} }: Shared, movement: Movement, figure: Figure): Pick<Opened, 'opening' | 'look'> | ShareProblem {
  const look = readLook(written, movement, state, figure);
  return typeof look === 'string' ? look : { opening: { state, place, clean }, look };
}

/** 見本の共有 URL の `#` の後ろを開く。figure は、この窓の幅で、初めに見せる図。例外は出さない。 */
export function openShared(text: string, figure: Figure): Opened {
  const read = decodeShare(text, isSampleId, sampleMovement);
  if (!read.ok) return fresh(figure, read.problem);
  const { sample } = read.shared;
  const seen = see(read.shared, sampleMovement(sample), figure);
  return typeof seen === 'string' ? fresh(figure, seen) : { sample, ...seen, problem: null };
}

/** 開いた後の、機構と、時計と見え方 */
export interface Arrival extends Omit<Opened, 'sample'> {
  readonly machine: Machine;
}
export const arrivalOf = ({ sample, ...rest }: Opened): Arrival => ({ machine: modelMachine(sample), ...rest });

/** 共有 URL の `#` の後ろを開く。機構の入った URL は、展開するので、後から届く（5.22）。例外は出さない。 */
export function arrive(text: string, figure: Figure): Arrival | Promise<Arrival> {
  const packed = packedIn(text);
  return packed === null ? arrivalOf(openShared(text, figure)) : arriveOwn(text, packed, figure);
}
async function arriveOwn(text: string, packed: string, figure: Figure): Promise<Arrival> {
  const no = (problem: ShareProblem): Arrival => arrivalOf(fresh(figure, problem));
  const unpacked = await unpack(packed);
  if (!unpacked.ok) return no(unpacked.problem);
  const { made, trouble } = examine(unpacked.text);
  if (made === null) return no(trouble === null || trouble.why === 'large' ? 'unbuildable' : 'unreadable');
  const { movement } = made;
  const read = decodeOwn(text, movement);
  const seen = read.ok ? see(read.shared, movement, figure) : read.problem;
  return typeof seen === 'string' ? no(seen) : { machine: { source: { kind: 'shared' }, movement, json: unpacked.text, against: null, serial: 0, packed }, ...seen, problem: null };
}

/** いまの時計と見え方を、共有 URL の `#` の後ろに書く文字にする。作れなければ null。figure は、この窓の幅で、初めに見せる図 */
export const shareText = (sample: SampleId, player: Player, look: SharedLook, figure: Figure, layout: Layout): string | null => encodeShare({ sample, ...shown(player, look, figure, layout) });
/** 同じく、自分の機構か共有された機構を、機構ごと書く。packed は、縮めた機構 JSON。作れなければ、そのわけ */
export const ownText = (packed: string, player: Player, look: SharedLook, figure: Figure, layout: Layout): { readonly text: string } | OwnRefusal => encodeOwn(packed, shown(player, look, figure, layout));
const shown = ({ movement, record: { state }, place, healthy }: Player, look: SharedLook, figure: Figure, layout: Layout): Omit<Shared, 'sample'> => ({
  state,
  place,
  clean: healthy ?? undefined,
  look: writeLook(look, movement, state, figure, layout),
});
