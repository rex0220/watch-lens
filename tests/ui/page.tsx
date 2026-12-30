import { act, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { SAMPLE_IDS, type SampleId } from '../../src/samples';
import { HELP_TEXTS, type Language, TEXTS } from '../../src/text';
import { App } from '../../src/ui/App';
import { openAddress, readAddress } from '../../src/ui/hooks/use-shared';
import type { Layout } from '../../src/ui/model/look';
import type { Arrival } from '../../src/ui/model/shared-look';
import { copied, frame, isBooked } from './setup';

// 画面全体を描いて、利用者と同じように動かす。

interface Start {
  readonly language?: Language;
  readonly layout?: Layout;
  readonly hash?: string;
}
export function show({ language = 'ja', layout = 'fit', hash = '' }: Start = {}, given?: Arrival): void {
  localStorage.setItem('watch-lens-language', language);
  localStorage.setItem('watch-lens-layout', layout);
  history.replaceState(null, '', `/${hash}`);
  render(
    <StrictMode>
      <App {...(given === undefined ? {} : { given })} />
    </StrictMode>,
  );
}
/** 機構の入った URL から、main.tsx と同じように、読み終えてから始める */
export async function showShared(start: Start & { readonly hash: string }): Promise<void> {
  history.replaceState(null, '', `/${start.hash}`);
  show(start, await readAddress());
}

/** address を、main.tsx と同じように開く。`?demo` を読むのは、このときだけ（DEM-10）。機構の入った URL なら、読み終えてから始まる。early は、アドレスを読んでから、画面が `#` の後ろを聞き始めるまでに起きること */
export function openPage(address: string, language: Language = 'ja', early = (): void => {}): void {
  localStorage.setItem('watch-lens-language', language);
  history.replaceState(null, '', address);
  openAddress((given, demo, hash) => {
    early();
    render(
      <StrictMode>
        <App given={given} demo={demo} hash={hash} />
      </StrictMode>,
    );
  });
}

/** ボタンの名前。頭の「▶ 」「⏸ 」は省く。ストップウォッチのボタンは、3 つの名前を重ねて、幅をそろえてあるので、見えているものだけを読む */
function nameOf(element: Element): string {
  const seen = element.cloneNode(true) as Element;
  for (const hidden of seen.querySelectorAll('.invisible')) hidden.remove();
  return element.getAttribute('aria-label') ?? seen.textContent.trim().replace(/^[▶⏸] /, '');
}
/** 操作できない写しと残像（`inert`）を除いた要素 */
function reachable<Tag extends 'button' | 'label' | 'select'>(root: ParentNode, tag: Tag): readonly HTMLElementTagNameMap[Tag][] {
  return [...root.querySelectorAll(tag)].filter((element) => element.closest('[inert]') === null);
}
/** その名前のボタン（タブも）。案内が開いていれば、root で、案内の中を指す */
export function button(name: string, root: ParentNode = document): HTMLButtonElement {
  const found = reachable(root, 'button').find((element) => nameOf(element) === name);
  if (found === undefined) throw new Error(`ボタン「${name}」がありません`);
  return found;
}
export const buttonNames = (root: ParentNode = document): readonly string[] => reachable(root, 'button').map(nameOf);
/** 押す。押せないボタンなら、間違いとして止める */
export function press(name: string, root?: ParentNode): void {
  const target = button(name, root);
  if (target.disabled) throw new Error(`ボタン「${name}」を押せません`);
  fireEvent.click(target);
}
export function slide(id: string, value: number): void {
  const input = document.querySelector<HTMLInputElement>(`input#${id}`);
  if (input === null || input.disabled) throw new Error(`つまみ「${id}」を動かせません`);
  fireEvent.change(input, { target: { value: String(value) } });
}
/** 題名の帯の欄で、モデルを選ぶ */
export function choose(sample: SampleId): void {
  const select = reachable(document, 'select').find(({ options }) => [...options].some(({ value }) => value === SAMPLE_IDS[0]));
  fireEvent.change(select!, { target: { value: sample } });
}
/** アドレスの `#` の後ろを書き換える */
export function visit(hash: string): void {
  act(() => {
    history.replaceState(null, '', `/${hash}`);
    dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
/** 動きが終わるまで、描画を進める */
export function settle(): void {
  for (let count = 0; isBooked(); count += 1) {
    if (count > 5000) throw new Error('動きが終わりません');
    frame();
  }
}
/** いまの状態の URL の、`#` から後ろ。1 ビートの中の位置と、入れた故障まで、丸めずに入る */
export async function shared(language: Language = 'ja'): Promise<string> {
  await act(async () => press(TEXTS[language].share.copy));
  return copied.at(-1)!.replace(/^[^#]*/, '');
}

/** 名前で指す欄 */
export function field(name: string, root: ParentNode = document): HTMLInputElement | HTMLTextAreaElement {
  const label = reachable(root, 'label').find(({ textContent }) => textContent === name);
  const found = label === undefined ? root.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${name}"]`) : root.querySelector<HTMLInputElement>(`#${label.htmlFor}`);
  if (found === null) throw new Error(`欄「${name}」がありません`);
  return found;
}
/** 欄に打つ。離れるまでは、続けて打っていることになる */
export function type(name: string, value: string, root?: ParentNode): void {
  const target = field(name, root);
  if (target.disabled) throw new Error(`欄「${name}」に打てません`);
  if (document.activeElement !== target) act(() => target.focus());
  fireEvent.change(target, { target: { value } });
}
/** 名前で指す選ぶ欄で、選ぶ */
export function pickFrom(name: string, value: string): void {
  const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`);
  if (select === null || ![...select.options].some((option) => option.value === value)) throw new Error(`「${name}」で「${value}」を選べません`);
  fireEvent.change(select, { target: { value } });
}

export const dialogOrNull = (): HTMLDialogElement | null => document.querySelector('dialog');
export function dialog(): HTMLDialogElement {
  const found = dialogOrNull();
  if (found === null) throw new Error('案内が開いていません');
  return found;
}
/** `?` を押す。クリックではボタンにフォーカスが移らないブラウザーと同じに、フォーカスは動かさない */
export function openHelp(language: Language = 'ja'): HTMLDialogElement {
  press(HELP_TEXTS[language].open);
  return dialog();
}
/** Esc。ブラウザーは cancel を出し、止められなければ閉じる */
export function pressEscape(): void {
  const element = dialog();
  act(() => {
    if (element.dispatchEvent(new Event('cancel', { cancelable: true }))) element.close();
  });
}
/** 案内のほかの画面。自動で付く ID は、案内を開くと番号がずれるので、出た順に付け直す */
export function background(): string {
  const page = document.body.cloneNode(true) as HTMLElement;
  page.querySelector('dialog')?.remove();
  const ids = new Map<string, string>();
  return page.innerHTML.replace(/_r_[0-9a-z]+_/g, (id) => {
    if (!ids.has(id)) ids.set(id, `_id${ids.size}_`);
    return ids.get(id)!;
  });
}
