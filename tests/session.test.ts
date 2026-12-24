import { describe, expect, it } from 'vitest';
import { type Cause, createSession, DEFAULT_HISTORY_LIMIT, type HistoryRecord, initialState, nextBeat, ratio, type Session, type State, windMainspring } from '../src/engine';
import { compiled, fixed, gear, machine, mesh, randomNumbers, sample } from './helpers';

const { movement } = compiled(sample('small-second'));
/** 10 巻きが 45 ビートでほどける機構。止まるところと巻き上げを、短い操作で試せる。 */
const short = compiled(machine([gear('a', 60), gear('b', 9)], [fixed('spring', 'b'), mesh('b', 'a'), fixed('a', 'escape')])).movement;

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}
const steps = (session: Session, count: number) => {
  for (let i = 0; i < count; i += 1) session.step();
};

describe('履歴（STP-01〜STP-05）', () => {
  it('Step は 1 ビート進み、Step Back は、すべての値が同じ状態に戻す', () => {
    const session = createSession(movement);
    steps(session, 100);
    const before = session.current;
    const copy = structuredClone(before);
    expect(session.step()).toBeNull();
    expect(session.current).toMatchObject({ position: 101, cause: { type: 'beat' }, state: { beat: 101 } });
    expect(session.stepBack()).toBe(true);
    expect(session.current).toBe(before);
    expect(session.current).toEqual(copy);
  });

  it('いちばん古い記録では、Step Back は何もしない', () => {
    const session = createSession(movement);
    expect(session.stepBack()).toBe(false);
    expect(session.current).toMatchObject({ position: 0, cause: { type: 'initial' }, state: { beat: 0 } });
  });

  it('過去位置からの Step は、記録をそのままたどる', () => {
    const session = createSession(movement);
    steps(session, 10);
    const kept = session.record(6);
    session.seek(5);
    session.step();
    expect(session.current).toBe(kept);
    expect(session.latest).toBe(10);
    for (const bad of [-1, 11, 0.5, Number.NaN]) expect(() => session.seek(bad)).toThrow(RangeError);
    expect(session.current.position).toBe(6);
  });

  it('巻き上げは 1 件の記録で、ビートを進めない。過去位置なら、後の記録を捨てる', () => {
    const session = createSession(short);
    steps(session, 20);
    session.seek(10);
    expect(session.wind(ratio(1))).toEqual(ratio(1));
    expect(session.current).toMatchObject({ position: 11, cause: { type: 'wind', turns: ratio(1) }, state: { beat: 10 } });
    expect(session.latest).toBe(11);
    session.step();
    expect(session.current.state.beat).toBe(11);
    session.stepBack();
    session.stepBack();
    expect(session.current).toMatchObject({ position: 10, state: { beat: 10, wound: ratio(10) } });
    session.step(); // 記録が操作でも、1 件だけ進む
    expect(session.current).toMatchObject({ position: 11, state: { beat: 10 } });
  });

  it('満巻きで巻いても、後の記録を捨てない', () => {
    const session = createSession(movement);
    steps(session, 3);
    session.seek(0);
    expect(session.wind(ratio(1))).toEqual(ratio(0));
    expect([session.current.position, session.latest]).toEqual([0, 3]);
  });

  it('止まった後の Step は、理由を返し、履歴を増やさない（MOV-08・ENG-06）', () => {
    const session = createSession(short);
    let count = 0;
    while (session.step() === null) count += 1;
    expect(session.current).toMatchObject({ position: count, state: { beat: count } });
    expect(session.step()).toBe('mainspring-empty');
    expect(session.latest).toBe(count);
    session.wind(ratio(1));
    expect(session.step()).toBeNull();
  });

  it('上限を超えたら古いものから捨て、番号は振り直さない', () => {
    const session = createSession(movement, { limit: 5 });
    steps(session, 4);
    expect([session.oldest, session.latest]).toEqual([0, 4]);
    steps(session, 19);
    expect([session.oldest, session.latest]).toEqual([19, 23]);
    expect(() => session.record(18)).toThrow(RangeError);
    while (session.stepBack());
    expect(session.current).toMatchObject({ position: 19, state: { beat: 19 } });
    session.reset();
    expect([session.oldest, session.latest, session.current.state]).toEqual([0, 0, initialState(movement)]);
    for (const limit of [0, 1.5, Number.NaN]) expect(() => createSession(movement, { limit })).toThrow(RangeError);
  });

  it('既定の上限で、100,000 件を残す', () => {
    const session = createSession(movement);
    steps(session, 250_000);
    expect(DEFAULT_HISTORY_LIMIT).toBe(100_000);
    expect([session.oldest, session.latest]).toEqual([150_001, 250_000]);
    expect(session.record(150_001).state.beat).toBe(150_001);
  });
});

describe('でたらめな操作を、すべて写しておく単純な実装と比べる（STP-02〜STP-05・TST-02）', () => {
  /** 記録をすべて写して持ち、上限は最後に当てはめる。速さは考えない。 */
  const simulate = (limit: number) => {
    let records: HistoryRecord[] = [{ position: 0, cause: { type: 'initial' }, state: initialState(short) }];
    let at = 0; // records の中の番号
    const push = (cause: Cause, state: State) => {
      const position = records[at]!.position + 1;
      records = structuredClone([...records.slice(0, at + 1), { position, cause, state }]).slice(-limit);
      at = records.length - 1;
    };
    return {
      records: () => records,
      current: () => records[at]!,
      step: () => {
        if (at < records.length - 1) at += 1;
        else {
          const next = nextBeat(short, records[at]!.state);
          if (next !== null) push({ type: 'beat' }, next);
        }
      },
      back: () => void (at = Math.max(0, at - 1)),
      seek: (position: number) => void (at = records.findIndex((r) => r.position === position)),
      wind: (turns: number) => {
        const { state, wound } = windMainspring(short, records[at]!.state, ratio(turns, 3));
        if (wound.num > 0n) push({ type: 'wind', turns: wound }, state);
      },
      reset: () => {
        records = [{ position: 0, cause: { type: 'initial' }, state: initialState(short) }];
        at = 0;
      },
    };
  };

  it.each([1, 2, 7, 40])('上限 %i 件', (limit) => {
    const random = randomNumbers(limit);
    const session = createSession(short, { limit });
    const model = simulate(limit);
    const seen = { 分岐: 0, 停止: 0, 上限: 0 };
    for (let i = 0; i < 6000; i += 1) {
      const kind = random();
      if (kind < 0.8) {
        const { latest } = session;
        const stopped = session.step() !== null;
        if (stopped) {
          seen.停止 += 1;
          expect(session.latest).toBe(latest);
        }
        model.step();
      } else if (kind < 0.93) {
        session.stepBack();
        model.back();
      } else if (kind < 0.95) {
        const to = session.oldest + Math.floor(random() * (session.latest - session.oldest + 1));
        session.seek(to);
        model.seek(to);
      } else if (kind < 0.998) {
        const turns = 1 + Math.floor(random() * 4);
        const past = session.current.position < session.latest;
        if (session.wind(ratio(turns, 3)).num > 0n && past) seen.分岐 += 1;
        model.wind(turns);
      } else {
        session.reset();
        model.reset();
      }
      if (session.oldest > 0) seen.上限 += 1;
      deepFreeze(session.current); // 記録を後から書き換えれば、例外になる
      const records = model.records();
      expect([session.oldest, session.latest]).toEqual([records[0]!.position, records.at(-1)!.position]);
      expect(session.current).toEqual(model.current());
      if (i % 20 === 0) expect(records.map((r) => session.record(r.position))).toEqual(records);
    }
    expect(seen.停止).toBeGreaterThan(0);
    expect(seen.上限).toBeGreaterThan(0);
    if (limit > 1) expect(seen.分岐).toBeGreaterThan(0);
  });
});
