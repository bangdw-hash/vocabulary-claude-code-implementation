// 로그인하지 않으면 카드를 이 기기(브라우저 저장소)에만 저장한다. 서버로 보내지 않는다.
import type { Card, CardInput, SentenceRow } from "./data";

const KEY = "vocab-local-cards";
// supabase/migrations 의 vocab_next_review 와 같은 복습 간격(분)
const WAIT_MIN = [10, 1440, 4320, 10080, 20160, 43200, 86400];

export function localList(): Card[] {
  return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Card[];
}
const write = (cards: Card[]) => localStorage.setItem(KEY, JSON.stringify(cards));

export function localSave({ id, expected_updated_at: _, ...input }: CardInput, sentences: SentenceRow[]): string {
  const cards = localList();
  const now = new Date().toISOString();
  const fields = { ...input, expression: input.expression.trim(), lemma: input.lemma.trim(), meaning_ko: input.meaning_ko.trim(), sentences, updated_at: now };
  const i = cards.findIndex((c) => c.id === id);
  if (id && i < 0) throw new Error("삭제된 카드입니다.");
  if (i >= 0) cards[i] = { ...cards[i], ...fields };
  else cards.unshift({ ...fields, id: (id = crypto.randomUUID()), box: 0, due_at: now, last_reviewed_at: null, created_at: now });
  write(cards);
  return id!;
}

export const localDelete = (id: string) => write(localList().filter((c) => c.id !== id));

export function localReview(id: string, result: "remembered" | "again") {
  const cards = localList();
  const card = cards.find((c) => c.id === id);
  if (!card) throw new Error("카드를 찾을 수 없습니다.");
  card.box = result === "remembered" ? Math.min(card.box + 1, WAIT_MIN.length - 1) : 0;
  card.due_at = new Date(Date.now() + WAIT_MIN[card.box] * 60000).toISOString();
  card.last_reviewed_at = new Date().toISOString();
  write(cards);
}

/** 내보낸 JSON 백업을 합친다. 같은 id 는 백업 내용으로 바꾼다. 추가·갱신 건수를 돌려준다. */
export function localImport(json: string): number {
  const list = JSON.parse(json) as Card[];
  const ok = Array.isArray(list) && list.every((c) =>
    typeof c?.id === "string" && typeof c.expression === "string" && Array.isArray(c.tags) && Array.isArray(c.warnings) &&
    ["context", "generated"].every((k) => c.sentences?.some((s) => s.kind === k && typeof s.en === "string" && Array.isArray(s.alignment))));
  if (!ok) throw new Error("이 앱에서 내보낸 JSON 파일이 아닙니다.");
  const ids = new Set(list.map((c) => c.id));
  write([...list, ...localList().filter((c) => !ids.has(c.id))]);
  return list.length;
}
