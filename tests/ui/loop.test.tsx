import { act, cleanup, render } from '@testing-library/react';
import { StrictMode, useCallback, useEffect } from 'react';
import { describe, expect, it } from 'vitest';
import { SAMPLE_IDS, sampleMovement } from '../../src/samples';
import { type PlayerHandle, PoseContext, usePlayer, usePose } from '../../src/ui/hooks/use-player';
import type { Player } from '../../src/ui/model/player';
import { choose, press, settle, shared, show, visit } from './page';
import { bookings, frame } from './setup';

// 時計を進める描画の輪（docs/architecture.md AD-52）。輪が 2 つ回ると、時計が 2 倍の速さで進む。

describe('描画の輪は 1 つだけ（UI-10・UI-11）', () => {
  it('動かしたまま、モデル・画面・共有 URL を替えても、輪は増えず、画面を片付けると残らない', async () => {
    show();
    expect(bookings()).toBe(0);
    const address = await shared();
    const once = (what: string): void => {
      for (let count = 0; count < 3; count += 1) {
        expect([what, bookings()]).toEqual([what, 1]);
        frame();
      }
    };
    press('Run');
    once('Run');
    press('眺める');
    once('眺める');
    for (const sample of SAMPLE_IDS) {
      choose(sample);
      if (sample.startsWith('stopwatch')) press('スタート');
      once(sample);
    }
    visit(address);
    expect(bookings()).toBeLessThanOrEqual(1);
    settle();
    expect(bookings()).toBe(0);
    press('Run');
    once('もう一度 Run');
    cleanup();
    expect(bookings()).toBe(0);
  });
});

describe('再生の状態を作り直す（UI-10）', () => {
  let handle!: PlayerHandle;
  /** 図に描いた時計の名前。操作の直後の描画には「!」が付く */
  let drawn: string[] = [];
  function Figure({ of }: { readonly of: Player }) {
    usePose(useCallback((_, player, operated) => void drawn.push(`${of.movement.name} ← ${player.movement.name}${operated ? '!' : ''}`), [of]));
    return null;
  }
  function Eager({ run }: { readonly run: boolean }) {
    const { act: operate } = handle;
    useEffect(() => {
      if (run) operate((player) => player.run());
    }, [run, operate]);
    return null;
  }
  function Page({ run = false }: { readonly run?: boolean }) {
    handle = usePlayer(() => ({ movement: sampleMovement('small-second-1') }));
    return (
      <PoseContext value={handle.watch}>
        <Figure of={handle.player} />
        <Eager run={run} />
      </PoseContext>
    );
  }
  const begin = (run?: boolean): void => {
    render(<StrictMode>{run === undefined ? <Page /> : <Page run={run} />}</StrictMode>);
    drawn = [];
  };
  const [first, next] = [sampleMovement('small-second-1'), sampleMovement('eight-day-1')];

  it('新しい図は、新しい時計だけを描く。描画の番が来ても、前の時計は進まない', () => {
    begin();
    act(() => handle.act((player) => player.run()));
    frame();
    expect(drawn).toEqual([`${first.name} ← ${first.name}!`, `${first.name} ← ${first.name}`]);
    const { player: before } = handle;
    const { pose } = before;
    drawn = [];
    act(() => handle.open(next, { live: true }));
    frame();
    expect(drawn).toEqual([`${next.name} ← ${next.name}!`, `${next.name} ← ${next.name}`]);
    expect([before.pose, before.motion, bookings()]).toEqual([pose, 'run', 1]);
  });

  it('作り直した後に、前の時計を操作しても、輪は始まらず、いまの図も変わらない', () => {
    begin();
    const { act: stale, player: before } = handle;
    act(() => handle.open(next));
    drawn = [];
    act(() => stale((player) => player.run()));
    expect([before.motion, handle.player.motion, bookings(), drawn]).toEqual(['run', 'idle', 0, []]);
    act(() => handle.act((player) => player.run()));
    expect(bookings()).toBe(1);
  });

  it('画面に付いた直後に動かしても、効果が 2 度動いても（StrictMode）、輪は 1 つで回り続ける', () => {
    begin(true);
    for (let count = 0; count < 5; count += 1) {
      expect(bookings()).toBe(1);
      frame();
    }
    expect(drawn).toEqual(Array.from({ length: 5 }, () => `${first.name} ← ${first.name}`));
    cleanup();
    expect(bookings()).toBe(0);
  });
});
