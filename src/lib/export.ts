import { Card, sentenceOf } from "./data";

export function toCsv(cards: Card[]): string {
  const cell = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // 엑셀 수식 주입 방지
    return `"${s.replace(/"/g, '""')}"`;
  };
  const head = ["표현", "표제어", "품사", "뜻", "현장 문장", "현장 해석", "생성 문장(AI/직접)", "생성 해석", "태그", "출처 제목", "출처 URL", "생성일", "다음 복습"];
  const rows = cards.map((c) => {
    const a = sentenceOf(c, "context");
    const b = sentenceOf(c, "generated");
    return [c.expression, c.lemma, c.part_of_speech, c.meaning_ko, a.en, a.ko, b.en, b.ko, c.tags.join(" "), c.source_title, c.source_url, c.created_at, c.due_at];
  });
  // BOM: 엑셀에서 한글이 깨지지 않게 한다.
  return "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

export function download(name: string, content: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
