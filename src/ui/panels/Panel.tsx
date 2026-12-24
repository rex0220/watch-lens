import type { ReactNode } from 'react';

interface PanelProps {
  readonly title: string;
  /** 見出しの右側に置くもの（補足や操作）。 */
  readonly aside?: ReactNode;
  /** 置いた場所の高さに合わせる（「1 画面」）。中身がはみ出したら、中だけを送る。値は、中身の最小の高さを決めるクラス */
  readonly fill?: string;
  readonly children: ReactNode;
}

/** パネルの枠。見出しと中身を持つ、画面の 1 区画。 */
export function Panel({ title, aside, fill, children }: PanelProps) {
  return (
    <section aria-label={title} className={`min-w-0 rounded-lg border border-line bg-panel ${fill === undefined ? '' : 'flex min-h-0 flex-col'}`}>
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-line px-3 py-2">
        <h2 className="text-sm font-semibold text-muted">{title}</h2>
        {aside}
      </header>
      {fill === undefined ? (
        <div className="p-3">{children}</div>
      ) : (
        // 中身を浮かせて、その長さが欄の高さに響かないようにする。スマートフォンの幅では、中身の高さのまま
        <div className={`flex min-h-0 flex-col md:relative md:flex-1 ${fill}`}>
          <div className="scroll-pane flex min-h-0 flex-col p-3 md:absolute md:inset-0 md:block md:overflow-y-auto">{children}</div>
        </div>
      )}
    </section>
  );
}
