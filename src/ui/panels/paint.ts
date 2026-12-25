// 平たい部品の塗り方（docs/architecture.md 5.15）。

/** 表に見える面、厚みを見せるための側面、選んだ部品の輪郭 */
export type Layer = 'face' | 'side' | 'outline';

/** 色を、地の色と混ぜて暗くする。share は、残す割合（%） */
export const shade = (color: string, share: number): string => `color-mix(in srgb, ${color} ${share}%, var(--color-panel))`;

/** 面で塗る形の見せ方。edge は、線の太さ */
export function paint(layer: Layer, color: string, edge: number) {
  if (layer === 'outline') return { fill: 'none', stroke: 'var(--color-ink)', strokeWidth: edge * 2.6 };
  if (layer === 'side') return { fill: shade(color, 42), stroke: shade(color, 42), strokeWidth: edge * 0.3 };
  return { fill: shade(color, 72), fillOpacity: 0.94, stroke: color, strokeWidth: edge };
}
/** 太い線で描く形（腕と輪）の見せ方 */
export const bar = (layer: Layer, color: string, width: number) =>
  ({ fill: 'none', stroke: layer === 'side' ? shade(color, 42) : shade(color, 80), strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round' }) as const;
