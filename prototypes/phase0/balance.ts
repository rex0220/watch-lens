// Phase 0 の試作: テンプの進め方を 2 通り比べる（使い捨て。製品のコードではない）。
//
//   A. 固定の刻み（企画書 3.1 の例 dt = 1/600 s と、それより細かい刻み。シンプレクティック・オイラー法）
//   B. 区間ごとの厳密解（トルクが一定の区間は減衰振動の式で解き、区間の境目の時刻を二分法で求める）
//
// 使い方: node prototypes/phase0/balance.ts [1 秒のビート数。既定は 8 = 28,800 振動/時。5 = 18,000 振動/時]
// 部品の値は、桁を合わせた仮の値。実機を測った値ではない。

const DEG = Math.PI / 180;
const BEATS_PER_SECOND = Number(process.argv[2] ?? 8);
const INERTIA = 1e-9; // kg·m²（10 mg·cm²）
const MINUTE = BEATS_PER_SECOND * 60; // 1 分ぶんのビート数
const SETTLE = MINUTE * 10; // 落ち着くまで動かすビート数
const OMEGA0 = Math.PI * BEATS_PER_SECOND; // 1 ビート = 半周期
const STIFFNESS = INERTIA * OMEGA0 ** 2; // N·m/rad
const Q = 250;
const DAMPING = (INERTIA * OMEGA0) / Q; // N·m·s/rad

/** テンプの角度で見た脱進機の区間（中心をまたぐ向きに、解放 → 衝撃）。 */
const UNLOCK_FROM = 26 * DEG;
const IMPULSE_FROM = 20 * DEG;
const IMPULSE_TO = -26 * DEG;
const UNLOCK_TORQUE = 1.5e-7; // 解放の抵抗

interface State {
  t: number;
  theta: number;
  velocity: number;
}

/** 進む向き dir（+1 / -1）と角度から、脱進機がテンプに与えるトルク。 */
function escapementTorque(theta: number, dir: number, impulse: number): number {
  const x = -dir * theta; // 振れてくる側を正にそろえる
  if (x <= UNLOCK_FROM && x > IMPULSE_FROM) return -dir * UNLOCK_TORQUE;
  if (x <= IMPULSE_FROM && x > IMPULSE_TO) return dir * impulse;
  return 0;
}

/** A: 固定の刻み。1 ビート（折り返しから次の折り返しまで）の時刻は、速度の符号が変わる点を線形に補間する。 */
function fixedStep(dt: number, beats: number, amplitude: number, impulse: number | null) {
  let theta = amplitude;
  let v = 0;
  let t = 0;
  let count = 0;
  let last = 0;
  let peak = amplitude;
  let steps = 0;
  let lastPeak = amplitude;
  let dir = -1;
  const c = impulse === null ? 0 : DAMPING;
  while (count < beats) {
    const drive = impulse === null ? 0 : escapementTorque(theta, dir, impulse);
    const v0 = v;
    v += ((drive - STIFFNESS * theta - c * v) / INERTIA) * dt;
    theta += v * dt;
    t += dt;
    steps++;
    peak = Math.max(peak, Math.abs(theta));
    if (v0 !== 0 && Math.sign(v) !== Math.sign(v0)) {
      last = t - dt + (dt * v0) / (v0 - v);
      count++;
      lastPeak = Math.abs(theta);
      dir = Math.sign(v);
    }
  }
  return { seconds: last, amplitude: lastPeak / DEG, steps };
}

const GAMMA = DAMPING / (2 * INERTIA);
const OMEGA_D = Math.sqrt(OMEGA0 ** 2 - GAMMA ** 2);

/** 一定のトルクのもとで dt 秒後の状態（減衰振動の厳密解）。 */
function flow(s: State, torque: number, dt: number): State {
  const eq = torque / STIFFNESS;
  const x0 = s.theta - eq;
  const b = (s.velocity + GAMMA * x0) / OMEGA_D;
  const e = Math.exp(-GAMMA * dt);
  const cos = Math.cos(OMEGA_D * dt);
  const sin = Math.sin(OMEGA_D * dt);
  return {
    t: s.t + dt,
    theta: eq + e * (x0 * cos + b * sin),
    velocity: e * (s.velocity * cos - ((GAMMA * s.velocity + OMEGA0 ** 2 * x0) / OMEGA_D) * sin),
  };
}

/** 次に速度が 0 になるまでの時間。止まっているところから動き出すときは、半周期先の折り返し。 */
function timeToTurn(s: State, torque: number): number {
  if (s.velocity === 0) return Math.PI / OMEGA_D;
  const x0 = s.theta - torque / STIFFNESS;
  const a = Math.atan2(s.velocity * OMEGA_D, GAMMA * s.velocity + OMEGA0 ** 2 * x0);
  return (a > 0 ? a : a + Math.PI) / OMEGA_D;
}

/** 目標の角度に着くまで進める。目標が進む先に無いか、着く前に折り返すなら null。 */
function flowTo(s: State, torque: number, target: number, dir: number): State | null {
  if (dir * (target - s.theta) < 0) return null;
  let lo = 0;
  let hi = timeToTurn(s, torque);
  if (dir * (flow(s, torque, hi).theta - target) < 0) return null;
  for (;;) {
    const mid = (lo + hi) / 2;
    if (mid <= lo || mid >= hi) break;
    if (dir * (flow(s, torque, mid).theta - target) < 0) lo = mid;
    else hi = mid;
  }
  return { ...flow(s, torque, hi), theta: target };
}

type StopReason = '解放の角度に届かない' | '解放の抵抗を越えられない' | '衝撃の区間を抜けられない';

/** B: 1 ビート（折り返しから次の折り返しまで）。進めなければ、その理由。 */
function tryBeat(s: State, impulse: number, unlockTorque = UNLOCK_TORQUE): State | StopReason {
  const dir = s.theta > 0 ? -1 : 1;
  let cur = s;
  for (const [torque, edge, reason] of [
    [0, UNLOCK_FROM, '解放の角度に届かない'],
    [-dir * unlockTorque, IMPULSE_FROM, '解放の抵抗を越えられない'],
    [dir * impulse, IMPULSE_TO, '衝撃の区間を抜けられない'],
  ] as const) {
    const next = flowTo(cur, torque, -dir * edge, dir);
    if (next === null) return reason;
    cur = next;
  }
  return { ...flow(cur, 0, timeToTurn(cur, 0)), velocity: 0 };
}

function exactBeat(s: State, impulse: number): State | null {
  const next = tryBeat(s, impulse);
  return typeof next === 'string' ? null : next;
}

const secondsPerDay = (elapsed: number, beats: number) => (beats / BEATS_PER_SECOND / elapsed - 1) * 86400;
const fmt = (n: number, d = 3) => n.toFixed(d).padStart(10);

console.log('1) 減衰も脱進機も無いテンプ（理論値は日差 0）。固定の刻みだけで出る日差の誤差');
for (const inverse of [600, 1200, 6000, 60000]) {
  const beats = BEATS_PER_SECOND * 60;
  const r = fixedStep(1 / inverse, beats, 290 * DEG, null);
  console.log(`   dt = 1/${String(inverse).padEnd(6)} s  ${fmt(secondsPerDay(r.seconds, beats))} 秒/日`);
}

console.log('2) 脱進機つき。落ち着いた振り角と日差（衝撃のトルクを変える。日差は 10 分ぶん回した後の 1 分、振り角はその最後の値）');
for (const impulse of [1.2e-7, 1.6e-7, 2.0e-7]) {
  let s: State = { t: 0, theta: 200 * DEG, velocity: 0 };
  let stopped = false;
  for (let i = 0; i < SETTLE && !stopped; i++) {
    const n = exactBeat(s, impulse);
    if (n === null) stopped = true;
    else s = n;
  }
  const from = s.t;
  for (let i = 0; i < MINUTE && !stopped; i++) s = exactBeat(s, impulse) ?? s;
  const exact = secondsPerDay(s.t - from, MINUTE);
  const steady = Math.abs(s.theta);
  const row = [600, 6000, 60000].map((inverse) => {
    const settle = fixedStep(1 / inverse, SETTLE, 200 * DEG, impulse);
    const full = fixedStep(1 / inverse, SETTLE + MINUTE, 200 * DEG, impulse);
    return `1/${inverse}: ${full.amplitude.toFixed(1)}° ${secondsPerDay(full.seconds - settle.seconds, MINUTE).toFixed(2)}`;
  });
  console.log(
    `   ${impulse.toExponential(1)} N·m  厳密解: ${(steady / DEG).toFixed(1)}° ${exact.toFixed(2)} 秒/日 | 固定 ${row.join(' | ')}`,
  );
}

console.log('3) 止まり方（厳密解）');
for (const [label, amplitude, impulse, unlockTorque] of [
  ['衝撃 0、290° から', 290, 0, UNLOCK_TORQUE],
  ['解放の抵抗 4e-7 N·m、27° から', 27, 1.6e-7, 4e-7],
  ['10° から', 10, 1.6e-7, UNLOCK_TORQUE],
] as const) {
  let s: State = { t: 0, theta: amplitude * DEG, velocity: 0 };
  let next = tryBeat(s, impulse, unlockTorque);
  let n = 0;
  for (; typeof next !== 'string' && n < 100000; n++) {
    s = next;
    next = tryBeat(s, impulse, unlockTorque);
  }
  const angle = (Math.abs(s.theta) / DEG).toFixed(1);
  console.log(`   ${label}: ${n} ビート（${s.t.toFixed(1)} 秒）。${typeof next === 'string' ? next : '止まらない'}。直前の振り角 ${angle}°`);
}

console.log('4) 1 ビートの計算時間（厳密解）');
{
  let s: State = { t: 0, theta: 290 * DEG, velocity: 0 };
  const n = 200000;
  const begin = performance.now();
  for (let i = 0; i < n; i++) s = exactBeat(s, 1.6e-7) ?? s;
  const us = ((performance.now() - begin) * 1000) / n;
  console.log(`   ${us.toFixed(2)} µs/ビート → 12 時間ぶん（345,600 ビート）で ${((us * 345600) / 1e6).toFixed(2)} 秒`);
}

console.log('5) 同じ初期値から 2 回計算して、最後の状態がビットまで同じか');
{
  const run = () => {
    let s: State = { t: 0, theta: 290 * DEG, velocity: 0 };
    for (let i = 0; i < 28800; i++) s = exactBeat(s, 1.6e-7) ?? s;
    return s;
  };
  const a = run();
  const b = run();
  console.log(`   ${Object.is(a.t, b.t) && Object.is(a.theta, b.theta) ? '同じ' : '違う'}（28,800 ビート）`);
}

console.log('6) 固定の刻みを細かくすると、厳密解に近づくか（1.6e-7 N·m。2 の条件と同じ）');
for (const inverse of [6000, 60000, 600000]) {
  const settle = fixedStep(1 / inverse, SETTLE, 200 * DEG, 1.6e-7);
  const full = fixedStep(1 / inverse, SETTLE + MINUTE, 200 * DEG, 1.6e-7);
  const rate = secondsPerDay(full.seconds - settle.seconds, MINUTE);
  console.log(`   dt = 1/${String(inverse).padEnd(6)} s  ${full.amplitude.toFixed(3)}°  ${rate.toFixed(3)} 秒/日`);
}
{
  let s: State = { t: 0, theta: 200 * DEG, velocity: 0 };
  for (let i = 0; i < SETTLE; i++) s = exactBeat(s, 1.6e-7) ?? s;
  const from = s.t;
  for (let i = 0; i < MINUTE; i++) s = exactBeat(s, 1.6e-7) ?? s;
  const rate = secondsPerDay(s.t - from, MINUTE);
  console.log(`   厳密解            ${(Math.abs(s.theta) / DEG).toFixed(3)}°  ${rate.toFixed(3)} 秒/日`);
}
