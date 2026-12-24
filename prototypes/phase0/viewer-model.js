// Phase 0 の画面の試作（使い捨て。製品のコードではない）の計算部分。viewer.html が読む。
// 輪列は部品と接続のデータ（viewer-presets.js）から求め、テンプは balance.ts と同じ式で解く。
// file:// でも開けるように、モジュールにせず globalThis に置く。
globalThis.WatchModel = (() => {
  const DEG = Math.PI / 180;
  const LIFT = 26; // 振り石とアンクルが触れている角度（片側）
  const IMPULSE_FROM = 20;
  const DROP_SHARE = 2 / 9; // ガンギ車が 1 ビートに回る角度のうち、落下のぶん（仮）
  const DROP_SECONDS = 0.001; // 落下の時間（仮）
  const IMPULSE_EFFICIENCY = 0.5; // ガンギ車からテンプへの効率（仮）
  const CAPACITY = 100_000;

  const gcd = (a, b) => (b === 0 ? Math.abs(a) : gcd(b, a % b));
  const reduce = (n, d) => { const g = gcd(n, d); return [n / g, d / g]; };

  const createMovement = (preset) => {
    const parts = Object.fromEntries(preset.parts.map((p) => [p.id, p]));
    const of = (type) => preset.connections.filter((c) => c.type === type);
    // 同じ軸に留まった部品を、1 つの回転体にまとめる
    const bodies = of('fixed').map((c, index) => ({
      index, name: c.name, color: c.color, label: c.label,
      gears: c.parts.map((id) => parts[id]).filter((p) => p.type === 'gear'),
      hands: c.parts.map((id) => parts[id]).filter((p) => p.type === 'hand').map((p) => p.kind),
      spring: c.parts.map((id) => parts[id]).find((p) => p.type === 'mainspring'),
      escape: c.parts.map((id) => parts[id]).find((p) => p.type === 'escapement_wheel'),
      links: [],
    }));
    const bodyOf = (id) => bodies[of('fixed').findIndex((c) => c.parts.includes(id))];
    for (const c of of('mesh')) {
      const [a, b] = c.parts.map((id) => parts[id]);
      if (a.module !== b.module) throw new Error(`モジュールが違う: ${a.id} と ${b.id}`);
      const distance = (a.module * (a.teeth + b.teeth)) / 2;
      bodyOf(a.id).links.push({ gear: a, other: b, to: bodyOf(b.id), angle: c.angle, distance, first: true });
      bodyOf(b.id).links.push({ gear: b, other: a, to: bodyOf(a.id), angle: (c.angle + 180) % 360, distance, first: false });
    }
    const escapeBody = bodies.find((b) => b.escape);
    const springBody = bodies.find((b) => b.spring);
    const minuteBody = bodies.find((b) => b.hands.includes('minute'));

    // 回転（1 ビートあたりの既約分数）と、軸の位置（mm）
    const visit = (start, enter) => {
      const seen = new Set([start]);
      const queue = [start];
      for (const from of queue) for (const link of from.links) {
        const again = seen.has(link.to);
        enter(from, link, again);
        if (!again) { seen.add(link.to); queue.push(link.to); }
      }
      if (seen.size !== bodies.length) throw new Error('つながっていない部品がある');
    };
    const wheel = parts[escapeBody.escape.id];
    escapeBody.rate = [1, 2 * wheel.teeth];
    visit(escapeBody, (from, { gear, other, to }, again) => {
      const rate = reduce(-from.rate[0] * gear.teeth, from.rate[1] * other.teeth);
      if (again && (rate[0] !== to.rate[0] || rate[1] !== to.rate[1])) throw new Error('回らない機構');
      to.rate = rate;
    });
    if (minuteBody.rate[0] < 0) for (const b of bodies) b.rate = [-b.rate[0], b.rate[1]]; // 分針が時計回りになる向き
    minuteBody.at = [0, 0];
    visit(minuteBody, (from, { to, angle, distance }, again) => {
      const at = [from.at[0] + distance * Math.sin(angle * DEG), from.at[1] - distance * Math.cos(angle * DEG)];
      if (again && Math.hypot(at[0] - to.at[0], at[1] - to.at[1]) > 1e-9) throw new Error('軸の位置が合わない');
      if (!again) to.at = at;
    });
    // ゼンマイからガンギ車への道と、トルクの倍率
    const back = new Map();
    visit(springBody, (from, link, again) => { if (!again) back.set(link.to, { from, link }); });
    const path = [escapeBody];
    while (path[0] !== springBody) path.unshift(back.get(path[0]).from);
    springBody.gain = 1;
    for (const b of path.slice(1)) {
      const { from, link } = back.get(b);
      b.gain = (from.gain * link.other.teeth) / link.gear.teeth;
    }

    const beatsPerSecond = preset.beatsPerHour / 3600;
    const spring = springBody.spring;
    const barrelBeats = springBody.rate[1] / Math.abs(springBody.rate[0]);
    const balance = preset.parts.find((p) => p.type === 'balance');
    const wheelBeat = 180 / wheel.teeth;
    const wheelImpulse = wheelBeat * (1 - DROP_SHARE);
    const toBalance = (wheelImpulse / (IMPULSE_FROM + LIFT)) * IMPULSE_EFFICIENCY;

    const omega0 = Math.PI * beatsPerSecond;
    const stiffness = balance.inertia * omega0 ** 2;
    const damping = (balance.inertia * omega0) / balance.q;
    const gamma = damping / (2 * balance.inertia);
    const omegaD = Math.sqrt(omega0 ** 2 - gamma ** 2);

    const angleOf = (body, beat, fraction = 0) => {
      const [n, d] = body.rate;
      return (((n * (beat % d)) % d) + n * fraction) * (360 / d);
    };
    const remaining = (s) => s.wound - s.beat / barrelBeats;
    const springTorque = (s) => spring.torqueEmpty + (spring.torqueFull - spring.torqueEmpty) * (remaining(s) / spring.turns);
    const torqueOf = (s, body) => (body.gain === undefined ? 0 : springTorque(s) * body.gain);
    const impulseTorque = (s) => torqueOf(s, escapeBody) * toBalance;

    const flow = (s, torque, dt) => {
      const eq = torque / stiffness;
      const x0 = s.theta - eq;
      const e = Math.exp(-gamma * dt);
      const cos = Math.cos(omegaD * dt);
      const sin = Math.sin(omegaD * dt);
      return {
        theta: eq + e * (x0 * cos + ((s.velocity + gamma * x0) / omegaD) * sin),
        velocity: e * (s.velocity * cos - ((gamma * s.velocity + omega0 ** 2 * x0) / omegaD) * sin),
      };
    };
    const timeToTurn = (s, torque) => {
      if (s.velocity === 0) return Math.PI / omegaD;
      const x0 = s.theta - torque / stiffness;
      const a = Math.atan2(s.velocity * omegaD, gamma * s.velocity + omega0 ** 2 * x0);
      return (a > 0 ? a : a + Math.PI) / omegaD;
    };
    const timeTo = (s, torque, target, dir) => {
      if (dir * (target - s.theta) < 0) return null;
      let lo = 0;
      let hi = timeToTurn(s, torque);
      if (dir * (flow(s, torque, hi).theta - target) < 0) return null;
      for (;;) {
        const mid = (lo + hi) / 2;
        if (mid <= lo || mid >= hi) return hi;
        if (dir * (flow(s, torque, mid).theta - target) < 0) lo = mid;
        else hi = mid;
      }
    };

    /** 1 ビート（折り返しから次の折り返しまで）。状態は { beat, wound, t, theta, set }。set は、針だけを進めた秒数。 */
    const beatOf = (s) => {
      if (s.wound * barrelBeats - s.beat < 1) return { stop: 'ゼンマイ切れ' };
      const dir = s.theta > 0 ? -1 : 1;
      const segments = [];
      let cur = { theta: s.theta, velocity: 0 };
      let t = 0;
      const push = (phase, torque, seconds) => {
        segments.push({ phase, torque, t, seconds, start: cur });
        cur = flow(cur, torque, seconds);
        t += seconds;
      };
      for (const [phase, torque, edge, stop] of [
        ['rest', 0, LIFT, '解放の角度に届かない'],
        ['unlock', -dir * balance.unlockTorque, IMPULSE_FROM, '解放の抵抗を越えられない'],
        ['impulse', dir * impulseTorque(s), -LIFT, '衝撃の区間を抜けられない'],
      ]) {
        const target = -dir * edge * DEG;
        const seconds = timeTo(cur, torque, target, dir);
        if (seconds === null) return { stop };
        push(phase, torque, seconds);
        cur = { ...cur, theta: target };
      }
      push('drop', 0, Math.min(DROP_SECONDS, timeToTurn(cur, 0) / 2));
      push('hold', 0, timeToTurn(cur, 0));
      return { dir, segments, seconds: t, next: { beat: s.beat + 1, wound: s.wound, t: s.t + t, theta: cur.theta, set: s.set } };
    };

    /** ビートの中の 1 点の見え方。wheel は、ガンギ車が 1 ビートぶんのどこまで回ったか（0〜1）。 */
    const poseAt = (beat, index, ratio) => {
      const g = beat.segments[index];
      const { theta, velocity } = flow(g.start, g.torque, g.seconds * ratio);
      const wheelAt = {
        rest: 0, unlock: 0, hold: 1,
        impulse: (1 - DROP_SHARE) * ((IMPULSE_FROM - (-beat.dir * theta) / DEG) / (IMPULSE_FROM + LIFT)),
        drop: 1 - DROP_SHARE + DROP_SHARE * ratio ** 2,
      };
      return { phase: g.phase, theta: theta / DEG, velocity, wheel: wheelAt[g.phase] };
    };

    /** 1 ビートのエネルギーの内訳（J）。摩擦は、差し引きでなく ∫c·ω²dt（シンプソン則）で求める。 */
    const energyOf = (s, beat) => {
      const by = Object.fromEntries(beat.segments.map((g) => [g.phase, g]));
      let friction = 0;
      for (const g of beat.segments) {
        const n = 64;
        for (let i = 0; i <= n; i++) {
          const weight = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
          friction += (weight * damping * flow(g.start, g.torque, (g.seconds * i) / n).velocity ** 2 * g.seconds) / (3 * n);
        }
      }
      return {
        impulse: Math.abs(by.impulse.torque) * (IMPULSE_FROM + LIFT) * DEG,
        unlock: Math.abs(by.unlock.torque) * (LIFT - IMPULSE_FROM) * DEG,
        friction,
        change: 0.5 * stiffness * (beat.next.theta ** 2 - s.theta ** 2),
      };
    };

    const [h, m, sec] = preset.start.split(':').map(Number);
    const escapement = of('escapement')[0];
    return {
      ...preset, bodies, path, springBody, escapeBody, minuteBody, spring, balance, wheel, wheelBeat,
      balanceAngle: escapement.angle, beatsPerSecond, nominal: 1 / beatsPerSecond, barrelBeats, omega0, stiffness,
      startSeconds: h * 3600 + m * 60 + sec, reserveSeconds: (spring.turns * barrelBeats) / beatsPerSecond,
      angleOf, remaining, torqueOf, impulseTorque, beatOf, poseAt, energyOf,
    };
  };

  // ---- 履歴（docs/architecture.md 3.5） ----
  const createSession = (movement) => {
    let records = [];
    let oldest = 0;
    let position = 0;
    const at = (p) => records[p - oldest];
    const latest = () => oldest + records.length - 1;
    const add = (cause, state) => {
      records.length = position - oldest + 1; // 過去位置なら、後の記録を捨てる
      records.push(Object.freeze({ cause, state: Object.freeze(state) }));
      position++;
    };
    const trim = (limit) => {
      if (records.length <= limit) return;
      const over = records.length - CAPACITY;
      records = records.slice(over);
      oldest += over;
    };
    const reset = () => {
      let state = { beat: 0, wound: movement.spring.turns, t: 0, theta: 283 * DEG, set: 0 };
      for (let i = 0; i < 4000; i++) state = { ...state, theta: movement.beatOf(state).next.theta }; // 落ち着いた振り角から始める
      records = [Object.freeze({ cause: 'start', state: Object.freeze({ ...state, theta: Math.abs(state.theta) }) })];
      oldest = 0;
      position = 0;
    };
    const forward = () => {
      if (position < latest()) return (position++, null);
      const beat = movement.beatOf(at(position).state);
      if (beat.stop) return beat.stop;
      add('beat', beat.next);
      return null;
    };
    reset();
    return {
      reset,
      get position() { return position; },
      get oldest() { return oldest; },
      get latest() { return latest(); },
      get record() { return at(position); },
      at,
      step(count = 1) {
        let stop = null;
        for (let i = 0; i < count && stop === null; i++) {
          stop = forward();
          trim(CAPACITY * 2);
        }
        trim(CAPACITY);
        return stop;
      },
      stepBack() {
        if (position === oldest) return false;
        position--;
        return true;
      },
      seek(p) { position = Math.min(latest(), Math.max(oldest, p)); },
      wind(turns) {
        const s = at(position).state;
        const wound = Math.min(s.wound + turns, movement.spring.turns + s.beat / movement.barrelBeats);
        if (wound <= s.wound) return false;
        add('wind', { ...s, wound });
        trim(CAPACITY);
        return true;
      },
      /** 針だけを動かして、合わせる。輪列と時間は進まない。 */
      setHands(set) {
        add('set', { ...at(position).state, set });
        trim(CAPACITY);
      },
    };
  };

  return { DEG, LIFT, CAPACITY, createMovement, createSession };
})();
