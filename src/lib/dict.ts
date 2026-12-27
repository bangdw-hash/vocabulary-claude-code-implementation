// 한글 → 영어 표현 찾기. 내장 사전만 사용하며 검색어를 밖으로 보내지 않는다.
import aviation from "./aviation.json";

export type Dict = Record<string, string[]>;
export type Hit = { ko: string; en: string[]; source: "내 카드" | "항공정비" | "일반" };

let general: Promise<Dict> | undefined;
export function loadDict(): Promise<Dict> {
  general ??= fetch("./dict/ko-en.json")
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Dict>; })
    .catch((e) => { general = undefined; throw e; });
  return general;
}

/** 사전 뜻풀이를 카드에 넣을 수 있는 표현 단위로 나눈다. */
export function expressions(glosses: string[]): string[] {
  const out = glosses.flatMap((g) => g.replace(/\[[^\]]*\]/g, "").split(/[,;|](?![^()]*\))/))
    .map((s) => s.trim().replace(/^(to|a|an|the) /i, "").replace(/\.$/, ""))
    .filter((s) => /[A-Za-z]/.test(s) && s.length <= 80);
  return [...new Set(out)].slice(0, 12);
}

const squash = (s: string) => s.replace(/\s+/g, "");

/** 일치 > 앞부분 일치 > 포함 순. 같은 순위에서는 내 카드, 항공정비, 일반 순. */
export function search(query: string, dict: Dict, mine: Dict = {}, limit = 30): Hit[] {
  const q = squash(query);
  if (!/[가-힣]/.test(q)) return [];
  const found: { hit: Hit; rank: number; length: number }[] = [];
  const sources: [Hit["source"], Dict][] = [["내 카드", mine], ["항공정비", aviation as Dict], ["일반", dict]];
  sources.forEach(([source, d]) => {
    for (const ko in d) {
      const k = squash(ko);
      const match = k === q || k === q + "하다" ? 0 : k.startsWith(q) ? 1 : q.length > 1 && k.includes(q) ? 2 : -1;
      if (match >= 0) found.push({ hit: { ko, en: d[ko], source }, rank: match, length: k.length });
    }
  });
  return found.sort((a, b) => a.rank - b.rank || (a.rank ? a.length - b.length : 0)).slice(0, limit).map((f) => f.hit);
}
