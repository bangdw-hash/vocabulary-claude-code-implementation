// 로컬 Supabase 대상. 실행 전: npx supabase start, 모의 OpenAI 서버, functions serve (README 참고)
import { createClient, FunctionsHttpError, SupabaseClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { beforeAll, describe, expect, it } from "vitest";

const env = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const client = () => createClient(env.API_URL, env.PUBLISHABLE_KEY, { auth: { persistSession: false } });

async function user(name: string) {
  const c = client();
  const { error } = await c.auth.signUp({ email: `${name}-${Date.now()}@example.test`, password: "test-password-123" });
  if (error) throw error;
  return c;
}
/** 같은 계정의 두 번째 기기 */
async function secondDevice(c: SupabaseClient) {
  const email = (await c.auth.getUser()).data.user!.email!;
  const d = client();
  await d.auth.signInWithPassword({ email, password: "test-password-123" });
  return d;
}
const card = { expression: "rule out", lemma: "rule out", part_of_speech: "구동사", meaning_ko: "배제하다", source_title: "", source_url: "", tags: ["항공"], warnings: [] };
const sentences = [
  { kind: "context", en: "They ruled out fire.", ko: "화재를 배제했다.", en_origin: "source", ko_origin: "ai", alignment: [] },
  { kind: "generated", en: "We can rule out rain.", ko: "비는 배제할 수 있다.", en_origin: "ai", ko_origin: "ai", alignment: [] },
];
const save = (c: SupabaseClient, p = {}, s = sentences) => c.rpc("vocab_save_card", { p_card: { ...card, ...p }, p_sentences: s });
const invoke = async (c: SupabaseClient, body: object) => {
  const { data, error } = await c.functions.invoke("analyze", { body });
  if (error instanceof FunctionsHttpError) return { status: error.context.status, data: await error.context.json() };
  return { status: error ? 0 : 200, data };
};
const body = { mode: "analyze", expression: "rule out", sentence: "Investigators ruled out a mechanical failure." };

let a: SupabaseClient, b: SupabaseClient, id: string;
beforeAll(async () => { a = await user("a"); b = await user("b"); });

describe("저장·수정·삭제와 RLS", () => {
  it("카드와 두 문장을 저장한다", async () => {
    const r = await save(a);
    expect(r.error).toBeNull();
    id = r.data;
    expect((await a.from("vocab_sentences").select("*").eq("card_id", id)).data).toHaveLength(2);
  });
  it("문장이 2개가 아니거나 비어 있으면 거부하고 카드도 남기지 않는다", async () => {
    const before = (await a.from("vocab_cards").select("id")).data!.length;
    expect((await save(a, {}, [sentences[0]])).error).not.toBeNull();
    expect((await save(a, {}, [sentences[0], { ...sentences[1], ko: " " }])).error).not.toBeNull();
    expect((await a.from("vocab_cards").select("id")).data).toHaveLength(before);
  });
  it("다른 사용자는 읽기·수정·삭제·삽입할 수 없다", async () => {
    for (const t of ["vocab_cards", "vocab_sentences", "vocab_review_events"]) expect((await b.from(t).select("*")).data).toEqual([]);
    expect((await b.from("vocab_cards").update({ meaning_ko: "x" }).eq("id", id).select()).data).toEqual([]);
    expect((await b.from("vocab_cards").delete().eq("id", id).select()).data).toEqual([]);
    expect((await b.from("vocab_sentences").delete().eq("card_id", id).select()).data).toEqual([]);
    expect((await save(b, { id })).error).not.toBeNull();
    expect((await b.rpc("vocab_review_card", { p_card: id, p_result: "again" })).error).not.toBeNull();
    const uid = (await a.auth.getUser()).data.user!.id;
    expect((await b.from("vocab_cards").insert({ ...card, user_id: uid })).error).not.toBeNull();
    expect((await b.from("vocab_sentences").insert({ ...sentences[0], card_id: id })).error).not.toBeNull();
    expect((await a.from("vocab_cards").select("meaning_ko").eq("id", id).single()).data!.meaning_ko).toBe("배제하다");
  });
  it("익명 사용자는 접근할 수 없다", async () => {
    const anon = client();
    expect((await anon.from("vocab_cards").select("*")).error).not.toBeNull();
    expect((await save(anon)).error).not.toBeNull();
    expect((await invoke(anon, body)).status).toBe(401);
  });
  it("사용량 기록은 직접 지울 수 없다", async () => {
    expect((await a.from("vocab_ai_usage").delete().gte("id", 0)).error).not.toBeNull();
  });
});

describe("기기 간 동기화·복습", () => {
  it("다른 기기의 수정이 실시간으로 전달되고, 오래된 화면의 덮어쓰기는 거부한다", async () => {
    const d = await secondDevice(a);
    const old = (await d.from("vocab_cards").select("updated_at").eq("id", id).single()).data!.updated_at;
    await d.realtime.setAuth();
    let got: (v: unknown) => void;
    const event = new Promise((r) => (got = r));
    await new Promise<void>((ready) => d.channel("t")
      .on("system", {}, (m) => m.status === "ok" && ready())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "vocab_cards" }, (p) => got(p.new))
      .subscribe());
    expect((await save(a, { id, meaning_ko: "제외하다", expected_updated_at: old })).error).toBeNull();
    expect(await event).toMatchObject({ meaning_ko: "제외하다" });
    expect((await save(d, { id, expected_updated_at: old })).error?.message).toMatch("다른 기기");
    await d.removeAllChannels();
  }, 30_000);
  it("복습 결과와 다음 시점을 저장한다", async () => {
    expect((await a.rpc("vocab_review_card", { p_card: id, p_result: "remembered" })).error).toBeNull();
    const d = await secondDevice(a);
    const c = (await d.from("vocab_cards").select("box,due_at").eq("id", id).single()).data!;
    expect(c.box).toBe(1);
    expect(new Date(c.due_at).getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    await d.rpc("vocab_review_card", { p_card: id, p_result: "again" });
    expect((await a.from("vocab_cards").select("box").eq("id", id).single()).data!.box).toBe(0);
    expect((await a.from("vocab_review_events").select("*")).data).toHaveLength(2);
  });
  it("삭제하면 문장과 복습 기록도 지워지고 다른 기기에도 반영된다", async () => {
    const d = await secondDevice(a);
    await a.from("vocab_cards").delete().eq("id", id);
    expect((await d.from("vocab_cards").select("*").eq("id", id)).data).toEqual([]);
    expect((await d.from("vocab_sentences").select("*").eq("card_id", id)).data).toEqual([]);
    expect((await d.from("vocab_review_events").select("*")).data).toEqual([]);
  });
});

describe("Edge Function", () => {
  it("분석 결과를 반환하고 다른 의미는 표시한다", async () => {
    const c = await user("fn");
    const ok = await invoke(c, body);
    expect(ok.status).toBe(200);
    expect(ok.data.alignment_context.some((x: { is_target: boolean }) => x.is_target)).toBe(true);
    const bad = await invoke(c, { ...body, sentence: body.sentence + " MISMATCH" });
    expect(bad.data.same_meaning).toBe(false);
    expect((await invoke(c, { ...body, expression: "look into" })).status).toBe(400);
  }, 30_000);
  it("분당 10회를 넘으면 차단한다", async () => {
    const c = await user("rate");
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await invoke(c, body)).status);
    expect(codes).toEqual([...Array(10).fill(200), 429]);
  }, 60_000);
});
