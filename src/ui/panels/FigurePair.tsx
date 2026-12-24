import type { ReactNode } from 'react';

interface FigurePairProps {
  /** 時計の図か、文字盤 */
  readonly watch: ReactNode;
  readonly escapement: ReactNode;
}

/** 時計と脱進機の図を並べる。時計を主に、大きく出す（比率と向きは theme.css の figure-pair。5.14）。 */
export function FigurePair({ watch, escapement }: FigurePairProps) {
  return (
    <div className="figure-pair size-full">
      <div>
        {watch}
        {escapement}
      </div>
    </div>
  );
}
