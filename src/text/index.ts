import type { Condition, Happening, Scene } from '../explain';
import { en } from './en';
import { clock, digits, fixed, orLess, signed, signedWithUnit, withUnit } from './format';
import { ja } from './ja';

// 言語ごとの辞書と、解説の値から文を作る関数（docs/architecture.md 5.7、AD-19）。

export type Text = typeof ja;

export const LANGUAGES = { ja: '日本語', en: 'English' } as const;
export type Language = keyof typeof LANGUAGES;
export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
/** ブラウザーの言語から、初めの言語を決める。日本語なら日本語、ほかは英語。 */
export const languageFor = (preferred: string): Language => (/^ja\b/i.test(preferred) ? 'ja' : 'en');
export const TEXTS: Readonly<Record<Language, Text>> = { ja, en };

/** いまの場面の説明。 */
export function tellScene(scene: Scene, { scene: t, pallets }: Text): string {
  if (scene.kind === 'stopped') return t.stopped[scene.reason];
  const { energy } = scene;
  const [holding, catching] = [pallets[scene.holding], pallets[scene.catching]];
  const ms = digits(scene.seconds * 1000);
  switch (scene.phase) {
    case 'rest':
      return t.rest(holding, fixed(scene.from, 1), ms);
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

/** いまの状態になったわけの説明。1 つの文ごとに分けて返す。 */
export function tellHappening(happening: Happening, text: Text): readonly string[] {
  const { happening: t } = text;
  const turns = (value: number): string => orLess(value, 3, text.less);
  switch (happening.kind) {
    case 'beat': {
      const { impulse, unlock, friction, change } = happening.energy;
      const energy = t.beat(withUnit(impulse, 'J'), withUnit(unlock, 'J'), withUnit(friction, 'J'), signedWithUnit(change, 'J'));
      return happening.secondHand === null ? [energy] : [energy, t.secondHand(digits(happening.secondHand))];
    }
    case 'skip': {
      const { beats, before, after, weakened } = happening;
      const pair = (read: (each: Condition) => string): readonly [string, string] => [read(before), read(after)];
      return [
        t.skip(beats.toLocaleString('en-US'), pair(({ remaining }) => turns(remaining)), pair(({ amplitude }) => fixed(amplitude, 1))),
        ...(before.dailyRate === null || after.dailyRate === null ? [] : [t.skipRate(signed(before.dailyRate, 2), signed(after.dailyRate, 2))]),
        ...(weakened ? [t.weakened] : []),
      ];
    }
    case 'wind': {
      const { teeth, remaining, torque } = happening;
      const [before, after] = torque;
      return [t.wind(teeth, digits(happening.turns), [turns(remaining[0]), turns(remaining[1])], [withUnit(before, 'N·m'), withUnit(after, 'N·m')])];
    }
    case 'hands':
      return [t.hands(clock(happening.clock))];
    case 'open':
      return [t.open(text.name(happening.name), happening.beat.toLocaleString('en-US'))];
  }
}
