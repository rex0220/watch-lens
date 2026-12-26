import { useEffect, useState } from 'react';
import type { Diagnostic } from '../../engine';
import { tellProblem } from '../../text';
import type { Build } from '../model/build';
import type { Centering } from '../model/center';
import { type JsonTrouble, lineAt } from '../model/json-text';
import { spotOf, type Target, type Words } from '../model/places';
import { differs, type SpecRow } from '../model/spec';
import { troubleText } from '../model/trouble';
import { Panel } from './Panel';

// 「作る」の、検査の結果と、機構の値（BLD-05・BLD-06、docs/architecture.md 5.22）。

/** 一覧に出す知らせの数 */
const MOST = 50;
const TONES: Readonly<Record<Diagnostic['severity'], string>> = { error: 'text-error', unsupported: 'text-error', warning: 'text-changed' };

/** 検査の結果。JSON を読めなければ trouble だけ、読めれば build と found */
export interface Findings {
  readonly text: string;
  readonly trouble: JsonTrouble | null;
  readonly build: Build | null;
  readonly found: readonly Diagnostic[];
  /** 動かせるか */
  readonly able: boolean;
}
/** 検査の見出しの、HTML の ID。動かすボタンの説明にもなる */
export const VERDICT = 'build-verdict';

/** 動かせない、いちばん上のわけ。無ければ null */
export const firstTarget = ({ trouble, build, found }: Findings, words: Words): Target | null => {
  if (trouble !== null || build === null) return { tab: 'json', path: [] };
  const first = found.find(({ severity }) => severity !== 'warning');
  return first === undefined ? null : spotOf(build, first.where[0], words).target;
};

interface CheckPanelProps {
  readonly findings: Findings;
  /** 書きかけで、まだ作りかけに入っていない文字があるか。ある間は、検査を通っていても動かせない */
  readonly unfinished: boolean;
  /** 値の表。動かせる機構が無ければ null */
  readonly rows: readonly SpecRow[] | null;
  /** 比べるモデルの値と名前。並べられなければ、そのわけ */
  readonly base: { readonly name: string; readonly rows: readonly SpecRow[] } | string;
  readonly centerings: readonly Centering[];
  readonly onCenter: (centering: Centering) => void;
  readonly onSpot: (target: Target) => void;
  readonly words: Words;
}

/** 動かせるかどうかが、これだけ続いたら読み上げる（ミリ秒）。打つたびや、変換のたびには読み上げない */
const SETTLES = 1000;
/** wait ミリ秒の間、変わらなかった値 */
function useSettled<T>(value: T, wait: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return settled;
}

const ROW = 'w-full rounded px-1 py-0.5 text-left text-sm hover:bg-raised';

export function CheckPanel({ findings, unfinished, rows, base, centerings, onCenter, onSpot, words }: CheckPanelProps) {
  const { text, trouble, build, found, able } = findings;
  const { t: { check: t, spec }, language } = words;
  const cautions = found.filter(({ severity }) => severity === 'warning').length;
  const verdict = trouble !== null ? t.unread : !able ? t.refused(found.length - cautions) : unfinished ? t.unfinished : cautions > 0 ? t.warned(cautions) : t.ok;
  const told = useSettled(!able ? 'unable' : unfinished ? 'waiting' : 'able', SETTLES);
  return (
    <Panel fill="md:min-h-40" title={t.title} aside={<p id={VERDICT} className={`m-0 text-sm font-semibold ${!able ? 'text-error' : unfinished || cautions > 0 ? 'text-changed' : 'text-ok'}`}>{verdict}</p>}>
      <p role="status" className="sr-only">
        {t[told]}
      </p>
      {trouble === null ? null : (
        <button type="button" onClick={() => onSpot({ tab: 'json', path: [] })} className={ROW}>
          <span className="mr-2 font-semibold text-error">{t.severity[trouble.why === 'large' ? 'unsupported' : 'error']}</span>
          <span className="mr-2 text-muted underline underline-offset-4">{'at' in trouble ? positionOf(text, trouble.at, words) : 'JSON'}</span>
          {troubleText(trouble, words)}
        </button>
      )}
      {trouble === null && found.length === 0 ? <p className="m-0 mb-2 text-sm text-muted">{t.clean}</p> : null}
      {build === null || found.length === 0 ? null : (
        <ul aria-label={t.list} className="m-0 mb-2 flex list-none flex-col gap-0.5 p-0">
          {found.slice(0, MOST).map((each, index) => {
            const { name, target } = spotOf(build, each.where[0], words);
            const related = each.where.slice(1, 5).map((path) => spotOf(build, path, words).name);
            const centering = each.code === 'off-center' ? centerings.find(({ hand }) => hand === each.hand) : undefined;
            return (
              // 同じ知らせがいくつもあるので、順番で見分ける
              <li key={index}>
                <button type="button" onClick={() => onSpot(target)} className={ROW}>
                  <span className={`mr-2 font-semibold ${TONES[each.severity]}`}>{t.severity[each.severity]}</span>
                  <span className="mr-2 break-words text-muted underline underline-offset-4">{name}</span>
                  <span className="break-words">{tellProblem(each, language)}</span>
                  {/* 噛み合いの名前には、もう両方の軸が入っている */}
                  {related.length === 0 || each.where[0][0] === 'connections' ? null : <span className="ml-1 text-xs break-words text-muted">{t.related(related.join(words.text.part.and))}</span>}
                </button>
                {centering === undefined ? null : (
                  <button type="button" onClick={() => onCenter(centering)} className="my-1 ml-1 rounded border border-accent bg-accent/15 px-2.5 py-0.5 text-sm font-semibold text-ink hover:bg-accent/30">
                    {t.center(words.t.parts.hands[centering.hand])}
                  </button>
                )}
              </li>
            );
          })}
          {found.length > MOST ? <li className="px-1 text-sm text-muted">{t.more(found.length - MOST)}</li> : null}
        </ul>
      )}
      {rows === null ? null : (
        <>
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{spec.title}</caption>
            <thead className="text-xs text-muted">
              <tr>
                <th scope="col" className="py-0.5 text-left font-normal">
                  {spec.title}
                </th>
                {typeof base === 'string' ? null : (
                  <th scope="col" className="py-0.5 pl-2 text-right font-normal">
                    {base.name}
                  </th>
                )}
                <th scope="col" className="py-0.5 pl-2 text-right font-normal">
                  {spec.now}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const was = typeof base === 'string' ? undefined : base.rows.find(({ key }) => key === row.key);
                const changed = differs(was, row);
                return (
                  <tr key={row.key} className="border-t border-line">
                    <th scope="row" className="py-0.5 text-left font-normal text-muted">
                      {spec.rows[row.key]}
                    </th>
                    {typeof base === 'string' ? null : <td className="py-0.5 pl-2 text-right text-muted tabular-nums">{was?.text ?? spec.none}</td>}
                    <td className={`py-0.5 pl-2 text-right tabular-nums ${changed ? 'font-semibold text-here' : 'text-ink'}`}>
                      {row.text}
                      {changed ? (
                        <>
                          <span aria-hidden="true"> ●</span>
                          <span className="sr-only">{spec.differs}</span>
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {typeof base === 'string' ? <p className="m-0 mt-1 text-xs text-muted">{base}</p> : null}
        </>
      )}
    </Panel>
  );
}

function positionOf(text: string, at: number, { t }: Words): string {
  const { line, column } = lineAt(text, at);
  return t.check.at(line, column);
}
