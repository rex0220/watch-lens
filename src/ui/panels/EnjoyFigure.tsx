import type { ReactNode, Ref } from 'react';
import type { Demo, Picture } from '../hooks/use-demo';
import { PoseContext } from '../hooks/use-player';
import { ENJOY_LAYERS, ENJOY_SPREAD_LAYERS } from '../model/look';
import { CloseupFigure } from './CloseupFigure';
import { FigurePair } from './FigurePair';
import { WatchFigure } from './WatchFigure';
import { WatchView } from './WatchView';

const LAYER_SETS = { usual: ENJOY_LAYERS, spread: ENJOY_SPREAD_LAYERS } as const;

/** 「眺める」の図 1 枚。その図の時計の動きに合わせて描く */
function Drawing({ runner, movement, faults, view, turn, text }: Picture) {
  const shared = { movement, faults, text, className: 'block size-full min-h-0 min-w-0', selected: null, onSelect: null } as const;
  return (
    <PoseContext value={runner.watch}>
      {view === 'both' ? (
        <FigurePair watch={<WatchFigure {...shared} view="dial" layers={ENJOY_LAYERS} powered={false} />} closeup={<CloseupFigure {...shared} plain />} />
      ) : view === 'escapement' ? (
        <CloseupFigure {...shared} plain />
      ) : (
        <WatchView {...shared} view={view} layers={LAYER_SETS} turn={turn} powered={false} upright={false} />
      )}
    </PoseContext>
  );
}

const FULL = { opacity: 1 } as const;
/** ふつうに重ねると、途中で全体が沈む。色を足せば、2 枚のちょうど間になる */
const ADDED = { opacity: 0, mixBlendMode: 'plus-lighter' } as const;

/** 図の層。残像は、見せるだけで、読み上げにも操作にも出さない */
function Sheet({ ref, ghost = false, style, children }: { readonly ref: Ref<HTMLDivElement>; readonly ghost?: boolean; readonly style: typeof FULL | typeof ADDED | undefined; readonly children: ReactNode }) {
  return (
    <div ref={ref} aria-hidden={ghost || undefined} inert={ghost} style={style} className="absolute inset-0">
      {children}
    </div>
  );
}

/** 「眺める」の図。デモで場面が替わる間は、薄れていく前の図の上に、次の図を重ねる（DEM-04） */
export function EnjoyFigure({ demo: { layer, trail, front, back } }: { readonly demo: Demo }) {
  // 前の図は、key を保って役目だけを替えるので、作り直されない
  return (
    <div className="relative isolate size-full">
      {trail === null ? null : (
        <Sheet key={trail.key} ref={back} ghost style={FULL}>
          <Drawing {...trail.picture} />
        </Sheet>
      )}
      <Sheet key={layer.key} ref={front} style={trail === null ? undefined : ADDED}>
        <Drawing {...layer.picture} />
      </Sheet>
    </div>
  );
}
