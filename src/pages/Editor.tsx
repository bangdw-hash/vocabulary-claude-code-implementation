import { useState } from "react";
import { AlignmentItem, containsExpression, hasTarget, remapAlignment, validateAlignment } from "../../supabase/functions/_shared/alignment";
import type { Mode } from "../../supabase/functions/_shared/analysis";
import { Pair } from "../components/Pair";
import { analyze, Card, saveCard, SentenceRow, sentenceOf } from "../lib/data";

export type Prefill = { expression?: string; sentence?: string; meaning_ko?: string; source_title?: string; source_url?: string };

type Sentence = { en: string; ko: string; en_origin: SentenceRow["en_origin"]; ko_origin: SentenceRow["ko_origin"]; alignment: AlignmentItem[] };
type Draft = {
  expression: string; lemma: string; part_of_speech: string; meaning_ko: string;
  source_title: string; source_url: string; tags: string; warnings: string[];
  context: Sentence; generated: Sentence; mismatch: boolean;
};

function initial(card?: Card, prefill?: Prefill): Draft {
  if (card) {
    const { kind: _a, ...context } = sentenceOf(card, "context");
    const { kind: _b, ...generated } = sentenceOf(card, "generated");
    return {
      expression: card.expression, lemma: card.lemma, part_of_speech: card.part_of_speech, meaning_ko: card.meaning_ko,
      source_title: card.source_title, source_url: card.source_url, tags: card.tags.join(", "), warnings: card.warnings,
      context, generated, mismatch: false,
    };
  }
  return {
    expression: prefill?.expression ?? "", lemma: "", part_of_speech: "", meaning_ko: prefill?.meaning_ko ?? "",
    source_title: prefill?.source_title ?? "", source_url: prefill?.source_url ?? "", tags: "", warnings: [], mismatch: false,
    context: { en: prefill?.sentence ?? "", ko: "", en_origin: "source", ko_origin: "user", alignment: [] },
    generated: { en: "", ko: "", en_origin: "user", ko_origin: "user", alignment: [] },
  };
}

/** 문장의 단어를 눌러 대상 표현을 고른다. 고른 단어의 바로 옆 단어를 누르면 구로 늘어난다. */
function WordPicker({ sentence, value, onPick }: { sentence: string; value: string; onPick: (v: string) => void }) {
  const [range, setRange] = useState<[number, number] | null>(null);
  const words = [...sentence.matchAll(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)];
  if (!words.length) return null;
  const text = ([a, b]: [number, number]) => sentence.slice(words[a].index, words[b].index + words[b][0].length);
  const current = range && words[range[1]] && text(range) === value ? range : null;
  function tap(i: number) {
    const next: [number, number] = current && i === current[1] + 1 ? [current[0], i] : current && i === current[0] - 1 ? [i, current[1]] : [i, i];
    setRange(next);
    onPick(text(next));
  }
  return (
    <div>
      <small className="muted">문장에서 단어를 눌러 고르십시오. 옆 단어를 이어 누르면 구가 됩니다.</small>
      <div className="words" lang="en">
        {words.map((w, i) => <button type="button" key={w.index} aria-pressed={!!current && i >= current[0] && i <= current[1]} onClick={() => tap(i)}>{w[0]}</button>)}
      </div>
    </div>
  );
}

export function Editor({ card, prefill, cards, onSaved, onCancel, onOpen }: {
  card?: Card; prefill?: Prefill; cards: Card[];
  onSaved: (id: string) => void; onCancel: () => void; onOpen: (id: string) => void;
}) {
  const [d, setD] = useState(() => initial(card, prefill));
  const [baseUpdatedAt] = useState(card?.updated_at);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);

  const set = (patch: Partial<Draft>) => { setD((p) => ({ ...p, ...patch })); setAccepted(false); };

  // 문장을 고치면 그대로 남아 있는 구간의 연결만 유지한다.
  const setText = (kind: "context" | "generated", field: "en" | "ko", value: string) => {
    setAccepted(false);
    setD((p) => {
      const s = p[kind];
      const next = { ...s, [field]: value };
      next.alignment = remapAlignment(s.en, next.en, s.ko, next.ko, s.alignment);
      if (field === "ko") next.ko_origin = "user";
      if (field === "en" && kind === "generated") next.en_origin = "user";
      return { ...p, [kind]: next };
    });
  };

  async function run(mode: Mode) {
    setError("");
    if (!d.expression.trim() || !d.context.en.trim()) return setError("대상 표현과 현장 문장을 입력해 주십시오.");
    if (!containsExpression(d.context.en, d.expression)) return setError("현장 문장에서 대상 표현을 찾을 수 없습니다.");
    setBusy(mode);
    try {
      const r = await analyze({
        mode, expression: d.expression.trim(), sentence: d.context.en.trim(), meaning_ko: d.meaning_ko,
        context_ko: d.context.ko, generated_en: d.generated.en, generated_ko: d.generated.ko,
      });
      setAccepted(false);
      setD((p) => {
        const context: Sentence = { en: r.context_sentence_en, ko: r.context_sentence_ko, en_origin: "source", ko_origin: "ai", alignment: r.alignment_context };
        const generated: Sentence = { en: r.generated_sentence_en, ko: r.generated_sentence_ko, en_origin: "ai", ko_origin: "ai", alignment: r.alignment_generated };
        const base = { ...p, warnings: r.warnings, mismatch: !r.same_meaning };
        if (mode === "analyze") return { ...base, lemma: r.lemma, part_of_speech: r.part_of_speech, meaning_ko: r.meaning_ko, context, generated };
        if (mode === "regenerate") return { ...base, generated };
        return {
          ...base,
          context: { ...p.context, alignment: r.alignment_context },
          generated: { ...p.generated, alignment: r.alignment_generated },
        };
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const c = d.context, g = d.generated;
  const blockers: string[] = [];
  if (!d.expression.trim() || !d.meaning_ko.trim()) blockers.push("대상 표현과 문맥상 뜻을 입력해 주십시오.");
  if (![c.en, c.ko, g.en, g.ko].every((s) => s.trim())) blockers.push("두 영어 문장과 두 해석을 모두 입력해 주십시오.");
  if (d.expression.trim() && c.en.trim() && !containsExpression(c.en, d.expression)) blockers.push("현장 문장에 대상 표현이 없습니다.");
  blockers.push(...validateAlignment(c.en, c.ko, c.alignment), ...validateAlignment(g.en, g.ko, g.alignment));

  const cautions = [...d.warnings];
  if (d.mismatch) cautions.push("생성 문장의 뜻이 현장 문장과 다를 수 있습니다. 문장을 다시 생성하거나 직접 확인해 주십시오.");
  if (g.en.trim() && d.expression.trim() && !containsExpression(g.en, d.expression)) cautions.push("생성 문장에서 대상 표현을 찾지 못했습니다.");
  if (c.en && g.en && (!hasTarget(c.alignment) || !hasTarget(g.alignment))) cautions.push("대상 표현의 영한 연결이 없어 강조가 표시되지 않습니다.");

  const lemma = (d.lemma || d.expression).trim().toLowerCase();
  const same = lemma ? cards.filter((x) => x.id !== card?.id && [x.lemma, x.expression].some((s) => s.toLowerCase() === lemma || s.toLowerCase() === d.expression.trim().toLowerCase())) : [];

  async function save() {
    setError("");
    setBusy("save");
    try {
      const id = await saveCard(
        {
          id: card?.id, expected_updated_at: baseUpdatedAt,
          expression: d.expression, lemma: d.lemma || d.expression, part_of_speech: d.part_of_speech, meaning_ko: d.meaning_ko,
          source_title: d.source_title.trim(), source_url: d.source_url.trim(),
          tags: [...new Set(d.tags.split(",").map((t) => t.trim()).filter(Boolean))],
          warnings: d.warnings,
        },
        [{ kind: "context", ...c }, { kind: "generated", ...g }],
      );
      onSaved(id);
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }

  const area = (label: string, value: string, on: (v: string) => void, rows = 2) => (
    <label>{label}<textarea rows={rows} maxLength={600} value={value} onChange={(e) => on(e.target.value)} /></label>
  );
  const input = (label: string, key: "expression" | "meaning_ko" | "lemma" | "part_of_speech" | "source_title" | "source_url" | "tags", max: number) => (
    <label>{label}<input maxLength={max} value={d[key]} onChange={(e) => set({ [key]: e.target.value })} /></label>
  );

  return (
    <section>
      <h2>{card ? "카드 수정" : "새 카드"}</h2>
      {input("대상 단어·구문 *", "expression", 120)}
      {area("현장 문장 전체 *", c.en, (v) => setText("context", "en", v), 3)}
      {!card && <WordPicker sentence={c.en} value={d.expression} onPick={(v) => set({ expression: v })} />}
      <details>
        <summary>출처·태그 (선택)</summary>
        {input("기사·자료 제목", "source_title", 300)}
        {input("URL", "source_url", 2000)}
        {input("태그 (쉼표로 구분)", "tags", 300)}
      </details>
      <button className="primary" disabled={!!busy} onClick={() => run("analyze")}>{busy === "analyze" ? "분석 중…" : "AI 분석"}</button>

      {same.length > 0 && (
        <div className="notice">
          <b>같은 표제어의 카드가 {same.length}건 있습니다.</b> 저장하면 기존 카드는 그대로 두고 별도 카드로 추가합니다.
          {same.map((x) => (
            <div key={x.id}>
              <button className="link" onClick={() => onOpen(x.id)}>{x.expression} : {x.meaning_ko}</button>
              <small className="muted"> {sentenceOf(x, "context").en}</small>
            </div>
          ))}
        </div>
      )}

      <h3>분석 결과 (직접 수정 가능)</h3>
      {input("문맥상 뜻 *", "meaning_ko", 300)}
      <div className="row">{input("표제어", "lemma", 120)}{input("품사·형태", "part_of_speech", 80)}</div>
      {area("현장 문장 해석 *", c.ko, (v) => setText("context", "ko", v))}
      {area("생성 문장 (다른 맥락) *", g.en, (v) => setText("generated", "en", v))}
      {area("생성 문장 해석 *", g.ko, (v) => setText("generated", "ko", v))}
      <div className="row">
        <button disabled={!!busy || !d.meaning_ko} onClick={() => run("regenerate")}>{busy === "regenerate" ? "생성 중…" : "생성 문장만 다시"}</button>
        <button disabled={!!busy || !d.meaning_ko || !g.en} onClick={() => run("realign")}>{busy === "realign" ? "검토 중…" : "AI 연결·검토"}</button>
      </div>

      {c.ko && c.en && <Pair row={{ kind: "context", ...c }} />}
      {g.ko && g.en && <Pair row={{ kind: "generated", ...g }} />}

      {cautions.length > 0 && (
        <div className="notice warn">
          <b>확인 필요</b>
          <ul>{cautions.map((w, i) => <li key={i}>{w}</li>)}</ul>
          <label className="check"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} /> 위 내용을 확인했으며 그대로 저장합니다.</label>
        </div>
      )}
      {error && <div className="notice error" role="alert">{error}</div>}
      {blockers.length > 0 && <ul className="muted">{blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>}
      <div className="row">
        <button className="primary" disabled={!!busy || blockers.length > 0 || (cautions.length > 0 && !accepted)} onClick={save}>{busy === "save" ? "저장 중…" : "저장"}</button>
        <button onClick={onCancel}>취소</button>
      </div>
    </section>
  );
}
