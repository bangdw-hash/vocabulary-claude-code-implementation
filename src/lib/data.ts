import { createClient, FunctionsHttpError } from "@supabase/supabase-js";
import type { AlignmentItem } from "../../supabase/functions/_shared/alignment";
import type { Analysis, AnalyzeRequest } from "../../supabase/functions/_shared/analysis";
import { localDelete, localList, localReview, localSave } from "./local";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const configured = Boolean(url && key);
// 브라우저에는 공개 키만 사용한다.
export const supabase = createClient(url || "http://localhost:54321", key || "not-configured");

const signedIn = async () => Boolean((await supabase.auth.getSession()).data.session);

export type Kind = "context" | "generated";
export type SentenceRow = {
  kind: Kind;
  en: string;
  ko: string;
  en_origin: "source" | "ai" | "user";
  ko_origin: "ai" | "user";
  alignment: AlignmentItem[];
};
export type Card = {
  id: string;
  expression: string;
  lemma: string;
  part_of_speech: string;
  meaning_ko: string;
  source_title: string;
  source_url: string;
  tags: string[];
  warnings: string[];
  box: number;
  due_at: string;
  last_reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  sentences: SentenceRow[];
};

export const sentenceOf = (card: Card, kind: Kind) => card.sentences.find((s) => s.kind === kind)!;

export async function listCards(): Promise<Card[]> {
  if (!(await signedIn())) return localList();
  const all: Card[] = [];
  // PostgREST 기본 상한(1000건)을 넘어도 모두 읽는다.
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase
      .from("vocab_cards")
      .select("*, sentences:vocab_sentences(kind,en,ko,en_origin,ko_origin,alignment)")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + 499);
    if (error) throw new Error(error.message);
    all.push(...(data as unknown as Card[]));
    if (data.length < 500) return all;
  }
}

export type CardInput = Pick<Card, "expression" | "lemma" | "part_of_speech" | "meaning_ko" | "source_title" | "source_url" | "tags" | "warnings"> & {
  id?: string;
  expected_updated_at?: string;
};

export async function saveCard(card: CardInput, sentences: SentenceRow[]): Promise<string> {
  if (!(await signedIn())) return localSave(card, sentences);
  const { data, error } = await supabase.rpc("vocab_save_card", { p_card: card, p_sentences: sentences });
  if (error) throw new Error(error.message.replace(/^vocab: /, ""));
  return data as string;
}

export async function deleteCard(id: string) {
  if (!(await signedIn())) return localDelete(id);
  const { error } = await supabase.from("vocab_cards").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function reviewCard(id: string, result: "remembered" | "again") {
  if (!(await signedIn())) return localReview(id, result);
  const { error } = await supabase.rpc("vocab_review_card", { p_card: id, p_result: result });
  if (error) throw new Error(error.message.replace(/^vocab: /, ""));
}

export async function analyze(req: AnalyzeRequest): Promise<Analysis> {
  if (!(await signedIn())) throw new Error("AI 분석은 아직 사용할 수 없습니다. 뜻·문장·해석을 직접 입력해 주십시오.");
  const { data, error } = await supabase.functions.invoke("analyze", { body: req });
  if (!error) return data as Analysis;
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    throw new Error(body?.error?.message ?? `AI 분석에 실패했습니다(${error.context.status}).`);
  }
  throw new Error("AI 분석 서버에 연결할 수 없습니다. Edge Function 배포 여부와 네트워크를 확인해 주십시오.");
}
