import type { ShareProblem } from '../../share';
import { MAX_BYTES } from './json-text';

// 共有 URL に入れる機構 JSON を、縮める・展開する（BLD-14、docs/architecture.md 5.22・AD-48）。
// ブラウザーの CompressionStream で行うので、結果は後から届く。使えないブラウザーもある。

/** 縮め方の版。機構 JSON の版（`version`）とも、URL の版（`v`）とも別に数える */
const PREFIX = '1.';
const FORM = /^([1-9]\d{0,3})\.([A-Za-z0-9_-]+)$/;

export type Unpacked = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: ShareProblem };

/** 流れてくるものを、読み進めながら数えてつなぐ。most を超えたら、そこでやめて null */
async function gather(stream: ReadableStream<Uint8Array>, most: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

/** bytes を通す。書く側の失敗は、読む側にも届くので、ここでは捨てる */
function through(bytes: Uint8Array<ArrayBuffer>, { writable, readable }: GenericTransformStream, most: number): Promise<Uint8Array | null> {
  const writer = (writable as WritableStream<Uint8Array<ArrayBuffer>>).getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  return gather(readable as ReadableStream<Uint8Array>, most);
}

/** 縮めて、URL に書ける文字にする。使えないブラウザーなら null */
export async function pack(text: string): Promise<string | null> {
  try {
    const bytes = await through(new TextEncoder().encode(text), new CompressionStream('deflate-raw'), Infinity);
    let binary = '';
    for (const byte of bytes ?? []) binary += String.fromCharCode(byte);
    return PREFIX + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  } catch {
    return null;
  }
}

/** 縮めた文字を戻す。他人が作ったものとして扱い、MAX_BYTES を超えたら、そこでやめる。例外は出さない */
export async function unpack(packed: string): Promise<Unpacked> {
  const no = (problem: ShareProblem): Unpacked => ({ ok: false, problem });
  const [, version, body = ''] = FORM.exec(packed) ?? [];
  if (version === undefined) return no('unreadable');
  if (`${version}.` !== PREFIX) return no('newer');
  let stream: DecompressionStream;
  try {
    stream = new DecompressionStream('deflate-raw');
  } catch {
    return no('cannot-unpack');
  }
  try {
    const binary = atob(body.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = await through(Uint8Array.from(binary, (each) => each.charCodeAt(0)), stream, MAX_BYTES);
    return bytes === null ? no('unbuildable') : { ok: true, text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return no('unreadable');
  }
}
