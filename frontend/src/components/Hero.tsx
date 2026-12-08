import type { AspectStat, DatasetInfo, Overview, Product } from "../api";
import { monthText, num, pct, per100 } from "../format";

const shortAspect = (name: string) => name.split(" / ")[0];

export function Hero({ ds, product, overview, aspects }: {
  ds: DatasetInfo;
  product: Product | null;
  overview: Overview | null;
  aspects: AspectStat[] | null;
}) {
  if (!overview) return <section className="hero" id="overview" aria-busy />;

  const top = aspects ? [...aspects].sort((a, b) => b.complaint_rate - a.complaint_rate)[0] : null;
  const subject = product ? `${product.short_name} 的 ${num(overview.reviews)} 条评论里` : `${num(overview.reviews)} 条评论里`;
  const dist = overview.rating_distribution;
  const distMax = dist ? Math.max(...Object.values(dist)) : 0;
  const share = overview.sentiment_share;

  return (
    <section className="hero" id="overview">
      <p className="hero-kicker" title={product?.title}>{product ? product.title : ds.products.length > 1 ? "" : ds.products[0]?.title}</p>

      <div className="hero-grid">
        <div key={product?.id ?? "all"} className="hero-copy fade-swap">
          <h1>
            {subject}，{pct(share.neg)} 是差评。
            {top && top.complaint_rate > 0 && (
              <>
                被吐槽最多的是{shortAspect(top.name)}，每 100 条就有 {per100(top.complaint_rate)} 条在说。
              </>
            )}
          </h1>
          <p className="hero-meta">
            {overview.date_range && (
              <span>
                {monthText(overview.date_range[0])}至{monthText(overview.date_range[1])}
              </span>
            )}
            <span>{overview.label_source === "rating" ? "按星级区分好评和差评" : "好评差评由模型根据文字判断"}</span>
            {overview.rating_text_mismatch > 0 && (
              <span>{num(overview.rating_text_mismatch)} 条评论的星级和文字对不上</span>
            )}
          </p>
        </div>

        <div className="hero-figures">
          {dist && (
            <div className="rating-dist" aria-label="星级分布">
              <div className="rating-avg">
                <span className="tnum">{overview.avg_rating?.toFixed(2)}</span>
                <span className="star-glyph" aria-hidden>★</span>
                <small>平均星级</small>
              </div>
              {(["5", "4", "3", "2", "1"] as const).map((s, i) => (
                <div className="dist-row" key={s}>
                  <span className="dist-label">{s} 星</span>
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

          <div className="split" aria-label="好评、中评、差评占比">
            <div className="split-bar">
              <span className="seg seg-pos" style={{ flexGrow: share.pos }} />
              <span className="seg seg-neu" style={{ flexGrow: share.neu }} />
              <span className="seg seg-neg" style={{ flexGrow: share.neg }} />
            </div>
            <div className="split-legend">
              <span><i className="dot-pos" />好评 {pct(share.pos)}</span>
              <span><i className="dot-neu" />中评 {pct(share.neu)}</span>
              <span><i className="dot-neg" />差评 {pct(share.neg)}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
