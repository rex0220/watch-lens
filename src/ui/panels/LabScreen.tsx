import type { MechanicalHandle } from '../hooks/use-player';
import { LAB_VALUES, type LabValues } from '../model/look';
import { AllScreen } from './AllScreen';
import { Segments } from './Button';
import { FaultPanel } from './FaultPanel';
import { FitFrame, type FitProps, type LearnProps } from './FitScreen';
import { EnergyValues } from './MetersPanel';
import { Panel } from './Panel';
import { PartValues } from './PartPanel';
import { SoundValues, TimegrapherPanel } from './TimegrapherPanel';

/** 「試す」は、v1.7.0 では機械式の時計だけ（LAB-12・QTZ-09） */
interface LabProps extends LearnProps {
  readonly handle: MechanicalHandle;
  readonly onRenew: () => void;
}

interface LabScreenProps extends LabProps, FitProps {
  readonly values: LabValues;
  readonly onValues: (values: LabValues) => void;
}

/** 「試す」の「1 画面」（5.17）: 「学ぶ」の右下を、故障の操作と、音・エネルギー・部品の値に替える。 */
export function LabScreen({ values, onValues, onRenew, ...frame }: LabScreenProps) {
  const { handle, reading, energy, text, selected, onSelect } = frame;
  const { player } = handle;
  const t = text.lab;
  return (
    <FitFrame {...frame} low>
      <div className="flex min-w-0 flex-col gap-2">
        <FaultPanel {...handle} selected={selected} text={text} onRenew={onRenew} />
        <div className="grid flex-1">
          <Panel
            fill="md:min-h-34"
            title={values === 'sound' ? text.timegrapher.title : t.values}
            aside={<Segments toggle label={t.value} current={values} choices={LAB_VALUES.map((key) => ({ key, label: t.valueNames[key] }))} onChoose={onValues} />}
          >
            {values === 'sound' ? (
              <SoundValues player={player} text={text} />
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

/** 「試す」の「全部並べる」: 解説の次に、故障の操作とタイムグラファーを並べる。 */
export function LabAllScreen({ onRenew, ...shared }: LabProps) {
  const { handle, text, selected } = shared;
  return (
    <AllScreen {...shared}>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <FaultPanel {...handle} selected={selected} text={text} onRenew={onRenew} />
        <TimegrapherPanel player={handle.player} text={text} />
      </div>
    </AllScreen>
  );
}
