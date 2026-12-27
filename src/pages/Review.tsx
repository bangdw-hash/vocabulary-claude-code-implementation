import { useState } from "react";
import { Pair } from "../components/Pair";
import { Card, reviewCard, sentenceOf } from "../lib/data";

/** 대상 표현 구간을 빈칸으로 바꾼다. */
function blank(card: Card) {
  const s = sentenceOf(card, "context");
  const spans = s.alignment.filter((a) => a.is_target).flatMap((a) => a.en).sort((a, b) => b.start - a.start);
  if (!spans.length) {
    // 직접 입력한 카드는 문장에서 표현을 그대로 찾는다.
    const at = s.en.toLowerCase().indexOf(card.expression.trim().toLowerCase());
    if (at >= 0) spans.push({ start: at, end: at + card.expression.trim().length });
  }
  if (!spans.length) return null;
  const answer = [...spans].reverse().map((x) => s.en.slice(x.start, x.end)).join(" ");
  const text = spans.reduce((t, x) => t.slice(0, x.start) + "_____" + t.slice(x.end), s.en);
  return { text, answer };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function Review({ cards, onReviewed }: { cards: Card[]; onReviewed: () => Promise<void> }) {
  // 시작할 때의 복습 대상을 고정해 도중에 목록이 바뀌지 않게 한다.
  const [queue, setQueue] = useState(() => cards.filter((c) => new Date(c.due_at) <= new Date()).map((c) => c.id));
  const [mode, setMode] = useState<"card" | "cloze">("card");
  const [shown, setShown] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const card = cards.find((c) => c.id === queue[0]);
  const next = () => { setQueue((q) => q.slice(1)); setShown(false); setTyped(""); };

  if (!queue.length) {
    return (
      <section>
        <p>지금 복습할 카드가 없습니다.</p>
        {cards.length > 0 && <button onClick={() => setQueue(cards.map((c) => c.id))}>전체 카드 연습</button>}
      </section>
    );
  }
  if (!card) return <section><button onClick={next}>삭제된 카드입니다. 다음으로</button></section>;

  const cloze = mode === "cloze" ? blank(card) : null;

  async function answer(result: "remembered" | "again") {
    setBusy(true);
    setError("");
    try {
      await reviewCard(card!.id, result);
      next();
      await onReviewed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="row">
        <span className="muted">남은 카드 {queue.length}</span>
        <button aria-pressed={mode === "card"} onClick={() => setMode("card")}>플래시카드</button>
        <button aria-pressed={mode === "cloze"} onClick={() => setMode("cloze")}>빈칸 테스트</button>
      </div>
      <div className="flash">
        {cloze ? (
          <>
            <p className="en">{cloze.text}</p>
            <p className="muted">{card.meaning_ko}</p>
            {!shown && (
              <form onSubmit={(e) => { e.preventDefault(); setShown(true); }}>
                <input aria-label="빈칸 답" autoCapitalize="none" autoCorrect="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </form>
            )}
            {shown && <p><b>{norm(typed) === norm(cloze.answer) ? "정답" : "정답 확인"}: {cloze.answer}</b></p>}
          </>
        ) : (
          <>
            <h2>{card.expression}</h2>
            {mode === "cloze" && <p className="muted">연결 정보가 없어 빈칸을 만들 수 없습니다.</p>}
          </>
        )}
      </div>
      {!shown ? (
        <button className="primary big" onClick={() => setShown(true)}>답 보기</button>
      ) : (
        <>
          <p><b>{card.expression}</b> : {card.meaning_ko}</p>
          <Pair key={card.id + "c"} row={sentenceOf(card, "context")} />
          <Pair key={card.id + "g"} row={sentenceOf(card, "generated")} />
          <div className="row">
            <button className="big" disabled={busy} onClick={() => answer("again")}>다시 보기</button>
            <button className="primary big" disabled={busy} onClick={() => answer("remembered")}>기억함</button>
          </div>
        </>
      )}
      {error && <div className="notice error">{error}</div>}
    </section>
  );
}
