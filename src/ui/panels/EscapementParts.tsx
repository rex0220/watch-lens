import { memo, useCallback, useMemo, useRef } from 'react';
import type { Movement, Pose } from '../../engine';
import { usePose } from '../hooks/use-player';
import { BALANCE_RADIUS, escapementShape, FORK_HORNS, escapeWheelPath, hairspringPath, polar, ROLLER_JEWEL } from '../model/geometry';
import { bodyKey, type PartKey } from '../model/parts';
import { Moving } from './Moving';
import { Selectable, type Selecting } from './Selectable';

/** ガンギ車が時計回りなら 1、反時計回りなら -1。模式図は時計回りで作ってあるので、-1 なら左右を反転する。 */
export const senseOf = ({ bodies, escapeBody }: Movement): 1 | -1 => ((bodies[escapeBody]?.rate.num ?? 0n) < 0n ? -1 : 1);

const ARM = { fill: 'none', stroke: 'var(--color-fork)', strokeWidth: 9, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.8 } as const;
const JEWEL = { fill: 'var(--color-jewel)', stroke: '#ffb3b3', strokeWidth: 0.8 } as const;

/** ヒゲゼンマイ。形が変わるので、輪郭ごと書き換える。 */
export function Hairspring({ balanceY, width }: { readonly balanceY: number; readonly width: number }) {
  const spring = useRef<SVGPathElement>(null);
  usePose(useCallback((pose: Pose) => spring.current?.setAttribute('d', hairspringPath(pose.balance, balanceY)), [balanceY]));
  return <path ref={spring} pointerEvents="none" fill="none" stroke="var(--color-center)" strokeWidth={width} opacity={0.9} />;
}

/** ガンギ車・アンクル・テンプ・ヒゲゼンマイ。ガンギ車の中心が原点で、歯先の半径が 100。 */
export const EscapementParts = memo(function EscapementParts({ movement, detail, selected, onSelect }: Selecting & { readonly movement: Movement; readonly detail: boolean }) {
  const { escapement, escapeBody } = movement;
  const { wheelStart, forkY, balanceY, pallets } = useMemo(() => escapementShape(escapement), [escapement]);
  const sense = senseOf(movement);
  const [entry, exit] = pallets;
  /** 選んだ部品の輪郭 */
  const outline = (key: PartKey, usual: string, width: number) => (selected === key ? { stroke: 'var(--color-ink)', strokeWidth: width + (detail ? 1.6 : 4) } : { stroke: usual, strokeWidth: width });
  const wheel = bodyKey(escapeBody);

  return (
    <g transform={`scale(${sense} 1)`}>
      <Moving place={({ bodies }) => `rotate(${wheelStart + sense * (bodies[escapeBody] ?? 0)})`}>
        <Selectable part={wheel} onSelect={onSelect}>
          <path d={escapeWheelPath(escapement.wheel.teeth)} fill="var(--color-escape)" fillOpacity={0.45} fillRule="evenodd" {...outline(wheel, 'var(--color-escape)', 1)} />
          {[20, 110, 200, 290].map((angle) => {
            const [x, y] = polar(64, angle);
            return <line key={angle} x2={x} y2={y} stroke="var(--color-escape)" strokeWidth={7} opacity={0.6} />;
          })}
        </Selectable>
      </Moving>
      <Moving place={({ fork }) => `translate(0 ${forkY}) rotate(${fork})`}>
        <Selectable part="fork" onSelect={onSelect}>
          {/* 腕は太い線なので、選んだときの輪郭は、下に敷いた少し太い線で出す */}
          {selected === 'fork' ? <path d={`M${entry.hold.join(' ')}L0 0L${exit.hold.join(' ')}M0 0L0 -43`} {...ARM} stroke="var(--color-ink)" strokeWidth={detail ? 13 : 19} opacity={1} /> : null}
          <path d={entry.path} {...JEWEL} />
          <path d={exit.path} {...JEWEL} />
          <path d={`M${entry.hold.join(' ')}L0 0L${exit.hold.join(' ')}`} {...ARM} />
          <path d="M0 0L0 -43" {...ARM} strokeWidth={6} />
          <path d={FORK_HORNS} fill="var(--color-fork)" />
          <circle r={4.5} fill="var(--color-panel)" stroke="var(--color-fork)" strokeWidth={2} />
        </Selectable>
      </Moving>
      <Moving place={({ balance }) => `translate(0 ${balanceY}) rotate(${balance})`}>
        <Selectable part="balance" onSelect={onSelect}>
          <circle r={BALANCE_RADIUS} fill="none" stroke="var(--color-balance)" strokeWidth={selected === 'balance' ? 11 : 7} opacity={selected === 'balance' ? 1 : 0.55} />
          <path d="M-79 0L79 0" stroke="var(--color-balance)" strokeWidth={6} opacity={0.45} />
          <circle r={17} fill="var(--color-panel)" stroke="var(--color-balance)" strokeWidth={1.5} opacity={0.9} />
          <circle cy={ROLLER_JEWEL} r={3.4} {...JEWEL} />
          <circle cy={-BALANCE_RADIUS} r={4.5} fill="var(--color-balance)" />
        </Selectable>
      </Moving>
      <Hairspring balanceY={balanceY} width={detail ? 1.3 : 2.4} />
      <circle cy={balanceY} r={4} fill="var(--color-balance)" />
    </g>
  );
});
