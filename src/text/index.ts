import type { Movement, Problem } from '../engine';
import type { Condition, Draw, Effects, Happening, Jumps, Outlook, QuartzScene, Scene, Watched } from '../explain';
import { askEn } from './ask-ai-en';
import { askJa, type AskTexts } from './ask-ai-ja';
import { buildEn } from './build-en';
import { buildJa, type BuildTexts } from './build-ja';
import { checkEn } from './check-en';
import { type CheckTexts, checkJa } from './check-ja';
import { en } from './en';
import { clock, digits, fixed, lap, orLess, signed, signedWithUnit, span, withUnit } from './format';
import { helpEn } from './help-en';
import { type HelpTexts, helpJa } from './help-ja';
import { type EffectKey, type HandMove, ja } from './ja';
import { OWN_TEXTS } from './own';
import { enQuartz, jaQuartz, replaced } from './quartz';

export { ASKED, type AskFacts } from './ask-ai-ja';
export type { BuildTexts } from './build-ja';
export type { CheckTexts } from './check-ja';
export type { PulseMark } from './ja';
export type { HelpRow, HelpSection, HelpStep, HelpTab, HelpTexts, HelpTopic, ScreenRow } from './help-ja';

// 言語ごとの辞書と、解説の値から文を作る関数（docs/architecture.md 5.7、AD-19）。

export type Text = typeof ja;

export const LANGUAGES = { ja: '日本語', en: 'English' } as const;
export type Language = keyof typeof LANGUAGES;
export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
/** ブラウザーの言語から、初めの言語を決める。日本語なら日本語、ほかは英語。 */
export const languageFor = (preferred: string): Language => (/^ja\b/i.test(preferred) ? 'ja' : 'en');
export const TEXTS: Readonly<Record<Language, Text>> = { ja, en };
type Kinds = Readonly<Record<Movement['kind'], Readonly<Record<Language, Text>>>>;
const MODEL_TEXTS: Kinds = { mechanical: TEXTS, quartz: { ja: replaced(ja, jaQuartz), en: replaced(en, enQuartz) } };
const ownTexts = (kind: Movement['kind']): Readonly<Record<Language, Text>> => ({ ja: replaced(MODEL_TEXTS[kind].ja, OWN_TEXTS.ja[kind]), en: replaced(MODEL_TEXTS[kind].en, OWN_TEXTS.en[kind]) });
const OTHER_TEXTS: Kinds = { mechanical: ownTexts('mechanical'), quartz: ownTexts('quartz') };
/** その種類の時計を出しているときの、画面の辞書（5.21）。model は、公開しているモデルか。自分の機構と共有された機構では、値にモデルの出典を付けない（5.22） */
export const textsFor = (language: Language, kind: Movement['kind'], model = true): Text => (model ? MODEL_TEXTS : OTHER_TEXTS)[kind][language];
/** 「作る」の画面の文（5.22） */
export const BUILD_TEXTS: Readonly<Record<Language, BuildTexts>> = { ja: buildJa, en: buildEn };
/** 利用者が自分の AI に渡す説明の文（5.22） */
export const ASK_TEXTS: Readonly<Record<Language, AskTexts>> = { ja: askJa, en: askEn };
/** 機構の検査の文（5.22） */
export const CHECK_TEXTS: Readonly<Record<Language, CheckTexts>> = { ja: checkJa, en: checkEn };
/** 機構の検査で見つかったことの、わけと直し方 */
export const tellProblem = (problem: Problem, language: Language): string => (CHECK_TEXTS[language].tell[problem.code] as (found: Problem) => string)(problem);
/** 使い方の案内（5.18） */
export const HELP_TEXTS: Readonly<Record<Language, HelpTexts>> = { ja: helpJa, en: helpEn };

/** 補正の回路が、コイルの電流から、回ったと見たか */
const tellWatched = (watched: Watched | null, t: Text['pulse']): readonly string[] =>
  watched === null ? [] : [t.watched(digits(watched.from * 1000), digits(watched.until * 1000), withUnit(watched.seen, 'A', 2), withUnit(watched.limit, 'A'), watched.seen > watched.limit)];

/** 秒針の動き。無いか、動かなければ null */
const handMove = (degrees: number | null): HandMove | null => (degrees === null || degrees === 0 ? null : { degrees: digits(Math.abs(degrees)), backwards: degrees < 0 });

/** クオーツの段階の説明（5.21）。1 つの文ごとに分けて返す */
function tellPulse(scene: QuartzScene, t: Text['pulse']): readonly string[] {
  const hand = 'secondHand' in scene ? handMove(scene.secondHand) : null;
  const whole = (degrees: number): string => fixed(degrees, 0);
  const milliseconds = (seconds: number): string => digits(seconds * 1000, 2);
  switch (scene.tale) {
    case 'count':
      return [t.count(scene.frequency.toLocaleString('en-US'), scene.count.toLocaleString('en-US'))];
    case 'over':
      return [t.drive(milliseconds(scene.width), milliseconds(scene.over))];
    case 'coast':
      return [whole(scene.cut) === '90' ? t.coastNear(milliseconds(scene.width)) : t.coast(milliseconds(scene.width), whole(scene.cut))];
    case 'short':
      return [t.short(milliseconds(scene.width), whole(scene.farthest))];
    case 'back':
      return [t.back(whole(scene.pushed))];
    case 'settle':
      return [
        !scene.beyond ? t.settleShort(hand) : whole(scene.farthest) === '180' ? t.settleSlight(hand) : t.settle(whole(scene.farthest), hand),
        ...tellWatched(scene.watched, t),
      ];
    case 'fall':
      return [t.fall(whole(scene.farthest), scene.final), ...tellWatched(scene.watched, t)];
    case 'return':
      return [t.return(whole(scene.pushed), scene.final), ...tellWatched(scene.watched, t)];
    case 'redrive':
      return [t.redrive(scene.turns)];
    case 'rest':
      return [...(scene.swinging ? [t.swinging] : scene.turned ? [t.stopped] : []), ...(scene.turned ? [] : [t.stayed(scene.second)]), t.next[scene.next]];
  }
}

/** 針の遅れの秒数と、空振りの数。分針が 1 時間に 1 回転するなら、同じ数なので、数のほうは null（5.22） */
export const lostTexts = (lost: number, pace: number): readonly [seconds: string, count: string | null] =>
  pace === 1 ? [lost.toLocaleString('en-US'), null] : [digits(lost * pace, 4), lost.toLocaleString('en-US')];

/** この後どうなるか（QTZ-16） */
function tellOutlook({ steady, missed, turned, resent }: Outlook, pace: number, t: Text['trial']['told']['outlook']): string {
  const each = digits(pace, 4);
  if (steady === 'misses') return turned === 0 ? t.never(each) : missed === 0 ? t.once(each) : t.onceLate(String(missed), each);
  if (missed > 0) return (steady === 'turns' ? t.late : t.lateResends)(String(missed), lostTexts(missed, pace)[0]);
  return steady === 'resends' ? t.resends : resent > 0 ? t.saved : t.turns;
}

/** 平均の電流と、新しい電池での持ち。求められなければ null */
const drawTexts = ({ current, years }: Draw, { meters }: Text): readonly [current: string, years: string | null] => [withUnit(current, 'A'), years === null ? null : meters.lifeText(digits(years, 2))];
/** 同じく、欄に並べるとき。求められなければ「—」 */
export const drawText = (draw: Draw, text: Text): readonly [current: string, years: string] => {
  const [current, years] = drawTexts(draw, text);
  return [current, years ?? text.meters.none];
};

/** 実験の設定を変えたことと、この後どうなるかと、どこを見るとよいか（QTZ-16）。 */
function tellTrial({ change, later, voltage, load, snag, width, rate, turnover, outlook, usual, plain, lost, pace }: Extract<Happening, { kind: 'trial' }>, text: Text): readonly string[] {
  const { told: t } = text.trial;
  const volts = (value: number): string => `${fixed(value, 2)} V`;
  const torque = (value: number): string => withUnit(value, 'N·m');
  const what = (): readonly string[] => {
    switch (change.type) {
      case 'battery':
        return [t.battery(String(change.value), volts(voltage), volts(usual.voltage))];
      case 'load':
        return [t.load(String(change.value), torque(load), torque(usual.load))];
      case 'temperature':
        return [t.temperature(String(change.value), text.meters.rateText(signed(rate, 2))), ...(rate === 0 && turnover !== null ? [] : [t.warm(turnover === null ? null : digits(turnover))])];
      case 'drive':
        return [t.drive[change.value](digits(width * 1000, 2))];
      case 'alternate':
        return [change.value ? t.alternate.on : t.alternate.off];
      case 'snag':
        return [change.value === 'none' ? t.snag.none : t.snag[change.value](torque(snag))];
      case 'reset':
        return [t.reset, ...(lost === 0 ? [] : [t.keepsLost(...lostTexts(lost, pace))])];
    }
  };
  const begins = later ? [t.later] : [];
  if (change.type === 'temperature') return [...what(), ...begins]; // 回り方には関わらない
  /** ふつうの設定に戻ったら、比べるものが無い */
  const compared = plain || outlook.steady === 'misses' ? [] : [t.draw(drawTexts(outlook.draw, text), drawTexts(usual.draw, text))];
  const changed = load !== usual.load || voltage !== usual.voltage || snag !== 0;
  const look = change.type === 'alternate' ? (change.value ? [] : [t.look.way]) : change.type === 'drive' ? [t.look.uses] : change.type !== 'reset' && changed ? [t.look.current] : [];
  return [...what(), ...begins, tellOutlook(outlook, pace, t.outlook), ...compared, ...look];
}

/** いまの場面の説明。 */
export function tellScene(scene: Scene, { lang, scene: t, pallets, pulse }: Text): string {
  if (scene.kind === 'quartz') return tellPulse(scene, pulse).join(lang === 'ja' ? '' : ' ');
  if (scene.kind === 'stopped') return [t.stopped[scene.reason], ...(scene.next === null ? [] : [t.next[scene.next]])].join(lang === 'ja' ? '' : ' ');
  if (scene.kind === 'free') {
    const { train, spinning, from, to, seconds } = scene;
    const speed: readonly [string, string] = [digits(spinning[0]), digits(spinning[1])];
    return [train === 'spinning' ? t.free.spinning(speed) : t.free[train], t.free.balance(fixed(from, 1), fixed(to, 1), digits(seconds * 1000))].join(lang === 'ja' ? '' : ' ');
  }
  const { energy } = scene;
  const [holding, catching] = [pallets[scene.holding], pallets[scene.catching]];
  const ms = digits(scene.seconds * 1000);
  switch (scene.phase) {
    case 'rest':
      return t.rest(holding, fixed(scene.from, 1), ms, scene.kicked);
    case 'unlock':
      return t.unlock(holding, withUnit(energy.unlock, 'J'), ms);
    case 'impulse':
      return t.impulse(holding, withUnit(energy.impulse, 'J'), ms);
    case 'drop':
      return t.drop(holding, catching, ms);
    case 'hold':
      return t.hold(catching, fixed(scene.to, 1), ms);
  }
}

/** 目盛りの故障で変わった値を、文字にする。 */
export const effectTexts = (effects: Effects): Readonly<Record<EffectKey, string>> => ({
  mesh: digits(effects.mesh),
  train: digits(effects.train),
  impulse: digits(effects.impulse),
  unlock: digits(effects.unlock),
  friction: digits(effects.friction),
  stiffness: digits(effects.stiffness, 4),
  offset: digits(effects.offset),
});

/** 振り角と日差。残っていないか、求められなければ「—」 */
export const conditionText = (condition: Condition | null, { meters }: Text): readonly [amplitude: string, rate: string] => [
  condition === null ? meters.none : `${fixed(condition.amplitude, 1)}°`,
  condition?.dailyRate == null ? meters.none : meters.rateText(signed(condition.dailyRate, 2)),
];

/** 変えた故障と、どこを見るとよいか。 */
function tellFault({ change, effects, jumping, was, going, train, empty }: Extract<Happening, { kind: 'fault' }>, { happening: { fault: t }, lab, part, name, span: units }: Text): readonly string[] {
  const still = { beating: [], free: [t.noImpulse], stopped: [t.still] }[going];
  // テンプが摩擦だけで振れることは、段階の説明（tellScene）に書いてある
  if (change.type === 'remove') return change.part === 'click' ? [t.click.removed, empty ? t.click.empty : t.click.unwound] : [t.fork.removed, t.fork[train ?? 'empty'], ...(train === 'spinning' ? [t.fork.caution] : [])];
  if (change.type === 'knob') {
    const { knob, level } = change;
    if (level === 0) return [t.removed(lab.knobs[knob]), ...still];
    const { set, up, down } = t.knobs[knob];
    // 落ち着いたときに、前の目盛りよりどちらへ動くか。衝撃をもらって動いているときだけ、当てはまる
    const trend = was === null || going !== 'beating' ? [] : [level > was ? up : down(was)];
    return [set(level, effectTexts(effects)), ...trend, ...still];
  }
  if (jumping === null) return [];
  const { hands, seconds, every } = jumping;
  /** 輪列が止まっていれば、いまは飛ばず、ゼンマイも余分にほどけない */
  const resting = going === 'stopped' || (train !== null && train !== 'spinning');
  const jumps = hands.length === 0 ? (resting ? [] : [t.noHands]) : [t.jumpingHands((['hour', 'minute', 'second'] as const).filter((hand) => hands.includes(hand)).map((hand) => part.hands[hand]).join(part.and), digits(seconds)), ...(going === 'beating' ? [t.unheard] : [])];
  // いつもの送りのときだけ、間隔が決まる
  return [t.tooth(name(jumping.name), going === 'beating' ? span(every, units) : null), ...jumps, ...(resting ? [t.trainStill] : [])];
}

/** いまの状態になったわけの説明。1 つの文ごとに分けて返す。 */
export function tellHappening(happening: Happening, text: Text): readonly string[] {
  const { happening: t } = text;
  const turns = (value: number): string => orLess(value, 3, text.less);
  const jumped = (jumps: Jumps | null): readonly string[] => (jumps === null ? [] : [t.jumped(jumps.count.toLocaleString('en-US'), jumps.seconds === 0 ? null : digits(jumps.seconds))]);
  switch (happening.kind) {
    case 'beat': {
      const { kick, impulse, unlock, friction, change } = happening.energy;
      const hand = handMove(happening.secondHand);
      const energy = happening.free ? t.freeBeat(withUnit(friction, 'J')) : t.beat(withUnit(impulse, 'J'), withUnit(unlock, 'J'), withUnit(friction, 'J'), signedWithUnit(change, 'J'));
      return [energy, ...(kick === 0 ? [] : [t.kicked(withUnit(kick, 'J'))]), ...(hand === null ? [] : [t.secondHand(hand)]), ...jumped(happening.jumps)];
    }
    case 'skip': {
      const { beats, before, after, weakened } = happening;
      const pair = (read: (each: Condition) => string): readonly [string, string] => [read(before), read(after)];
      return [
        t.skip(beats.toLocaleString('en-US'), pair(({ remaining }) => turns(remaining)), pair(({ amplitude }) => fixed(amplitude, 1))),
        ...(before.dailyRate === null || after.dailyRate === null ? [] : [t.skipRate(signed(before.dailyRate, 2), signed(after.dailyRate, 2))]),
        ...(weakened ? [t.weakened] : []),
        ...jumped(happening.jumps),
      ];
    }
    case 'fault':
      return [...tellFault(happening, text), ...(happening.sound ? [t.fault.sound] : []), t.fault.compare(conditionText(happening.before, text), conditionText(happening.after, text)), ...(happening.going === 'beating' ? [t.fault.settling] : [])];
    case 'restore': {
      const { what, others, before, after } = happening;
      return [t.restore.back[what], ...(others === 'none' ? [] : [t.restore.others[others]]), t.restore.compare(conditionText(before, text), conditionText(after, text))];
    }
    case 'wind': {
      const { teeth, remaining, torque } = happening;
      const [before, after] = torque;
      return [t.wind(teeth, digits(happening.turns), [turns(remaining[0]), turns(remaining[1])], [withUnit(before, 'N·m'), withUnit(after, 'N·m')])];
    }
    case 'hands':
      return [t.hands(clock(happening.clock), happening.turning, happening.second)];
    case 'start': {
      const { launch } = happening;
      if (launch === null) return [t.startEmpty];
      return [t.start(fixed(launch.angle, 1), withUnit(launch.energy, 'J'), fixed(launch.first, 1)), ...(launch.weakened ? [t.softened] : []), t.settling];
    }
    case 'stop': {
      const { phase, angle, moving, kept, shown, between } = happening;
      const stopped = phase === null ? t.stopTurned(fixed(angle, 1), withUnit(kept, 'J')) : t.stop(text.stage.fullNames[phase], fixed(angle, 1), withUnit(moving, 'J'), withUnit(kept, 'J'));
      return [stopped, t.measured(lap(shown)), ...(between ? [phase === 'impulse' ? t.betweenMarks : t.offMarks] : [])];
    }
    case 'zero': {
      const [second, minute] = happening.turns.map((turn) => (turn === 0 ? t.turned('0', null) : t.turned(fixed(Math.abs(turn), 1), turn > 0))) as [string, string];
      return [t.zero(second, minute)];
    }
    case 'pulse': {
      const { pulse } = text;
      const [battery, copper, load] = [withUnit(happening.battery, 'J'), withUnit(happening.copper, 'J'), withUnit(happening.load, 'J')];
      const hand = handMove(happening.secondHand);
      return [
        happening.missed ? pulse.doneMissed(battery, copper, happening.second) : pulse.done(battery, copper, load),
        ...(hand === null ? [] : [t.secondHand(hand)]),
        ...(happening.resent === null ? [] : [pulse.doneResent(digits(happening.resent, 2))]),
        ...(happening.missed ? [pulse.lost(...lostTexts(happening.lost, happening.pace))] : []),
      ];
    }
    case 'pulses': {
      const { pulse } = text;
      const { missed, resent, steady } = happening;
      const count = (value: number): string => value.toLocaleString('en-US');
      return [
        pulse.skipped(count(happening.beats), withUnit(happening.battery, 'J'), digits(happening.used * 100, 2)),
        ...(missed === 0 && resent === 0 && steady ? [pulse.unchanged] : []),
        ...(resent === 0 ? [] : [pulse.skippedResent(count(resent))]),
        ...(missed === 0 ? [] : [pulse.skippedMissed(count(missed)), pulse.lost(...lostTexts(happening.lost, happening.pace))]),
      ];
    }
    case 'trial':
      return tellTrial(happening, text);
    case 'open':
      return [t.open(text.name(happening.name), happening.beat.toLocaleString('en-US'))];
  }
}
