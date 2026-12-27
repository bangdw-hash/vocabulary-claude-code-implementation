import { useEffect, useMemo, useState } from "react";
import type { Card } from "../lib/data";
import { Dict, expressions, loadDict, search } from "../lib/dict";

export function Lookup({ cards, onPick }: { cards: Card[]; onPick: (expression: string, meaningKo: string) => void }) {
  const [q, setQ] = useState("");
  const [dict, setDict] = useState<Dict | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); loadDict().then(setDict, () => setFailed(true)); };
  useEffect(load, []);

  const mine = useMemo(() => {
    const d: Dict = {};
    for (const c of cards) (d[c.meaning_ko] ??= []).push(c.expression);
    return d;
  }, [cards]);
  const hits = useMemo(() => search(q, dict ?? {}, mine), [q, dict, mine]);

  return (
    <section>
      <h2>한글 → 영어</h2>
      <input type="search" lang="ko" autoFocus placeholder="한글로 입력 (예: 균열, 조이다)" aria-label="한글 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      {!dict && !failed && <p className="muted">사전을 불러오는 중…</p>}
      {failed && <div className="notice error">일반 사전을 불러오지 못했습니다. <button onClick={load}>다시 시도</button></div>}
      {q && !/[가-힣]/.test(q) && <p className="muted">한글로 입력해 주십시오.</p>}
      {dict && /[가-힣]/.test(q) && !hits.length && <p className="muted">사전에 없는 말입니다. 더 짧거나 비슷한 말로 찾아 주십시오.</p>}
      <ul className="cards">
        {hits.map((h) => (
          <li key={h.source + h.ko}>
            <p><b>{h.ko}</b> <small className="muted">{h.source}</small></p>
            <div className="row">{expressions(h.en).map((x) => <button key={x} lang="en" onClick={() => onPick(x, h.ko)}>{x}</button>)}</div>
          </li>
        ))}
      </ul>
      <p className="muted">영어 표현을 누르면 새 카드에 입력됩니다. 일반 사전은 공개 사전(kengdic, MPL 2.0)이라 오류가 있을 수 있으므로 확인해 사용하십시오. <a href="./dict/README.txt" target="_blank" rel="noreferrer">출처</a></p>
    </section>
  );
}
