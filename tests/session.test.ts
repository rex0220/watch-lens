import { describe, expect, it } from 'vitest';
import { beatFrom, createSession, DEFAULT_HISTORY_LIMIT, type HistoryRecord, initialState, type Ratio, ratio, type Session } from '../src/engine';
import { compiled, fixed, gear, machine, mesh, randomNumbers, sample } from './helpers';

const { movement } = compiled(sample('small-second'));
/** 10 巻きが 45 ビートでほどける機構。止まるところと巻き上げを、短い操作で試せる。 */
const short = compiled(machine([gear('a', 60), gear('b', 9)], [fixed('spring', 'b'), mesh('b', 'a'), fixed('a', 'escape')])).movement;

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

describe('履歴は、外から書き換えられない（STP-02・TST-02）', () => {
  it('返した記録も、機構も凍結してある', () => {
    const session = createSession(short);
    session.step();
    session.wind(ratio(1, 9));
    session.step();
    const unfrozen: string[] = [];
    const visit = (value: unknown, path: string): void => {
      if (typeof value !== 'object' || value === null) return;
      if (!Object.isFrozen(value)) unfrozen.push(path);
      for (const [key, inner] of Object.entries(value)) visit(inner, `${path}.${key}`);
    };
    for (let at = 0; at <= session.latest; at += 1) visit(session.record(at), `record${at}`);
    visit(session.movement, 'movement');
    expect(unfrozen).toEqual([]);
  });

  it('巻き上げに渡した分数を、後から書き換えても変わらない', () => {
    const session = createSession(short);
    steps(session, 5);
    const amount = { num: 2n, den: 18n };
    session.wind(amount);
    amount.num = 5n;
    expect(session.current.cause).toEqual({ type: 'wind', turns: ratio(1, 9) });
    expect(session.current.state.wound).toEqual(ratio(91, 9));
  });
});

describe('でたらめな操作を、別に書いた単純な実装と比べる（STP-02〜STP-05・TST-02）', () => {
  /**
   * エンジンの計算を使わない実装。short の機構は 1 ビートに 2/9 回転ほどけるので、1/9 回転を 1 とする整数で数える。
   * 記録はすべて写して持ち、上限は最後に当てはめる。速さは考えない。
   */
  const FULL = 90;
  type Simple = { position: number; cause: string; beat: number; wound: number };
  const simulate = (limit: number) => {
    const first = (): Simple => ({ position: 0, cause: '初期状態', beat: 0, wound: FULL });
    let records = [first()];
    let at = 0; // records の中の番号
    const push = (next: Omit<Simple, 'position'>) => {
      records = [...records.slice(0, at + 1), { position: records[at]!.position + 1, ...next }].slice(-limit);
      at = records.length - 1;
    };
    return {
      records: () => records,
      current: () => records[at]!,
      step(): string | null {
        const { beat, wound } = records[at]!;
        if (at < records.length - 1) at += 1;
        else if (wound - 2 * beat >= 2) push({ cause: 'ビート', beat: beat + 1, wound });
        else return 'mainspring-empty';
        return null;
      },
      back(): boolean {
        if (at === 0) return false;
        at -= 1;
        return true;
      },
      seek: (position: number) => void (at = records.findIndex((record) => record.position === position)),
      wind(ninths: number): number {
        const { beat, wound } = records[at]!;
        const added = Math.min(ninths, FULL - (wound - 2 * beat));
        if (added > 0) push({ cause: `巻き上げ ${added}`, beat, wound: wound + added });
        return added;
      },
      reset() {
        records = [first()];
        at = 0;
      },
    };
  };
  /** エンジンの記録を、上の形に直す。 */
  const ninths = ({ num, den }: Ratio): number => {
    expect(9n % den).toBe(0n);
    return Number((num * 9n) / den);
  };
  const simplify = ({ position, cause, state }: HistoryRecord): Simple => ({
    position,
    cause: cause.type === 'initial' ? '初期状態' : cause.type === 'beat' ? 'ビート' : `巻き上げ ${ninths(cause.turns)}`,
    beat: state.beat,
    wound: ninths(state.wound),
  });

  it.each([1, 2, 7, 40])('上限 %i 件', (limit) => {
    const random = randomNumbers(limit);
    const session = createSession(short, { limit });
    const model = simulate(limit);
    const seen = { 分岐: 0, 停止: 0, 上限: 0, 端数: 0 };
    /** 記録を初めて見たときの写し。振り角と経過時間は、この写しと比べる（ビットまで同じか） */
    const copies = new WeakMap<Simple, HistoryRecord>();
    for (let i = 0; i < 6000; i += 1) {
      const kind = random();
      if (kind < 0.8) {
        const stopped = model.step();
        expect(session.step()).toBe(stopped);
        if (stopped !== null) seen.停止 += 1;
      } else if (kind < 0.93) {
        expect(session.stepBack()).toBe(model.back());
      } else if (kind < 0.95) {
        const to = session.oldest + Math.floor(random() * (session.latest - session.oldest + 1));
        session.seek(to);
        model.seek(to);
      } else if (kind < 0.998) {
        const amount = 1 + Math.floor(random() * 12);
        const past = session.current.position < session.latest;
        const added = model.wind(amount);
        expect(ninths(session.wind(ratio(amount, 9)))).toBe(added);
        if (added > 0 && past) seen.分岐 += 1;
        if (added % 2 === 1) seen.端数 += 1;
      } else {
        session.reset();
        model.reset();
      }
      if (session.oldest > 0) seen.上限 += 1;
      const records = model.records();
      expect([session.oldest, session.latest]).toEqual([records[0]!.position, records.at(-1)!.position]);
      expect(simplify(session.current)).toEqual(model.current());
      const copy = copies.get(model.current());
      if (copy === undefined) {
        copies.set(model.current(), structuredClone(session.current));
        const { position, cause, state } = session.current;
        if (position > session.oldest) {
          // 新しい記録は、1 つ前の記録から決まる。巻き上げは、振り角と経過時間を変えない
          const before = session.record(position - 1).state;
          const beat = beatFrom(short, before);
          expect(state).toEqual(cause.type === 'wind' ? { ...before, wound: state.wound } : typeof beat === 'string' ? beat : beat.next);
          if (cause.type === 'beat') expect(state.elapsed).toBeGreaterThan(before.elapsed);
        }
      }
      if (copy !== undefined) expect(session.current).toEqual(copy);
      if (i % 20 === 0) expect(records.map(({ position }) => simplify(session.record(position)))).toEqual(records);
    }
    for (const [name, count] of Object.entries(seen)) if (name !== '分岐' || limit > 1) expect([name, count > 0]).toEqual([name, true]);
  });
});
