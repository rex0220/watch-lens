import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { beatFrom, breakable, changeFault, type FaultChange, type Faults, initialState, inspect, type Knob, KNOBS, type MechanicalMovement, type MechanicalPose, poseAt, type State, toNumber } from '../src/engine';
import { type MechanicalId, sampleMovement } from '../src/samples';
import { encodeShare } from '../src/share';
import { TEXTS, tellHappening, tellScene } from '../src/text';
import { App } from '../src/ui/App';
import { createTurn, type Turn } from '../src/ui/hooks/use-orbit';
import { missingTooth, toothPhases } from '../src/ui/model/geometry';
import { brokenGear, comparison, effectOf, faultNames, gearToBreak, jumpsSoFar, whirlOf } from '../src/ui/model/lab';
import { ENJOY_LAYERS, INITIAL_LAYERS, type Layers, modeAfter, MODES, switchMode } from '../src/ui/model/look';
import { forceRoute } from '../src/ui/model/marks';
import { partDetails } from '../src/ui/model/part-details';
import { partRows } from '../src/ui/model/part-rows';
import { bodyKey, isRemoved, type PartKey, shownName } from '../src/ui/model/parts';
import { createPlayer, type MechanicalPlayer } from '../src/ui/model/player';
import { modelMachine } from '../src/ui/model/source';
import { soundsIn } from '../src/ui/model/sounds';
import { stackOf } from '../src/ui/model/stack';
import { storyOf } from '../src/ui/model/story';
import { FRONT, type Shown } from '../src/ui/model/turntable';
import { handBlurred, spinningAt, teethBlurred } from '../src/ui/model/whirl';
import { ControlPanel } from '../src/ui/panels/ControlPanel';
import { EnjoyScreen } from '../src/ui/panels/EnjoyScreen';
import { FaultPanel } from '../src/ui/panels/FaultPanel';
import { Header } from '../src/ui/panels/Header';
import { MeterValues } from '../src/ui/panels/MetersPanel';
import { SolidFigure } from '../src/ui/panels/SolidFigure';
import { ForceValues } from '../src/ui/panels/PartsPanel';
import { StagePanel } from '../src/ui/panels/StagePanel';
import { SoundValues } from '../src/ui/panels/TimegrapherPanel';
import { WatchFigure } from '../src/ui/panels/WatchFigure';
import { CLOCK_IDS } from './helpers';
import { stillDemo } from './still-demo';

// 「試す」の画面に出る値と文（LAB-01〜12、docs/architecture.md 5.17）

vi.mock('../src/ui/hooks/use-orbit', async (original) => ({
  ...(await original<typeof import('../src/ui/hooks/use-orbit')>()),
  useShown: <T>({ table }: Turn, pick: (shown: Shown) => T): T => pick(table.shown),
}));

const { ja, en } = TEXTS;
const small = sampleMovement('small-second-1');
const always = () => true;
const nothing = (): void => {};
const knob = (name: Knob, level: number): FaultChange => ({ type: 'knob', knob: name, level });
const FORK: FaultChange = { type: 'remove', part: 'fork' };
const CLICK: FaultChange = { type: 'remove', part: 'click' };
const make = (movement: MechanicalMovement = small, ...changes: readonly FaultChange[]): MechanicalPlayer => {
  const player = createPlayer(movement);
  player.setAnimated(false);
  player.setSpeed(1);
  for (const change of changes) player.setFault(change);
  return player;
};
const ran = (player: MechanicalPlayer, seconds: number): MechanicalPlayer => {
  player.run();
  player.advance(seconds, always);
  player.pause();
  return player;
};
const skipped = (player: MechanicalPlayer, seconds: number): MechanicalPlayer => {
  player.skip(seconds);
  while (player.motion !== 'idle') player.advance(0, always);
  return player;
};
const bodyNamed = (movement: MechanicalMovement, name: string): number => movement.bodies.findIndex((body) => body.name === name);
const toothOf = (movement: MechanicalMovement, name: string): FaultChange => ({ type: 'tooth', mesh: breakable(movement).find(({ body }) => movement.bodies[body]!.name === name)!.mesh });
const html = <Props extends object>(component: (props: Props) => ReactNode, props: Props): string => renderToStaticMarkup(createElement(component, props));
const handle = (player: MechanicalPlayer) => ({ player, act: nothing, sync: nothing, watch: () => nothing, open: nothing, text: ja });

describe('表示の切り替え（LAB-01・LAB-12）', () => {
  it('モデルを替えても、表示は変えない。ストップウォッチだけは「試す」に出さない', () => {
    const stopwatch = sampleMovement('stopwatch-1');
    for (const mode of MODES) {
      expect([mode, modeAfter(mode, small)]).toEqual([mode, mode]);
      expect(modeAfter(mode, stopwatch)).toBe(mode === 'lab' ? 'learn' : mode);
    }
  });

  it('ボタンを押すと、「眺める」に入るときと出るときだけ、時計に何かをする。ストップウォッチの「試す」は、移らずにわけを出す', () => {
    const stopwatch = sampleMovement('stopwatch-1');
    for (const from of MODES) {
      for (const to of MODES) {
        const enjoy = from === to ? null : to === 'enjoy' ? 'enter' : from === 'enjoy' ? 'leave' : null;
        expect([from, to, switchMode(from, to, small)]).toEqual([from, to, { mode: to, barred: false, enjoy }]);
        expect([from, to, switchMode(from, to, stopwatch)]).toEqual([from, to, to === 'lab' ? { mode: from, barred: true, enjoy: null } : { mode: to, barred: false, enjoy }]);
      }
    }
  });

  it('画面の全体: 渡された URL の状態に合わせて開く。ストップウォッチなら「試す」を選べない', () => {
    const page = (hash: string): string => {
      for (const [name, value] of Object.entries({ matchMedia: () => ({ matches: false }), location: { hash, pathname: '/', search: '' }, localStorage: { getItem: () => null, setItem: nothing }, navigator: { languages: ['ja'], language: 'ja' } })) vi.stubGlobal(name, value);
      try {
        return html(App, {});
      } finally {
        vi.unstubAllGlobals();
      }
    };
    const urlOf = (id: MechanicalId, ...changes: readonly FaultChange[]): string => {
      const { record, place } = make(sampleMovement(id), ...changes);
      return `#${encodeShare({ sample: id, state: record.state, place })}`;
    };
    const pressed = (written: string): string => /aria-pressed="true"[^>]*>(学ぶ|試す|作る|眺める)</.exec(written)?.[1] ?? '';
    const lab = (written: string): string => /<button(?:(?!<button).)*>試す/.exec(written)![0];
    for (const [hash, mode, barred] of [['', '学ぶ', false], [urlOf('small-second-1'), '学ぶ', false], [urlOf('small-second-1', knob('magnet', 3), FORK), '試す', false], [urlOf('stopwatch-1'), '学ぶ', true]] as const) {
      const written = page(hash);
      expect([hash, pressed(written), lab(written).includes('aria-disabled="true"'), written.includes('id="fault-magnet"')]).toEqual([hash, mode, barred, mode === '試す']);
    }
    // 故障の前の時計が書かれていない URL から開いたら、「故障の無い時計を開く」になる
    expect(page(urlOf('small-second-1', FORK))).toContain(ja.lab.renew);
  });

  it('ストップウォッチでは「試す」を押せないことと、わけが分かる', () => {
    const shared = { text: ja, language: 'ja' as const, onLanguage: nothing, mode: 'learn' as const, onMode: nothing, machine: modelMachine('small-second-1'), others: [], onMachine: nothing, locked: false, onHelp: nothing, children: null };
    const lab = (barred: boolean): string => /<button(?:(?!<button).)*>試す/.exec(html(Header, { ...shared, barred }))![0];
    expect(lab(true)).toContain('aria-disabled="true"');
    expect(lab(true)).toContain(ja.lab.barred);
    expect(lab(false)).not.toContain('aria-disabled');
  });
});

describe('故障の名前と、効き目（LAB-02・LAB-11）', () => {
  it('つまみの順、欠けた歯、外した部品の順に並ぶ。どの表示でも、いくつあるかが分かる', () => {
    const player = make(small, CLICK, toothOf(small, '三番車'), FORK, knob('beatError', 3), knob('trainOil', 10));
    const { faults } = player.record.state;
    expect(faultNames(small, faults, ja)).toEqual(['油切れ: 輪列 10', '片振り 3', '三番車の歯欠け', 'アンクルなし', 'コハゼなし']);
    expect(faultNames(small, faults, en)).toEqual(['Dry gear train 10', 'Beat error 3', 'Third wheel: tooth missing', 'No pallet fork', 'No click']);
    expect([faultNames(small, undefined, ja), brokenGear(small, undefined, ja)]).toEqual([[], null]);
    const meters = (each: MechanicalPlayer): string => html(MeterValues, { player: each, reading: inspect(small, each.record.state), text: ja });
    expect(meters(player)).toContain(ja.meters.faultsText(5));
    expect(meters(make())).not.toContain(ja.meters.faults);
  });

  it('「眺める」では、故障の一覧を押せる形で出す。故障が無ければ、出さない', () => {
    const enjoy = (player: MechanicalPlayer): string => {
      const turn = createTurn(FRONT);
      vi.stubGlobal('document', { fullscreenElement: null });
      try {
        return html(EnjoyScreen, { ...handle(player), view: 'skeleton', onView: nothing, turn, onLab: nothing, other: ja, demo: stillDemo(player, { turn, text: ja }), onDemo: nothing, quiet: { current: false } });
      } finally {
        vi.unstubAllGlobals();
      }
    };
    expect(enjoy(make(small, knob('magnet', 4), FORK))).toContain('故障あり: ヒゲの磁気帯び 4、アンクルなし</button>');
    expect(enjoy(make())).not.toContain('故障あり');
    const player = make(small, CLICK);
    player.wind();
    for (const screen of [enjoy(player), html(ControlPanel, handle(player))]) {
      expect(screen).toContain(ja.controls.windNoClick);
      expect(screen).not.toContain(ja.controls.windRefused);
    }
  });

  it('つまみの横の文は、5.17 の式の値', () => {
    const { faults } = make(small, ...KNOBS.map((name) => knob(name, 5))).record.state;
    expect(KNOBS.map((name) => effectOf(small, faults, name, ja))).toEqual(['届く力 0.41 倍', '衝撃 0.65 倍', '摩擦 3.5 倍', '強さ 1.01 倍', '中心が 5° ずれ']);
    expect(KNOBS.map((name) => effectOf(small, undefined, name, ja))).toEqual(Array.from({ length: 5 }, () => 'なし'));
  });

  it('故障の前と、いまの、振り角と日差を並べる。前の記録が捨てられていてもよい。前の時計が分からなければ「—」', () => {
    const player = ran(make(), 60);
    player.setFault(knob('balanceOil', 5));
    ran(player, 240);
    expect(comparison(player, ja)).toMatch(/^故障の前 283\.\d°・-4\.\d+ 秒\/日 → いま 151\.7°・-30\.\d+ 秒\/日$/);
    const short = createPlayer(small, { limit: 3 });
    short.setAnimated(false);
    short.setFault(knob('balanceOil', 5));
    for (let i = 0; i < 5; i += 1) short.step();
    expect(comparison(short, ja)).toMatch(/^故障の前 284\.0°・-4\.\d+ 秒\/日 → いま 2\d\d/);
    const opened = createPlayer(small, { opening: { state: short.record.state, place: short.place } });
    expect(comparison(opened, ja)).toMatch(/^故障の前 —・— → いま 2\d\d/);
  });
});

describe('故障の欄（LAB-02・LAB-03）', () => {
  const panel = (player: MechanicalPlayer, selected: PartKey | null = null): string => html(FaultPanel, { ...handle(player), selected, onRenew: nothing });
  it('つまみは、名前・値・何が変わったかを読み上げる。仮の値だと書く（GEN-04）', () => {
    const page = panel(make(small, knob('balanceOil', 5)));
    for (const name of KNOBS) expect(page).toContain(`<label for="fault-${name}"`);
    expect(page).toContain('aria-valuetext="5、摩擦 3.5 倍"');
    expect(page.match(/aria-valuetext="0、なし"/g)).toHaveLength(4);
    expect(page).toContain(ja.lab.provisional);
  });

  /** ボタンの、見える名前と、タグ。幅を決めるための見えない名前は、読み上げにも出ない */
  const buttons = (page: string): ReadonlyMap<string, string> =>
    new Map([...page.matchAll(/(<button[^>]*>)(.*?)<\/button>/g)].map(([, tag = '', inside = '']) => [inside.replaceAll(/<span[^>]*aria-hidden="true"[^>]*>[^<]*<\/span>/g, '').replaceAll(/<[^>]*>/g, ''), tag]));
  const off = (tag: string | undefined): boolean | null => (tag === undefined ? null : tag.includes('disabled=""'));
  const CHANGED = 'border-changed text-changed';

  it('外すボタンは、外すと、故障の色の「戻す」に替わる。歯車の欄は、欠けた歯車を出したまま、選べなくなる', () => {
    for (const text of [ja, en]) {
      const shown = (player: MechanicalPlayer): string => html(FaultPanel, { ...handle(player), text, selected: null, onRenew: nothing });
      const { remove, restore, breakTooth, leave } = text.lab;
      const names = (player: MechanicalPlayer) => [...buttons(shown(player))].map(([name, tag]) => [name, off(tag), tag.includes(CHANGED)]);
      expect(names(make())).toEqual([[leave, true, false], [remove.fork, false, false], [remove.click, false, false], [breakTooth, false, false]]);
      const broken = make(small, FORK, CLICK, toothOf(small, '二番車'));
      expect(names(broken)).toEqual([[leave, false, false], [restore.fork, false, true], [restore.click, false, true], [restore.tooth, false, true]]);
      const [tag = ''] = /<select[^>]*>/.exec(shown(broken)) ?? [];
      expect([off(tag), /<option value="\d" selected="">([^<]*)/.exec(shown(broken))?.[1]]).toEqual([true, text.name('二番車')]);
      broken.restore('click');
      expect(names(broken).slice(1)).toEqual([[restore.fork, false, true], [remove.click, false, false], [restore.tooth, false, true]]);
      // 替わる名前は、どちらも幅を決めるのに使う
      for (const page of [shown(make()), shown(broken)]) for (const name of [remove.fork, restore.fork, breakTooth, restore.tooth]) expect(page).toContain(`invisible col-start-1 row-start-1">${name}</span>`);
      expect(shown(broken)).toContain(text.lab.provisional);
    }
  });

  it('故障の前の時計が分からなければ、初めから外れていた部品は戻せず、「故障の無い時計を開く」を出す。後から外した部品は戻せる', () => {
    const broken = make(small, FORK, toothOf(small, '四番車'));
    const opened = createPlayer(small, { opening: { state: broken.record.state, place: { stage: 0, part: 0 } } });
    const names = () => [...buttons(panel(opened))].map(([name, tag]) => [name, off(tag)]);
    expect(names()).toEqual([[ja.lab.renew, false], ['アンクルなし', true], ['コハゼを外す', false], ['四番車の歯欠け', true]]);
    expect(panel(opened)).toContain(`${ja.lab.renewNote}</p>`);
    opened.setFault(CLICK);
    expect(names()).toEqual([[ja.lab.renew, false], ['アンクルなし', true], ['コハゼを戻す', false], ['四番車の歯欠け', true]]);
    // 故障の前の時計が分かれば、開いた後でも戻せる
    const shared = createPlayer(small, { opening: { state: broken.record.state, place: broken.place, clean: broken.healthy! } });
    expect([...buttons(panel(shared)).keys()]).toEqual([ja.lab.leave, 'アンクルを戻す', 'コハゼを外す', '歯を戻す']);
    expect(panel(shared)).not.toContain(ja.lab.renewNote);
  });

  it('歯を欠く歯車は、図で選んだ歯車か、いちばん早く飛ぶ歯車から始める。どの時計でも、歯を欠ける歯車だけを並べる', () => {
    for (const id of CLOCK_IDS) {
      const movement = sampleMovement(id);
      const gears = breakable(movement);
      expect(gearToBreak(movement, null)).toBe(gears.at(-1)!.mesh);
      for (const { body, mesh } of gears) expect(gearToBreak(movement, bodyKey(body))).toBe(mesh);
      expect(gearToBreak(movement, bodyKey(movement.escapeBody))).toBe(gears.at(-1)!.mesh);
      expect(panel(createPlayer(movement)).match(/<option/g)).toHaveLength(gears.length);
    }
  });

  it('追い付いている間は、どれも動かせない（5.4）', () => {
    const player = make(small, knob('magnet', 1));
    player.sync(0);
    player.advance(100, () => false);
    const page = panel(player);
    const controls = page.match(/<(?:button|input|select)[^>]*>/g)!;
    expect(controls.length).toBe(10);
    expect(controls.filter((tag) => !tag.includes('disabled=""'))).toEqual([]);
  });
});

describe('解説（LAB-11）', () => {
  it('故障を変えたときは、何を変えたかを先に書く。どちらの言語でも、前と後の値が入る', () => {
    const player = ran(make(), 30);
    const before = inspect(small, player.record.state).amplitude.toFixed(1);
    for (const change of [...KNOBS.map((name) => knob(name, 5)), toothOf(small, '二番車'), FORK, CLICK]) {
      player.setFault(change);
      for (const text of [ja, en]) {
        const page = html(StagePanel, { ...handle(player), text }).replaceAll('&#x27;', "'");
        const [first] = /<p class="mb-1">.*?<\/p>/.exec(page) ?? [''];
        expect([change, first.includes(`${before}°`), first.length > 80]).toEqual([change, true, true]);
        expect(page.indexOf(first)).toBeLessThan(page.indexOf('<p class="">'));
      }
    }
  });

  const said = (player: MechanicalPlayer, text = ja): string => {
    const { happening } = storyOf(player);
    return happening === null ? '' : tellHappening(happening, text).join('');
  };

  it('動いている間も、実時間に合わせているときも、何を変えたかを出す。次に操作するか、止まるまで', () => {
    for (const change of [...KNOBS.map((name) => knob(name, 5)), toothOf(small, '四番車'), FORK, CLICK]) {
      const idle = make(small, change);
      for (const start of [(player: MechanicalPlayer) => player.run(), (player: MechanicalPlayer) => player.sync(0)]) {
        const player = make();
        start(player);
        player.setFault(change);
        expect(said(player)).toBe(said(idle));
        player.advance(1, always);
        expect([storyOf(player).happening?.kind, player.moving]).toEqual(['fault', true]);
        // 「いま」の値は、動くのに合わせて変わる
        expect(said(player)).toContain(`${inspect(small, player.record.state).amplitude.toFixed(1)}°`);
        player.pause();
        expect(storyOf(player).happening?.kind).not.toBe('fault');
      }
    }
    // 時計が進まないうちに元の値へ戻したら、記録も、書くことも無くなる
    for (const start of [(player: MechanicalPlayer) => player.run(), (player: MechanicalPlayer) => player.sync(0)]) {
      const player = make();
      start(player);
      player.advance(1, always);
      player.setFault(knob('magnet', 5));
      player.setFault(knob('magnet', 0));
      expect([player.meddled, player.record.state.faults]).toEqual([null, undefined]);
      player.advance(4, always);
      expect(['beat', 'fault']).not.toContain(storyOf(player).happening?.kind);
    }
    const synced = make();
    synced.setFault(knob('magnet', 3));
    synced.sync(0); // 新しいのは、針を合わせたほう
    expect(storyOf(synced).happening?.kind).toBe('hands');
    const wound = make(small, knob('magnet', 3));
    skipped(wound, 3600).run();
    wound.setFault(knob('magnet', 4));
    wound.wind();
    expect(storyOf(wound).happening).toBeNull();
  });

  it('つまみを弱めたら、強めたときと逆の向きを書く。どちらも、落ち着いたときの向きと合う', () => {
    const settledAt = (changes: readonly FaultChange[]) => inspect(small, ran(make(small, ...changes), 120).record.state);
    for (const others of [[], [knob('magnet', 10)], [knob('trainOil', 6), knob('beatError', 6)]]) {
      for (const name of ['trainOil', 'palletOil', 'balanceOil'] as const) {
        if (others.some((other) => other.type === 'knob' && other.knob === name)) continue;
        const [weak, strong] = [settledAt([...others, knob(name, 1)]), settledAt([...others, knob(name, 6)])];
        expect([name, weak.amplitude > strong.amplitude, weak.dailyRate! > strong.dailyRate!]).toEqual([name, true, true]);
      }
    }
    for (const name of KNOBS) {
      const player = ran(make(small, knob(name, 6)), 30);
      const { up, down } = ja.happening.fault.knobs[name];
      expect([said(make(small, knob(name, 6))).includes(up), said(make(small, knob(name, 6))).includes('より弱い')]).toEqual([true, false]);
      player.setFault(knob(name, 1));
      expect([said(player).includes(up), said(player).includes(down(6))]).toEqual([false, true]);
      expect(said(player, en)).toContain(en.happening.fault.knobs[name].down(6));
    }
  });

  it('止まっているときと、衝撃をもらえないときは、落ち着いた後のことを書かない', () => {
    const { fault } = ja.happening;
    const stopped = ran(make(small, knob('palletOil', 10)), 60);
    expect(stopped.stopped).toBe('unlock-blocked');
    stopped.setFault(knob('magnet', 10));
    expect(stopped.stopped).toBe('unlock-blocked');
    expect([fault.still, fault.settling, fault.knobs.magnet.up].map((each) => said(stopped).includes(each))).toEqual([true, false, false]);
    expect(html(FaultPanel, { ...handle(stopped), selected: null, onRenew: nothing })).not.toContain(ja.lab.settling);

    const loose = make(small, CLICK, knob('trainOil', 5));
    expect([fault.noImpulse, fault.settling, fault.knobs.trainOil.up].map((each) => said(loose).includes(each))).toEqual([true, false, false]);
    // コハゼが無ければ、アンクルを外しても、輪列は回らない
    expect([fault.fork['no-click'], fault.fork.spinning, fault.fork.caution].map((each) => said(make(small, CLICK, FORK)).includes(each))).toEqual([true, false, false]);
    expect([fault.fork['no-click'], fault.fork.spinning, fault.fork.caution].map((each) => said(make(small, FORK)).includes(each))).toEqual([false, true, true]);
    expect([fault.click.unwound, fault.click.empty].map((each) => said(make(small, CLICK)).includes(each))).toEqual([true, false]);
    // 切れた後
    const emptied = (change: FaultChange): MechanicalPlayer => {
      const player = createPlayer(small, { opening: { state: { ...initialState(small), beat: 42 * 28_800 }, place: { stage: 0, part: 0 } } });
      expect(player.stopped).toBe('mainspring-empty');
      player.setFault(change);
      return player;
    };
    const [fork, click] = [emptied(FORK), emptied(CLICK)];
    expect([said(fork).includes(fault.fork.empty), said(fork).includes(fault.fork.spinning), said(click).includes(fault.click.empty), said(click).includes(fault.click.unwound)]).toEqual([true, false, true, false]);
    // 輪列の止まっているところで歯を欠いても、いまは飛ばない。自由に回っていれば、間隔は決まらない
    expect(said(make(small, CLICK, toothOf(small, '四番車')))).toContain(fault.trainStill);
    for (const text of [ja, en]) {
      const { noHands, trainStill } = text.happening.fault;
      expect([make(small, toothOf(small, '香箱')), make(small, CLICK, toothOf(small, '香箱'))].map((player) => [noHands, trainStill].map((each) => said(player, text).includes(each)))).toEqual([[true, false], [false, true]]);
    }
    const spun = said(make(small, FORK, toothOf(small, '四番車')));
    expect([spun.includes(fault.trainStill), spun.includes('ごと'), spun.includes(fault.unheard)]).toEqual([false, false, false]);
  });

  it('進んでいる時計を「遅れる」と書かない。向きだけを書く。段階の説明と、同じ文を 2 度書かない', () => {
    const player = ran(make(small, knob('magnet', 10)), 60);
    player.setFault(knob('trainOil', 10));
    ran(player, 240);
    expect(inspect(small, player.record.state).dailyRate).toBeGreaterThan(800);
    for (const name of KNOBS) {
      const { up, down } = ja.happening.fault.knobs[name];
      for (const written of [up, down(5)]) expect([name, written.replaceAll('遅れる向き', '').includes('遅れ'), written.replaceAll('進む向き', '').includes('進み')]).toEqual([name, false, false]);
      const english = en.happening.fault.knobs[name];
      for (const written of [english.up, english.down(5)]) expect([name, /(loses|gains) (time|a lot)|the watch (gains|loses)/.test(written)]).toEqual([name, false]);
    }
    for (const changes of [[FORK], [CLICK], [CLICK, FORK], [FORK, CLICK], [CLICK, knob('trainOil', 5)], [toothOf(small, '香箱'), FORK]]) {
      for (const [text, mark] of [[ja, '。'], [en, '. ']] as const) {
        const { scene, happening } = storyOf(make(small, ...changes));
        const sentences = [tellScene(scene, text), ...tellHappening(happening!, text)].join(text === ja ? '' : ' ').split(mark).filter((each) => each !== '');
        expect(sentences.filter((each, i) => sentences.indexOf(each) !== i)).toEqual([]);
      }
    }
  });

  it('故障をすべて 0 に戻しても、故障の前と、まだ戻りきらない値を並べる。「故障の前へ戻る」は、もう要らない', () => {
    const player = make();
    const before = inspect(small, player.record.state);
    player.setFault(knob('balanceOil', 10));
    ran(player, 120);
    player.setFault(knob('balanceOil', 0));
    const now = inspect(small, player.record.state);
    expect(before.amplitude - now.amplitude).toBeGreaterThan(150);
    expect(player.healthy).toBeNull();
    for (const text of [ja, en]) {
      for (const value of [before.amplitude.toFixed(1), now.amplitude.toFixed(1), Math.abs(before.dailyRate!).toFixed(2), Math.abs(now.dailyRate!).toFixed(2)]) expect(said(player, text)).toContain(value);
      expect(said(player, text)).toContain(text.happening.fault.sound);
      expect(said(player, text)).toContain(text.happening.fault.settling);
    }
    player.run();
    player.advance(1, always);
    player.setFault(knob('balanceOil', 4));
    player.advance(1, always);
    player.setFault(knob('balanceOil', 0));
    expect(said(player)).toContain(ja.happening.fault.sound); // 動いている間も
    // 故障の前の時計が分からなければ「—」
    const opened = createPlayer(small, { opening: { state: make(small, knob('balanceOil', 10)).record.state, place: { stage: 0, part: 0 } } });
    ran(opened, 10);
    opened.setFault(knob('balanceOil', 0));
    expect(said(opened)).toContain('故障の前の振り角は —、日差は — でした');
  });

  it('前の時計に戻したら、何を戻したか、ほかの故障をどうしたか、戻す前といまの値を、先に書く（5.19）', () => {
    for (const text of [ja, en]) {
      const { back, others } = text.happening.restore;
      for (const [changes, what, other] of [
        [[FORK], 'fork', null],
        [[CLICK, knob('magnet', 3)], 'click', others.knobs],
        [[toothOf(small, '四番車'), FORK], 'tooth', others.parts],
        [[FORK, knob('magnet', 3)], 'all', null],
      ] as const) {
        const player = make();
        for (const change of changes) player.setFault(change);
        ran(player, 3);
        const [before, wasRate] = [inspect(small, player.record.state).amplitude.toFixed(1), inspect(small, player.record.state).dailyRate];
        player.restore(what);
        const page = html(StagePanel, { ...handle(player), text });
        const [first] = /<p class="mb-1">.*?<\/p>/.exec(page) ?? [''];
        const after = inspect(small, player.record.state);
        expect([what, first.includes(back[what]), first.includes(`${before}°`), first.includes(`${after.amplitude.toFixed(1)}°`)]).toEqual([what, true, true, true]);
        expect([others.knobs, others.parts].map((each) => first.includes(each))).toEqual([other === others.knobs, other === others.parts]);
        expect(first.includes('—')).toBe(wasRate === null || after.dailyRate === null);
        expect(page.indexOf(first)).toBeLessThan(page.indexOf('<p class="">'));
        // 動いている間も出しておき、次に操作するか止まると消える
        const running = make(small, ...changes);
        running.run();
        running.advance(1, always);
        expect(storyOf(running).happening).toBeNull();
        running.restore(what);
        running.advance(1, always);
        expect([running.motion, said(running, text).includes(back[what])]).toEqual(['run', true]);
        running.pause();
        expect(storyOf(running).happening).toBeNull();
      }
    }
  });

  it('過去から進めて、時計を戻した記録の手前で止まったら、わけをいちばん先に書く（5.19）', () => {
    const player = ran(make(), 1);
    player.setFault(knob('magnet', 3));
    ran(player, 2);
    const { position } = player.record;
    player.restore('all');
    player.seek(2);
    const page = (text: typeof ja): string => html(StagePanel, { ...handle(player), text });
    expect(page(ja)).not.toContain(ja.stage.takesBack);
    ran(player, 5);
    expect(player.record.position).toBe(position);
    for (const text of [ja, en]) expect(page(text)).toMatch(new RegExp(`px?[^>]*"><p class="mb-1 font-semibold">${text.stage.takesBack}</p>`));
    player.run();
    expect(page(ja)).not.toContain(ja.stage.takesBack);
  });

  it('部品を外して止まったときは、計算できないとは書かない', () => {
    const player = ran(make(small, CLICK), 100);
    expect(player.stopped).toBe('run-down');
    const page = html(StagePanel, handle(player));
    expect(page).toContain(ja.scene.stopped['run-down']);
    expect(page).not.toContain(ja.scene.stoppedNote);
  });
});

describe('速く回る歯車（LAB-05・5.17）', () => {
  const turnedNow = (player: MechanicalPlayer): bigint => player.pose.turned;
  const spinning = (player: MechanicalPlayer, name: string): number => spinningAt(small, bodyNamed(small, name), player.pose);
  it('自由に回る軸の速さは、姿の変わる速さと同じ。いつもの送りでは 0', () => {
    expect(spinning(ran(make(), 1.03), 'ガンギ車')).toBe(0);
    const player = ran(make(small, FORK), 1.03);
    const { beat, seconds } = player;
    const step = 1e-6;
    const turnsOf = (pose: MechanicalPose, index: number): number => pose.bodies[index]! / 360;
    for (const { index, rate } of small.bodies) {
      const change = turnsOf(poseAt(small, beat!, seconds + step), index) - turnsOf(poseAt(small, beat!, seconds), index);
      const speed = Math.abs(((change + 1.5) % 1) - 0.5) / step;
      expect([index, spinningAt(small, index, player.pose)]).toEqual([index, expect.closeTo(speed, Math.abs(toNumber(rate)) > 1e-3 ? 1 : 3)]);
    }
    expect(spinning(player, 'ガンギ車')).toBeGreaterThan(600);
    expect(spinning(player, 'ガンギ車') / spinning(player, '四番車')).toBeCloseTo(12, 9);
  });

  it('1 回の描画で、歯の半分より多く回るときだけ、歯を描かない。遅く再生すれば描く', () => {
    const player = ran(make(small, FORK), 1.03);
    const { pose } = player;
    for (const { index, parts } of small.bodies) {
      for (const part of parts) {
        if (part.type !== 'gear') continue;
        for (const tempo of [1, 0.1, 0.02, 0]) {
          for (const interval of [1 / 60, 1 / 30, 0.1]) {
            const teeth = spinningAt(small, index, pose) * tempo * part.teeth * interval;
            expect(teethBlurred(small, index, part.teeth, pose, { tempo, interval, settingSpeed: 0 })).toBe(teeth > 0.5);
          }
        }
      }
    }
    const hand = bodyNamed(small, '四番車'); // 秒針の軸
    expect([1, 0.02].map((tempo) => handBlurred(small, hand, 'second', pose, { tempo, interval: 1 / 60, settingSpeed: 0 }))).toEqual([true, false]);
  });

  it('描画が遅くても、歯を描いている歯車は、1 回の描画で歯の半分より多く回っていない', () => {
    // 実時間では、描画の間が長くあいても、そのぶんを一度に進める
    for (const [speed, every, live] of [[1, 1 / 60, false], [0.1, 1 / 60, false], [0.1, 1 / 30, false], [0.02, 1 / 30, false], [0.02, 1 / 15, false], [0.1, 1 / 120, false], [1, 1 / 60, true], [1, 0.2, true], [1, 0.25, true], [1, 0.5, true]] as const) {
      const player = make(small, FORK);
      if (live) player.sync(0);
      player.setSpeed(speed);
      if (!live) player.run();
      expect(player.motion).toBe(live ? 'live' : 'run');
      for (let i = 0; i < 40; i += 1) {
        const before = turnedNow(player);
        player.advance(every, always);
        const beats = Number(turnedNow(player) - before) / 2 ** 53;
        for (const { index, parts, rate } of small.bodies) {
          for (const part of parts) {
            if (part.type !== 'gear') continue;
            const teeth = Math.abs(beats * toNumber(rate)) * part.teeth;
            if (teeth > 0.51) expect([speed, every, index, teethBlurred(small, index, part.teeth, player.pose, player)]).toEqual([speed, every, index, true]);
          }
        }
      }
    }
  });

  it('1 ビートずつ進める・戻す途中でも、描画が遅れたら、そのぶんで決める', () => {
    for (const way of ['step', 'back'] as const) {
      const player = make(small, FORK);
      player.run();
      for (let i = 0; i < 180; i += 1) player.advance(1 / 60, always);
      player.pause();
      // ビートの途中で止まっているので、折り返しまで進めてから
      player.step();
      expect(player.motion).toBe('idle');
      player.setAnimated(true);
      if (way === 'step') player.step();
      else player.stepBack();
      player.advance(1 / 60, always);
      const before = turnedNow(player);
      player.advance(0.25, always); // 次へ残す 0.1 秒より長い
      expect(player.motion).toBe(way);
      const beats = Math.abs(Number(turnedNow(player) - before)) / 2 ** 53;
      const { teeth } = small.escapement.wheel;
      expect(beats * Math.abs(toNumber(small.bodies[small.escapeBody]!.rate)) * teeth).toBeGreaterThan(0.5);
      expect(player.interval).toBeCloseTo(0.25, 9);
      expect(teethBlurred(small, small.escapeBody, teeth, player.pose, player)).toBe(true);
    }
  });

  it('図の隅には、描いていない歯車だけを、速い順に書く。止めれば消える', () => {
    const player = make(small, FORK);
    expect(whirlOf(player, ja)).toBe('');
    player.run();
    for (let i = 0; i < 62; i += 1) player.advance(1 / 60, always);
    expect(whirlOf(player, ja)).toMatch(/^ガンギ車 [67]\d\d、四番車 5\d(\.\d)?、三番車 7\.\d+、二番車 0\.9\d+$/);
    player.pause();
    expect(whirlOf(player, ja)).toBe('');
  });

  it('アンクルかコハゼを外した、衝撃の無い 1 件では、音がしない', () => {
    for (const change of [FORK, CLICK]) expect(soundsIn(make(small, change).beat!)).toEqual([]);
    expect(soundsIn(make().beat!)).toHaveLength(3);
  });
});

describe('図の、欠けた歯と外した部品（LAB-05・LAB-06）', () => {
  it('欠けた歯は、飛ぶときに、噛み合うところに来る', () => {
    for (const id of CLOCK_IDS) {
      const movement = sampleMovement(id);
      const phases = toothPhases(movement);
      for (const { mesh, body, teeth, gear, link } of breakable(movement)) {
        for (const beats of [0, 7, 1234]) {
          const start: State = { ...initialState(movement), beat: beats, elapsed: beats / 8, swing: initialState(movement).swing * (beats % 2 === 0 ? 1 : -1) };
          const { faults } = changeFault(movement, start, { type: 'tooth', mesh }) as { faults: Faults };
          const missing = missingTooth(movement, faults, phases)!;
          expect(missing.gear).toBe(gear);
          // 飛ぶときまでに、歯車は at 枚ぶん回る。向きは、回転の比の符号
          const { rate } = movement.bodies[body]!;
          const turned = (faults.tooth!.at / teeth) * Math.sign(toNumber(rate));
          const { angle, gears } = movement.meshes[link]!;
          const partner = angle + (gears[0].id === gear ? 0 : 180);
          const off = phases.get(gear)! + (missing.index / teeth + turned) * 360 - partner;
          // 噛み合う相手の歯と谷の、どちらが中心の線に来るかは、並べ方で決まる。ずれは、歯の半分まで
          expect([id, mesh, beats, Math.abs((((off % 360) + 540) % 360) - 180) <= 180 / teeth + 1e-6]).toEqual([id, mesh, beats, true]);
        }
      }
    }
    expect(missingTooth(small, undefined, toothPhases(small))).toBeNull();
  });

  it('欠けた歯は、輪で囲む。「眺める」では、ほかの文字や矢印と同じく出さない', () => {
    const turn = createTurn(FRONT);
    const rings = (faults: Faults | undefined, layers: Layers): number[] =>
      (['skeleton', 'train'] as const).flatMap((view) => {
        const shared = { movement: small, view, layers, faults, powered: true, text: ja, className: '', selected: 'balance' as PartKey, onSelect: nothing };
        return [html(WatchFigure, shared), html(SolidFigure, { ...shared, turn, upright: false })].map((drawn) => drawn.split('data-gap').length - 1);
      });
    const { faults } = make(small, toothOf(small, '四番車')).record.state;
    expect(rings(faults, INITIAL_LAYERS)).toEqual([1, 1, 1, 1]);
    expect(rings(faults, ENJOY_LAYERS)).toEqual([0, 0, 0, 0]);
    expect(rings(make(small, FORK).record.state.faults, INITIAL_LAYERS)).toEqual([0, 0, 0, 0]);
  });

  it('アンクルが無ければ、力の道はガンギ車で終わる。名前には「外した」と付ける', () => {
    const { faults } = make(small, FORK).record.state;
    const stack = stackOf(small);
    const [whole, cut] = [forceRoute(small, stack), forceRoute(small, stack, faults)];
    expect(whole.slice(0, cut.length)).toEqual(cut);
    expect(whole.length - cut.length).toBe(2);
    expect([isRemoved('fork', faults), isRemoved('click', faults), isRemoved('fork', undefined), isRemoved('balance', faults)]).toEqual([true, false, false, false]);
    expect([shownName(small, 'fork', ja, faults), shownName(small, 'fork', ja, undefined)]).toEqual(['アンクル（外した）', 'アンクル']);
  });

  it('飛んだ回数と量は、エンジンの数えたもの。針の飛ばない歯車では、針の量を出さない（LAB-08）', () => {
    const fourth = skipped(make(small, toothOf(small, '四番車')), 3600);
    const jumps = jumpsSoFar(small, fourth.record.state, fourth.pose.turned)!;
    expect(jumps).toEqual({ count: 61, seconds: expect.closeTo((61 * 60) / 84, 9), moves: true });
    const sounds = (player: MechanicalPlayer): string => html(SoundValues, { player, text: ja });
    expect(sounds(fourth)).toContain('61 回、43.6 秒');
    const barrel = skipped(make(small, toothOf(small, '香箱')), 86_400);
    expect(sounds(barrel)).toMatch(/\d 回（針は飛ばない）/);
    expect(sounds(make())).toContain(`${ja.timegrapher.noJumps}</dd>`);
    expect(jumpsSoFar(small, make().record.state, 0n)).toBeNull();
  });
});

describe('部品の表と値（UI-05・UI-08・LAB-11）', () => {
  const rows = (player: MechanicalPlayer) => partRows(player, inspect(player.movement, player.record.state), ja);
  const facts = (player: MechanicalPlayer, name: string): Readonly<Record<string, string>> => {
    const { movement } = player;
    const key = name === 'fork' || name === 'click' || name === 'balance' ? name : bodyKey(bodyNamed(movement, name));
    const details = partDetails(player, inspect(movement, player.record.state), key, ja);
    return { ...Object.fromEntries(details.facts.map(({ label, value }) => [label, value])), note: details.note ?? '' };
  };

  it('アンクルを外すと「外した」になり、輪列は動いている。速さの向きは、回る向き', () => {
    const player = ran(make(small, FORK), 1.03);
    const list = rows(player);
    expect(list.find(({ name }) => name === 'アンクル（外した）')).toMatchObject({ state: 'removed', torque: '—', angle: '—', speed: '—' });
    const usual = rows(ran(make(), 1.03));
    for (const { key, name, state, speed } of list.filter(({ key }) => key !== 'fork' && key !== 'balance')) {
      const before = usual.find((row) => row.key === key)!;
      expect([name, state, speed.startsWith('-')]).toEqual([name, 'turning', before.speed.startsWith('-')]);
      expect(Math.abs(Number.parseFloat(speed.replaceAll(',', '')))).toBeGreaterThan(1000 * Math.abs(Number.parseFloat(before.speed)));
    }
    expect(facts(player, 'fork').note).toBe('外してあります。「アンクルを戻す」で、外す前の時計に戻ります。');
    // 外す前の時計が分からなければ、戻せない
    const opened = createPlayer(small, { opening: { state: player.record.state, place: { stage: 4, part: 0 } } });
    expect([opened.healthy, facts(opened, 'fork').note]).toEqual([null, ja.part.notes.removedForGood]);
  });

  it('コハゼを外すと、輪列は止まり、トルクは 0。アンクルは、振り石に合わせて動く', () => {
    const list = rows(make(small, CLICK));
    for (const { key, state } of list.filter(({ key }) => key !== 'fork' && key !== 'balance')) expect([key, state]).toEqual([key, 'still']);
    expect(facts(make(small, CLICK), 'click').note).toBe('外してあります。「コハゼを戻す」で、外す前の時計に戻ります。');
    // 開いた後に自分で外した部品は、故障の前の時計が分からなくても、戻せる
    const opened = createPlayer(small, { opening: { state: make(small, FORK).record.state, place: { stage: 4, part: 0 } } });
    opened.setFault(CLICK);
    expect([facts(opened, 'fork').note, facts(opened, 'click').note]).toEqual([ja.part.notes.removedForGood, expect.stringContaining('「コハゼを戻す」')]);
    // 1 件の間に、アンクルの速さが 0 でないところがある
    const player = make(small, CLICK);
    const speeds = Array.from({ length: 200 }, (_, i) => {
      player.moveTo(i / 200);
      const row = rows(player).find(({ key }) => key === 'fork')!;
      return [row.state === 'turning', Math.abs(player.pose.fork) < small.escapement.fork.travel / 2];
    });
    expect(speeds.some(([moving]) => moving)).toBe(true);
    for (const [moving, inside] of speeds) expect(moving).toBe(inside);
  });

  it('部品を外したら、いつもの送りを前提にした値を出さない。速さは、いまの速さと書く', () => {
    const { labels, notes } = ja.part;
    const shown = (player: MechanicalPlayer, name: string, ...keys: readonly (keyof typeof labels)[]) => keys.map((key) => labels[key] in facts(player, name));
    for (const change of [FORK, CLICK]) {
      const player = ran(make(small, change), 1.03);
      expect(shown(player, 'ガンギ車', 'perBeat', 'drop', 'speed', 'speedNow')).toEqual([false, false, false, true]);
      const page = html(ForceValues, { player, reading: inspect(small, player.record.state), selected: null, text: ja });
      expect([page.includes(ja.parts.speedNowNote), page.includes(ja.parts.speedNote)]).toEqual([true, false]);
    }
    expect(shown(make(), 'ガンギ車', 'perBeat', 'drop', 'speed', 'speedNow')).toEqual([true, true, true, false]);
    const ratchet = (player: MechanicalPlayer) => partDetails(player, inspect(small, player.record.state), 'ratchet', ja);
    expect([make(), make(small, FORK), make(small, CLICK)].map((player) => [ratchet(player).facts.some(({ label }) => label === labels.tooth), ratchet(player).note])).toEqual([[true, notes.ratchet], [false, notes.ratchet], [false, notes.ratchetFree]]);
    expect([make(), make(small, knob('magnet', 5))].map((player) => facts(player, 'balance').note)).toEqual([notes.balance, notes.magnetized]);
    expect(facts(make(small, knob('magnet', 5)), '香箱').note).toBe(notes.healthyBarrel);
  });

  it('テンプの Q 値とヒゲゼンマイの強さ、アンクルの効率は、故障込みの値', () => {
    const [plain, faulty] = [make(), make(small, knob('balanceOil', 5), knob('magnet', 10), knob('palletOil', 5))];
    const [before, after] = [facts(plain, 'balance'), facts(faulty, 'balance')];
    const changed = Object.keys(before).filter((label) => before[label] !== after[label]);
    expect(changed.length).toBeGreaterThanOrEqual(2);
    const { escapement } = inspect(small, faulty.record.state);
    expect(escapement.stiffness / inspect(small, plain.record.state).escapement.stiffness).toBeCloseTo(1.02, 12);
    expect(escapement.quality).toBeCloseTo((small.escapement.balance.quality * Math.sqrt(1.02)) / 3.5, 9);
    expect(escapement.efficiency).toBeCloseTo(small.escapement.fork.efficiency * 0.65, 12);
    expect(facts(plain, 'fork')).not.toEqual(facts(faulty, 'fork'));
  });

  it('香箱の残りの時間は、次からの飛びも数える。部品を外したら、時間は出さない', () => {
    const left = (player: MechanicalPlayer): string => facts(player, '香箱')['残り']!;
    expect(left(make())).toContain('42 時間');
    expect(left(make(small, toothOf(small, '香箱')))).toContain('41.4 時間');
    for (const change of [FORK, CLICK]) expect(left(make(small, change))).not.toContain('時間');
  });

  it('歯が欠けていても、動ける残りの時間は、実際に動かしたときと同じ', () => {
    const player = make(small, toothOf(small, '四番車'));
    const shown = facts(player, '香箱')['残り'];
    let state = player.record.state;
    for (;;) {
      const beat = beatFrom(small, state);
      if (typeof beat === 'string') break;
      state = beat.next;
    }
    expect(shown).toContain(`${Number(((state.beat * 3600) / small.beatsPerHour / 3600).toPrecision(3))} 時間`);
  });
});
