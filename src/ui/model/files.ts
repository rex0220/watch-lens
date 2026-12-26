import { MAX_BYTES } from './json-text';

// 機構 JSON のファイル（BLD-13、docs/architecture.md 5.22）。サーバーには送らない。

const SUFFIX = '.watch-lens.json';
/** 名前の部分の長さの上限（文字） */
const MOST = 60;
/** ファイルの名前に使えない文字と、Windows で使えない名前 */
const BARRED = /[\\/:*?"<>|\p{Cc}\p{Cs}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/gu;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;

/** 書き出すファイルの名前。機構の名前を読めなければ、決まった名前にする */
export function fileNameFor(json: unknown): string {
  const name = typeof json === 'object' && json !== null && 'name' in json && typeof json.name === 'string' ? json.name : '';
  const trim = (text: string): string => text.replace(/^[\s.]+|[\s.]+$/g, '');
  const plain = trim([...trim(name.replace(BARRED, '-'))].slice(0, MOST).join(''));
  return `${plain === '' || RESERVED.test(plain) ? 'movement' : plain}${SUFFIX}`;
}

/** 読んだファイルの文字。too-large: 64 KB を超える、not-text: UTF-8 でない、unreadable: 読めなかった */
export type FileRead = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly why: 'too-large' | 'not-text' | 'unreadable' };
export async function readFile(file: Pick<File, 'size' | 'arrayBuffer'>): Promise<FileRead> {
  if (file.size > MAX_BYTES) return { ok: false, why: 'too-large' };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { ok: false, why: 'unreadable' };
  }
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, why: 'not-text' };
  }
}
