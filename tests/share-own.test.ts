import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { type FaultChange, type Movement } from '../src/engine';
import { MECHANICAL_IDS, sampleJson } from '../src/samples';
import { decodeOwn, packedIn, type ShareProblem } from '../src/share';
import { examine } from '../src/ui/model/examine';
import { laidOut, MAX_BYTES } from '../src/ui/model/json-text';
import { pack, unpack } from '../src/ui/model/pack';
import { createPlayer, type Player } from '../src/ui/model/player';
import { type Arrival, arrive, fresh, openShared, ownText, type SharedLook } from '../src/ui/model/shared-look';
import { compactOf, jsonOf, type Machine } from '../src/ui/model/source';
import kept from './data/own-urls.json';
import { CLOCK_IDS, type Json, part, randomNumbers, sample } from './helpers';

// 機構の入った共有 URL（版 9〜11。BLD-14・SHR-01〜03、docs/architecture.md 5.22・AD-48）

const always = () => true;
const usual = (mode: SharedLook['mode'] = 'learn'): SharedLook => ({ ...fresh('both').look, mode });
/** 機構 JSON から、「この機構を動かす」で動かした機構 */
function own(json: Json): Machine {
  const text = laidOut(json);
  const { made, found, trouble } = examine(text);
  if (made === null) throw new Error(`検査を通りません: ${JSON.stringify([trouble, found.filter(({ severity }) => severity !== 'warning')]).slice(0, 300)}`);
  return { source: { kind: 'own' }, movement: made.movement, json: text, against: null, serial: 1, packed: null };
}
const changed = (name: Parameters<typeof sample>[0], change: (json: Json) => void): Machine => {
  const json = sample(name);
  change(json);
  return own(json);
};
const ran = (movement: Movement, seconds: number, ...changes: readonly FaultChange[]): Player => {
  const player = createPlayer(movement);
  player.setAnimated(false);
  if (player.kind === 'mechanical') for (const change of changes) player.setFault(change);
  player.setSpeed(1);
  player.run();
  for (let i = Math.round(seconds * 50); i > 0; i -= 1) player.advance(0.02, always);
  player.pause();
  return player;
};
const urlOf = async (machine: Machine, player: Player, look = usual()): Promise<string> => {
  const made = ownText((await pack(compactOf(machine)))!, player, look, 'both', 'fit');
  if (typeof made === 'string') throw new Error(made);
  return made.text;
};
const open = async (text: string): Promise<Arrival> => arrive(text, 'both');
const problem = async (text: string): Promise<ShareProblem | 'ok'> => (await open(text)).problem ?? 'ok';
const swap = (text: string, key: string, value: string): string => text.replace(new RegExp(`(^|&)${key}=[^&]*`), `$1${key}=${value}`);
/** 好きな文字を縮めたもの */
const squeezed = (text: string | Uint8Array): string => `1.${deflateRawSync(text).toString('base64url')}`;

/** 歯数・振動数・名前・テンプを変えた時計 */
const slower = (): Machine =>
  changed('small-second', (json) => {
    json.name = '𠮷野の時計 <b>1</b>';
    json.beatsPerHour = 21600;
    part(json, 'third-wheel').teeth = 74;
    part(json, 'balance').inertia = 1.3e-9;
  });
const quartz = (): Machine => changed('quartz', (json) => (part(json, json.parts.find((each: Json) => each.type === 'gear').id).module *= 1));

describe('往復（BLD-14・SHR-01・SHR-03）', () => {
  it('機構・状態・見え方が、そのまま戻る。版は、時計 9・故障 10・クオーツ 11', async () => {
    const machine = slower();
    const looks: readonly SharedLook[] = [usual(), { ...usual(), view: 'train', selected: 'body-2', values: 'meters' }];
    const cases: readonly (readonly [string, Machine, Player, SharedLook])[] = [
      ['v=9&m=own&w=1.', machine, createPlayer(machine.movement), usual()],
      ...looks.map((look) => ['v=9&m=own&w=1.', machine, ran(machine.movement, 2.05), look] as const),
      ['v=10&m=own&w=1.', machine, ran(machine.movement, 2.05, { type: 'knob', knob: 'magnet', level: 3 }, { type: 'remove', part: 'fork' }), usual('lab')],
      ['v=11&m=own&w=1.', quartz(), ran(quartz().movement, 3.4), usual()],
    ];
    for (const [head, from, player, look] of cases) {
      const text = await urlOf(from, player, look);
      expect(text.slice(0, head.length)).toBe(head);
      expect(text).toMatch(/^[\w.&=,:-]+$/);
      const arrived = await open(text);
      expect([arrived.problem, arrived.look, arrived.opening!.state, arrived.opening!.place]).toEqual([null, look, player.record.state, player.place]);
      expect(arrived.opening!.clean).toEqual(player.kind === 'mechanical' && player.record.state.faults !== undefined ? player.healthy : undefined);
      const { source, movement, json, against, packed } = arrived.machine;
      expect([source, against, json, packed]).toEqual([{ kind: 'shared' }, null, compactOf(from), packedIn(text)]);
      expect(movement).toEqual(from.movement);
      // 受け取った URL を、もう一度コピーすると、同じ文字になる。作りかけに写すと、元の書き方に戻る
      const again = createPlayer(movement, { opening: arrived.opening });
      expect(ownText(packed!, again, arrived.look, 'both', 'fit')).toEqual({ text });
      expect(jsonOf(arrived.machine)).toBe(from.json);
    }
  });

  it('故障の前の時計も渡り、「故障の前へ戻る」が使える', async () => {
    const machine = slower();
    const player = createPlayer(machine.movement);
    if (player.kind !== 'mechanical') throw new Error('機械式ではありません');
    player.setAnimated(false);
    for (let i = 0; i < 9; i += 1) player.step();
    player.setFault({ type: 'knob', knob: 'trainOil', level: 4 });
    for (let i = 0; i < 9; i += 1) player.step();
    const { opening, machine: given } = await open(await urlOf(machine, player, usual('lab')));
    const opened = createPlayer(given.movement, { opening });
    if (opened.kind !== 'mechanical') throw new Error('機械式ではありません');
    for (const each of [player, opened]) each.restore('all');
    expect([opened.record.state, opened.place]).toEqual([player.record.state, player.place]);
  });

  it('ほどけるほど強く押すゼンマイでも、アンクルを外して回した時計を、自分で開ける（付録 B.37 の A1）', async () => {
    const machine = changed('small-second', (json) => (part(json, 'spring').torqueEmpty = 0.05));
    const player = createPlayer(machine.movement);
    if (player.kind !== 'mechanical') throw new Error('機械式ではありません');
    player.setAnimated(false);
    player.setFault({ type: 'remove', part: 'fork' });
    for (let i = 0; i < 12; i += 1) {
      player.step();
      const { problem: why, opening } = await open(await urlOf(machine, player, usual('lab')));
      expect([i, why, opening?.state]).toEqual([i, null, player.record.state]);
    }
  });

  it('クオーツの実験の設定も渡る', async () => {
    const machine = quartz();
    const player = createPlayer(machine.movement);
    if (player.kind !== 'quartz') throw new Error('クオーツではありません');
    player.setAnimated(false);
    player.setTrial({ type: 'battery', value: 9 });
    player.setTrial({ type: 'load', value: 4 });
    for (let i = 0; i < 7; i += 1) player.step();
    const { opening, look, problem: why } = await open(await urlOf(machine, player, usual('lab')));
    expect([why, look.mode, opening!.state]).toEqual([null, 'lab', player.record.state]);
  });

  it('写しただけの機構でも、どのモデルでも、URL は 2,000 文字ほどに収まる', async () => {
    for (const id of [...CLOCK_IDS, 'quartz-1'] as const) {
      const machine = own(sampleJson(id));
      const text = await urlOf(machine, ran(machine.movement, 1));
      expect([id, text.length < 2000, await problem(text)]).toEqual([id, true, 'ok']);
    }
  });

  // 公開した後は、この文字と結果を変えない（5.9・5.22）
  it.each(kept)('書式: 版 $version', async ({ version, text, name, beat }) => {
    const { machine, opening, problem: why, look } = await open(text);
    expect([why, text.startsWith(`v=${version}&`), machine.movement.name, opening!.state.beat]).toEqual([null, true, name, beat]);
    expect(ownText(machine.packed!, createPlayer(machine.movement, { opening }), look, 'both', 'fit')).toEqual({ text });
  });
});

describe('作れないもの（P60）', () => {
  it('16,000 文字を超える機構は、わけを返す。ちょうどまでは作れて、開ける', async () => {
    // 縮まない名前で、長さを合わせる。機構の名前には、長さの上限があるので、ここでは、縮めた文字だけを長くする
    const machine = slower();
    const player = createPlayer(machine.movement);
    const packed = (await pack(compactOf(machine)))!;
    const { text } = ownText(packed, player, usual(), 'both', 'fit') as { readonly text: string };
    const room = 16_000 - text.length;
    expect(ownText(packed + 'A'.repeat(room), player, usual(), 'both', 'fit')).toEqual({ text: expect.stringMatching(/^v=9&/) });
    expect(ownText(packed + 'A'.repeat(room + 1), player, usual(), 'both', 'fit')).toBe('too-large');
    // 検査を通る、本物の大きな機構。どの軸にも、縮まない名前を付ける
    const random = randomNumbers(5);
    const word = (length: number): string => String.fromCharCode(...Array.from({ length }, () => 0x4e00 + Math.floor(random() * 20_000)));
    const large = changed('small-second', (json) => {
      for (let i = json.parts.length; i < 100; i += 1) {
        const id = word(40);
        json.parts.push({ id, type: 'gear', teeth: 6 + Math.floor(random() * 90), module: Number((random() / 9 + 0.01).toFixed(6)) });
        json.connections.push({ type: 'fixed', parts: [id], name: word(40) });
      }
    });
    const made = ownText((await pack(compactOf(large)))!, createPlayer(large.movement), usual(), 'both', 'fit');
    expect(made).toBe('too-large');
  });

  it('動かしすぎた時計は、前からと同じわけを返す', async () => {
    const { movement } = slower();
    const player = createPlayer(movement);
    const far = { ...player, record: { ...player.record, state: { ...player.record.state, beat: 1_000_000_001 } } } as Player;
    expect(ownText('1.AA', far, usual(), 'both', 'fit')).toBe('too-far');
  });
});

describe('他人の作った URL（SHR-02・BLD-14）', () => {
  it('壊れたもの、大きくなるもの、検査を通らないものは、わけを返す', async () => {
    const machine = slower();
    const good = await urlOf(machine, ran(machine.movement, 2.05));
    const compact = compactOf(machine);
    const w = (written: string): string => swap(good, 'w', written);
    const packed = packedIn(good)!;
    expect(await problem(good)).toBe('ok');
    const json = JSON.parse(compact) as Json;
    const cases: Readonly<Record<ShareProblem, readonly string[]>> = {
      unreadable: [
        w(''), w('1.'), w('1'), w('1.%20'), w('1.あ'), w('1.A'), w('0.AAAA'), w('01.AAAA'), w(packed.slice(2)), w(packed.slice(0, -8)), w(`${packed}AAAA`), w(packed.replace(/.{20}$/, 'A'.repeat(20))),
        w(squeezed('')), w(squeezed('{')), w(squeezed(`${compact}x`)), w(squeezed('[1,2')), w(squeezed('{"a":1,"a":2}')), w(squeezed(new Uint8Array([0x22, 0xff, 0x22]))), w(squeezed('['.repeat(500) + ']'.repeat(500))),
        good.replace(/&w=[^&]*/, ''), `${good}&w=${packed}`, `${good}&x=1`, swap(good, 'm', 'small-second-1'), swap(good, 'm', ''), swap(good, 'v', '4'), swap(good, 'v', '1'), swap(good, 'v', '10'), swap(good, 'v', '11'), swap(good, 'beat', '08'), `${good}${'&x=1'.repeat(4000)}`,
        `${good}&view=x`,
      ],
      newer: [w('2.AAAA'), w(`12${packed.slice(1)}`), swap(good, 'v', '12')],
      'unknown-sample': [],
      impossible: [swap(good, 'beat', '-1'), swap(good, 'beat', '7'), swap(good, 'swing', '7'), swap(good, 'stage', '7'), `${good}&pick=body-99`, `${good}&pick=battery`, `${good}&before=1`.replace('&before=1', '&mode=x').replace('&mode=x', '&back=1')],
      unbuildable: [
        // 展開すると 64 KB を超えるもの
        w(squeezed(' '.repeat(MAX_BYTES + 1))), w(squeezed('a'.repeat(5_000_000))), w(squeezed(compact + ' '.repeat(MAX_BYTES + 1 - new TextEncoder().encode(compact).length))),
        w(squeezed('null')), w(squeezed('{}')), w(squeezed('[]')), w(squeezed('"a"')), w(squeezed(JSON.stringify({ ...json, version: 99 }))), w(squeezed(JSON.stringify({ ...json, parts: json.parts.slice(1) }))), w(squeezed(JSON.stringify(sampleJson('stopwatch-1')))),
      ],
      'cannot-unpack': [],
    };
    for (const [expected, texts] of Object.entries(cases)) for (const [index, text] of texts.entries()) expect([expected, index, await problem(text)]).toEqual([expected, index, expected]);
    // ちょうど 64 KB なら、空白で埋めてあっても開ける
    expect(await problem(w(squeezed(compact + ' '.repeat(MAX_BYTES - new TextEncoder().encode(compact).length))))).toBe('ok');
    // クオーツの機構を、機械式の版に入れても開かない。逆も
    const other = packedIn(await urlOf(quartz(), createPlayer(quartz().movement)))!;
    expect(await problem(w(other))).toBe('impossible');
    // 断ったときは、初めのモデルを、初めの見え方で見せる
    const { problem: why, ...rest } = await open(w('1.'));
    const { sample: _, problem: none, ...start } = fresh('both');
    expect([why, none, rest.opening, rest.look, rest.machine.source]).toEqual(['unreadable', null, start.opening, start.look, { kind: 'model', id: 'small-second-1' }]);
  });

  it('BOM や、AI の答えの囲みが付いた機構でも、開けて、作りかけに写せて、同じ URL をコピーできる', async () => {
    const machine = slower();
    const compact = compactOf(machine);
    const good = await urlOf(machine, createPlayer(machine.movement));
    for (const wrapped of [`\ufeff${compact}`, `\`\`\`json\n${compact}\n\`\`\``]) {
      const text = swap(good, 'w', squeezed(wrapped));
      const arrived = await open(text);
      expect([arrived.problem, jsonOf(arrived.machine), compactOf(arrived.machine)]).toEqual([null, machine.json, compact]);
      expect(ownText(arrived.machine.packed!, createPlayer(arrived.machine.movement, { opening: arrived.opening }), arrived.look, 'both', 'fit')).toEqual({ text });
    }
  });

  it('展開の前に読むもの（decodeShare）は、版 9〜11 を開かない。モデルの版は、機構を持てない', async () => {
    const machine = slower();
    const good = await urlOf(machine, createPlayer(machine.movement));
    expect(openShared(good, 'both').problem).toBe('unreadable');
    const plain = 'v=4&m=small-second-1&beat=0&wound=336&hands=0&swing=0&elapsed=0&stage=0&part=0';
    expect([packedIn(plain), packedIn(''), packedIn('v=9'), packedIn(good) !== null]).toEqual([null, null, null, true]);
    expect(decodeOwn(plain, machine.movement)).toEqual({ ok: false, problem: 'unreadable' });
    for (const id of MECHANICAL_IDS) expect(decodeOwn(swap(good, 'm', id), machine.movement)).toEqual({ ok: false, problem: 'unreadable' });
  });

  it('でたらめに書き換えた 3,000 通りで、例外を出さない。開けたものは、次の 1 ビートまで動く', async () => {
    const random = randomNumbers(90);
    const pick = <T>(list: ArrayLike<T>): T => list[Math.floor(random() * list.length)]!;
    const clock = slower();
    const texts = [await urlOf(clock, ran(clock.movement, 2.05)), await urlOf(clock, ran(clock.movement, 1, { type: 'remove', part: 'click' }), usual('lab')), await urlOf(quartz(), ran(quartz().movement, 2.3))];
    const letters = 'ABCxyz019-_.=&,%';
    const seen = new Map<string, number>();
    const edited = (text: string): string => {
      const at = Math.floor(random() * text.length);
      return text.slice(0, at) + (random() < 0.3 ? '' : pick(letters)) + text.slice(at + (random() < 0.3 ? 0 : 1));
    };
    for (let i = 0; i < 3000; i += 1) {
      let text = pick(texts);
      // 半分は、機構のほうでなく、値のほうを書き換える
      const [head, tail] = [text.slice(0, text.indexOf('&beat')), text.slice(text.indexOf('&beat'))];
      if (random() < 0.5) text = head + edited(tail);
      else for (let count = Math.ceil(random() * 3); count > 0; count -= 1) text = edited(text);
      const arrived = await open(text);
      seen.set(arrived.problem ?? 'ok', (seen.get(arrived.problem ?? 'ok') ?? 0) + 1);
      if (arrived.problem !== null) continue;
      const player = createPlayer(arrived.machine.movement, { opening: arrived.opening });
      player.setAnimated(false);
      player.step();
      expect(Number.isFinite(player.record.state.elapsed)).toBe(true);
    }
    expect([seen.get('ok')! > 20, seen.get('unreadable')! > 1000, seen.get('impossible')! > 50]).toEqual([true, true, true]);
  });
});

describe('縮める・展開する（AD-48）', () => {
  it('どの文字も、そのまま戻る。URL に書ける文字だけを使う', async () => {
    for (const text of ['', 'a', '時計 𠮷野\u0000\n', '{}', 'x'.repeat(MAX_BYTES), JSON.stringify(sampleJson('eight-day-1'))]) {
      const packed = (await pack(text))!;
      expect(packed).toMatch(/^1\.[\w-]+$/);
      expect(await unpack(packed)).toEqual({ ok: true, text });
    }
  });

  it('数の書き方や改行で 64 KB の境目をまたいでも、作った URL は開け、受け取った機構は「作る」へ写せる', async () => {
    const bytes = (text: string): number => new TextEncoder().encode(text).length;
    /** ちょうど 64 KB の、空白の無い機構 JSON。written は、0.001 の書き方 */
    const full = (written: string): string => {
      const json = sample('small-second');
      const ids = Array.from({ length: 10 }, (_, i) => `${'歯'.repeat(39)}${i}`);
      for (const id of ids) json.parts.push({ id, type: 'gear', teeth: 10, module: 0.001 });
      json.name = '';
      const rest = (): number => MAX_BYTES - bytes(JSON.stringify(json).replaceAll('0.001', written));
      while (rest() > 1500) json.connections.push({ type: 'fixed', parts: ids });
      json.connections.push({ type: 'fixed', parts: ids.slice(0, 1) });
      while (rest() > 121) json.connections.at(-1).parts.push(ids[json.connections.at(-1).parts.length]);
      const left = rest();
      json.name = '時'.repeat(Math.floor(left / 3)) + 'a'.repeat(left % 3);
      return JSON.stringify(json).replaceAll('0.001', written);
    };
    // 改行を入れると 64 KB を超えるもの。空白を省いても、数の書き方がそろうと 64 KB を超えるもの
    for (const text of [full('0.001'), full('1e-3')]) {
      expect(bytes(text)).toBe(MAX_BYTES);
      const { movement } = examine(text).made!;
      const machine: Machine = { source: { kind: 'own' }, movement, json: text, against: null, serial: 1, packed: null };
      const made = ownText((await pack(compactOf(machine)))!, createPlayer(movement), usual(), 'both', 'fit');
      if (typeof made === 'string') throw new Error(made);
      const { problem, machine: received } = await arrive(made.text, 'both');
      expect(problem).toBeNull();
      expect(examine(jsonOf(received)).made).not.toBeNull();
      expect(JSON.parse(jsonOf(received))).toEqual(JSON.parse(text));
    }
  });

  it('いちばん速く回っているときも、丸めの違いで断らない（付録 B.38 の RA-1）', async () => {
    for (const [full, empty] of [[0.005, 0.005], [0.0048, 0.0048], [0.049999999999999996, 0.05]] as const) {
      const machine = changed('small-second', (json) => Object.assign(part(json, 'spring'), { torqueFull: full, torqueEmpty: empty }));
      const player = createPlayer(machine.movement);
      if (player.kind !== 'mechanical') throw new Error('機械式ではありません');
      player.setAnimated(false);
      player.setFault({ type: 'remove', part: 'fork' });
      for (let i = 1; i <= 80; i += 1) {
        player.step();
        if (i < 20) continue;
        const { problem: why, opening } = await open(await urlOf(machine, player, usual('lab')));
        expect([full, i, why, opening?.state]).toEqual([full, i, null, player.record.state]);
      }
    }
  });

  it('同じバイト列を、違う文字で書いたものは断る（付録 B.37 の B9）', async () => {
    for (const { text } of kept) {
      const packed = packedIn(text)!;
      expect((await unpack(packed)).ok).toBe(true);
      const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
      const last = LETTERS.indexOf(packed.at(-1)!);
      // 終わりの文字の、使わないビットだけを変える
      expect([(packed.length - 2) % 4 > 1, await unpack(packed.slice(0, -1) + LETTERS[last + 1])]).toEqual([true, { ok: false, problem: 'unreadable' }]);
    }
  });

  it('64 KB を超えたら、そこで読むのをやめる。終わりまで展開しない', async () => {
    let made = 0;
    vi.stubGlobal(
      'DecompressionStream',
      class {
        writable = new WritableStream();
        readable = new ReadableStream({
          pull(controller) {
            controller.enqueue(new Uint8Array(16 * 1024));
            if ((made += 1) === 1000) controller.close();
          },
        });
      },
    );
    try {
      expect(await unpack('1.AAAA')).toEqual({ ok: false, problem: 'unbuildable' });
      expect(made).toBeLessThan(8);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('使えないブラウザーでは、縮めるほうは null、展開するほうは、わけを返す', async () => {
    const packed = (await pack('{}'))!;
    vi.stubGlobal('CompressionStream', undefined);
    vi.stubGlobal('DecompressionStream', undefined);
    try {
      expect([await pack('{}'), await unpack(packed)]).toEqual([null, { ok: false, problem: 'cannot-unpack' }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
