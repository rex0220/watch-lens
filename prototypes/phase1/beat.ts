// Phase 1 の試作: 1 ビートの解き方を決めるための実測（使い捨て。製品のコードではない）。
//
//   1. 日差が、別の方法（4 次のルンゲ・クッタ法）で求めた値と合うか（ENG-05）
//   2. エネルギーの収支の残差（ESC-02）
//   3. 区間の境目の時刻を探す方法（二分法と、はさみ込み付きのニュートン法）の速さと差
//   4. 履歴 100,000 件のメモリと、1 日ぶんを進める時間
//
// 使い方: node --expose-gc prototypes/phase1/beat.ts
// 部品の値は、桁を合わせた仮の値。実機を測った値ではない。

const DEG = Math.PI / 180;
const LIFT = 26 * DEG; // 振り石がアンクルに触れている角度（片側）
const IMPULSE_FROM = 20 * DEG;
const Q = 250;

interface Balance {
  readonly stiffness: number;
  readonly damping: number;
  readonly inertia: number;
  readonly omega0: number;
  readonly gamma: number;
  readonly omegaD: number;
  readonly unlock: number;
  readonly impulse: number;
}
interface Swing {
  readonly theta: number;
  readonly velocity: number;
}
interface Segment extends Swing {
  readonly torque: number;
  readonly seconds: number;
}

/** 振り角 amplitude でほぼ落ち着くように、衝撃のトルクを摩擦の損失から決める。 */
function balanceFor(beatsPerSecond: number, amplitude: number, inertia = 1e-9, unlock = 1.5e-7): Balance {
  const omega0 = Math.PI * beatsPerSecond;
  const damping = (inertia * omega0) / Q;
  const gamma = damping / (2 * inertia);
  const loss = 0.5 * Math.PI * damping * omega0 * amplitude ** 2 + unlock * (LIFT - IMPULSE_FROM);
  return {
    stiffness: inertia * omega0 ** 2, damping, inertia, omega0, gamma,
    omegaD: Math.sqrt(omega0 ** 2 - gamma ** 2), unlock, impulse: loss / (IMPULSE_FROM + LIFT),
  };
}

function flow(b: Balance, s: Swing, torque: number, dt: number): Swing {
  const eq = torque / b.stiffness;
  const x0 = s.theta - eq;
  const e = Math.exp(-b.gamma * dt);
  const cos = Math.cos(b.omegaD * dt);
  const sin = Math.sin(b.omegaD * dt);
  return {
    theta: eq + e * (x0 * cos + ((s.velocity + b.gamma * x0) / b.omegaD) * sin),
    velocity: e * (s.velocity * cos - ((b.gamma * s.velocity + b.omega0 ** 2 * x0) / b.omegaD) * sin),
  };
}

function timeToTurn(b: Balance, s: Swing, torque: number): number {
  if (s.velocity === 0) return Math.PI / b.omegaD;
  const x0 = s.theta - torque / b.stiffness;
  const a = Math.atan2(s.velocity * b.omegaD, b.gamma * s.velocity + b.omega0 ** 2 * x0);
  return (a > 0 ? a : a + Math.PI) / b.omegaD;
}

type Finder = (b: Balance, s: Swing, torque: number, target: number, dir: number, limit: number) => number;

const bisect: Finder = (b, s, torque, target, dir, limit) => {
  let lo = 0;
  let hi = limit;
  for (;;) {
    const mid = (lo + hi) / 2;
    if (mid <= lo || mid >= hi) return hi;
    if (dir * (flow(b, s, torque, mid).theta - target) < 0) lo = mid;
    else hi = mid;
  }
};

/** ニュートン法。はさんだ範囲の外へ出そうなときと、縮みの遅いときは、二分法に替える。 */
const newton: Finder = (b, s, torque, target, dir, limit) => {
  let lo = 0;
  let hi = limit;
  let t = s.velocity === 0 ? limit / 2 : (target - s.theta) / s.velocity;
  if (!(t > lo && t < hi)) t = (lo + hi) / 2;
  for (let i = 0; i < 100; i++) {
    const at = flow(b, s, torque, t);
    const miss = at.theta - target;
    if (miss === 0) return t;
    if (dir * miss < 0) lo = t;
    else hi = t;
    let next = t - miss / at.velocity;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    if (Math.abs(next - t) <= 2 ** -50 * limit) return next;
    t = next;
  }
  return t;
};

/** 1 ビート（折り返しから折り返しまで）。進めなければ null。 */
function beat(b: Balance, start: number, find: Finder, segments?: Segment[]): { theta: number; seconds: number } | null {
  const dir = start > 0 ? -1 : 1;
  let cur: Swing = { theta: start, velocity: 0 };
  let seconds = 0;
  for (const [torque, edge] of [[0, LIFT], [-dir * b.unlock, IMPULSE_FROM], [dir * b.impulse, -LIFT]] as const) {
    const target = -dir * edge;
    const limit = timeToTurn(b, cur, torque);
    if (dir * (target - cur.theta) < 0 || dir * (flow(b, cur, torque, limit).theta - target) < 0) return null;
    const t = find(b, cur, torque, target, dir, limit);
    segments?.push({ ...cur, torque, seconds: t });
    cur = { theta: target, velocity: flow(b, cur, torque, t).velocity };
    seconds += t;
  }
  const last = timeToTurn(b, cur, 0);
  segments?.push({ ...cur, torque: 0, seconds: last });
  return { theta: flow(b, cur, 0, last).theta, seconds: seconds + last };
}

/** 別の方法: 運動方程式を 4 次のルンゲ・クッタ法で解く。区間の境目と折り返しは、刻みを縮めて合わせる。 */
function reference(b: Balance, start: number, beats: number, dt: number): { theta: number; seconds: number } {
  let theta = start;
  let v = 0;
  let whole = 0; // まるごと進めた刻みの数。時刻を 1 刻みずつ足すと、丸めの誤差がたまる
  let rest = 0;
  const step = (torque: number, h: number): [number, number] => {
    const acc = (x: number, w: number) => (torque - b.stiffness * x - b.damping * w) / b.inertia;
    const k1x = v, k1v = acc(theta, v);
    const k2x = v + (h / 2) * k1v, k2v = acc(theta + (h / 2) * k1x, v + (h / 2) * k1v);
    const k3x = v + (h / 2) * k2v, k3v = acc(theta + (h / 2) * k2x, v + (h / 2) * k2v);
    const k4x = v + h * k3v, k4v = acc(theta + h * k3x, v + h * k3v);
    return [theta + (h / 6) * (k1x + 2 * k2x + 2 * k3x + k4x), v + (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v)];
  };
  for (let n = 0; n < beats; n++) {
    const dir = theta > 0 ? -1 : 1;
    const stages: [number, (x: number, w: number) => boolean][] = [
      [0, (x) => dir * x >= -LIFT],
      [-dir * b.unlock, (x) => dir * x >= -IMPULSE_FROM],
      [dir * b.impulse, (x) => dir * x >= LIFT],
      [0, (_x, w) => dir * w <= 0],
    ];
    v = dir * 1e-300; // 折り返しの直後。0 のままだと、最後の段階の条件を満たしてしまう
    for (const [torque, done] of stages) {
      for (;;) {
        const [x, w] = step(torque, dt);
        if (!done(x, w)) { theta = x; v = w; whole++; continue; }
        let lo = 0;
        let hi = dt;
        for (let i = 0; i < 60; i++) {
          const mid = (lo + hi) / 2;
          if (done(...step(torque, mid))) hi = mid;
          else lo = mid;
        }
        [theta, v] = step(torque, hi);
        rest += hi;
        break;
      }
    }
  }
  return { theta, seconds: whole * dt + rest };
}

/** 摩擦の損失 ∫c·ω²dt を、合成シンプソン則で求める。 */
function friction(b: Balance, segments: readonly Segment[], pieces: number): number {
  let sum = 0;
  for (const s of segments) {
    for (let i = 0; i <= pieces; i++) {
      const weight = i === 0 || i === pieces ? 1 : i % 2 === 1 ? 4 : 2;
      sum += (weight * b.damping * flow(b, s, s.torque, (s.seconds * i) / pieces).velocity ** 2 * s.seconds) / (3 * pieces);
    }
  }
  return sum;
}

const rateOf = (beatsPerSecond: number, beats: number, seconds: number) => (beats / beatsPerSecond / seconds - 1) * 86400;

console.log('1) 1 分間の日差（秒/日）。区間ごとの式 と ルンゲ・クッタ法（刻み 1/20,000 秒、1/40,000 秒）の差');
let worst = 0;
for (const beatsPerSecond of [5, 8, 10]) {
  for (const amplitude of [180, 250, 320]) {
    const b = balanceFor(beatsPerSecond, amplitude * DEG);
    const beats = beatsPerSecond * 60;
    let theta = amplitude * DEG;
    let seconds = 0;
    for (let i = 0; i < beats; i++) {
      const next = beat(b, theta, newton);
      if (next === null) throw new Error('止まった');
      theta = next.theta;
      seconds += next.seconds;
    }
    const rate = rateOf(beatsPerSecond, beats, seconds);
    const refs = [20_000, 40_000].map((n) => rate - rateOf(beatsPerSecond, beats, reference(b, amplitude * DEG, beats, 1 / n).seconds));
    worst = Math.max(worst, ...refs.map(Math.abs));
    console.log(`   ${beatsPerSecond * 3600} 振動/時 ${amplitude}°: ${rate.toFixed(3)}  差 ${refs.map((d) => d.toExponential(1)).join('、')}`);
  }
}
console.log(`   差の最大 ${worst.toExponential(1)} 秒/日（ENG-05 の上限は 0.01）`);

console.log('2) 収支の残差 ÷ 衝撃の仕事（シンプソン則の分割数ごとの、最大の絶対値）');
for (const pieces of [8, 16, 32, 64]) {
  let max = 0;
  for (const beatsPerSecond of [5, 8, 10]) {
    for (let amplitude = 60; amplitude <= 330; amplitude += 10) {
      const b = balanceFor(beatsPerSecond, amplitude * DEG);
      const segments: Segment[] = [];
      const next = beat(b, amplitude * DEG, newton, segments);
      if (next === null) throw new Error('止まった');
      const gained = b.impulse * (IMPULSE_FROM + LIFT);
      const change = 0.5 * b.stiffness * (next.theta ** 2 - (amplitude * DEG) ** 2);
      const residual = gained - b.unlock * (LIFT - IMPULSE_FROM) - friction(b, segments, pieces) - change;
      max = Math.max(max, Math.abs(residual / gained));
    }
  }
  console.log(`   ${String(pieces).padStart(2)} 分割: ${max.toExponential(1)}`);
}

console.log('3) 1 ビートの計算時間と、2 つの方法の差（28,800 振動/時、283.9°）');
{
  const b = balanceFor(8, 283.9 * DEG);
  const n = 691_200; // 1 日ぶん
  const ends = [bisect, newton].map((find) => {
    let theta = 283.9 * DEG;
    let seconds = 0;
    const begin = performance.now();
    for (let i = 0; i < n; i++) {
      const next = beat(b, theta, find);
      if (next === null) throw new Error('止まった');
      theta = next.theta;
      seconds += next.seconds;
    }
    const took = performance.now() - begin;
    console.log(`   ${find === bisect ? '二分法　　　' : 'ニュートン法'}: ${((took * 1000) / n).toFixed(2)} µs/ビート、1 日ぶん ${(took / 1000).toFixed(2)} 秒`);
    return { theta, seconds };
  }) as [{ theta: number; seconds: number }, { theta: number; seconds: number }];
  console.log(`   1 日動かした後の差: 振り角 ${Math.abs((ends[0].theta - ends[1].theta) / DEG).toExponential(1)}°、時刻 ${Math.abs(ends[0].seconds - ends[1].seconds).toExponential(1)} 秒`);
}

console.log('4) 履歴 100,000 件のメモリ（凍結した記録と状態。巻き数の合計は共有）');
{
  const wound = Object.freeze({ num: 7n, den: 1n });
  const cause = Object.freeze({ type: 'beat' });
  const gc = (globalThis as { gc?: () => void }).gc;
  if (gc === undefined) console.log('   --expose-gc を付けると測れます');
  else {
    gc();
    const before = process.memoryUsage().heapUsed;
    const records: unknown[] = [];
    for (let i = 0; i < 100_000; i++) {
      records.push(Object.freeze({ position: i, cause, state: Object.freeze({ beat: i, wound, swing: 4.95 + i * 1e-9, elapsed: i * 0.125 }) }));
    }
    gc();
    console.log(`   ${((process.memoryUsage().heapUsed - before) / 1e6).toFixed(1)} MB（${records.length} 件）`);
  }
}
