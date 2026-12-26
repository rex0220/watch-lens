import { type ButtonAction, energyOf, type FaultChange, inspect, type MechanicalMovement } from '../src/engine';
import { type MechanicalId, sampleMovement } from '../src/samples';
import { TEXTS, tellHappening, tellScene } from '../src/text';
import { dialOf } from '../src/ui/model/dial';
import { dimensionsOf } from '../src/ui/model/dimensions';
import { extentOf, labelPlaces, toothPhases } from '../src/ui/model/geometry';
import { ENJOY_LAYERS, FIRST_LAYERS, LAYERS, type Layers, layerOfGear, layersIn, slips } from '../src/ui/model/look';
import { forceRoute } from '../src/ui/model/marks';
import { type PartDetails, partDetails } from '../src/ui/model/part-details';
import { partRows } from '../src/ui/model/part-rows';
import { gearsOf, partColor, partKeys, partName } from '../src/ui/model/parts';
import { createPlayer, type MechanicalPlayer, type Speed } from '../src/ui/model/player';
import { openShared, shareText, type SharedLook } from '../src/ui/model/shared-look';
import { soundsIn } from '../src/ui/model/sounds';
import { floorsOf, reachOf, stackOf } from '../src/ui/model/stack';
import { storyOf } from '../src/ui/model/story';
import { standardOf } from '../src/ui/model/timegrapher';
import { FRONT } from '../src/ui/model/turntable';

// v1.6.0 の機械式 5 つの、状態・計測・部品・再生の時刻・共有 URL（QTZ-10、docs/architecture.md 5.21）。
// tests/data/v1.6.0.json に固定してあり、クオーツを足しても変わらないことを、tests/golden.test.ts が確かめる。

/** v1.6.0 の見本。後から足したものは入れない */
export const OLD_IDS = ['small-second-1', 'sweep-second-1', 'low-beat-1', 'eight-day-1', 'stopwatch-1'] as const satisfies readonly MechanicalId[];

/** JSON に書ける形にする。分数と整数（BigInt）、-0、Map も、値を失わない。v1.7.0 で足した、機械式の印（`kind`）は落とす */
export function plain(value: unknown): unknown {
  if (typeof value === 'bigint') return `${value}n`;
  if (Object.is(value, -0)) return '-0';
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(plain);
  if (value instanceof Map) return [...value].map(plain);
  const { num, den } = value as { readonly num?: unknown; readonly den?: unknown };
  if (typeof num === 'bigint' && typeof den === 'bigint') return `${num}/${den}`;
  return Object.fromEntries(Object.entries(value).flatMap(([key, each]) => (each === undefined || (key === 'kind' && each === 'mechanical') ? [] : [[key, plain(each)]])));
}

const EVERY = Object.fromEntries(LAYERS.map((layer) => [layer, true])) as Layers;
const LANGUAGES = [TEXTS.ja, TEXTS.en] as const;

/** 動かさなくても決まるもの: 計算した機構、部品の番号・色・名前、層、文字盤、力の道 */
function still(movement: MechanicalMovement): unknown {
  const stack = stackOf(movement);
  const keys = partKeys(movement);
  return {
    movement,
    keys,
    colors: keys.map((key) => partColor(movement, key)),
    names: LANGUAGES.map((text) => keys.map((key) => partName(movement, key, text))),
    layers: layersIn(movement),
    gears: movement.bodies.flatMap(gearsOf).map((gear) => [gear.id, layerOfGear(movement, gear), slips(movement, gear)]),
    stack,
    reach: [true, false].map((faced) => reachOf(stack, faced)),
    floors: [EVERY, FIRST_LAYERS.usual, ENJOY_LAYERS].map((layers) => floorsOf(movement, stack, layers, true).map(({ level, slabs, rods, above }) => ({ level, slabs: slabs.map(({ key, shape }) => [key, shape.kind]), rods, above }))),
    dial: dialOf(movement),
    extent: extentOf(movement),
    phases: toothPhases(movement),
    labels: labelPlaces(movement, movement.bodies.map(({ name }) => name), '角穴車'),
    sizes: keys.map((key) => dimensionsOf(movement, key, EVERY)),
    route: forceRoute(movement, stack),
    standard: movement.control === null ? standardOf(movement) : null,
  };
}

/** 噛み合いの行を見分ける値を、固定したときの形（ID を `/` でつなぐ）に直す。画面には出ない（5.22） */
const named = (details: PartDetails): PartDetails => ({ ...details, gears: details.gears.map((gear) => ({ ...gear, key: gear.key.startsWith('[') ? (JSON.parse(gear.key) as string[]).join('/') : gear.key })) });

/** いまの位置で、画面に出るもの。full なら、部品の値も */
function view(player: MechanicalPlayer, full = false): unknown {
  const { movement, record, beat, stopped, seconds, until, share, stage, reachable, place, clock, pose, ahead, measured, woundShown, handsShown, healthy, canGoBack, action } = player;
  const reading = inspect(movement, record.state);
  const { scene, happening } = storyOf(player);
  return {
    record,
    at: { stopped, seconds, until, share, stage, reachable, place, clock, pose, ahead, measured, woundShown, handsShown, healthy, canGoBack, action },
    reading,
    beat: beat === null ? null : { seconds: beat.seconds, direction: beat.direction, segments: beat.segments, spin: beat.spin, sounds: soundsIn(beat), energy: energyOf(movement, beat) },
    told: LANGUAGES.map((text) => [tellScene(scene, text), happening === null ? null : tellHappening(happening, text)]),
    rows: full ? LANGUAGES.map((text) => partRows(player, reading, text)) : undefined,
    parts: full ? partKeys(movement).map((key) => named(partDetails(player, reading, key, TEXTS.ja))) : undefined,
  };
}

const ALWAYS = (): boolean => true;

/** 動きを見せながら 1 ビート進めて戻したときと、3 つの速さで動かしたときの、描画ごとの位置 */
function played(movement: MechanicalMovement): unknown {
  const player = createPlayer(movement);
  if (player.action !== null) player.press('start');
  player.pause();
  const frames = (seconds: number, count: number): unknown =>
    Array.from({ length: count }, () => {
      player.advance(seconds, ALWAYS);
      return [player.record.position, player.stage, player.seconds, player.share, player.tempo, player.motion];
    });
  player.step();
  const step = frames(0.15, 18);
  player.stepBack();
  const back = frames(0.15, 12);
  const stages = [0, 1, 2, 3, 4].map((stage) => {
    player.goToStage(stage);
    return [player.stage, player.seconds, player.share];
  });
  const speeds = ([1, 0.1, 0.02] as const satisfies readonly Speed[]).map((speed) => {
    player.setSpeed(speed);
    player.run();
    const seen = frames(0.05, 8);
    player.pause();
    return seen;
  });
  return { step, back, stages, speeds };
}

/** 時計の、いろいろな操作の後 */
function clockViews(movement: MechanicalMovement): unknown[] {
  const player = createPlayer(movement);
  player.setAnimated(false);
  const views = [view(player, true)];
  const after = (operate: () => void, full = false): void => {
    operate();
    views.push(view(player, full));
  };
  after(() => player.step());
  after(() => player.goToStage(2), true);
  after(() => player.moveTo(0.9));
  after(() => player.wind());
  after(() => player.sync(37_815_250, false));
  after(() => player.advance(3.3, ALWAYS));
  after(() => player.pause(), true);
  after(() => player.stepBack());
  after(() => {
    player.skip(3600);
    player.advance(0.1, ALWAYS);
  });
  const changes: readonly FaultChange[] = [
    { type: 'knob', knob: 'trainOil', level: 3 },
    { type: 'knob', knob: 'balanceOil', level: 2 },
    { type: 'knob', knob: 'magnet', level: 5 },
    { type: 'knob', knob: 'beatError', level: 1 },
    { type: 'tooth', mesh: 1 },
    { type: 'remove', part: 'fork' },
  ];
  for (const change of changes) {
    after(() => player.setFault(change), change.type === 'remove');
    after(() => {
      player.step();
      player.step();
    });
  }
  after(() => player.restore('all'));
  after(() => player.setFault({ type: 'remove', part: 'click' }));
  after(() => player.step());
  after(() => player.reset());
  return views;
}

/** ストップウォッチの、ボタンを押した後 */
function stopwatchViews(movement: MechanicalMovement): unknown[] {
  const player = createPlayer(movement);
  player.setAnimated(false);
  const views = [view(player, true)];
  const press = (action: ButtonAction, at: number): void => {
    player.moveTo(at);
    player.press(action);
    player.pause();
    views.push(view(player, action === 'start'));
  };
  for (const [stop, start] of [[0.4, 0], [0.75, 0.3]] as const) {
    press('start', start);
    for (let i = 0; i < 71; i += 1) player.step();
    views.push(view(player));
    press('stop', stop);
    press('zero', 0);
  }
  player.wind();
  views.push(view(player, true));
  return views;
}

/** v1.6.0 が書く共有 URL。いろいろな状態と見え方で */
export function writtenUrls(id: MechanicalId): readonly string[] {
  const movement = sampleMovement(id);
  const player = createPlayer(movement);
  player.setAnimated(false);
  const first: SharedLook = { mode: 'learn', figure: 'both', view: 'skeleton', facing: FRONT, layers: FIRST_LAYERS, selected: null, values: 'part', labValues: 'sound' };
  const looks: readonly SharedLook[] = [
    first,
    { ...first, figure: 'escapement', selected: 'balance', values: 'energy' },
    { ...first, view: 'train', facing: { stance: 'spread', back: true, orbit: { yaw: -31.5, pitch: 40, gap: 12.3 } }, layers: { ...FIRST_LAYERS, spread: { ...FIRST_LAYERS.spread, winding: false } }, selected: 'body-1' },
  ];
  const urls: string[] = [];
  const write = (): void => {
    for (const look of looks) {
      const text = shareText(id, player, look, 'both', 'fit');
      if (text !== null) urls.push(text);
    }
  };
  write();
  if (player.action !== null) {
    player.press('start');
    player.pause();
    for (let i = 0; i < 40; i += 1) player.step();
    player.moveTo(0.6);
    player.press('stop');
    write();
    player.press('zero');
    write();
    return urls;
  }
  for (let i = 0; i < 40; i += 1) player.step();
  player.moveTo(0.6);
  write();
  player.sync(37_815_250, false);
  player.pause();
  player.setFault({ type: 'knob', knob: 'palletOil', level: 4 });
  player.setFault({ type: 'tooth', mesh: 0 });
  player.setFault({ type: 'remove', part: 'fork' });
  player.step();
  write();
  return urls;
}

/** 共有 URL を開いた結果と、書き直したもの */
export function openedUrl(text: string): unknown {
  const { sample, opening, look, problem } = openShared(text, 'both');
  const again = opening === undefined ? null : shareText(sample, createPlayer(sampleMovement(sample), { opening }), look, 'both', 'fit');
  /** v1.7.0 で足した、クオーツだけの層は、機械式の図に何も出さないので、比べない */
  const old = ({ motor: _motor, power: _power, ...rest }: Layers): unknown => rest;
  return plain({ sample, opening, look: { ...look, layers: { usual: old(look.layers.usual), spread: old(look.layers.spread) } }, problem, again });
}

/** 見本 1 つの、固定する値 */
export function goldenOf(id: MechanicalId): unknown {
  const movement = sampleMovement(id);
  return plain({ still: still(movement), played: played(movement), views: movement.control === null ? clockViews(movement) : stopwatchViews(movement) });
}
