import { describe, expect, it } from 'vitest';
import { createKeeper, type Hold } from '../src/ui/hooks/use-wake-lock';
import { randomNumbers } from './helpers';

// 消灯の防止の札を、1 枚だけ持つ部分（DEM-09、docs/architecture.md 5.23）。画面につないだ動きは tests/ui/demo-awake.test.tsx。

/** ブラウザーの札の代わり。手放した知らせ（release）は、すぐに届くことも、後から届くこともある */
class Paper extends EventTarget implements Hold {
  released = false;
  readonly #post: (deliver: () => void) => void;
  constructor(post: (deliver: () => void) => void) {
    super();
    this.#post = post;
  }
  release(): Promise<void> {
    if (!this.released) {
      this.released = true;
      this.#post(() => void this.dispatchEvent(new Event('release')));
    }
    return Promise.resolve();
  }
}
const settled = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

/** 頼みの返事と、手放した知らせを、好きなときに届けられるブラウザー */
function browser(quick: () => boolean = () => true) {
  const papers: Paper[] = [];
  const asks: { readonly grant: () => Paper; readonly refuse: () => void }[] = [];
  const mail: (() => void)[] = [];
  const told: boolean[] = [];
  const state = { hidden: false, asked: 0 };
  const post = (deliver: () => void): void => (quick() ? deliver() : void mail.push(deliver));
  const keeper = createKeeper(
    () => {
      state.asked += 1;
      return new Promise<Hold>((resolve, reject) => {
        asks.push({
          grant: () => {
            const paper = new Paper(post);
            papers.push(paper);
            resolve(paper);
            return paper;
          },
          refuse: () => reject(new DOMException('断る', 'NotAllowedError')),
        });
      });
    },
    () => state.hidden,
    (failed) => void told.push(failed),
  );
  const live = (): readonly Paper[] => papers.filter(({ released }) => !released);
  return { keeper, state, asks, papers, mail, told, live };
}

describe('消灯の防止の札（DEM-09）', () => {
  it('頼んでいる間と、持っている間は、重ねて頼まない。届いたら「防げた」と知らせ、返したときは知らせない', async () => {
    const { keeper, state, asks, told, live } = browser();
    keeper.ask();
    keeper.ask();
    expect([state.asked, told]).toEqual([1, []]);
    asks.shift()!.grant();
    await settled();
    keeper.ask();
    expect([state.asked, told, live().length]).toEqual([1, [false], 1]);
    keeper.drop();
    expect([told, live().length]).toEqual([[false], 0]);
    keeper.ask();
    expect(state.asked).toBe(2);
  });

  it('断られたら知らせる。自分からは頼み直さず、次に頼まれて持てたら、知らせを取り消す', async () => {
    const { keeper, state, asks, told } = browser();
    keeper.ask();
    asks.shift()!.refuse();
    await settled();
    expect([state.asked, told]).toEqual([1, [true]]);
    keeper.ask();
    asks.shift()!.grant();
    await settled();
    expect([state.asked, told]).toEqual([2, [true, false]]);
  });

  it('見えているのに手放されたら知らせる。画面が隠れて手放されたのなら、知らせない', async () => {
    for (const hidden of [false, true]) {
      const { keeper, state, asks, told } = browser();
      keeper.ask();
      const paper = asks.shift()!.grant();
      await settled();
      state.hidden = hidden;
      await paper.release();
      expect([hidden, told]).toEqual([hidden, hidden ? [false] : [false, true]]);
      state.hidden = false;
      keeper.ask();
      expect([hidden, state.asked]).toEqual([hidden, 2]);
    }
  });

  it('止めてすぐまた始めても、前に頼んだものは、届いたその場で返す。断られても、知らせない', async () => {
    for (const refused of [false, true]) {
      const { keeper, state, asks, papers, told, live } = browser();
      keeper.ask();
      keeper.drop();
      keeper.ask();
      const [old, now] = asks;
      if (refused) old!.refuse();
      else old!.grant();
      await settled();
      // 前のものの返事で、いまの頼みが終わったことにもならない
      keeper.ask();
      expect([refused, state.asked, told, live().length]).toEqual([refused, 2, [], 0]);
      const paper = now!.grant();
      await settled();
      expect([refused, told, live()[0] === paper, papers.length]).toEqual([refused, [false], true, refused ? 1 : 2]);
    }
  });

  it('押さずに頼んだものの返事を待つ間に押したら、待たずに頼み直す。前のものは、断られても知らせず、届いたら返す。押して頼んだものは、重ねて頼まない', async () => {
    for (const refused of [false, true]) {
      const { keeper, state, asks, told, live } = browser();
      keeper.ask();
      keeper.ask(true);
      keeper.ask(true);
      keeper.ask();
      expect([refused, state.asked]).toEqual([refused, 2]);
      const [old, now] = asks;
      if (refused) old!.refuse();
      else old!.grant();
      await settled();
      // 前のものの返事で、押して頼んだものを待たなくなることは無い
      keeper.ask(true);
      expect([refused, state.asked, told, live().length]).toEqual([refused, 2, [], 0]);
      const paper = now!.grant();
      await settled();
      keeper.ask(true);
      expect([refused, state.asked, told, live()[0] === paper, live().length]).toEqual([refused, 2, [false], true, 1]);
    }
    // 押して頼んでも断られたら、知らせる。次に押せば、また頼む
    const { keeper, state, asks, told } = browser();
    keeper.ask(true);
    asks.shift()!.refuse();
    await settled();
    expect([state.asked, told]).toEqual([1, [true]]);
    keeper.ask(true);
    expect(state.asked).toBe(2);
  });

  it('画面が隠れている間は頼まない。使えないブラウザーでは、頼むたびに知らせるだけ', () => {
    const { keeper, state, told } = browser();
    state.hidden = true;
    keeper.ask();
    expect([state.asked, told]).toEqual([0, []]);
    const heard: boolean[] = [];
    const none = createKeeper(null, () => false, (failed) => void heard.push(failed));
    none.ask();
    none.drop();
    expect(heard).toEqual([true]);
  });

  it('返すのを断られても、止まらない', async () => {
    const paper = Object.assign(new Paper((deliver) => deliver()), { release: () => Promise.reject(new Error('返せない')) });
    const keeper = createKeeper(() => Promise.resolve(paper), () => false, () => {});
    keeper.ask();
    await settled();
    keeper.drop();
    keeper.ask();
    keeper.drop();
    await settled();
  });

  it('始める・止める・隠す・戻る・押す・断られる・手放されるが、どの順で来ても、持つのは 1 枚までで、余りは残らず、知らせは事実と合う', async () => {
    const next = randomNumbers(20261230);
    const pick = (count: number): number => Math.floor(next() * count);
    const seen = new Map<string, number>();
    const count = (what: string): void => void seen.set(what, (seen.get(what) ?? 0) + 1);
    for (let round = 0; round < 400; round += 1) {
      const { keeper, state, asks, mail, told, live } = browser(() => next() < 0.5);
      let on = false;
      /** 知らせが出ているはずか。いまの頼みの返事と、いまの札が手放されたことだけで決まる */
      let failed = false;
      /** 返事を待っている、いまの頼み。止めるか隠すと、いまのものではなくなる */
      let waiting: (typeof asks)[number] | null = null;
      /** それが、押して頼んだものか */
      let byHand = false;
      let paper: Paper | null = null;
      const before = (): boolean => told.at(-1) ?? false;
      let shown = false;
      const hear = (): void => {
        if (told.length > 0) shown = before();
        told.length = 0;
      };
      const ask = (pressed = false): void => {
        const again = waiting !== null && pressed && !byHand;
        const wants = on && !state.hidden && paper === null && (waiting === null || again);
        const asked = state.asked;
        if (on) keeper.ask(pressed);
        expect(state.asked - asked).toBe(wants ? 1 : 0);
        if (!wants) return;
        if (again) count('返事を待つ間に押す');
        waiting = asks.at(-1)!;
        byHand = pressed;
      };
      const drop = (): void => {
        keeper.drop();
        waiting = null;
        paper = null;
      };
      for (let step = 0; step < 40; step += 1) {
        switch (pick(7)) {
          case 0:
            if (on) {
              on = false;
              drop();
              hear();
              shown = false; // 画面の部品が、止めたときに消す
              failed = false;
              count('止める');
            } else {
              on = true;
              ask();
            }
            break;
          case 1:
            // 場面が替わったか、何か押した
            ask(next() < 0.5);
            break;
          case 2: {
            if (state.hidden) {
              state.hidden = false;
              ask();
              count('戻る');
              break;
            }
            state.hidden = true;
            // ブラウザーは、隠れた画面の札を手放す。その知らせは、隠れた知らせの前にも後にも来る
            const early = next() < 0.5;
            if (early) for (const each of live()) void each.release();
            if (on) drop();
            if (!early) for (const each of live()) void each.release();
            count(early ? '手放してから隠れる' : '隠れてから手放す');
            break;
          }
          case 3:
          case 4: {
            if (asks.length === 0) break;
            const [answered] = asks.splice(pick(asks.length), 1);
            const mine = answered === waiting;
            const granted = next() < 0.6;
            const made = granted ? answered!.grant() : null;
            if (!granted) answered!.refuse();
            // 届く前に、手放されることもある
            const gone = made !== null && next() < 0.1;
            if (gone) void made.release();
            await settled();
            count(`${mine ? 'いま' : '前'}の頼みに${gone ? '手放した札' : granted ? '札' : '断り'}`);
            if (!mine) {
              expect(made?.released ?? true).toBe(true);
              break;
            }
            waiting = null;
            paper = gone ? null : made;
            failed = paper === null;
            break;
          }
          case 5:
            // 省電力などで、見えているのに手放される
            if (paper === null || state.hidden) break;
            void (paper as Paper).release();
            for (const deliver of mail.splice(0)) deliver();
            paper = null;
            failed = true;
            count('手放される');
            break;
          default:
            for (const deliver of mail.splice(0)) deliver();
        }
        hear();
        expect([round, step, live(), shown]).toEqual([round, step, paper === null ? [] : [paper], failed]);
        if (!on) expect(live()).toEqual([]);
      }
    }
    // どの出来事も、十分に起きている
    expect(new Set(seen.keys())).toEqual(new Set(['いまの頼みに手放した札', 'いまの頼みに断り', 'いまの頼みに札', '前の頼みに手放した札', '前の頼みに断り', '前の頼みに札', '戻る', '手放される', '手放してから隠れる', '止める', '隠れてから手放す', '返事を待つ間に押す']));
    for (const [what, times] of seen) expect([what, times > 20]).toEqual([what, true]);
  });
});
