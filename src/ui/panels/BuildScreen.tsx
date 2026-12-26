import { type KeyboardEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { type Movement, type Path, reviewForecast, specOf } from '../../engine';
import { MECHANICAL_IDS, QUARTZ_IDS, type SampleId, sampleMovement } from '../../samples';
import { type Language, textsFor } from '../../text';
import { digits } from '../../text/format';
import { copyOf, type DraftBox, TABS } from '../hooks/use-draft';
import { useForecast } from '../hooks/use-forecast';
import type { Turn } from '../hooks/use-orbit';
import { PoseContext, type Watch } from '../hooks/use-player';
import { buildOf, canFix, chosenOf, groupWith, idsOf, keyOf, pointsAt } from '../model/build';
import { askText } from '../model/ask';
import { type Centering, centeringOf } from '../model/center';
import type { Draft } from '../model/draft';
import { examine, type Made } from '../model/examine';
import { fileNameFor, readFile } from '../model/files';
import { MAX_BYTES, nearestNode, type JsonEdit, rewritten } from '../model/json-text';
import { isStopwatch, layerSide } from '../model/look';
import type { PartKey } from '../model/parts';
import { fieldId, partTitle, type Target, type Words, wordsFor } from '../model/places';
import { createPlayer } from '../model/player';
import { jsonOf, type Machine, modelMachine } from '../model/source';
import { kilobytes, specRows } from '../model/spec';
import { AskPanel } from './AskPanel';
import { Button, Segments } from './Button';
import { CheckPanel, type Findings, firstTarget, VERDICT } from './CheckPanel';
import { JsonField, type JsonHandle } from './JsonField';
import { FigureNote, OrbitControls, StanceChoice } from './OrbitControls';
import { Panel } from './Panel';
import { type Editing, PartFields } from './PartFields';
import { LayerChoices, type Look, ViewChoice } from './WatchPanel';
import { WatchView } from './WatchView';

// 「作る」（BLD-01〜17、docs/architecture.md 5.22）。動いている機構には触れず、作りかけだけを変える。

/** 「この機構を動かす」で渡すもの */
export interface Running {
  readonly movement: Movement;
  readonly json: string;
  readonly against: SampleId | null;
}
interface BuildScreenProps {
  readonly draft: DraftBox;
  /** いま動かしている機構。「写す」で選べる */
  readonly machine: Machine;
  readonly turn: Turn;
  readonly language: Language;
  readonly onRun: (running: Running) => void;
}

/** 打つ手が止まってから、見通しの計算を始めるまで（ミリ秒。P62） */
const PAUSE = 300;
/** 写せるモデル。ストップウォッチは、まだ動かせない（BLD-02） */
const COPIED: readonly SampleId[] = [...MECHANICAL_IDS, ...QUARTZ_IDS].filter((id) => !isStopwatch(sampleMovement(id)));
/** 「写す」の一覧で、いま動かしている機構を指す値 */
const RUNNING = 'running';

const models = new Map<SampleId, Made | null>();
/** 比べるモデル。計算は、初めて比べるときに 1 回だけ行う */
function modelMade(id: SampleId): Made | null {
  if (!models.has(id)) models.set(id, examine(copyOf(id).text).made);
  return models.get(id) ?? null;
}

/** 初めの状態の、止まった姿。図は、登録したときに 1 回だけ描く */
function stillOf(movement: Movement): Watch {
  const player = createPlayer(movement);
  return (draw) => {
    draw(player.pose, player, true);
    return () => {};
  };
}

export function BuildScreen({ draft, machine, turn, language, onRun }: BuildScreenProps) {
  const { drafts, stored, tab, chosen, view, layers } = useSyncExternalStore(draft.subscribe, draft.read);
  const { text: written, against } = drafts.now;
  const examined = useMemo(() => examine(written), [written]);
  const { read, trouble, made } = examined;
  // 検査を通らない間は、通った最後の機構を図に出す
  const [last, setLast] = useState<Made | null>(draft.last);
  if (made !== null && made !== last) setLast(made);
  const pictured = made ?? last;
  useEffect(() => {
    if (pictured !== null) draft.passed(pictured);
  }, [draft, pictured]);
  const text = textsFor(language, pictured?.movement.kind ?? 'mechanical', false);
  const words = wordsFor(language, text);
  const { t } = words;
  const build = useMemo(() => (read === null ? null : buildOf(read.value)), [read]);

  const outlook = useForecast(made, PAUSE);
  const model = against === null ? null : modelMade(against);
  const modelOutlook = useForecast(model, 0);
  const found = useMemo(
    () => (made === null || made.movement.kind !== 'mechanical' || outlook === null || outlook === 'working' ? examined.found : [...examined.found, ...reviewForecast(made.definition, made.movement, outlook)]),
    [examined, made, outlook],
  );
  const centerings = useMemo(() => examined.found.flatMap((each) => (each.code === 'off-center' ? (centeringOf(examined, each.hand) ?? []) : [])), [examined]);
  const findings: Findings = { text: written, trouble, build, found, able: made !== null };
  const rowsOf = (of: Made, seen: typeof outlook) => specRows(of.movement, specOf(of.movement), seen ?? 'working', words);
  const base = model === null ? t.spec.noBase : made !== null && model.movement.kind !== made.movement.kind ? t.spec.otherKind(text.name(model.movement.name)) : { name: text.name(model.movement.name), rows: rowsOf(model, modelOutlook) };

  /** 打ちかけか、日本語の変換中で、まだ書けない文字のある欄。ある間は、動かせない */
  const [pending, setPending] = useState<Path | null>(null);
  /** 知らせ。言語を替えたら、文も替わるように、文を作る関数で持つ */
  const [notice, setNotice] = useState<{ readonly tell: (words: Words) => string } | null>(null);
  const [aim, setAim] = useState<Target | null>(null);
  /** もう移ったもの。押すたびに 1 回だけ移り、その後に JSON を変えても、動かさない */
  const aimed = useRef<Target | null>(null);
  const [open, setOpen] = useState(false);
  const json = useRef<JsonHandle>(null);
  const files = useRef<HTMLInputElement>(null);
  /** 選んだファイルの番号。いちばん新しいものだけを使う */
  const picked = useRef(0);

  const change = (next: Partial<Draft>, typing: string | null = null): void => {
    setNotice(null);
    draft.change({ ...draft.read().drafts.now, ...next }, typing);
  };
  const edit = (edits: readonly JsonEdit[], typing: Path | null): void => {
    const next = read === null ? null : rewritten(written, read.root, edits);
    if (next !== null) change({ text: next }, typing === null ? null : fieldId(typing));
  };
  const back = (move: () => void): void => {
    setNotice(null);
    move();
  };
  /** 検査の結果から、その欄か、JSON の行へ移る。欄で直せないものは、JSON へ。開いてから、下でフォーカスを移す */
  const goTo = (wanted: Target): void => {
    const fixable = wanted.tab === 'json' || build === null || read === null || canFix(build, read.root, wanted.path);
    const target: Target = fixable ? wanted : { tab: 'json', path: wanted.path };
    draft.show(target.tab === 'parts' ? { tab: 'parts', chosen: target.chosen } : { tab: 'json' });
    setAim({ ...target });
  };
  useEffect(() => {
    if (aim === null || aimed.current === aim) return;
    aimed.current = aim;
    const { path } = aim;
    if (aim.tab === 'json') {
      if (aim.all === true) json.current?.reveal(0, written.length);
      else if (trouble !== null) {
        const at = 'at' in trouble ? trouble.at : 0;
        json.current?.reveal(at, at);
      } else if (read !== null) {
        const { from, to } = nearestNode(read.root, path);
        // 項目が足りないだけのときに、JSON の全部を選ばない
        json.current?.reveal(from, from === read.root.from ? from : to);
      }
      return;
    }
    // 欄が無ければ、その部品か接続の枠へ移る
    const places = [path, [...path, 0], ...path.map((_, length) => path.slice(0, path.length - 1 - length))];
    const element = places.map((place) => document.getElementById(fieldId(place))).find((each) => each !== null);
    element?.scrollIntoView({ block: 'nearest' });
    element?.focus({ preventScroll: true });
  }, [aim, read, trouble, written]);

  const copied = machine.source.kind === 'model' ? null : text.machine[machine.source.kind](text.name(machine.movement.name));
  const [source, setSource] = useState<SampleId | typeof RUNNING>(() => (against !== null && COPIED.includes(against) ? against : COPIED[0]!));
  const from = source === RUNNING && copied === null ? COPIED[0]! : source;
  /** 作りかけをまるごと替えて、知らせる。同じものなら「元に戻す」で戻る先が無いので、そう言う */
  const replace = (next: Draft, done: 'copied' | 'loaded', name: (words: Words) => string): void => {
    const before = draft.read().drafts.now;
    draft.change(next);
    const told = before === draft.read().drafts.now ? 'same' : done;
    setNotice({ tell: (now) => now.t.notices[told](name(now)) });
  };
  const copy = (): void => {
    const { source: origin, movement } = from === RUNNING ? machine : modelMachine(from);
    replace(from === RUNNING ? { text: jsonOf(machine), against: machine.against } : copyOf(from), 'copied', (now) => {
      const name = now.text.name(movement.name);
      return origin.kind === 'model' ? name : now.text.machine[origin.kind](name);
    });
    draft.show({ chosen: null });
  };
  const save = (): void => {
    const url = URL.createObjectURL(new Blob([written], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileNameFor(read?.value);
    link.click();
    // すぐに放すと、書き出しが間に合わないブラウザーがある
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const load = async (file: File): Promise<void> => {
    const turnOf = (picked.current += 1);
    const result = await readFile(file);
    if (turnOf !== picked.current) return; // 読む間に、ほかのファイルを選んだ
    if (!result.ok) {
      const { why: reason } = result;
      setNotice({ tell: ({ t: { notices } }) => ({ 'too-large': notices.tooLarge(kilobytes(MAX_BYTES)), 'not-text': notices.notText, unreadable: notices.unreadableFile })[reason] });
      return;
    }
    replace({ text: result.text, against: draft.read().drafts.now.against }, 'loaded', () => file.name);
  };
  const center = (centering: Centering): void => {
    if (build === null) return;
    const { hand, module, angle } = centering;
    change({ text: centering.text });
    setNotice({
      tell: (now) => {
        const gears = module.gears.map((index) => partTitle(build, index, now)).join(now.text.part.and);
        return now.t.check.centered(now.t.parts.hands[hand], [String(module.from), digits(module.to, 6)], gears, [digits(angle.from, 6), digits(angle.to, 6)]);
      },
    });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.nativeEvent.isComposing) return;
    const key = event.key.toLowerCase();
    const redo = (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey);
    if (key !== 'z' && !redo) return;
    event.preventDefault();
    const { activeElement } = document;
    if (pending !== null && activeElement instanceof HTMLElement) {
      // 打ちかけの文字があれば、まずそれを捨てる
      activeElement.blur();
      activeElement.focus();
      return;
    }
    back(redo ? draft.redo : draft.undo);
  };

  const still = useMemo(() => (pictured === null ? null : stillOf(pictured.movement)), [pictured]);
  const stale = made === null;
  const selectPart = (key: PartKey): void => {
    if (pictured === null || build === null) return;
    const [id] = idsOf(pictured.movement, pictured.definition.parts, key);
    const part = build.parts.find((each) => each.id === id);
    const group = part === undefined ? null : groupWith(build, part.index);
    if (group !== null) draft.show({ tab: 'parts', chosen: chosenOf(group) });
  };
  const look: Look = { view, onView: (next) => draft.show({ view: next }), layers, onLayers: (next) => draft.show({ layers: { ...layers, [layerSide(turn.table.shown.stance)]: next } }), turn };
  const flat = view === 'dial';
  const editing: Editing | null =
    read === null || build === null
      ? null
      : {
          build,
          text: written,
          json: read.value,
          root: read.root,
          isWrong: (path) => examined.found.some(({ severity, where: [first] }) => severity !== 'warning' && pointsAt(first, path)),
          onEdit: edit,
          onPending: setPending,
          onLeave: draft.leave,
          words,
        };
  const why = made === null ? firstTarget(findings, words) : null;
  const button = 'rounded border border-changed px-2 py-0.5 text-sm font-semibold text-changed hover:bg-raised';
  return (
    <div className="flex flex-1 flex-col" onKeyDown={onKeyDown}>
      <section aria-label={t.controls} className="rounded-b-lg border border-t-0 border-line bg-panel px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            tone="run"
            disabled={made === null || pending !== null}
            describedBy={VERDICT}
            onClick={() => {
              if (made === null) return;
              draft.settle();
              onRun({ movement: made.movement, json: written, against });
            }}
          >
            {t.run}
          </Button>
          {why === null ? null : (
            <button type="button" onClick={() => goTo(why)} className={button}>
              {t.why}
            </button>
          )}
          <Button disabled={drafts.past.length === 0} onClick={() => back(draft.undo)}>
            {t.undo}
          </Button>
          <Button disabled={drafts.future.length === 0} onClick={() => back(draft.redo)}>
            {t.redo}
          </Button>
          <div className="flex min-w-0 items-center gap-1">
            <select
              aria-label={t.copyFrom}
              title={t.copyFrom}
              value={from}
              onChange={({ target }) => setSource(target.value as typeof source)}
              className="max-w-52 min-w-0 rounded border border-line bg-raised px-2 py-1.5 text-sm font-semibold text-ink"
            >
              {COPIED.map((id) => (
                <option key={id} value={id}>
                  {text.name(sampleMovement(id).name)}
                </option>
              ))}
              {copied === null ? null : <option value={RUNNING}>{t.running(copied)}</option>}
            </select>
            <Button onClick={copy}>{t.copy}</Button>
          </div>
          <Button onClick={save}>{t.save}</Button>
          <Button onClick={() => files.current?.click()}>{t.load}</Button>
          <input
            ref={files}
            type="file"
            accept=".json,application/json"
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            onChange={({ target }) => {
              const [file] = target.files ?? [];
              if (file !== undefined) void load(file);
              target.value = ''; // 同じファイルを続けて選んでも、読めるように
            }}
          />
        </div>
        <p role="status" className={`m-0 text-sm text-changed ${notice === null ? '' : 'mt-1.5'}`}>
          {notice?.tell(words)}
        </p>
        {stored === 'ok' ? null : (
          <div role="alert" className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-changed">
            <span>{t.notices[stored]}</span>
            {stored !== 'elsewhere' ? null : (
              <>
                <button type="button" onClick={() => back(draft.adopt)} className={button}>
                  {t.notices.adopt}
                </button>
                <button type="button" onClick={draft.keep} className={button}>
                  {t.notices.keep}
                </button>
              </>
            )}
          </div>
        )}
      </section>
      <main className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 md:flex-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:grid-rows-[minmax(16rem,3fr)_minmax(11rem,2fr)]">
        <div className="grid md:row-span-2">
          <Panel
            fill="md:min-h-72"
            title={t.figure}
            aside={
              pictured === null ? null : (
                <div className="flex flex-wrap items-center gap-2">
                  <ViewChoice look={look} text={text} tight />
                  <StanceChoice turn={turn} flat={flat} text={text} />
                  <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded border border-line px-2.5 py-1 text-sm font-semibold text-ink hover:bg-raised">
                    {text.watch.layersLabel}
                  </button>
                </div>
              )
            }
          >
            {pictured === null || still === null ? (
              <p className="m-0 text-sm text-muted">{t.noFigure}</p>
            ) : (
              <div className="flex min-h-0 flex-col md:h-full">
                {open ? (
                  <div>
                    <LayerChoices movement={pictured.movement} look={look} text={text} />
                    {flat ? null : <OrbitControls turn={turn} text={text} />}
                    <FigureNote movement={pictured.movement} turn={turn} flat={flat} text={text} className="mb-2" />
                  </div>
                ) : null}
                {stale ? <p className="m-0 mb-1 rounded border border-changed px-2 py-1 text-sm text-changed">{build === null ? t.stale : `${t.stale}${t.pick}`}</p> : null}
                <div className={`min-h-40 max-md:h-[85vw] md:flex-1 ${open ? 'md:min-h-48' : 'md:min-h-0'} ${stale ? 'opacity-45' : ''}`}>
                  <PoseContext value={still}>
                    <WatchView
                      movement={pictured.movement}
                      view={view}
                      layers={layers}
                      turn={turn}
                      faults={undefined}
                      powered
                      upright
                      text={text}
                      className="block size-full min-h-0 min-w-0"
                      selected={chosen === null ? null : keyOf(pictured.movement, pictured.definition.parts, chosen.id)}
                      onSelect={stale ? null : selectPart}
                    />
                  </PoseContext>
                </div>
              </div>
            )}
          </Panel>
        </div>
        <div className="grid">
          <Panel fill={tab === 'json' ? 'md:min-h-64 max-md:min-h-96' : 'md:min-h-64'} title={t.edit} aside={<Segments toggle label={t.edit} current={tab} choices={TABS.map((key) => ({ key, label: t.tabs[key] }))} onChoose={(next) => draft.show({ tab: next })} />}>
            {tab === 'parts' ? (
              <PartFields editing={editing} chosen={chosen} onChoose={(next) => draft.show({ chosen: next })} made={pictured} onJson={() => goTo({ tab: 'json', path: [] })} words={words} />
            ) : tab === 'json' ? (
              <JsonField handle={json} text={written} wrong={trouble !== null} onChange={(next, whole) => change({ text: next }, whole ? null : 'json')} onPending={setPending} onLeave={draft.leave} words={words} />
            ) : (
              <AskPanel text={askText(examined, build, found, words)} onPaste={() => goTo({ tab: 'json', path: [], all: true })} words={words} />
            )}
          </Panel>
        </div>
        <div className="grid">
          <CheckPanel findings={findings} unfinished={pending !== null} rows={made === null ? null : rowsOf(made, outlook)} base={base} centerings={centerings} onCenter={center} onSpot={goTo} words={words} />
        </div>
      </main>
      <footer className="py-1.5 text-xs text-muted">{text.footer}</footer>
    </div>
  );
}
