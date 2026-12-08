import type { ProductSummary } from "../api";
import { num, pct, price } from "../format";

/** 各款商品并排。每一项占 6 行，用 subgrid 让所有商品的同一行对齐。 */
export function Competitors({ items, selected, onSelect }: {
  items: ProductSummary[] | null;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  if (!items) return <div className="competitors" aria-busy />;
  const maxNeg = Math.max(...items.map((p) => p.sentiment_share.neg), 0.01);
  const hasImages = items.some((p) => p.image);

  return (
    <div className={`competitors ${selected ? "has-selection" : ""}`} style={{ "--n": items.length, "--rows": hasImages ? 6 : 5 } as React.CSSProperties}>
      {items.map((p, i) => (
        <button
          key={p.id}
          type="button"
          className={`competitor ${selected === p.id ? "is-selected" : ""}`}
          aria-pressed={selected === p.id}
          onClick={() => onSelect(selected === p.id ? null : p.id)}
          style={{ "--d": `${i * 45}ms` } as React.CSSProperties}
        >
          {hasImages && (
            <span className="competitor-img">
              {p.image ? <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}
            </span>
          )}
          <span className="competitor-name">{p.short_name}</span>
          <span className="competitor-sub tnum">
            {price(p.price) ?? "—"}
            <span>{num(p.reviews)} 条评论</span>
          </span>
          <span className="competitor-rating tnum">
            {p.avg_rating?.toFixed(2) ?? "—"}
            <span className="star-glyph" aria-hidden>★</span>
          </span>
          <span className="neg-track">
            <span className="neg-fill grow-x" style={{ transform: `scaleX(${p.sentiment_share.neg / maxNeg})` }} />
          </span>
          <span className="competitor-neg tnum">差评率 {pct(p.sentiment_share.neg)}</span>
        </button>
      ))}
    </div>
  );
}
