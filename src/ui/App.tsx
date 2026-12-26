import { useCallback, useRef, useState } from 'react';
import { energyOf, inspect } from '../engine';
import { type SampleId, sampleMovement } from '../samples';
import type { ShareProblem } from '../share';
import { type HelpTab, textsFor } from '../text';
import { useLanguage } from './hooks/use-language';
import { useTurn } from './hooks/use-orbit';
import { PoseContext, usePlayer } from './hooks/use-player';
import { addressOf, clearAddress, firstOpened, useAddressChange } from './hooks/use-shared';
import { useLayout } from './hooks/use-layout';
import { CLOSED_HELP, helpModel, helpPlace, helpTop, type HelpView } from './model/help';
import { barsLab, type EnjoyView, type Figure, isStopwatch, type LabValues, type Layers, type LayerSets, layerSide, LAYOUTS, type Mode, modeAfter, revealing, switchMode, type Values, type View } from './model/look';
import type { PartKey } from './model/parts';
import type { Opened } from './model/shared-look';
import { AllScreen } from './panels/AllScreen';
import { Segments } from './panels/Button';
import { ControlPanel } from './panels/ControlPanel';
import { EnjoyScreen } from './panels/EnjoyScreen';
import { FitScreen } from './panels/FitScreen';
import { Header } from './panels/Header';
import { HelpDialog } from './panels/HelpDialog';
import { LabAllScreen, LabScreen } from './panels/LabScreen';
import { ShareButton } from './panels/ShareButton';

/** 画面の全体（docs/architecture.md 5.10・5.14・5.17）。「学ぶ」と「試す」には、「1 画面」と「全部並べる」の 2 つの配置がある。 */
export function App() {
  const [language, setLanguage] = useLanguage();
  const [first] = useState(firstOpened);
  const [sample, setSample] = useState<SampleId>(first.sample);
  const [problem, setProblem] = useState<ShareProblem | null>(first.problem);
  const handle = usePlayer(() => ({ movement: sampleMovement(first.sample), opening: first.opening }));
  const [mode, setMode] = useState<Mode>(first.look.mode);
  /** 「試す」を選べないわけを、出しているか（LAB-12・QTZ-09） */
  const [barred, setBarred] = useState(false);
  const [view, setView] = useState<View>(first.look.view);
  const [enjoyView, setEnjoyView] = useState<EnjoyView>('skeleton');
  const [layers, setLayers] = useState<LayerSets>(first.look.layers);
  const turn = useTurn(first.look.facing);
  const [selected, setSelected] = useState<PartKey | null>(first.look.selected);
  const [layout, setLayout] = useLayout();
  const [figure, setFigure] = useState<Figure>(first.look.figure);
  const [values, setValues] = useState<Values>(first.look.values);
  const [labValues, setLabValues] = useState<LabValues>(first.look.labValues);
  const [help, setHelp] = useState<HelpView>(CLOSED_HELP);
  const helpButton = useRef<HTMLButtonElement>(null);
  const { player, act, watch, open, sync } = handle;
  const { movement } = player;
  const text = textsFor(language, movement.kind);

  // もう一度押したら、選ぶのをやめる
  const select = useCallback(
    (key: PartKey): void => {
      setSelected((before) => (before === key ? null : key));
      setValues('part');
      setLabValues('part');
      const { stance } = turn.table.shown;
      setLayers((before) => revealing(movement, before, stance, key));
    },
    [movement, turn],
  );
  const choose = (id: SampleId): void => {
    if (player.behind) return; // 追い付いている間は、Pause だけを受け付ける（5.4）
    clearAddress();
    turn.drop();
    const next = sampleMovement(id);
    const after = modeAfter(mode, next);
    setMode(after);
    setBarred(after !== mode); // 「試す」から移ったら、わけを出す
    setSample(id);
    setProblem(null);
    setSelected(null);
    // 実時間で動いている時計と、「眺める」のストップウォッチから時計に替えたら、針を合わせて動かす。ストップウォッチには、時刻が無い（5.5・5.16）
    open(next, { live: isStopwatch(movement) ? mode === 'enjoy' : player.motion === 'live' });
  };
  // 開いた後に `#` の後ろが変わったときも、ページを開いたときと同じ時計と見え方にする。前の見え方も、動かし方も残さない（5.19）
  const change = useCallback(
    ({ sample: id, opening, look, problem: why }: Opened): void => {
      setSample(id);
      setProblem(why);
      setBarred(false);
      setMode(look.mode);
      setView(look.view);
      setLayers(look.layers);
      setSelected(look.selected);
      setFigure(look.figure);
      setValues(look.values);
      setLabValues(look.labValues);
      turn.drop();
      turn.act((table) => table.face(look.facing));
      open(sampleMovement(id), { opening, timed: false });
    },
    [open, turn],
  );
  useAddressChange(change);
  const changeMode = (next: Mode): void => {
    const { enjoy, ...shown } = switchMode(mode, next, movement);
    setBarred(shown.barred);
    setMode(shown.mode);
    if (enjoy === null) return;
    act((p) => p.setTimed(enjoy === 'enter'));
    if (enjoy === 'enter') sync();
  };

  // 案内には、描くたびに変わらない関数を渡す。時計が動いている間に、描き直さないため（5.18）
  const changeTab = useCallback((tab: HelpTab): void => setHelp((before) => ({ ...before, tab })), []);
  const closeHelp = useCallback((place: string, top: number): void => {
    setHelp((before) => ({ ...before, open: false, place, top }));
    // クリックではボタンにフォーカスが移らないブラウザーもあるので、`<dialog>` に任せない
    helpButton.current?.focus();
  }, []);

  const header = (
    <>
      <Header onHelp={() => setHelp((before) => ({ ...before, open: true }))} helpButton={helpButton} text={text} language={language} onLanguage={setLanguage} mode={mode} onMode={changeMode} barred={barsLab(movement)} sample={sample} onSample={choose} locked={player.behind}>
        {mode === 'enjoy' ? null : (
          <>
            <ShareButton player={player} addressNow={() => addressOf(sample, player, { mode, figure, view, facing: turn.table.facing, layers, selected, values, labValues }, layout)} text={text} />
            <Segments toggle label={text.layout} current={layout} choices={LAYOUTS.map((key) => ({ key, label: text.layouts[key] }))} onChoose={setLayout} />
          </>
        )}
      </Header>
      {barred ? (
        <p role="status" className="border border-t-0 border-line bg-panel px-4 py-1.5 text-sm text-changed">
          {text.lab.barred}
        </p>
      ) : null}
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
  const place = helpPlace(sample, mode, layout, language, help.tab);
  const guide = help.open ? (
    <HelpDialog mode={mode} model={helpModel(movement)} layout={layout} language={language} tab={help.tab} place={place} startTop={helpTop(help, place)} onTab={changeTab} onClose={closeHelp} />
  ) : null;
  if (mode === 'enjoy') {
    return (
      <PoseContext value={watch}>
        <div className="flex h-dvh flex-col px-3 pt-3">
          {header}
          <EnjoyScreen {...handle} view={enjoyView} onView={setEnjoyView} turn={turn} text={text} onLab={() => changeMode('lab')} />
        </div>
        {guide}
      </PoseContext>
    );
  }

  const reading = inspect(movement, player.record.state);
  const energy = reading.kind === 'quartz' ? reading.consumption : player.kind === 'quartz' || player.beat === null ? null : energyOf(player.movement, player.beat);
  const changeLayers = (next: Layers): void => setLayers((before) => ({ ...before, [layerSide(turn.table.shown.stance)]: next }));
  const learn = { handle, reading, energy, look: { view, onView: setView, layers, onLayers: changeLayers, turn }, text, selected, onSelect: select };
  const fit = layout === 'fit';
  const both = { figure, onFigure: setFigure };
  const lab = mode === 'lab' && player.kind === 'mechanical' ? { ...learn, handle: { ...handle, player } } : null;
  /** 「故障の無い時計を開く」 */
  const renew = (): void => choose(sample);
  return (
    <PoseContext value={watch}>
      {/* 「1 画面」は窓の高さに合わせる。欄の最小の高さ（FitScreen）に足りないときだけ、ページが伸びる。スマートフォンの幅では、中身の高さのまま並べる */}
      <div className={fit ? 'flex flex-col px-3 pt-3 md:min-h-dvh' : 'mx-auto max-w-[87.5rem] p-3'}>
        {header}
        <ControlPanel {...handle} text={text} compact={fit} />
        {lab !== null ? (
          fit ? <LabScreen {...lab} {...both} values={labValues} onValues={setLabValues} onRenew={renew} /> : <LabAllScreen {...lab} onRenew={renew} />
        ) : fit ? (
          <FitScreen {...learn} {...both} values={values} onValues={setValues} />
        ) : (
          <AllScreen {...learn} />
        )}
        <footer className={fit ? 'py-1.5 text-xs text-muted' : 'mt-3 text-sm text-muted'}>{text.footer}</footer>
      </div>
      {guide}
    </PoseContext>
  );
}
