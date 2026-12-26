import { DIAL_SECONDS, type HandKind, type Movement, type Pose, settingTurns, toNumber } from '../../engine';
import type { Player } from './player';

// アンクルを外して、輪列が速く回っているときの見せ方（docs/architecture.md 5.17）。
// 1 回の描画で歯の半分より多く回ると、止まって見えたり、逆に回って見えたりするので、歯を描かない。
// 画面の角度の差からでは、1 周以上回ったことが分からないので、輪列の速さと再生の速さから決める。
// 日の裏の歯車と時針・分針は、針を合わせる動き（5.20）でも回るので、その速さも向きを入れて足す。
// クオーツでは、輪列が自由に回ることは無いので、針を合わせる動きだけを見る（5.21）。

/** 1 回の描画で、歯をこの割合より多く送ったら、歯を描かない */
const MOST_TEETH = 0.5;
/** 1 回の描画で、針がこれより多く回ったら（回転）、針でなく薄い円を描く */
const MOST_TURN = 0.25;

/** 自由に回っている軸の速さ（回転/秒）。いつもの送りでは 0 */
export function spinningAt(movement: Movement, index: number, { spinning }: Pose): number {
  if (movement.kind === 'quartz') return 0;
  const { bodies, escapeBody } = movement;
  const [rate, escape] = [bodies[index]?.rate, bodies[escapeBody]?.rate];
  return spinning === 0 || rate === undefined || escape === undefined ? 0 : spinning * Math.abs(toNumber(rate) / toNumber(escape));
}

/** 再生の速さ、描画の間隔、針を合わせる速さ */
type Showing = Pick<Player, 'tempo' | 'interval' | 'settingSpeed'>;

/** 1 回の描画の間に回る量（回転）。setting は、針を合わせる動きで 1 秒に回る量（回転）で、一緒に回らなければ 0 */
function perDraw(movement: Movement, index: number, pose: Pose, { tempo, interval }: Showing, setting: number): number {
  const spinning = spinningAt(movement, index, pose) * tempo;
  if (setting === 0) return spinning * interval;
  const direction = Math.sign(Number(movement.bodies[index]?.rate.num ?? 0n));
  return Math.abs(direction * spinning + setting) * interval;
}

/** 歯車の歯を、描かないほうがよいか。slipping は、針を合わせる動きでも回るものか */
export const teethBlurred = (movement: Movement, index: number, teeth: number, pose: Pose, player: Showing, slipping = false): boolean => perDraw(movement, index, pose, player, slipping ? settingTurns(movement, index, player.settingSpeed) : 0) * teeth > MOST_TEETH;
/** 針を、描かないほうがよいか。合わせる動きを見せる針は、歯車と一緒に回らない機構でも、文字盤の速さで回る（5.22） */
export const handBlurred = (movement: Movement, index: number, kind: HandKind, pose: Pose, player: Showing, slipping = false): boolean =>
  perDraw(movement, index, pose, player, slipping ? player.settingSpeed / (DIAL_SECONDS[kind] * 1000) : 0) > MOST_TURN;
