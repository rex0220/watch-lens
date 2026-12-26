import type { Movement } from '../../engine';
import { type SampleId, sampleJson, sampleMovement } from '../../samples';
import { isStopwatch } from './look';
import { bytesOf, laidOut, MAX_BYTES, readJson } from './json-text';

// 動かしている機構の出どころ（docs/architecture.md 5.22・AD-45）。エンジンと図は、どれも同じ Movement として扱う。

/** 公開しているモデルか、「作る」で作った機構か、共有 URL で受け取った機構か */
export type Source = { readonly kind: 'model'; readonly id: SampleId } | { readonly kind: 'own' | 'shared' };
export const isModel = (source: Source): boolean => source.kind === 'model';

/** 動かしている機構 */
export interface Machine {
  readonly source: Source;
  readonly movement: Movement;
  /** 機構 JSON の文字。モデルでは、写すときに作るので null */
  readonly json: string | null;
  /** 値を比べる相手のモデル。「作る」で写したときに、引き継ぐ */
  readonly against: SampleId | null;
  /** 動かすごとに進める番号。同じ出どころのまま中身が替わっても、別の機構として扱う */
  readonly serial: number;
  /** 共有 URL に入れる、縮めた機構（`w`）。受け取ったものは、そのまま使う。まだ縮めていなければ null */
  readonly packed: string | null;
}

export const modelMachine = (id: SampleId): Machine => ({ source: { kind: 'model', id }, movement: sampleMovement(id), json: null, against: id, serial: 0, packed: null });

/** 出どころを見分ける文字。モデルの一覧の値と、案内の位置に使う。モデルの ID に、`own` と `shared` は無い */
export const sourceKey = (source: Source): string => (source.kind === 'model' ? source.id : source.kind);
/** 画面の部品の `key`。番号の違う機構では、部品の選択や拡大図の前のビートなどを、まとめて初めに戻す。モデルの間では、いままでどおり引き継ぐ */
export const machineKey = ({ source, serial }: Machine): string => (source.kind === 'model' ? 'model' : `${source.kind}-${serial}`);

/** 機構 JSON の値。文字には、BOM や ``` の囲みが付いていることがあるので、作りかけと同じに読む */
const valueOf = ({ json }: Machine): unknown => {
  const read = readJson(json ?? '');
  return read.ok ? read.value : null;
};
/** 書き直した文字。改行が入ったり、数の書き方が変わったりして上限を超えるなら、検査を通った、元の文字のまま */
const within = (made: string, { json }: Machine): string => (bytesOf(made) > MAX_BYTES ? (json ?? '') : made);
/** 共有 URL に入れるための、空白を省いた機構 JSON */
export const compactOf = (machine: Machine): string => within(JSON.stringify(valueOf(machine)), machine);

/** 作りかけが無いときに、「作る」で初めに写すモデル。いまのモデルで、ストップウォッチは写せないので、時計にする。共有された機構は、「写す」で選ぶまで写さない */
export const startingModel = ({ source, movement }: Machine): SampleId => (source.kind === 'model' && !isStopwatch(movement) ? source.id : movement.kind === 'quartz' ? 'quartz-1' : 'small-second-1');

/** 作りかけに写す文字。URL で受け取った機構は、空白を省いてあるので、書き直す */
export function jsonOf(machine: Machine): string {
  const { source, json } = machine;
  return source.kind === 'model' ? laidOut(sampleJson(source.id)) : source.kind === 'shared' ? within(laidOut(valueOf(machine)), machine) : (json ?? '');
}
