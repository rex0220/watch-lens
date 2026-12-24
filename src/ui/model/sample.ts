import { compileMovement, type Movement, parseMovement } from '../../engine';
import smallSecond from '../../samples/small-second.json';

/** 見本の機構を読む。見本はテストで確かめてあるので、診断が出るのは見本を書き間違えたときだけ。 */
function load(json: unknown): Movement {
  const parsed = parseMovement(json);
  if (!parsed.ok) throw new Error(parsed.diagnostics.map(({ where, message }) => `${where}: ${message}`).join('\n'));
  const result = compileMovement(parsed.definition);
  if (!result.ok) throw new Error(result.diagnostics.map(({ where, message }) => `${where}: ${message}`).join('\n'));
  return result.movement;
}

export const SMALL_SECOND = load(smallSecond);
