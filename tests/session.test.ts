import { describe, expect, it } from 'vitest';
import { beatFrom, clockTime, createSession, DEFAULT_HISTORY_LIMIT, type HistoryRecord, initialState, type Session } from '../src/engine';
import { compiled, fixed, gear, machine, mesh, randomNumbers, sample } from './helpers';

const { movement } = compiled(sample('small-second'));
/** 10 巻き（90 歯）が 45 ビートでほどける機構。1 ビートに 2 歯ぶんなので、止まるところと巻き上げを、短い操作で試せる。 */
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
    expect(session.wind(9)).toBe(9);
    expect(session.current).toMatchObject({ position: 11, cause: { type: 'wind', teeth: 9 }, state: { beat: 10, wound: 99 } });
    expect(session.latest).toBe(11);
    session.step();
    expect(session.current.state.beat).toBe(11);
    session.stepBack();
    session.stepBack();
    expect(session.current).toMatchObject({ position: 10, state: { beat: 10, wound: 90 } });
    session.step(); // 記録が操作でも、1 件だけ進む
    expect(session.current).toMatchObject({ position: 11, state: { beat: 10 } });
  });

  it('満巻きで巻いても、後の記録を捨てない', () => {
    const session = createSession(movement);
    steps(session, 3);
    session.seek(0);
    expect(session.wind(1)).toBe(0);
    expect([session.current.position, session.latest]).toEqual([0, 3]);
  });

  it('止まった後の Step は、理由を返し、履歴を増やさない（MOV-08・ENG-06）', () => {
    const session = createSession(short);
    let count = 0;
    while (session.step() === null) count += 1;
    expect(session.current).toMatchObject({ position: count, state: { beat: count } });
    expect(session.step()).toBe('mainspring-empty');
    expect(session.latest).toBe(count);
    session.wind(2);
    expect(session.step()).toBeNull();
    expect(session.step()).toBe('mainspring-empty');
  });

  it('針を合わせるのも 1 件の記録。過去位置なら、後の記録を捨てる（UI-10・STP-04）', () => {
    const session = createSession(movement);
    steps(session, 20);
    session.seek(10);
    const before = session.current.state;
    session.setHands(1234);
    // 合わせた時刻を渡さなければ、いまのビートの初めの時刻
    expect(session.current).toEqual({ position: 11, cause: { type: 'hands', clock: clockTime(movement, { ...before, hands: 1234 }) }, state: { ...before, hands: 1234 }, clean: null, losses: [] });
    expect(session.latest).toBe(11);
    session.step();
    expect(session.current.state).toMatchObject({ beat: 11, hands: 1234 }); // 進めても残る
    session.stepBack();
    session.stepBack();
    expect(session.current.state).toBe(before);
    expect(() => session.setHands(-1)).toThrow(RangeError);
    expect(() => session.setHands(-1, 5)).toThrow(RangeError);
    expect(session.latest).toBe(12); // 失敗した操作は、履歴を変えない
    session.setHands(1234, 5000.25);
    expect(session.current.cause).toEqual({ type: 'hands', clock: 5000.25 });
  });

  it('途中の状態から始められる。Reset は、その状態に戻す（5.3・5.5）', () => {
    const source = createSession(movement);
    steps(source, 30);
    source.setHands(5);
    const start = { ...source.current.state };
    const session = createSession(movement, { start });
    expect(session.current).toEqual({ position: 0, cause: { type: 'initial' }, state: start, clean: null, losses: [] });
    expect(session.stepBack()).toBe(false);
    steps(session, 3);
    steps(source, 3);
    expect(session.current.state).toEqual(source.current.state);
    start.beat = 99; // 渡した値を、後から書き換えても変わらない
    session.reset();
    expect([session.latest, session.current.state.beat]).toEqual([0, 30]);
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
    session.wind(1);
    session.setHands(1);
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
});

describe('でたらめな操作を、別に書いた単純な実装と比べる（STP-02〜STP-05・TST-02）', () => {
  /**
   * エンジンの計算を使わない実装。short の機構は 1 ビートに 2/9 回転、角穴車の 2 歯ぶんほどける。
   * 記録はすべて写して持ち、上限は最後に当てはめる。速さは考えない。
   */
  const FULL = 90;
  type Simple = { position: number; cause: string; beat: number; wound: number; hands: number };
  const simulate = (limit: number) => {
    const first = (): Simple => ({ position: 0, cause: '初期状態', beat: 0, wound: FULL, hands: 0 });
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
        const { beat, wound, hands } = records[at]!;
        if (at < records.length - 1) at += 1;
        else if (wound - 2 * beat >= 2) push({ cause: 'ビート', beat: beat + 1, wound, hands });
        else return 'mainspring-empty';
        return null;
      },
      back(): boolean {
        if (at === 0) return false;
        at -= 1;
        return true;
      },
      seek: (position: number) => void (at = records.findIndex((record) => record.position === position)),
      wind(teeth: number): number {
        const { beat, wound, hands } = records[at]!;
        const added = Math.min(teeth, FULL - (wound - 2 * beat));
        if (added > 0) push({ cause: `巻き上げ ${added}`, beat, wound: wound + added, hands });
        return added;
      },
      setHands(hands: number) {
        const { beat, wound } = records[at]!;
        push({ cause: '針合わせ', beat, wound, hands });
      },
      reset() {
        records = [first()];
        at = 0;
      },
    };
  };
  /** エンジンの記録を、上の形に直す。 */
  const simplify = ({ position, cause, state: { beat, wound, hands } }: HistoryRecord): Simple => ({
    position,
    cause: cause.type === 'wind' ? `巻き上げ ${cause.teeth}` : { initial: '初期状態', beat: 'ビート', hands: '針合わせ', start: 'スタート', stop: 'ストップ', zero: '0 に戻す', fault: '故障', trial: '実験', restore: '戻す' }[cause.type],
    beat,
    wound,
    hands,
  });

  it.each([1, 2, 7, 40])('上限 %i 件', (limit) => {
    const random = randomNumbers(limit);
    const session = createSession(short, { limit });
    const model = simulate(limit);
    const seen = { 分岐: 0, 停止: 0, 上限: 0, 端数: 0, 針合わせ: 0 };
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
      } else if (kind < 0.98) {
        const amount = 1 + Math.floor(random() * 12);
        const past = session.current.position < session.latest;
        const added = model.wind(amount);
        expect(session.wind(amount)).toBe(added);
        if (added > 0 && past) seen.分岐 += 1;
        if (added % 2 === 1) seen.端数 += 1;
      } else if (kind < 0.998) {
        const hands = Math.floor(random() * 86_400_000);
        session.setHands(hands);
        model.setHands(hands);
        seen.針合わせ += 1;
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
          // 新しい記録は、1 つ前の記録から決まる。操作は、ほかの値を変えない
          const before = session.record(position - 1).state;
          const beat = beatFrom(short, before);
          const operated = { wind: { ...before, wound: state.wound }, hands: { ...before, hands: state.hands } };
          if (cause.type === 'wind' || cause.type === 'hands') expect(state).toEqual(operated[cause.type]);
          else expect(state).toEqual(typeof beat === 'string' ? beat : beat.next);
          if (cause.type === 'beat') expect(state.elapsed).toBeGreaterThan(before.elapsed);
        }
      }
      if (copy !== undefined) expect(session.current).toEqual(copy);
      if (i % 20 === 0) expect(records.map(({ position }) => simplify(session.record(position)))).toEqual(records);
    }
    for (const [name, count] of Object.entries(seen)) if (name !== '分岐' || limit > 1) expect([name, count > 0]).toEqual([name, true]);
  });
});
