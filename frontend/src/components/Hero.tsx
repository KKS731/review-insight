import type { AspectStat, DatasetInfo, Overview, Product } from "../api";
import { num, pct, per100 } from "../format";

const ym = (d: string) => d.slice(0, 7).replace("-", ".");

export function Hero({ ds, product, overview, aspects }: {
  ds: DatasetInfo;
  product: Product | null;
  overview: Overview | null;
  aspects: AspectStat[] | null;
}) {
  if (!overview) return <section className="hero" id="overview" aria-busy />;

  const top = aspects ? [...aspects].sort((a, b) => b.complaint_rate - a.complaint_rate)[0] : null;
  const dist = overview.rating_distribution;
  const distMax = dist ? Math.max(...Object.values(dist)) : 0;
  const share = overview.sentiment_share;

  return (
    <section className="hero" id="overview">
      <div className="hero-head">
        <h1>{product ? product.short_name : ds.name}</h1>
        <p className="hero-meta tnum">
          {product && <span className="hero-title" title={product.title}>{product.title}</span>}
          {overview.date_range && <span>{ym(overview.date_range[0])} – {ym(overview.date_range[1])}</span>}
          <span>{overview.label_source === "rating" ? "按星级区分好评与差评" : "好评与差评由模型判断"}</span>
        </p>
      </div>

      <div className="hero-body fade-swap" key={product?.id ?? "all"}>
        <dl className="stats">
          <div>
            <dt>评论</dt>
            <dd className="tnum">{num(overview.reviews)}</dd>
          </div>
          {overview.avg_rating !== null && (
            <div>
              <dt>平均星级</dt>
              <dd className="tnum">{overview.avg_rating.toFixed(2)}<span className="star-glyph" aria-hidden>★</span></dd>
            </div>
          )}
          <div>
            <dt>差评率</dt>
            <dd className="tnum tone-neg">{pct(share.neg)}</dd>
          </div>
          {top && top.complaint_rate > 0 && (
            <div>
              <dt>吐槽最多</dt>
              <dd>
                {top.name.split(" / ")[0]}
                <small className="tnum">{per100(top.complaint_rate)}%</small>
              </dd>
            </div>
          )}
          {overview.rating_text_mismatch > 0 && (
            <div>
              <dt>星级与内容矛盾</dt>
              <dd className="tnum">{num(overview.rating_text_mismatch)}</dd>
            </div>
          )}
        </dl>

        {dist && (
          <div className="rating-dist" aria-label="星级分布">
            {(["5", "4", "3", "2", "1"] as const).map((s, i) => (
              <div className="dist-row" key={s}>
                <span className="dist-label tnum">{s}★</span>
                <span className="dist-track">
                  <span
                    className="dist-fill grow-x"
                    style={{ transform: `scaleX(${dist[s] / distMax})`, "--d": `${120 + i * 50}ms` } as React.CSSProperties}
                  />
                </span>
                <span className="dist-val tnum">{pct(dist[s] / overview.reviews)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
