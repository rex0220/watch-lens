import { Fragment, type PointerEvent, type SyntheticEvent, useCallback, useRef, useState } from 'react';
import { energyOf, inspect } from '../engine';
import { type SampleId, sampleMovement } from '../samples';
import type { ShareProblem } from '../share';
import { type HelpTab, textsFor } from '../text';
import { useLanguage } from './hooks/use-language';
import { useTurn } from './hooks/use-orbit';
import { useDemo } from './hooks/use-demo';
import { useDraft } from './hooks/use-draft';
import { PoseContext, usePlayer } from './hooks/use-player';
import { useQuiet } from './hooks/use-ticker';
import { addressOf, firstArrival, useAddressChange, usePacked } from './hooks/use-shared';
import { useLayout } from './hooks/use-layout';
import { type Asked, SCENES } from './model/demo';
import { CLOSED_HELP, helpModel, helpPlace, helpTop, type HelpView } from './model/help';
import { barsLab, type EnjoyView, type Figure, isStopwatch, type LabValues, type Layers, type LayerSets, layerSide, LAYOUTS, type Mode, modeAfter, revealing, switchMode, type Values, type View } from './model/look';
import type { PartKey } from './model/parts';
import type { Arrival } from './model/shared-look';
import { isModel, type Machine, machineKey, modelMachine, sourceKey } from './model/source';
import { AllScreen } from './panels/AllScreen';
import { BuildScreen, type Running } from './panels/BuildScreen';
import { Segments } from './panels/Button';
import { ControlPanel } from './panels/ControlPanel';
import { EnjoyScreen } from './panels/EnjoyScreen';
import { FitScreen } from './panels/FitScreen';
import { Header } from './panels/Header';
import { HelpDialog } from './panels/HelpDialog';
import { LabAllScreen, labProps, LabScreen } from './panels/LabScreen';
import { ShareButton } from './panels/ShareButton';

/** 一覧に加える、自分の機構と共有された機構。どちらも、いちばん新しいもの 1 つ */
type Others = Readonly<Partial<Record<'own' | 'shared', Machine>>>;
const withMachine = (others: Others, machine: Machine): Others => (machine.source.kind === 'model' ? others : { ...others, [machine.source.kind]: machine });

/** 画面の全体（docs/architecture.md 5.10・5.14・5.17・5.22）。「学ぶ」と「試す」には、「1 画面」と「全部並べる」の 2 つの配置がある。given は、機構の入った URL から始めるときに、読み終えたもの。demo は、`?demo` で開いたときに、頼まれたこと（5.23）。hash は、given を読んだときの、アドレスの `#` から後ろ */
export function App({ given, demo: asked = null, hash = location.hash }: { readonly given?: Arrival; readonly demo?: Asked | null; readonly hash?: string }) {
  const [language, setLanguage] = useLanguage();
  const [first] = useState(() => given ?? firstArrival());
  const [machine, setMachine] = useState<Machine>(first.machine);
  const [others, setOthers] = useState<Others>(() => withMachine({}, first.machine));
  /** 動かした機構を数える番号。中身の替わった機構を見分ける（5.22） */
  const serial = useRef(0);
  const [problem, setProblem] = useState<ShareProblem | null>(first.problem);
  const handle = usePlayer(() => ({ movement: first.machine.movement, opening: first.opening, live: asked !== null, timed: asked !== null }));
  const draft = useDraft();
  const packed = usePacked(machine);
  const [mode, setMode] = useState<Mode>(asked === null ? first.look.mode : 'enjoy');
  /** 「試す」を選べないわけを、出しているか（LAB-12） */
  const [barred, setBarred] = useState(false);
  const [view, setView] = useState<View>(first.look.view);
  const [enjoyView, setEnjoyView] = useState<EnjoyView>(asked === null ? 'skeleton' : SCENES[0].view);
  const [layers, setLayers] = useState<LayerSets>(first.look.layers);
  const turn = useTurn(first.look.facing);
  const [selected, setSelected] = useState<PartKey | null>(first.look.selected);
  const [layout, setLayout] = useLayout();
  const [figure, setFigure] = useState<Figure>(first.look.figure);
  const [values, setValues] = useState<Values>(first.look.values);
  const [labValues, setLabValues] = useState<LabValues>(first.look.labValues);
  const [help, setHelp] = useState<HelpView>(CLOSED_HELP);
  const helpButton = useRef<HTMLButtonElement>(null);
  const quiet = useQuiet(asked !== null);
  const { player, act, watch, open, sync, runner } = handle;
  const { movement } = player;
  const text = textsFor(language, movement.kind, isModel(machine.source));
  /** 機構を替える。前の機構の、選んだ部品と知らせは残さない */
  const enter = useCallback((next: Machine): void => {
    setMachine(next);
    setOthers((before) => withMachine(before, next));
    setProblem(null);
    setSelected(null);
  }, []);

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
  // 開いた後に `#` の後ろが変わったときも、ページを開いたときと同じ時計と見え方にする。前の見え方も、動かし方も残さない（5.19）
  const change = useCallback(
    ({ machine: arrived, opening, look, problem: why }: Arrival): void => {
      enter({ ...arrived, serial: (serial.current += 1) });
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
      open(arrived.movement, { opening, timed: false });
    },
    [enter, open, turn],
  );
  const demo = useDemo({
    picture: { runner, movement, faults: player.record.state.faults, view: enjoyView, turn, text },
    machine: machineKey(machine),
    asked,
    onView: setEnjoyView,
    onModel: (id) => {
      setBarred(false);
      enter(modelMachine(id));
      open(sampleMovement(id), { live: true, timed: true });
    },
  });
  const leaveAddress = useAddressChange(hash, demo.stop, change);
  const startDemo = (): void => {
    leaveAddress();
    demo.start(machine.source.kind === 'model' ? machine.source.id : null);
  };
  /** 操作したら、デモの切り替えを止める（DEM-08）。音・全画面・間隔・デモのボタンは、数えない */
  const operated = ({ target }: SyntheticEvent): void => {
    if (demo.on && target instanceof Element && target.closest('[data-demo-keep]') === null) demo.stop();
  };
  const pressed = (event: PointerEvent): void => {
    if (event.isPrimary && event.button === 0) operated(event);
  };
  /** 一覧で選んだ機構。同じ機構を選び直したときも、初めの状態から開く */
  const choose = (key: string): void => {
    if (player.behind) return; // 追い付いている間は、Pause だけを受け付ける（5.4）
    const next = key === 'own' || key === 'shared' ? others[key] : modelMachine(key as SampleId);
    if (next === undefined) return;
    leaveAddress();
    turn.drop();
    const after = modeAfter(mode, next.movement);
    setMode(after);
    setBarred(after !== mode); // 「試す」から移ったら、わけを出す
    enter(next);
    // 実時間で動いている時計と、「眺める」のストップウォッチから時計に替えたら、針を合わせて動かす。ストップウォッチには、時刻が無い（5.5・5.16）
    open(next.movement, { live: isStopwatch(movement) ? mode === 'enjoy' : player.motion === 'live' });
  };
  /** 「この機構を動かす」（BLD-08）。初めの状態から「学ぶ」で開く。前の機構の履歴・故障・実験・選んだ部品は残さない */
  const run = ({ movement: made, json, against }: Running): void => {
    leaveAddress();
    turn.drop();
    setMode('learn');
    setBarred(false);
    enter({ source: { kind: 'own' }, movement: made, json, against, serial: (serial.current += 1), packed: null });
    open(made, { timed: false });
  };
  const changeMode = (next: Mode): void => {
    const { enjoy, ...shown } = switchMode(mode, next, movement);
    setBarred(shown.barred);
    setMode(shown.mode);
    if (next === 'build' && mode !== 'build') {
      draft.enter(machine);
      act((p) => p.pause()); // 追い付いている途中なら、そこで打ち切る
    }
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
      <Header onHelp={() => setHelp((before) => ({ ...before, open: true }))} helpButton={helpButton} text={text} language={language} onLanguage={setLanguage} mode={mode} onMode={changeMode} barred={barsLab(movement)} machine={machine} others={(['own', 'shared'] as const).flatMap((kind) => others[kind] ?? [])} onMachine={choose} locked={player.behind}>
        {mode === 'enjoy' || mode === 'build' ? null : (
          <>
            <ShareButton
              player={player}
              preparing={!isModel(machine.source) && packed.state === 'preparing'}
              addressNow={() => addressOf(machine, packed, player, { mode, figure, view, facing: turn.table.facing, layers, selected, values, labValues }, layout)}
              text={text}
            />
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
  const place = helpPlace(sourceKey(machine.source), mode, layout, language, help.tab);
  const guide = help.open ? (
    <HelpDialog mode={mode} model={helpModel(movement)} layout={layout} language={language} tab={help.tab} place={place} startTop={helpTop(help, place)} onTab={changeTab} onClose={closeHelp} />
  ) : null;
  if (mode === 'enjoy') {
    return (
      <PoseContext value={watch}>
        {/* 押し始めた時に止める。`window` で受けると、描き直しが欄の onChange より先に走り、選んだ値が戻る（AD-53） */}
        <div className="flex h-dvh flex-col px-3 pt-3" onPointerDownCapture={pressed} onClickCapture={operated} onChangeCapture={operated}>
          {header}
          <EnjoyScreen
            {...handle}
            view={enjoyView}
            onView={setEnjoyView}
            turn={turn}
            text={text}
            other={textsFor(language, movement.kind === 'quartz' ? 'mechanical' : 'quartz')}
            demo={demo}
            quiet={quiet}
            onDemo={startDemo}
            onLab={() => changeMode('lab')}
          />
        </div>
        {guide}
      </PoseContext>
    );
  }
  if (mode === 'build') {
    return (
      <>
        <div className="flex flex-col px-3 pt-3 md:min-h-dvh">
          {header}
          <BuildScreen draft={draft} machine={machine} turn={turn} language={language} onRun={run} />
        </div>
        {guide}
      </>
    );
  }

  const reading = inspect(movement, player.record.state);
  const energy = reading.kind === 'quartz' ? reading.consumption : player.kind === 'quartz' || player.beat === null ? null : energyOf(player.movement, player.beat);
  const changeLayers = (next: Layers): void => setLayers((before) => ({ ...before, [layerSide(turn.table.shown.stance)]: next }));
  const learn = { handle, reading, energy, look: { view, onView: setView, layers, onLayers: changeLayers, turn }, text, selected, onSelect: select };
  const fit = layout === 'fit';
  const both = { figure, onFigure: setFigure };
  /** 「故障の無い時計を開く」 */
  const renew = (): void => choose(sourceKey(machine.source));
  const lab = mode !== 'lab' ? null : labProps({ ...learn, onRenew: renew });
  return (
    <PoseContext value={watch}>
      {/* 「1 画面」は窓の高さに合わせる。欄の最小の高さ（FitScreen）に足りないときだけ、ページが伸びる。スマートフォンの幅では、中身の高さのまま並べる */}
      <div className={fit ? 'flex flex-col px-3 pt-3 md:min-h-dvh' : 'mx-auto max-w-[87.5rem] p-3'}>
        {header}
        <ControlPanel {...handle} text={text} compact={fit} />
        {/* 中身の替わった機構では、部品の番号に頼るもの（故障の欄で選んだ歯車、拡大図の前のビートなど）を、まとめて初めに戻す */}
        <Fragment key={machineKey(machine)}>
          {lab !== null ? (
            fit ? <LabScreen {...lab} {...both} values={labValues} onValues={setLabValues} /> : <LabAllScreen {...lab} />
          ) : fit ? (
            <FitScreen {...learn} {...both} values={values} onValues={setValues} />
          ) : (
            <AllScreen {...learn} />
          )}
        </Fragment>
        <footer className={fit ? 'py-1.5 text-xs text-muted' : 'mt-3 text-sm text-muted'}>{text.footer}</footer>
      </div>
      {guide}
    </PoseContext>
  );
}
