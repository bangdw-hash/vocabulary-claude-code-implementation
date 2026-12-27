// 테스트 전용 고정 응답
const q = (quote: string, occurrence = 1) => ({ quote, occurrence });
const item = (en: string[], ko: string[], is_target = false) => ({ en: en.map((x) => q(x)), ko: ko.map((x) => q(x)), is_target, note: "" });

export const fixture = {
  expression_found: true,
  lemma: "rule out",
  part_of_speech: "구동사",
  meaning_ko: "(가능성을) 배제하다",
  context_sentence_ko: "조사관들은 기계적 결함을 배제했다.",
  generated_sentence_en: "The doctor ruled out an allergic reaction after reviewing the test results.",
  generated_sentence_ko: "의사는 검사 결과를 검토한 뒤 알레르기 반응을 배제했다.",
  same_meaning: true,
  alignment_context: [item(["Investigators"], ["조사관들"]), item(["ruled out"], ["배제했다"], true), item(["mechanical failure"], ["기계적 결함"])],
  alignment_generated: [item(["The doctor"], ["의사"]), item(["ruled out"], ["배제했다"], true), item(["an allergic reaction"], ["알레르기 반응"]), item(["after reviewing the test results"], ["검사 결과를 검토한 뒤"])],
  warnings: [],
};

