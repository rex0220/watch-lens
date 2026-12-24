import { beatFrom, MAX_SHARED_BEATS, type Movement, type Place, placeOf, restoreState, secondsOf, type State } from '../engine';

// 共有 URL の `#` の後ろ（docs/architecture.md 5.9）。機構は見本の ID で、状態は 5 つの値で表す。

const VERSION = '1';
/** これより長い文字は読まない */
const MAX_LENGTH = 1000;
const STATE_KEYS = ['beat', 'wound', 'hands', 'swing', 'elapsed'] as const satisfies readonly (keyof State)[];
const KEYS = ['v', 'm', ...STATE_KEYS, 'stage', 'part'] as const;
type Key = (typeof KEYS)[number];
const isKey = (value: string): value is Key => (KEYS as readonly string[]).includes(value);

export interface Shared<Id extends string = string> {
  /** 見本の ID */
  readonly sample: Id;
  readonly state: State;
  readonly place: Place;
}

/**
 * 開けない理由。unreadable: 形が違う、newer: 知らない版、unknown-sample: 知らない見本、
 * impossible: この機構ではありえない状態。
 */
export type ShareProblem = 'unreadable' | 'newer' | 'unknown-sample' | 'impossible';
export type ShareResult<Id extends string> = { readonly ok: true; readonly shared: Shared<Id> } | { readonly ok: false; readonly problem: ShareProblem };

/** `#` の後ろに書く文字を作る。ビート数が多すぎて、開けるものにならなければ null。 */
export function encodeShare({ sample, state, place }: Shared): string | null {
  if (state.beat > MAX_SHARED_BEATS) return null;
  // String は、読み戻すとビットまで同じ値になる、いちばん短い 10 進で書く（言語仕様）
  const values: Readonly<Record<Key, string | number>> = { v: VERSION, m: sample, ...state, ...place };
  return KEYS.map((key) => `${key}=${values[key]}`).join('&');
}

/** 共有 URL の `#` の後ろを読む。他人が作ったものとして検査する（SHR-02）。例外は出さない。 */
export function decodeShare<Id extends string>(
  text: string,
  isSample: (value: string) => value is Id,
  movementOf: (id: Id) => Movement,
): ShareResult<Id> {
  const no = (problem: ShareProblem): ShareResult<Id> => ({ ok: false, problem });
  if (text.length > MAX_LENGTH) return no('unreadable');
  const values = new Map<Key, string>();
  let unknown = false;
  for (const item of text.split('&')) {
    const at = item.indexOf('=');
    const key = item.slice(0, Math.max(at, 0));
    if (!isKey(key)) unknown = true;
    else if (values.has(key)) return no('unreadable');
    else values.set(key, item.slice(at + 1));
  }
  // 版が違えば、ほかの鍵の意味も分からないので、先に見る
  const version = values.get('v');
  if (version !== undefined && version !== VERSION && /^[1-9]\d{0,3}$/.test(version)) return no('newer');
  if (version !== VERSION || unknown || values.size !== KEYS.length) return no('unreadable');

  /** 数を読む。同じ値の書き方を 1 通りにするため、書き戻して同じ文字になるものだけを受け付ける */
  const number = (key: Key): number => {
    const written = values.get(key) ?? '';
    const value = Number(written);
    return Number.isFinite(value) && String(value) === written ? value : Number.NaN;
  };
  const [beat, wound, hands, swing, elapsed, stage, part] = [...STATE_KEYS, 'stage' as const, 'part' as const].map(number) as [number, number, number, number, number, number, number];
  if ([beat, wound, hands, swing, elapsed, stage, part].some(Number.isNaN)) return no('unreadable');

  const sample = values.get('m') ?? '';
  if (!isSample(sample)) return no('unknown-sample');
  const movement = movementOf(sample);
  const state = restoreState(movement, { beat, wound, hands, swing, elapsed });
  if (typeof state === 'string') return no('impossible');
  const next = beatFrom(movement, state);
  const last = typeof next === 'string' ? 0 : next.segments.length - 1;
  // 段階の終わり（割合 1）は、次の段階の初めと同じところなので、最後の段階でだけ使う
  const inside = part >= 0 && (part < 1 || (part === 1 && stage === last));
  if (!Number.isInteger(stage) || stage < 0 || stage > last || !inside || (last === 0 && part !== 0)) return no('impossible');
  // 振り石がアンクルに触れる角度ちょうどから始まるビートでは、初めの静止の長さが 0 で、そこにはいられない
  if (typeof next !== 'string' && placeOf(next, secondsOf(next, { stage, part })).stage !== stage) return no('impossible');
  return { ok: true, shared: { sample, state, place: { stage, part } } };
}
