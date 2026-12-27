// 브라우저와 Edge Function이 함께 쓰는 순수 로직. 오프셋은 JS 문자열(UTF-16) 기준, end는 미포함.

export type Span = { start: number; end: number };
export type AlignmentItem = { en: Span[]; ko: Span[]; is_target: boolean; note?: string };
export type Side = "en" | "ko";

export type QuoteRef = { quote: string; occurrence: number };
export type ModelAlignmentItem = { en: QuoteRef[]; ko: QuoteRef[]; is_target: boolean; note: string };

export function findQuote(text: string, ref: QuoteRef): Span | null {
  if (!ref.quote) return null;
  let from = 0;
  for (let n = 1; ; n++) {
    const at = text.indexOf(ref.quote, from);
    if (at < 0) return null;
    if (n === Math.max(1, ref.occurrence)) return { start: at, end: at + ref.quote.length };
    from = at + 1;
  }
}

/** AI가 돌려준 인용구를 실제 문장 오프셋으로 변환한다. 문장에 없는 인용구가 있는 항목은 버린다. */
export function buildAlignment(en: string, ko: string, items: ModelAlignmentItem[]) {
  const out: AlignmentItem[] = [];
  let dropped = 0;
  for (const item of items) {
    const e = item.en.map((r) => findQuote(en, r));
    const k = item.ko.map((r) => findQuote(ko, r));
    if (!e.length || !k.length || e.includes(null) || k.includes(null)) {
      dropped++;
      continue;
    }
    out.push({ en: e as Span[], ko: k as Span[], is_target: item.is_target, ...(item.note ? { note: item.note } : {}) });
  }
  return { items: out, dropped };
}

export function validateAlignment(en: string, ko: string, items: AlignmentItem[]): string[] {
  const errors: string[] = [];
  const ok = (text: string, s: Span) =>
    Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end <= text.length && s.start < s.end &&
    text.slice(s.start, s.end).trim().length > 0;
  items.forEach((item, i) => {
    if (!item.en.length || !item.ko.length) errors.push(`${i + 1}번 연결: 영어 또는 한국어 구간이 없습니다.`);
    if (!item.en.every((s) => ok(en, s))) errors.push(`${i + 1}번 연결: 영어 구간이 문장 범위를 벗어났습니다.`);
    if (!item.ko.every((s) => ok(ko, s))) errors.push(`${i + 1}번 연결: 한국어 구간이 문장 범위를 벗어났습니다.`);
  });
  return errors;
}

export const hasTarget = (items: AlignmentItem[]) => items.some((i) => i.is_target);

/** 문장을 고친 뒤에도 같은 문자열이 한 곳에만 남아 있는 연결만 유지한다. */
export function remapAlignment(oldEn: string, newEn: string, oldKo: string, newKo: string, items: AlignmentItem[]) {
  const move = (a: string, b: string, s: Span): Span | null => {
    if (a === b) return s;
    const q = a.slice(s.start, s.end);
    const at = b.indexOf(q);
    if (at < 0 || b.indexOf(q, at + 1) >= 0) return null;
    return { start: at, end: at + q.length };
  };
  const out: AlignmentItem[] = [];
  for (const item of items) {
    const e = item.en.map((s) => move(oldEn, newEn, s));
    const k = item.ko.map((s) => move(oldKo, newKo, s));
    if (!e.includes(null) && !k.includes(null)) out.push({ ...item, en: e as Span[], ko: k as Span[] });
  }
  return out;
}

export type Segment = { start: number; end: number; text: string; items: number[] };

/** 모든 구간 경계에서 문장을 잘라, 각 조각이 어느 연결에 속하는지 표시한다. */
export function segmentize(text: string, items: AlignmentItem[], side: Side): Segment[] {
  const cuts = new Set([0, text.length]);
  items.forEach((i) => i[side].forEach((s) => {
    if (s.start >= 0 && s.end <= text.length) cuts.add(s.start).add(s.end);
  }));
  const points = [...cuts].sort((a, b) => a - b);
  return points.slice(0, -1).map((start, n) => {
    const end = points[n + 1];
    return {
      start, end, text: text.slice(start, end),
      items: items.flatMap((item, idx) => (item[side].some((s) => s.start <= start && s.end >= end) ? [idx] : [])),
    };
  });
}

/** 선택 범위와 겹치는 연결. */
export function itemsForRange(items: AlignmentItem[], side: Side, start: number, end: number): number[] {
  return items.flatMap((item, idx) => (item[side].some((s) => s.start < end && s.end > start) ? [idx] : []));
}

/** 클릭 지점에서는 가장 좁은(구체적인) 연결을 고른다. */
export function narrowestItem(items: AlignmentItem[], side: Side, candidates: number[]): number[] {
  if (candidates.length < 2) return candidates;
  const size = (i: number) => items[i][side].reduce((n, s) => n + s.end - s.start, 0);
  return [candidates.reduce((a, b) => (size(b) < size(a) ? b : a))];
}

const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? [];
const FILLER = new Set(["a", "an", "the", "to", "be", "one's", "someone", "something", "sb", "sth"]);
const IRREGULAR: Record<string, string> = {
  took: "take", taken: "take", gave: "give", given: "give", went: "go", gone: "go", came: "come", got: "get",
  gotten: "get", made: "make", found: "find", brought: "bring", broke: "break", broken: "break", held: "hold",
  kept: "keep", ran: "run", led: "lead", left: "leave", put: "put", set: "set", cut: "cut", was: "be", were: "be",
  wore: "wear", worn: "wear", fell: "fall", fallen: "fall", drew: "draw", drawn: "draw", carried: "carry",
  grew: "grow", grown: "grow", built: "build", sent: "send", spent: "spend", stood: "stand", struck: "strike",
};

function sameWord(sentenceWord: string, target: string) {
  if (sentenceWord === target || IRREGULAR[sentenceWord] === target) return true;
  const stem = target.length > 3 ? target.replace(/(e|y)$/, "") : target;
  if (!sentenceWord.startsWith(stem)) return false;
  return /^(?:|s|es|d|ed|ing|ied|ies|er|ers|y|e|[a-z](?:ed|ing))$/.test(sentenceWord.slice(stem.length));
}

/** 대상 표현이 문장에 있는지 느슨하게 확인한다(활용형·분리 구동사 허용). */
export function containsExpression(sentence: string, expression: string): boolean {
  const exact = expression.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (exact && new RegExp(`(?<![A-Za-z0-9])${exact}(?![A-Za-z0-9])`, "i").test(sentence)) return true;
  const hay = words(sentence);
  const needles = words(expression).filter((w) => !FILLER.has(w));
  if (!needles.length) return false;
  let i = 0;
  for (const needle of needles) {
    while (i < hay.length && !sameWord(hay[i], needle)) i++;
    if (i === hay.length) return false;
    i++;
  }
  return true;
}
