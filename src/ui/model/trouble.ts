import { shown } from '../../text/format';
import { type JsonTrouble, MAX_BYTES } from './json-text';
import type { Words } from './places';
import { kilobytes } from './spec';

/** JSON として読めないわけの文（BLD-05） */
export function troubleText(trouble: JsonTrouble, { t: { check: { trouble: t } } }: Words): string {
  switch (trouble.why) {
    case 'large':
      return t.large(kilobytes(trouble.bytes), kilobytes(MAX_BYTES));
    case 'duplicate':
      return t.duplicate(shown(trouble.name));
    case 'empty':
    case 'end':
    case 'syntax':
    case 'deep':
      return t[trouble.why];
  }
}
