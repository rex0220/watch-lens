import type { Point } from './geometry';

// 図を斜めから見るための計算（docs/architecture.md 5.15・AD-21）。DOM を使わない。
// 遠近感は付けないので、同じ高さの点は、どれも同じ 1 つの行列で写る。x は右、y は下、z は手前（文字盤の側）が正。

const DEG = Math.PI / 180;

/** 図の向き */
export interface Orbit {
  /** 左右に回した角度（度）。正で、文字盤が右を向く */
  readonly yaw: number;
  /** 上下に傾けた角度（度）。正で、文字盤が上を向く */
  readonly pitch: number;
  /** 層と層の間（図の長さ） */
  readonly gap: number;
}

/** 左右と上下に動かせる角度（度） */
export const LIMIT = 70;
/** 平たい部品が、これより細く見える向きにはしない（正面を 1 とした割合） */
export const THINNEST = 0.3;
/** 層の間の、狭いとき（立体）と、いちばん広げたとき。10 が 1 mm に見立てた長さ */
export const GAPS = { least: 8, most: 32 } as const;
/** 部品の厚み */
export const THICKNESS = 2.4;

/** 正面と同じ向き */
export const FACING: Orbit = { yaw: 0, pitch: 0, gap: GAPS.least };
/** 「立体」と「分解」の、初めの向き */
export const FIRST_ORBITS = {
  solid: { yaw: 30, pitch: 40, gap: GAPS.least },
  spread: { yaw: 60, pitch: 20, gap: 24 },
} as const satisfies Readonly<Record<string, Orbit>>;

const within = (value: number, limit: number): number => Math.min(limit, Math.max(-limit, value));

/** 動かせる範囲に収める。真横に近くなるときは、上下を戻す。 */
export function bounded({ yaw, pitch, gap }: Orbit): Orbit {
  const side = within(yaw, LIMIT);
  const steepest = Math.acos(Math.min(1, THINNEST / Math.cos(side * DEG))) / DEG;
  return { yaw: side, pitch: within(pitch, Math.min(LIMIT, steepest)), gap: Math.min(GAPS.most, Math.max(GAPS.least, gap)) };
}

/** a から b までの途中の向き。share は 0〜1 */
export const between = (a: Orbit, b: Orbit, share: number): Orbit => ({
  yaw: a.yaw + (b.yaw - a.yaw) * share,
  pitch: a.pitch + (b.pitch - a.pitch) * share,
  gap: a.gap + (b.gap - a.gap) * share,
});

/** 写し方。図の点 (x, y) で高さ z のところは、(a·x + e·z, b·x + d·y + f·z) に写る */
export interface Lens {
  readonly a: number;
  readonly b: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
  /** 裏ぶたの側から見ているか。描く順が逆になる */
  readonly back: boolean;
  /** 図の上の向きのうち、縮まずに写るもの（長さ 1） */
  readonly level: Point;
}

/** back なら、左右に半回転した側から見る。12 時は、どの向きでも上に来る。 */
export function lensOf({ yaw, pitch }: Orbit, back: boolean): Lens {
  const turn = (back ? yaw + 180 : yaw) * DEG;
  const [cy, sy, cp, sp] = [Math.cos(turn), Math.sin(turn), Math.cos(pitch * DEG), Math.sin(pitch * DEG)];
  // 見る向きは (-sy·cp, sp, cy·cp)。これに直角な、図の上の向きは縮まない
  const slope = Math.hypot(sp, sy * cp);
  return { a: cy, b: sy * sp, d: cp, e: sy, f: -cy * sp, back: cy * cp < 0, level: slope < 1e-9 ? [1, 0] : [sp / slope, (sy * cp) / slope] };
}

export const project = ({ a, b, d, e, f }: Lens, [x, y]: Point, z: number): Point => [a * x + e * z, b * x + d * y + f * z];

/** 高さ z の平らな面を写す、SVG の `transform` */
export const planeAt = ({ a, b, d, e, f }: Lens, z: number): string => `matrix(${[a, b, 0, d, e * z, f * z].map((value) => value.toFixed(5)).join(' ')})`;

/** 写した範囲 */
export interface Frame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 図の上の点 at から見て、高さ z の面の、どの点が重なっているか */
export function lifted({ a, b, d, e, f }: Lens, [x, y]: Point, z: number): Point {
  const across = (x - e * z) / a;
  return [across, (y - b * across - f * z) / d];
}

/** 高さ z の円（中心 center、半径 radius）を写した範囲 */
export function discFrame(lens: Lens, center: Point, radius: number, z: number): Frame {
  const [x, y] = project(lens, center, z);
  const [across, down] = [radius * Math.abs(lens.a), radius * Math.hypot(lens.b, lens.d)];
  return { x: x - across, y: y - down, width: 2 * across, height: 2 * down };
}

/** 図の原点を中心とする円を、高さ low から high まで動かした範囲。歯車が回っても変わらない。 */
export function sweptFrame(lens: Lens, radius: number, low: number, high: number): Frame {
  const [p, q] = [discFrame(lens, [0, 0], radius, low), discFrame(lens, [0, 0], radius, high)];
  const [x, y] = [Math.min(p.x, q.x), Math.min(p.y, q.y)];
  return { x, y, width: Math.max(p.x, q.x) + p.width - x, height: Math.max(p.y, q.y) + p.height - y };
}
