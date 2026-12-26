import type { ReactNode } from 'react';

interface FigurePairProps {
  /** 時計の図か、文字盤 */
  readonly watch: ReactNode;
  /** 脱進機か、モーターの拡大図 */
  readonly closeup: ReactNode;
}

/** 時計の図と拡大図を並べる。時計を主に、大きく出す（比率と向きは theme.css の figure-pair。5.14）。 */
export function FigurePair({ watch, closeup }: FigurePairProps) {
  return (
    <div className="figure-pair size-full">
      <div>
        {watch}
        {closeup}
      </div>
    </div>
  );
}
