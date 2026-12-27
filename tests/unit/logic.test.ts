import { describe, expect, it } from "vitest";
import { buildAlignment, containsExpression, itemsForRange, remapAlignment, segmentize, validateAlignment } from "../../supabase/functions/_shared/alignment";
import { checkRequest, extractModelJson, toAnalysis } from "../../supabase/functions/_shared/analysis";
import { fixture } from "./fixture";

const en = "Investigators ruled out a mechanical failure.";
const ko = "조사관들은 기계적 결함을 배제했다.";
const req = { mode: "analyze" as const, expression: "rule out", sentence: en };

describe("정렬", () => {
  const { items } = buildAlignment(en, ko, fixture.alignment_context);
  it("어순이 달라도 뜻이 같은 구간을 연결한다", () => {
    const target = items.find((i) => i.is_target)!;
    expect(en.slice(target.en[0].start, target.en[0].end)).toBe("ruled out");
    expect(ko.slice(target.ko[0].start, target.ko[0].end)).toBe("배제했다");
    expect(target.ko[0].start).toBeGreaterThan(items[2].ko[0].start); // 영어와 반대 순서
  });
  it("문장에 없는 인용구는 버린다", () => {
    expect(buildAlignment(en, ko, [{ en: [{ quote: "zzz", occurrence: 1 }], ko: [{ quote: "배제", occurrence: 1 }], is_target: true, note: "" }])).toEqual({ items: [], dropped: 1 });
  });
  it("오프셋 경계를 검증한다", () => {
    expect(validateAlignment(en, ko, items)).toEqual([]);
    for (const bad of [{ start: -1, end: 3 }, { start: 0, end: 999 }, { start: 5, end: 5 }]) {
      expect(validateAlignment(en, ko, [{ en: [bad], ko: [{ start: 0, end: 2 }], is_target: false }]).length).toBe(1);
    }
  });
  it("조각을 합치면 원문이 되고 선택 범위를 찾는다", () => {
    expect(segmentize(en, items, "en").map((s) => s.text).join("")).toBe(en);
    expect(itemsForRange(items, "en", 16, 18)).toEqual([1]);
    expect(itemsForRange(items, "ko", 0, ko.length)).toEqual([0, 1, 2]);
  });
  it("문장을 고치면 위치를 옮기고 사라진 연결은 제거한다", () => {
    const moved = remapAlignment(en, "Today, " + en, ko, ko, items);
    expect(moved).toHaveLength(3);
    expect(moved[1].en[0].start).toBe(items[1].en[0].start + 7);
    expect(remapAlignment(en, en.replace("ruled out", "excluded"), ko, ko, items)).toHaveLength(2);
  });
});

describe("대상 표현 확인", () => {
  it("활용형과 분리 구동사를 허용한다", () => {
    expect(containsExpression(en, "rule out")).toBe(true);
    expect(containsExpression("They ruled it out.", "rule out")).toBe(true);
    expect(containsExpression("The crew carried out the inspection.", "carry out")).toBe(true);
    expect(containsExpression("He took off the panel.", "take off")).toBe(true);
  });
  it("누락된 표현은 거부한다", () => {
    expect(containsExpression(en, "look into")).toBe(false);
    expect(containsExpression("The catalog is new.", "cat")).toBe(false);
    expect(checkRequest({ mode: "analyze", expression: "look into", sentence: en })).toMatch("찾을 수 없습니다");
    expect(checkRequest({ mode: "analyze", expression: "", sentence: en })).toMatch("입력");
    expect(checkRequest({ mode: "analyze", expression: "rule out", sentence: en + "x".repeat(700) })).toMatch("600자");
  });
});

describe("AI 응답 검증", () => {
  it("정상 응답", () => {
    const r = toAnalysis(req, structuredClone(fixture));
    expect(r.retry).toEqual([]);
    expect(r.analysis.context_sentence_en).toBe(en);
  });
  it("다른 의미·대상 누락·빈 문장은 재시도 사유가 된다", () => {
    expect(toAnalysis(req, { ...fixture, same_meaning: false }).analysis.same_meaning).toBe(false);
    expect(toAnalysis(req, { ...fixture, same_meaning: false }).retry.join()).toMatch("뜻");
    expect(toAnalysis(req, { ...fixture, generated_sentence_en: "The pilot landed safely." }).retry.join()).toMatch("대상 표현");
    expect(toAnalysis(req, { ...fixture, generated_sentence_ko: "" }).retry.join()).toMatch("빈");
  });
  it("여분의 메시지가 있어도 JSON을 찾는다", () => {
    const msg = (text: string) => ({ type: "message", content: [{ type: "output_text", text }] });
    expect(extractModelJson({ output: [{ type: "reasoning" }, msg("ok"), msg(JSON.stringify(fixture))] })).toEqual(fixture);
    expect(extractModelJson({ output: [msg("{}")] })).toBeNull();
  });
});
