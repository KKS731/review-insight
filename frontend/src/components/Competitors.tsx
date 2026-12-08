import type { ProductSummary } from "../api";
import { num, pct, price } from "../format";

export function Competitors({ items, selected, onSelect }: {
  items: ProductSummary[] | null;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  if (!items) return <div className="competitors" aria-busy />;
  const maxNeg = Math.max(...items.map((p) => p.sentiment_share.neg), 0.01);

  return (
    <div className={`competitors ${selected ? "has-selection" : ""}`} style={{ "--n": items.length } as React.CSSProperties}>
      {items.map((p, i) => (
        <button
          key={p.id}
          type="button"
          className={`competitor ${selected === p.id ? "is-selected" : ""}`}
          aria-pressed={selected === p.id}
          onClick={() => onSelect(selected === p.id ? null : p.id)}
          style={{ "--d": `${i * 45}ms` } as React.CSSProperties}
        >
          <span className="competitor-img">
            {p.image ? <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}
          </span>
          <span className="competitor-name">{p.short_name}</span>
          <span className="competitor-sub">
            {price(p.price) ?? "价格未公开"}
            <span className="tnum">{num(p.reviews)} 条评论</span>
          </span>
          <span className="competitor-rating tnum">
            {p.avg_rating?.toFixed(2) ?? "—"}
            <span className="star-glyph" aria-hidden>★</span>
          </span>
          <span className="competitor-neg">
            <span className="neg-track">
              <span className="neg-fill grow-x" style={{ transform: `scaleX(${p.sentiment_share.neg / maxNeg})` }} />
            </span>
            <span className="tnum">差评 {pct(p.sentiment_share.neg)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
