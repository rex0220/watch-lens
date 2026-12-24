import { type Point, widthOf } from './geometry';
import { type Frame, type Lens, lifted, project } from './orbit';

// 斜めから見た図の、名前の置き場所（docs/architecture.md 5.15）。DOM を使わない。
// 名前は部品の縁の外に、傾けずに書き、縁と線で結ぶ。長さは、どれも図の長さ。

/** 図の円い部品。名前を付けるものと、名前に隠れたり、名前の指す縁を隠したりするもの */
export interface Disc {
  readonly key: string;
  readonly center: Point;
  readonly radius: number;
  /** 部品の広がる範囲の半径。円い部品なら radius と同じなので書かない */
  readonly spread?: number;
  /** 高さ（図の長さ） */
  readonly z: number;
}

export interface Tag {
  /** 指す部品（Disc の key） */
  readonly key: string;
  readonly text: string;
}

export interface Box {
  readonly at: Point;
  readonly width: number;
  readonly height: number;
}

/** at は、文字の中心。線は、部品の縁の rim から、文字の縁の end まで */
export interface Callout extends Box {
  readonly key: string;
  readonly text: string;
  readonly rim: Point;
  readonly end: Point;
}

/** 縁を調べる向きの数と、縁から文字までの長さ（字の大きさに対する比） */
const AROUND = 32;
const LEADS = [0.6, 1.4, 2.4, 3.8, 5.5];
/** 置き直す回数。後で置いたものに合わせて、先に置いたものを動かす */
const ROUNDS = 4;

const within = (p: Box, q: Box, gap: number): boolean =>
  Math.abs(p.at[0] - q.at[0]) < (p.width + q.width) / 2 + gap && Math.abs(p.at[1] - q.at[1]) < (p.height + q.height) / 2 + gap;
const side = ([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point): number => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
const crosses = (a: Point, b: Point, c: Point, d: Point): boolean => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
/** 線が、文字の枠を通るか */
const through = (a: Point, b: Point, { at: [x, y], width, height }: Box): boolean => {
  const [w, h] = [width / 2, height / 2];
  return crosses(a, b, [x - w, y - h], [x + w, y + h]) || crosses(a, b, [x - w, y + h], [x + w, y - h]);
};

/** 名前の長さの上限（図の幅に対する比） */
const LONGEST = 0.45;
/** 長すぎる名前は、途中で切る。most は、字の大きさに対する比 */
export function clipped(text: string, most: number): string {
  if (widthOf(text) <= most) return text;
  let short = '';
  for (const char of text) {
    if (widthOf(`${short}${char}…`) > most) break;
    short += char;
  }
  return `${short}…`;
}

interface PlaceOptions {
  readonly lens: Lens;
  /** 文字を置ける範囲 */
  readonly frame: Frame;
  /** 字の大きさ */
  readonly size: number;
  /** 避ける文字（寸法） */
  readonly taken: readonly Box[];
}

/** 名前どうしが重ならず、縁の見えているところを指すように、名前を置く。 */
export function placeCallouts(tags: readonly Tag[], discs: readonly Disc[], { lens, frame, size, taken }: PlaceOptions): readonly Callout[] {
  const covers = ({ center, radius, spread = radius, z }: Disc, point: Point): boolean => {
    const [x, y] = lifted(lens, point, z);
    return Math.hypot(x - center[0], y - center[1]) < spread;
  };
  /** 面が、どれだけ縮んで見えるか */
  const squeeze = Math.abs(lens.a * lens.d);
  const height = size * 1.15;
  const candidates = tags.map(({ key, text: full }) => {
    const text = clipped(full, (LONGEST * frame.width) / size);
    const own = discs.find((disc) => disc.key === key);
    if (own === undefined) return [];
    const nearer = discs.filter(({ z }) => (lens.back ? z < own.z : z > own.z));
    const others = discs.filter((disc) => disc !== own);
    const width = widthOf(text) * size;
    const middle = project(lens, own.center, own.z);
    return Array.from({ length: AROUND }, (_, i) => (i / AROUND) * 2 * Math.PI).flatMap((turn) => {
      const rim = project(lens, [own.center[0] + own.radius * Math.cos(turn), own.center[1] + own.radius * Math.sin(turn)], own.z);
      const [dx, dy] = [rim[0] - middle[0], rim[1] - middle[1]];
      const far = Math.hypot(dx, dy) || 1;
      const [ux, uy] = [dx / far, dy / far];
      /** 縁の指すところが、手前の部品に隠れている */
      const hidden = nearer.filter((disc) => covers(disc, [rim[0] - ux * size * 0.15, rim[1] - uy * size * 0.15])).length;
      return LEADS.map((lead): { readonly callout: Callout; readonly cost: number } => {
        const end: Point = [rim[0] + ux * lead * size, rim[1] + uy * lead * size];
        // 線の端が、文字の枠の縁に来るように、枠をずらす
        const at: Point = [end[0] + (ux * width) / 2, end[1] + (uy * height) / 2];
        const [left, top] = [at[0] - width / 2 - frame.x, at[1] - height / 2 - frame.y];
        const over = Math.max(0, -left) + Math.max(0, -top) + Math.max(0, left + width - frame.width) + Math.max(0, top + height - frame.height);
        const corners = [-0.45, 0, 0.45].map((share): Point => [at[0] + share * width, at[1]]);
        // 小さい部品の上に書くと、部品が見えなくなる
        const behind = others.reduce((sum, disc) => {
          const area = Math.PI * (disc.spread ?? disc.radius) ** 2 * squeeze;
          return corners.some((corner) => covers(disc, corner)) ? sum + 1 + 5 * Math.min(1, (width * height) / area) : sum;
        }, 0);
        const inside = corners.some((corner) => covers(own, corner)) ? 1 : 0;
        const blocked = taken.filter((box) => within({ at, width, height }, box, size * 0.15) || through(rim, end, box)).length;
        return {
          callout: { key, text, at, width, height, rim, end },
          cost: lead + 3 * hidden + behind + 6 * inside + (over > 0 ? 200 + (100 * over) / size : 0) + 100 * blocked,
        };
      });
    });
  });

  const placed: (Callout | null)[] = tags.map(() => null);
  // 置ける場所の少ないものから決める
  const order = [...tags.keys()].sort((a, b) => Math.min(...(candidates[b] ?? []).map(({ cost }) => cost)) - Math.min(...(candidates[a] ?? []).map(({ cost }) => cost)));
  for (let round = 0; round < ROUNDS; round += 1) {
    for (const index of order) {
      let best = Infinity;
      for (const { callout, cost } of candidates[index] ?? []) {
        let total = cost;
        for (const [i, other] of placed.entries()) {
          if (other === null || i === index) continue;
          if (within(callout, other, size * 0.15)) total += 100;
          if (through(callout.rim, callout.end, other) || through(other.rim, other.end, callout)) total += 30;
          if (crosses(callout.rim, callout.end, other.rim, other.end)) total += 15;
          if (total >= best) break;
        }
        if (total >= best) continue;
        best = total;
        placed[index] = callout;
      }
    }
  }
  return placed.filter((callout) => callout !== null);
}
