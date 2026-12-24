// Phase 0 の画面の試作（使い捨て。製品のコードではない）の、チクタクの音。
//
// 鳴らす時刻は、計算した 1 ビートの区切りから決める。1 回の「チク」は、次の 3 つの音が続いたもの:
//   解放の始まり（振り石がアンクルに当たる）→ 衝撃の始まり（歯がツメの斜面に当たる）→ 落下の終わり（次の歯がツメで止まる）
// 音色と大きさは、それらしく作った仮のもので、実際の時計の録音や計算ではない。
globalThis.WatchSound = (() => {
  const HORIZON = 0.2; // 何秒先まで予約しておくか。描画が少し遅れても、音の間隔が乱れない
  const EVENTS = [
    { phase: 'unlock', level: 0.45, tones: [[4300, 0.0016], [6900, 0.001], [1900, 0.004]] },
    { phase: 'impulse', level: 0.25, tones: [[5200, 0.0012], [8100, 0.0008]] },
    { phase: 'hold', level: 0.9, tones: [[3100, 0.0028], [5600, 0.0016], [1250, 0.009]] },
  ];

  /** 減っていく正弦波と、ごく短い雑音を重ねた、小さな部品の当たる音。 */
  const strike = (context, { level, tones }, pitch) => {
    const rate = context.sampleRate, buffer = context.createBuffer(1, Math.ceil(rate * 0.06), rate), data = buffer.getChannelData(0);
    let seed = 1;
    for (let i = 0; i < data.length; i++) {
      const at = i / rate;
      seed = (seed * 16807) % 2147483647;
      let v = 0.5 * ((seed / 2147483647) * 2 - 1) * Math.exp(-at / 0.0006);
      for (const [hz, decay] of tones) v += (Math.sin(2 * Math.PI * hz * pitch * at) * Math.exp(-at / decay)) / tones.length;
      data[i] = v * level * Math.min(1, at / 0.0001);
    }
    return buffer;
  };

  const create = () => {
    let context = null;
    let strikes = []; // [入りヅメの側, 出ヅメの側] ごとの 3 音
    let booked = -1; // 予約の済んだビート
    let at = -Infinity; // 次に予約するビートの初めの時刻（AudioContext の時計で）
    let latency = 0; // 音がスピーカーに届くまでの遅れ。そのぶん早く鳴らして、図とそろえる
    let nodes = new Set();

    /** ボタンを押したときに呼ぶ。ブラウザーは、利用者が押すまで音を出させない。 */
    const unlock = () => {
      if (!globalThis.AudioContext) return;
      if (context === null) {
        context = new AudioContext();
        strikes = [1, 0.93].map((pitch) => EVENTS.map((event) => strike(context, event, pitch)));
      }
      if (context.state === 'suspended') context.resume();
    };
    const cancel = () => {
      for (const node of nodes) node.stop();
      nodes = new Set();
      booked = -1;
      at = -Infinity;
    };
    /** いまのビートの初めから seconds 秒たったところ。少し先のビートまで、音を予約する。 */
    const ahead = (movement, state, seconds, speed) => {
      if (context?.state !== 'running' || context.currentTime < 0.1) return; // 初めの 0.1 秒は、音の時計の進みがそろわない
      latency ||= context.outputLatency || 0; // 出し始めの少しの間は 0 と読める。測れたら、その値で通す
      const now = context.currentTime;
      let offset = -seconds; // このビートの初めまでの、時計の中での秒数
      for (let s = state; offset / speed < HORIZON; ) {
        const beat = movement.beatOf(s);
        if (beat.stop) return;
        if (s.beat > booked) {
          // 描画の時刻は数ミリ秒ゆれる。前のビートからの続きを基準にし、ずれは少しずつ直す
          const expected = now + offset / speed - latency;
          at = Math.abs(expected - at) > 0.04 ? expected : at + (expected - at) * 0.1;
          EVENTS.forEach(({ phase }, i) => {
            const when = at + beat.segments.find((g) => g.phase === phase).t / speed;
            if (when < now) return; // もう過ぎた音は鳴らさない
            const node = new AudioBufferSourceNode(context, { buffer: strikes[s.beat % 2][i] });
            node.connect(context.destination);
            node.onended = () => nodes.delete(node);
            nodes.add(node);
            node.start(when);
          });
          at += beat.seconds / speed;
          booked = s.beat;
        }
        offset += beat.seconds;
        s = beat.next;
      }
    };
    return { unlock, cancel, ahead };
  };
  return { create };
})();
