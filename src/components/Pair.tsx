import { useEffect, useRef, useState } from "react";
import { itemsForRange, narrowestItem, segmentize, Side } from "../../supabase/functions/_shared/alignment";
import type { SentenceRow } from "../lib/data";

/** 영어 문장과 해석 한 쌍. 클릭·터치·드래그한 구간의 대응 구간을 함께 강조한다. */
export function Pair({ row }: { row: SentenceRow }) {
  const [active, setActive] = useState<number[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const items = row.alignment;

  useEffect(() => {
    // 드래그(PC)와 길게 눌러 선택(모바일)은 모두 selectionchange로 들어온다.
    const onSelect = () => {
      const sel = document.getSelection();
      if (!sel || sel.isCollapsed || !box.current) return;
      const range = sel.getRangeAt(0);
      for (const line of box.current.querySelectorAll<HTMLElement>("[data-side]")) {
        if (!range.intersectsNode(line)) continue;
        const offset = (node: Node, inner: number, fallback: number) => {
          if (!line.contains(node)) return fallback;
          const head = document.createRange();
          head.selectNodeContents(line);
          head.setEnd(node, inner);
          return head.toString().length;
        };
        const side = line.dataset.side as Side;
        const start = offset(range.startContainer, range.startOffset, 0);
        const end = offset(range.endContainer, range.endOffset, line.textContent!.length);
        if (end > start) setActive(itemsForRange(items, side, start, end));
        return;
      }
    };
    document.addEventListener("selectionchange", onSelect);
    return () => document.removeEventListener("selectionchange", onSelect);
  }, [items]);

  useEffect(() => setActive([]), [row.en, row.ko]);

  const line = (side: Side) => (
    <p className={side} data-side={side} lang={side}>
      {segmentize(row[side], items, side).map((seg) => {
        if (!seg.items.length) return <span key={seg.start}>{seg.text}</span>;
        const target = seg.items.some((i) => items[i].is_target);
        const on = seg.items.some((i) => active.includes(i));
        return (
          <span
            key={seg.start}
            className={["seg", target && "target", on && "on"].filter(Boolean).join(" ")}
            title={seg.items.map((i) => items[i].note).filter(Boolean).join(", ") || undefined}
            onClick={() => {
              if (!document.getSelection()?.isCollapsed) return;
              const next = narrowestItem(items, side, seg.items);
              setActive((cur) => (cur.join() === next.join() ? [] : next));
            }}
          >
            {seg.text}
          </span>
        );
      })}
    </p>
  );

  return (
    <div className="pair" ref={box}>
      <span className={`origin ${row.kind}`}>
        {row.kind === "context" ? "현장 문장" : row.en_origin === "ai" ? "AI 생성 예문 (기사 인용 아님)" : "직접 작성 예문"}
      </span>
      {line("en")}
      {line("ko")}
      {!items.length && <small className="muted">영한 연결 정보가 없습니다. 카드 수정에서 'AI 연결·검토'를 실행해 주십시오.</small>}
    </div>
  );
}
