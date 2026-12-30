import type { Demo, Picture } from '../src/ui/hooks/use-demo';
import type { Player } from '../src/ui/model/player';

const nothing = (): void => {};

/** 始めていないデモ。「眺める」の画面を HTML にして確かめるときに渡す。描画の輪は、使わない */
export function stillDemo(player: Player, { turn, text }: Pick<Picture, 'turn' | 'text'>): Demo {
  const runner: Picture['runner'] = { player, pace: { reached: 0, start: nothing, draw: nothing, operate: nothing }, watch: () => nothing, draw: nothing, start: nothing, attach: () => nothing, follow: () => nothing };
  const picture: Picture = { runner, movement: player.movement, faults: player.record.state.faults, view: 'skeleton', turn, text };
  return { on: false, interval: 30, wrong: false, choose: nothing, start: nothing, stop: nothing, layer: { key: 'model/0', picture }, trail: null, front: { current: null }, back: { current: null } };
}
