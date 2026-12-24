import type { ReactNode } from 'react';
import type { PartKey } from '../model/parts';

/** 図の部品を選ぶための値。onSelect が null なら、選べない図（眺めるだけ） */
export interface Selecting {
  readonly selected: PartKey | null;
  readonly onSelect: ((key: PartKey) => void) | null;
}

interface SelectableProps {
  readonly part: PartKey;
  readonly onSelect: Selecting['onSelect'];
  readonly children: ReactNode;
}

/** 押すと選べる、図の部品。キーボードと読み上げでは、部品の一覧（PartPanel）から選ぶ。 */
export function Selectable({ part, onSelect, children }: SelectableProps) {
  if (onSelect === null) return <g>{children}</g>;
  return (
    <g data-part={part} className="cursor-pointer" onClick={() => onSelect(part)}>
      {children}
    </g>
  );
}
