import type { Label } from "../api";

/** 按区间把命中的词包进 <mark>，高亮底色出现时从左往右扫过。 */
export function Marked({ text, spans, tone, delay = 0 }: { text: string; spans: [number, number][]; tone: Label; delay?: number }) {
  const parts: React.ReactNode[] = [];
  let pos = 0;
  spans.forEach(([s, e], i) => {
    if (s < pos) return;
    if (s > pos) parts.push(text.slice(pos, s));
    parts.push(
      <mark key={i} className={`hl hl-${tone}`} style={{ "--d": `${delay + i * 90}ms` } as React.CSSProperties}>
        {text.slice(s, e)}
      </mark>,
    );
    pos = e;
  });
  if (pos < text.length) parts.push(text.slice(pos));
  return <>{parts}</>;
}

export function Stars({ rating }: { rating: number | null }) {
  if (rating === null) return null;
  const r = Math.round(rating);
  return (
    <span className="stars" aria-label={`${r} 星`} title={`${r} 星`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= r ? "on" : ""} aria-hidden>
          ★
        </span>
      ))}
    </span>
  );
}
