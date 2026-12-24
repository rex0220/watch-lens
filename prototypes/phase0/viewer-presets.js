// Phase 0 の画面の試作（使い捨て）で選べる、時計の構造。部品と接続の書き方は docs/architecture.md 3.2 にならう。
// 設計書の形に無く、画面のために足したもの:
//   fixed の name・color・label（軸の名前、色、名前を置く向き） / mesh・escapement の angle（相手を置く向き。12 時が 0°、時計回り）
//   escapement_wheel・balance の寸法と物理の値 / start（針の示す初めの時刻）
// 歯数は計算がきりよく合うもの、寸法と物理の値は桁を合わせた仮の値で、実機のものではない。
globalThis.WatchPresets = (() => {
  const gear = (id, teeth, module = 0.1) => ({ id, type: 'gear', teeth, module });
  const hand = (kind) => ({ id: `${kind}-hand`, type: 'hand', kind });
  const fixed = (name, color, label, ...parts) => ({ type: 'fixed', name, color, label, parts });
  const mesh = (a, b, angle) => ({ type: 'mesh', parts: [a, b], angle });

  // どの構造にも共通の、日の裏（分針から時針への減速）
  const motionParts = [gear('cannon-pinion', 10), gear('minute-wheel', 30), gear('minute-pinion', 8), gear('hour-wheel', 32), hand('minute'), hand('hour')];
  const motionConnections = (angle) => [
    mesh('cannon-pinion', 'minute-wheel', angle),
    fixed('日の裏車', 'motion', angle, 'minute-wheel', 'minute-pinion'),
    mesh('minute-pinion', 'hour-wheel', angle + 180),
    fixed('筒車', 'motion', angle + 180, 'hour-wheel', 'hour-hand'),
  ];
  const fast = [
    { id: 'escape-wheel', type: 'escapement_wheel', teeth: 20, diameter: 4.4 },
    { id: 'pallet-fork', type: 'pallet_fork' },
    { id: 'balance', type: 'balance', inertia: 1e-9, q: 250, unlockTorque: 1.5e-7 },
  ];
  const slow = [
    { id: 'escape-wheel', type: 'escapement_wheel', teeth: 15, diameter: 4.4 },
    { id: 'pallet-fork', type: 'pallet_fork' },
    { id: 'balance', type: 'balance', inertia: 4e-9, q: 250, unlockTorque: 2.4e-7 },
  ];
  const escapement = (angle) => ({ type: 'escapement', parts: ['escape-wheel', 'pallet-fork', 'balance'], angle });
  const spring = (turns, torqueFull) => ({ id: 'spring', type: 'mainspring', turns, torqueFull, torqueEmpty: torqueFull / 2 });
  // 二番車 → 三番車 → 四番車で、四番車の軸が中心の真下（6 時）に来る向き
  const THIRD = 123, FOURTH = 242.7;

  return [
    {
      id: 'small', name: 'スモールセコンド', start: '10:08:00', beatsPerHour: 28800,
      note: '秒針は四番車に付くので、四番車のある 6 時側に小さな秒針が出ます。輪列をいちばん素直に並べた形です。',
      parts: [spring(7, 0.008), gear('barrel', 72), gear('center-pinion', 12), gear('center-wheel', 80), gear('third-pinion', 10), gear('third-wheel', 75), gear('fourth-pinion', 10), gear('fourth-wheel', 84), gear('escape-pinion', 7), hand('second'), ...fast, ...motionParts],
      connections: [
        fixed('香箱', 'barrel', 350, 'spring', 'barrel'),
        mesh('barrel', 'center-pinion', 170),
        fixed('二番車', 'center', 285, 'center-pinion', 'center-wheel', 'cannon-pinion', 'minute-hand'),
        mesh('center-wheel', 'third-pinion', THIRD),
        fixed('三番車', 'third', 100, 'third-pinion', 'third-wheel'),
        mesh('third-wheel', 'fourth-pinion', FOURTH),
        fixed('四番車', 'fourth', 165, 'fourth-pinion', 'fourth-wheel', 'second-hand'),
        mesh('fourth-wheel', 'escape-pinion', 270),
        fixed('ガンギ車', 'escape', 215, 'escape-pinion', 'escape-wheel'),
        escapement(351), ...motionConnections(60),
      ],
    },
    {
      id: 'sweep', name: '中三針', start: '10:08:00', beatsPerHour: 28800,
      note: '四番車を二番車と同じ中心に重ね、秒針も中心から出します。二番-三番と三番-四番の中心距離をそろえるため、三番車と四番カナの歯を少し大きくしています。',
      parts: [spring(7, 0.008), gear('barrel', 72), gear('center-pinion', 12), gear('center-wheel', 80), gear('third-pinion', 10), gear('third-wheel', 75, 9 / 85), gear('fourth-pinion', 10, 9 / 85), gear('fourth-wheel', 84), gear('escape-pinion', 7), hand('second'), ...fast, ...motionParts],
      connections: [
        fixed('香箱', 'barrel', 350, 'spring', 'barrel'),
        mesh('barrel', 'center-pinion', 170),
        fixed('二番車', 'center', 60, 'center-pinion', 'center-wheel', 'cannon-pinion', 'minute-hand'),
        mesh('center-wheel', 'third-pinion', 130),
        fixed('三番車', 'third', 130, 'third-pinion', 'third-wheel'),
        mesh('third-wheel', 'fourth-pinion', 310),
        fixed('四番車', 'fourth', 200, 'fourth-pinion', 'fourth-wheel', 'second-hand'),
        mesh('fourth-wheel', 'escape-pinion', 240),
        fixed('ガンギ車', 'escape', 215, 'escape-pinion', 'escape-wheel'),
        escapement(330), ...motionConnections(60),
      ],
    },
    {
      id: 'slow', name: 'ロービート', start: '10:08:00', beatsPerHour: 18000,
      note: 'ガンギ車を 15 歯、四番車とガンギカナの歯数も変えて、1 秒 5 ビートにした形です。1 ビートが 0.2 秒と長く、テンプは大きく重いものにしています。',
      parts: [spring(7, 0.008), gear('barrel', 72), gear('center-pinion', 12), gear('center-wheel', 80), gear('third-pinion', 10), gear('third-wheel', 75), gear('fourth-pinion', 10), gear('fourth-wheel', 80), gear('escape-pinion', 8), hand('second'), ...slow, ...motionParts],
      connections: [
        fixed('香箱', 'barrel', 350, 'spring', 'barrel'),
        mesh('barrel', 'center-pinion', 170),
        fixed('二番車', 'center', 285, 'center-pinion', 'center-wheel', 'cannon-pinion', 'minute-hand'),
        mesh('center-wheel', 'third-pinion', THIRD),
        fixed('三番車', 'third', 100, 'third-pinion', 'third-wheel'),
        mesh('third-wheel', 'fourth-pinion', FOURTH),
        fixed('四番車', 'fourth', 165, 'fourth-pinion', 'fourth-wheel', 'second-hand'),
        mesh('fourth-wheel', 'escape-pinion', 270),
        fixed('ガンギ車', 'escape', 215, 'escape-pinion', 'escape-wheel'),
        escapement(351), ...motionConnections(60),
      ],
    },
    {
      id: 'week', name: '8 日巻き', start: '10:08:00', beatsPerHour: 28800,
      note: '香箱と二番車の間に中間車を 1 枚足し、香箱を 24 時間に 1 回転まで遅くした形です。長く動くかわりに、4 倍強いゼンマイが要ります。噛み合いが 1 つ増えるので、香箱の回る向きも逆になります。',
      parts: [spring(8, 0.032), gear('barrel', 72), gear('extra-pinion', 12), gear('extra-wheel', 60), gear('center-pinion', 15), gear('center-wheel', 80), gear('third-pinion', 10), gear('third-wheel', 75), gear('fourth-pinion', 10), gear('fourth-wheel', 84), gear('escape-pinion', 7), hand('second'), ...fast, ...motionParts],
      connections: [
        fixed('香箱', 'barrel', 30, 'spring', 'barrel'),
        mesh('barrel', 'extra-pinion', 250),
        fixed('中間車', 'extra', 320, 'extra-pinion', 'extra-wheel'),
        mesh('extra-wheel', 'center-pinion', 150),
        fixed('二番車', 'center', 265, 'center-pinion', 'center-wheel', 'cannon-pinion', 'minute-hand'),
        mesh('center-wheel', 'third-pinion', THIRD),
        fixed('三番車', 'third', 100, 'third-pinion', 'third-wheel'),
        mesh('third-wheel', 'fourth-pinion', FOURTH),
        fixed('四番車', 'fourth', 165, 'fourth-pinion', 'fourth-wheel', 'second-hand'),
        mesh('fourth-wheel', 'escape-pinion', 270),
        fixed('ガンギ車', 'escape', 215, 'escape-pinion', 'escape-wheel'),
        escapement(351), ...motionConnections(60),
      ],
    },
  ];
})();
