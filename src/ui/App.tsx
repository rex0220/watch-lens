import { useCallback, useState } from 'react';
import { energyOf, inspect } from '../engine';
import { type SampleId, sampleMovement } from '../samples';
import type { ShareProblem, ShareResult } from '../share';
import { TEXTS } from '../text';
import { useLanguage } from './hooks/use-language';
import { PoseContext, usePlayer } from './hooks/use-player';
import { clearAddress, readAddress, useAddressChange } from './hooks/use-shared';
import { type EnjoyView, INITIAL_LAYERS, revealing, type View } from './model/look';
import type { PartKey } from './model/parts';
import { ControlPanel } from './panels/ControlPanel';
import { EnjoyScreen } from './panels/EnjoyScreen';
import { EscapementFigure } from './panels/EscapementFigure';
import { Header, type Mode } from './panels/Header';
import { EnergyPanel, MetersPanel } from './panels/MetersPanel';
import { Panel } from './panels/Panel';
import { PartPanel } from './panels/PartPanel';
import { PartsPanel } from './panels/PartsPanel';
import { ShareButton } from './panels/ShareButton';
import { StagePanel } from './panels/StagePanel';
import { WatchPanel } from './panels/WatchPanel';

const FIRST: SampleId = 'small-second-1';

/** 画面の全体（docs/architecture.md 5.10）。「学ぶ」は、上から、操作、解説、図と部品の値、計測と収支、力の通り道。 */
export function App() {
  const [language, setLanguage] = useLanguage();
  const text = TEXTS[language];
  const [address] = useState(readAddress);
  const [sample, setSample] = useState<SampleId>(address?.ok ? address.shared.sample : FIRST);
  const [problem, setProblem] = useState<ShareProblem | null>(address === null || address.ok ? null : address.problem);
  const handle = usePlayer(() => ({ movement: sampleMovement(sample), opening: address?.ok ? address.shared : undefined }));
  const [mode, setMode] = useState<Mode>('learn');
  const [view, setView] = useState<View>('skeleton');
  const [enjoyView, setEnjoyView] = useState<EnjoyView>('skeleton');
  const [layers, setLayers] = useState(INITIAL_LAYERS);
  const [selected, setSelected] = useState<PartKey | null>(null);
  const { player, watch, open, sync } = handle;
  const { movement } = player;

  // もう一度押したら、選ぶのをやめる
  const select = useCallback(
    (key: PartKey): void => {
      setSelected((before) => (before === key ? null : key));
      setLayers((before) => revealing(movement, before, key));
    },
    [movement],
  );
  const choose = (id: SampleId): void => {
    if (player.behind) return; // 追い付いている間は、Pause だけを受け付ける（5.4）
    clearAddress();
    setSample(id);
    setProblem(null);
    setSelected(null);
    open(sampleMovement(id), { keepLive: true });
  };
  // 開いた後に `#` の後ろが変わったときも、同じように開く（5.9）。開けなければ、初めの見本を見せる
  const change = useCallback(
    (result: ShareResult<SampleId>): void => {
      const id = result.ok ? result.shared.sample : FIRST;
      setSample(id);
      setProblem(result.ok ? null : result.problem);
      setSelected(null);
      open(sampleMovement(id), { opening: result.ok ? result.shared : undefined });
    },
    [open],
  );
  useAddressChange(change);
  const changeMode = (next: Mode): void => {
    setMode(next);
    if (next === 'enjoy' && mode !== 'enjoy') sync();
  };

  const header = (
    <>
      <Header text={text} language={language} onLanguage={setLanguage} mode={mode} onMode={changeMode} sample={sample} onSample={choose} locked={player.behind}>
        {mode === 'learn' ? <ShareButton player={player} sample={sample} text={text} /> : null}
      </Header>
      {problem === null ? null : (
        <p role="alert" className="flex flex-wrap items-center gap-3 border border-t-0 border-changed bg-panel px-4 py-2 text-sm text-changed">
          {text.share.problems[problem]}
          <button type="button" onClick={() => setProblem(null)} className="rounded border border-changed px-2 py-0.5 font-semibold hover:bg-raised">
            {text.share.close}
          </button>
        </p>
      )}
    </>
  );
  if (mode === 'enjoy') {
    return (
      <PoseContext value={watch}>
        <div className="flex h-dvh flex-col px-3 pt-3">
          {header}
          <EnjoyScreen {...handle} view={enjoyView} onView={setEnjoyView} text={text} />
        </div>
      </PoseContext>
    );
  }

  const reading = inspect(movement, player.record.state);
  const energy = player.beat === null ? null : energyOf(movement, player.beat);
  return (
    <PoseContext value={watch}>
      <div className="mx-auto max-w-[87.5rem] p-3">
        {header}
        <ControlPanel {...handle} text={text} />
        <main className="mt-3 grid gap-3">
          <StagePanel {...handle} text={text} />
          {/* 広い画面では 2 列。狭い画面では、列をほどいて、図、部品の値、脱進機、計測の順に並べる */}
          <div className="grid items-start gap-3 lg:grid-cols-2 *:max-lg:contents">
            <div className="grid gap-3">
              <WatchPanel movement={movement} view={view} onView={setView} layers={layers} onLayers={setLayers} powered={reading.springTorque > 0} text={text} selected={selected} onSelect={select} />
              <div className="max-lg:order-1">
                <MetersPanel player={player} reading={reading} text={text} />
              </div>
              <div className="max-lg:order-1">
                <EnergyPanel energy={energy} text={text} />
              </div>
            </div>
            <div className="grid gap-3">
              <PartPanel player={player} reading={reading} text={text} selected={selected} onSelect={select} />
              <Panel title={text.escapement.title}>
                <EscapementFigure movement={movement} text={text} className="mx-auto block h-auto w-full max-w-xl" selected={selected} onSelect={select} />
              </Panel>
            </div>
          </div>
          <PartsPanel player={player} reading={reading} selected={selected} text={text} />
        </main>
        <footer className="mt-3 text-sm text-muted">{text.footer}</footer>
      </div>
    </PoseContext>
  );
}
