import {
  Analysis, AnalyzeRequest, buildInput, checkRequest, extractModelJson, INSTRUCTIONS, MODEL_SCHEMA, toAnalysis,
} from "../_shared/analysis.ts";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("VOCAB_ALLOWED_ORIGIN") || "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (status: number, code: string, message: string) => reply(status, { error: { code, message } });

async function callModel(input: string) {
  const base = Deno.env.get("VOCAB_OPENAI_BASE_URL") || "https://api.openai.com/v1";
  const res = await fetch(`${base}/responses`, {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("VOCAB_OPENAI_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: Deno.env.get("VOCAB_OPENAI_MODEL") || "gpt-6-luna",
      instructions: INSTRUCTIONS,
      input,
      store: false,
      max_output_tokens: 8000,
      text: { format: { type: "json_schema", name: "vocabulary_card", strict: true, schema: MODEL_SCHEMA } },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    console.error("OpenAI error", res.status, (await res.text()).slice(0, 500));
    throw new Error(`AI 서비스 오류(${res.status})`);
  }
  return extractModelJson(await res.json());
}

async function analyze(req: AnalyzeRequest): Promise<Analysis | "not_found" | null> {
  const input = buildInput(req);
  let best: { analysis: Analysis; retry: string[] } | null = null;
  // 검증 실패 시 1회만 재시도한다.
  for (let attempt = 0; attempt < 2; attempt++) {
    const feedback = best?.retry.length ? `\nFix these problems from your previous answer: ${best.retry.join(" ")}` : "";
    const raw = await callModel(input + feedback);
    if (!raw) continue;
    if (raw.expression_found === false) return "not_found";
    const next = toAnalysis(req, raw);
    if (!best || next.retry.length <= best.retry.length) best = next;
    if (!next.retry.length) break;
  }
  if (!best) return null;
  best.analysis.warnings.push(...best.retry);
  return best.analysis;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return fail(405, "METHOD", "POST만 지원합니다.");

  // 외부 패키지 없이 호출자의 토큰으로 인증과 RPC를 수행한다(RLS 적용).
  const authorization = request.headers.get("Authorization") ?? "";
  const asUser = (path: string, init: RequestInit = {}) =>
    fetch(Deno.env.get("SUPABASE_URL") + path, {
      ...init,
      headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: authorization, "Content-Type": "application/json" },
    });
  const who = await asUser("/auth/v1/user");
  const user = who.ok ? await who.json() : null;
  if (!user?.id) return fail(401, "UNAUTHORIZED", "로그인이 필요합니다.");

  // 계정을 다른 서비스와 공유할 수 있으므로, 허용 목록이 없으면 AI 호출을 막는다.
  const allowed = (Deno.env.get("VOCAB_ALLOWED_EMAILS") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) {
    return fail(503, "AI_NOT_CONFIGURED",
      "AI가 설정되지 않았습니다. Supabase Edge Function 비밀값 VOCAB_ALLOWED_EMAILS를 등록해 주십시오. 등록 전에는 직접 입력하여 저장할 수 있습니다.");
  }
  if (!allowed.includes("*") && !allowed.includes((user.email ?? "").toLowerCase())) {
    return fail(403, "NOT_ALLOWED", "AI 분석이 허용되지 않은 계정입니다.");
  }

  const raw = await request.text();
  if (raw.length > 8000) return fail(413, "TOO_LARGE", "요청이 너무 큽니다.");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, "BAD_JSON", "요청 형식이 올바르지 않습니다.");
  }
  const req = checkRequest(body);
  if (typeof req === "string") return fail(400, "INVALID", req);

  if (!Deno.env.get("VOCAB_OPENAI_API_KEY")) {
    return fail(503, "AI_NOT_CONFIGURED",
      "AI가 설정되지 않았습니다. Supabase Edge Function 비밀값 VOCAB_OPENAI_API_KEY를 등록해 주십시오. 등록 전에는 직접 입력하여 저장할 수 있습니다.");
  }

  const quota = await asUser("/rest/v1/rpc/vocab_consume_ai_quota", { method: "POST", body: "{}" });
  if (!quota.ok) return fail(500, "QUOTA", "사용량 확인에 실패했습니다.");
  if ((await quota.json()) !== true) return fail(429, "RATE_LIMIT", "AI 사용 한도(분당 10회, 하루 100회)를 초과했습니다.");

  try {
    const result = await analyze(req);
    if (result === "not_found") return fail(422, "TARGET_NOT_FOUND", "AI가 현장 문장에서 대상 표현을 확인하지 못했습니다.");
    if (!result) return fail(502, "BAD_AI_OUTPUT", "AI 응답 형식이 올바르지 않습니다. 다시 시도해 주십시오.");
    return reply(200, result);
  } catch (e) {
    console.error(e);
    return fail(502, "AI_ERROR", e instanceof Error ? e.message : "AI 호출에 실패했습니다.");
  }
});
