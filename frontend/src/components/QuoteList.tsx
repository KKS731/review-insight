import type { Example, Label } from "../api";
import { num } from "../format";
import { Marked, Stars } from "./Marked";

export function QuoteList({ items, tone, showProduct, empty }: {
  items: Example[];
  tone: Label;
  showProduct: boolean;
  empty: string;
}) {
  if (!items.length) return <p className="quiet">{empty}</p>;
  return (
    <ol className="quotes">
      {items.map((e, i) => (
        <li key={e.rid} className="quote" style={{ "--d": `${i * 60}ms` } as React.CSSProperties}>
          <blockquote>
            <p>
              <Marked text={e.sentence} spans={e.highlights} tone={tone} delay={200 + i * 60} />
            </p>
          </blockquote>
          <p className="quote-meta">
            <Stars rating={e.rating} />
            {showProduct && <span>{e.product}</span>}
            {e.date && <span className="tnum">{e.date}</span>}
            {e.helpful_votes > 0 && <span className="tnum">{num(e.helpful_votes)} 人觉得有用</span>}
            {e.verified_purchase && <span>已验证购买</span>}
          </p>
        </li>
      ))}
    </ol>
  );
}
