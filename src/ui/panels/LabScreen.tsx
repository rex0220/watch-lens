import type { ReactNode } from 'react';
import type { QuartzReading } from '../../engine';
import type { MechanicalHandle, QuartzHandle } from '../hooks/use-player';
import { LAB_VALUES, type LabValues } from '../model/look';
import { AllScreen } from './AllScreen';
import { Segments } from './Button';
import { FaultPanel } from './FaultPanel';
import { FitFrame, type FitProps, type LearnProps } from './FitScreen';
import { EnergyValues } from './MetersPanel';
import { Panel } from './Panel';
import { PartValues } from './PartPanel';
import { PulsePanel, PulseValues } from './PulsePanel';
import { SoundValues, TimegrapherPanel } from './TimegrapherPanel';
import { TrialPanel } from './TrialPanel';

/** 「試す」に出すもの。ストップウォッチには無い（LAB-12） */
export type LabProps = LearnProps & { readonly onRenew: () => void } & (
    | { readonly lab: MechanicalHandle; readonly quartz?: undefined }
    | { readonly lab: QuartzHandle; readonly quartz: QuartzReading }
  );

/** 機構の種類に合うものを選ぶ。player と reading の種類は、いつも同じ */
export function labProps(shared: LearnProps & { readonly onRenew: () => void }): LabProps {
  const { handle, reading } = shared;
  const { player } = handle;
  if (player.kind === 'mechanical') return { ...shared, lab: { ...handle, player } };
  if (reading.kind !== 'quartz') throw new Error('機構と値の種類が違います');
  return { ...shared, lab: { ...handle, player }, quartz: reading };
}

/** 変える欄（故障か、実験）と、値の欄の初めの見出しと中身（タイムグラファーか、パルスの記録） */
interface LabParts {
  readonly controls: ReactNode;
  readonly title: string;
  readonly heard: ReactNode;
  readonly panel: ReactNode;
}

function labParts(props: LabProps): LabParts {
  const { selected, text, onRenew } = props;
  if (props.quartz !== undefined) {
    const shared = { player: props.lab.player, reading: props.quartz, text };
    return { controls: <TrialPanel {...props.lab} text={text} />, title: text.record.title, heard: <PulseValues {...shared} />, panel: <PulsePanel {...shared} /> };
  }
  const shared = { player: props.lab.player, text };
  return { controls: <FaultPanel {...props.lab} selected={selected} text={text} onRenew={onRenew} />, title: text.timegrapher.title, heard: <SoundValues {...shared} />, panel: <TimegrapherPanel {...shared} /> };
}

type LabScreenProps = LabProps &
  FitProps & {
    readonly values: LabValues;
    readonly onValues: (values: LabValues) => void;
  };

/** 「試す」の「1 画面」（5.17・5.21）: 「学ぶ」の右下を、故障か実験の操作と、音かパルスの記録・エネルギー・部品の値に替える。 */
export function LabScreen(props: LabScreenProps) {
  const { values, onValues, handle, reading, energy, look, figure, onFigure, text, selected, onSelect } = props;
  const { player } = handle;
  const t = text.lab;
  const { controls, title, heard } = labParts(props);
  return (
    <FitFrame {...{ handle, reading, look, figure, onFigure, text, selected, onSelect }} low>
      <div className="flex min-w-0 flex-col gap-2">
        {controls}
        <div className="grid flex-1">
          <Panel
            fill="md:min-h-34"
            title={values === 'sound' ? title : t.values}
            aside={<Segments toggle label={t.value} current={values} choices={LAB_VALUES.map((key) => ({ key, label: t.valueNames[key] }))} onChoose={onValues} />}
          >
            {values === 'sound' ? (
              heard
            ) : values === 'energy' ? (
              <>
                <h3 className="mb-1 text-sm text-muted">{text.energy.title}</h3>
                <EnergyValues energy={energy} text={text} />
              </>
            ) : (
              <PartValues player={player} reading={reading} text={text} selected={selected} onSelect={onSelect} tight />
            )}
          </Panel>
        </div>
      </div>
    </FitFrame>
  );
}

/** 「試す」の「全部並べる」: 解説の次に、変える欄と、タイムグラファーかパルスの記録を並べる。 */
export function LabAllScreen(props: LabProps) {
  const { handle, reading, energy, look, text, selected, onSelect } = props;
  const { controls, panel } = labParts(props);
  return (
    <AllScreen {...{ handle, reading, energy, look, text, selected, onSelect }}>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        {controls}
        {panel}
      </div>
    </AllScreen>
  );
}
