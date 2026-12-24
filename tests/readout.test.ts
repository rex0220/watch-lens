import { describe, expect, it } from 'vitest';
import { energyOf, inspect, poseAt, springTorque } from '../src/engine';
import { aligned, clock, digits, duration, fixed, orLess, power, signed, withUnit } from '../src/ui/model/format';
import { outsideBodies, partRows } from '../src/ui/model/part-rows';
import { createPlayer, type Player, shareAt } from '../src/ui/model/player';
import { SMALL_SECOND } from '../src/ui/model/sample';
import { describeStage } from '../src/ui/model/stage-text';
import { ja } from '../src/ui/model/text';
import { compiled, gear, mesh, sample } from './helpers';

const stage = (player: Player) => describeStage(player, player.beat === null ? null : energyOf(player.movement, player.beat), ja.stage);
const rows = (player: Player) => partRows(player, inspect(player.movement, player.record.state), ja);

describe('数値の書き方', () => {
  it('桁と符号', () => {
    expect([digits(0.0027777), digits(7130.4), digits(12), digits(-0.13333)]).toEqual(['0.00278', '7,130', '12', '-0.133']);
    expect([fixed(-0.04, 1), fixed(-0.05, 1), fixed(3, 2)]).toEqual(['0.0', '-0.1', '3.00']);
    expect([signed(4.531, 2), signed(-4.531, 2), signed(0.001, 2)]).toEqual(['+4.53', '-4.53', '0.00']);
  });

  it('接頭語は、大きさに合わせる', () => {
    expect([8e-3, 1.8519e-6, 1.409e-7, -8.48e-11, 0, 2, 9.999e-4, 1e-15].map((value) => withUnit(value, 'J'))).toEqual(
      ['8 mJ', '1.85 µJ', '141 nJ', '-84.8 pJ', '0 J', '2 J', '1 mJ', '0.001 pJ'],
    );
    expect([1.4e-9, 4.06e-14, 0, 12].map(power)).toEqual(['1.4 × 10⁻⁹', '4.1 × 10⁻¹⁴', '0', '1.2 × 10¹']);
  });

  it('足し引きする値は、単位と桁をそろえる', () => {
    expect(aligned([1.13123e-7, 1.5708e-8, 9.75e-8, -8.48e-11], 'J')).toEqual(['113.123 nJ', '15.708 nJ', '97.500 nJ', '-0.085 nJ']);
    expect(aligned([1.13123e-6, 0], 'J')).toEqual(['1.13123 µJ', '0.00000 µJ']);
    expect(aligned([0, 0], 'J')).toEqual(['0 J', '0 J']);
    expect(aligned([1e-9, -2.5e-7], 'J')).toEqual(['1.000 nJ', '-250.000 nJ']);
    // 初めの画面の値で、書いた数字のまま計算が合う（最後の桁の 1 までの差は、丸め）
    const player = createPlayer(SMALL_SECOND);
    const { impulse, unlock, friction, change } = energyOf(SMALL_SECOND, player.beat!);
    const [a, b, c, d] = aligned([impulse, unlock, friction, change], 'J').map(Number.parseFloat) as [number, number, number, number];
    expect(Math.abs(a - b - c - d)).toBeLessThan(0.0015);
  });

  it('わずかに残っている量を、0 と書かない', () => {
    expect([orLess(0, 3), orLess(5.8e-6, 3), orLess(0.001, 3), orLess(6.9996, 3)]).toEqual(['0.000', '0.001 未満', '0.001', '7.000']);
  });

  it('時刻と経過時間', () => {
    expect([clock(36_480), clock(86_399.9), clock(86_400 + 61)]).toEqual(['10:08:00', '23:59:59', '00:01:01']);
    expect([duration(0), duration(59.99), duration(151_209.25)]).toEqual(['0:00:00.0', '0:00:59.9', '42:00:09.2']);
  });
});

describe('いまの段階の文（ESC-01・UI-05）', () => {
  it('段階ごとに、そのビートの計算の値で書く。ツメの名前は、1 ビートごとに入れ替わる', () => {
    const player = createPlayer(SMALL_SECOND);
    player.setAnimated(false);
    for (const [holding, catching] of [['入りヅメ', '出ヅメ'], ['出ヅメ', '入りヅメ']]) {
      const energy = energyOf(SMALL_SECOND, player.beat!);
      const texts = [0, 1, 2, 3, 4].map((at) => {
        player.goToStage(at);
        return stage(player);
      });
      expect(texts[0]).toContain(`ガンギ車は${holding}に止められ`);
      expect(texts[0]).toContain('284.0°');
      expect(texts[1]).toContain(`${holding}をガンギ車の歯から外します`);
      expect(texts[1]).toContain(withUnit(energy.unlock, 'J'));
      expect(texts[2]).toContain(`${holding}の斜面`);
      expect(texts[2]).toContain(withUnit(energy.impulse, 'J'));
      expect(texts[3]).toContain(`歯が${holding}を離れました。次の歯が${catching}に当たるまで`);
      expect(texts[3]).not.toContain('だけが空回り'); // 輪列も一緒に回る
      expect(texts[4]).toContain(`${catching}が次の歯を受け止め`);
      player.nextStage();
    }
  });

  it('折り返しの角度は、初めの静止では前の、終わりの静止では次の折り返し', () => {
    const json = sample('small-second');
    json.parts.find(({ id }: { id: string }) => id === 'balance').amplitude = 200;
    const player = createPlayer(compiled(json).movement);
    const next = fixed((Math.abs(player.beat!.next.swing) * 180) / Math.PI, 1);
    expect(next).not.toBe('200.0');
    expect(stage(player)).toContain('200.0°');
    player.goToStage(4);
    expect(stage(player)).toContain(`${next}°`);
  });

  it('巻いた直後と、止まったとき', () => {
    const player = createPlayer(SMALL_SECOND);
    player.skip(3600);
    while (player.motion !== 'idle') player.advance(0, () => true);
    player.wind();
    expect(stage(player)).toBe(ja.stage.wound);
    player.moveTo(0.1);
    expect(stage(player)).toContain('折り返しから戻ってきます');
    const json = sample('small-second');
    json.parts.find(({ id }: { id: string }) => id === 'balance').amplitude = 10;
    expect(stage(createPlayer(compiled(json).movement))).toBe(ja.stage.stopped['unlock-not-reached']);
  });
});

describe('部品の表（UI-05・MOV-05）', () => {
  it('力の通る順に並び、値は計算の結果。輪列は、衝撃と落下の間だけ動く', () => {
    const player = createPlayer(SMALL_SECOND);
    const states = [0, 1, 2, 3, 4].map((at) => {
      player.goToStage(at);
      return Object.fromEntries(rows(player).map(({ name, state }) => [name, state]));
    });
    expect(Object.keys(states[0]!)).toEqual(['香箱', '二番車', '三番車', '四番車', 'ガンギ車', 'アンクル', 'テンプ', '日の裏車', '筒車']);
    expect(rows(player).map(({ outside }) => outside)).toEqual([...Array(7).fill(false), true, true]);
    expect(states.map((state) => state['ガンギ車'])).toEqual(['pushing', 'pushing', 'turning', 'turning', 'pushing']);
    expect(states.map((state) => state['筒車'])).toEqual(['still', 'still', 'turning', 'turning', 'still']);
    // 落下の間は、歯がツメを離れているので、アンクルは押されていない
    expect(states.map((state) => state['アンクル'])).toEqual(['pushing', 'turning', 'turning', 'still', 'pushing']);
    expect(states.every((state) => state['テンプ'] === 'turning')).toBe(true);
    player.goToStage(2);
    const [barrel, , , fourth, escape, , balance] = rows(player);
    expect([barrel!.torque, fourth!.torque, escape!.torque, balance!.torque]).toEqual(['8 mN·m', '22.2 µN·m', '1.85 µN·m', '141 nN·m']);
    expect([barrel!.speed, fourth!.speed, escape!.speed]).toEqual(['-0.00278 回転/分', '1 回転/分', '-12 回転/分']);
  });

  it('日の裏は、分かれるところの軸を示し、力の道から近い順。力の届かない軸は並べない', () => {
    const { branch, order } = outsideBodies(SMALL_SECOND);
    expect([branch, ...order].map((index) => SMALL_SECOND.bodies[index!]!.name)).toEqual(['二番車', '日の裏車', '筒車']);
    const json = sample('small-second');
    json.parts.push(gear('x', 20), gear('y', 10));
    json.connections.push(mesh('x', 'y'));
    const { movement } = compiled(json);
    expect(movement.bodies).toHaveLength(SMALL_SECOND.bodies.length + 2);
    expect(rows(createPlayer(movement)).map(({ name }) => name)).toEqual(rows(createPlayer(SMALL_SECOND)).map(({ name }) => name));
  });

  it('角度は、図の姿と同じ。360.0° とは書かない', () => {
    const player = createPlayer(SMALL_SECOND);
    for (let share = 0; share <= 1; share += 0.05) {
      player.moveTo(share);
      const { pose } = player;
      const found = rows(player);
      for (const [at, index] of SMALL_SECOND.path.entries()) {
        const angle = Number.parseFloat(found[at]!.angle);
        expect(angle).toBeLessThan(360);
        expect(Math.abs(((angle - pose.bodies[index]! + 540) % 360) - 180)).toBeLessThan(0.051);
      }
      expect([found[5]!.angle, found[6]!.angle]).toEqual([`${fixed(pose.fork, 1)}°`, `${fixed(pose.balance, 1)}°`]);
    }
  });

  it('アンクルの速さは、図の角度の変わる速さ', () => {
    const player = createPlayer(SMALL_SECOND);
    const beat = player.beat!;
    for (const [at, segment] of beat.segments.entries()) {
      const middle = segment.from + segment.seconds / 2;
      const [before, after] = [middle - 1e-7, middle + 1e-7].map((time) => poseAt(SMALL_SECOND, beat, time).fork) as [number, number];
      player.goToStage(at);
      player.moveTo(shareAt(beat, middle));
      const speed = Number.parseFloat(rows(player)[5]!.speed.replace(',', ''));
      if (at === 1 || at === 2) expect(speed / ((after - before) / 2e-7)).toBeCloseTo(1, 2);
      else expect([speed, after]).toEqual([0, before]);
    }
  });

  it('ゼンマイが切れると、どれも止まり、トルクは 0', () => {
    const player = createPlayer(SMALL_SECOND);
    player.skip(50 * 3600);
    while (player.motion !== 'idle') player.advance(0, () => true);
    expect(springTorque(SMALL_SECOND, player.record.state)).toBe(0);
    expect(rows(player).map(({ state }) => state)).toEqual(Array(9).fill('still'));
    expect(rows(player)[0]).toMatchObject({ torque: '0 N·m', speed: '0 回転/分' });
  });
});
