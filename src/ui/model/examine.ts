import { checkMovement, type Diagnostic, type Movement, type MovementDefinition } from '../../engine';
import { reviewFigure } from './figure-check';
import { type JsonNode, type JsonTrouble, readJson } from './json-text';

// 作りかけの検査（BLD-04・05、docs/architecture.md 5.22）。打つたびに、待たせずに調べるもの。

/** 検査を通った機構 */
export interface Made {
  readonly definition: MovementDefinition;
  readonly movement: Movement;
}
export interface Examined {
  readonly text: string;
  /** JSON として読めないわけ。読めれば null */
  readonly trouble: JsonTrouble | null;
  /** 読めた値と、その位置 */
  readonly read: { readonly value: unknown; readonly root: JsonNode } | null;
  /** 動かせる機構。動かせなければ null */
  readonly made: Made | null;
  /** 知らせ。動かせるなら、どれも注意 */
  readonly found: readonly Diagnostic[];
}

export function examine(text: string): Examined {
  const read = readJson(text);
  if (!read.ok) return { text, trouble: read.trouble, read: null, made: null, found: [] };
  const { value, root } = read;
  const checked = checkMovement(value);
  if (!checked.ok) return { text, trouble: null, read: { value, root }, made: null, found: checked.diagnostics };
  const { definition, movement, warnings } = checked;
  return { text, trouble: null, read: { value, root }, made: { definition, movement }, found: [...warnings, ...reviewFigure(definition, movement)] };
}
