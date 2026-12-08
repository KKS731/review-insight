import { useCallback, useEffect, useState } from "react";
import { qs, useApi, type AspectStat, type Compare, type DatasetInfo, type Overview, type ProductSummary } from "./api";
import { Advice } from "./components/Advice";
import { Competitors } from "./components/Competitors";
import { Hero } from "./components/Hero";
import { Matrix } from "./components/Matrix";
import { QuoteDrawer, type DrawerTarget } from "./components/QuoteDrawer";
import { Quotes } from "./components/Quotes";
import { Tabs } from "./components/Tabs";
import { TrendChart } from "./components/TrendChart";
import { Words } from "./components/Words";

const SECTIONS = [
  { id: "overview", name: "概况" },
  { id: "products", name: "各款对比" },
  { id: "map", name: "问题出在哪" },
  { id: "quotes", name: "买家原话" },
  { id: "words", name: "用词差异" },
  { id: "trend", name: "评分走势" },
  { id: "advice", name: "选品建议" },
];

export function ReportPage({ ds, llm }: { ds: DatasetInfo; llm: boolean }) {
  const [product, setProduct] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const base = `/api/datasets/${ds.id}`;
  const p = qs({ product });

  const overview = useApi<Overview>(`${base}/overview${p}`);
  const aspects = useApi<AspectStat[]>(`${base}/aspects${p}`);
  const overall = useApi<AspectStat[]>(`${base}/aspects`);
  const products = useApi<ProductSummary[]>(`${base}/products`);
  const compare = useApi<Compare>(`${base}/compare`);

  useEffect(() => { setProduct(null); setDrawer(null); }, [ds.id]);

  const multi = ds.products.length > 1;
  const current = ds.products.find((x) => x.id === product) ?? null;
  const productName = useCallback(
    (id: string | null) => (id ? ds.products.find((x) => x.id === id)?.short_name ?? id : multi ? "全部商品" : ds.products[0]?.short_name ?? ""),
    [ds.products, multi],
  );
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const active = useActiveSection(SECTIONS.map((s) => s.id));
  const sections = multi ? SECTIONS : SECTIONS.filter((s) => s.id !== "products");

  return (
    <div className="report">
      <nav className="toc" aria-label="本页目录">
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} aria-current={active === s.id ? "true" : undefined}
            onClick={(e) => { e.preventDefault(); document.getElementById(s.id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
            {s.name}
          </a>
        ))}
      </nav>

      <div className="report-main">
        {multi && (
          <div className="product-bar">
            <Tabs
              ariaLabel="选择商品"
              value={product ?? "__all"}
              onChange={(v) => setProduct(v === "__all" ? null : v)}
              options={[{ value: "__all", label: "全部商品" }, ...ds.products.map((x) => ({ value: x.id, label: x.short_name, title: x.title }))]}
            />
          </div>
        )}

        <Hero ds={ds} product={current} overview={overview.data} aspects={aspects.data} />

        {multi && (
          <section id="products" className="section">
            <h2>各款对比</h2>
            <Competitors items={products.data} selected={product} onSelect={setProduct} />
          </section>
        )}

        <section id="map" className="section section-wide">
          <h2>问题出在哪</h2>
          <Matrix
            compare={compare.data}
            overall={overall.data}
            selected={product}
            onSelectProduct={setProduct}
            onOpen={(aspect, prod, label) => setDrawer({ aspect, product: prod, label })}
          />
        </section>

        <section id="quotes" className="section">
          <h2>买家原话</h2>
          <Quotes dsId={ds.id} product={product} aspects={aspects.data} />
        </section>

        <section id="words" className="section">
          <h2>差评和好评各说什么</h2>
          <Words dsId={ds.id} product={product} />
        </section>

        <section id="trend" className="section">
          <h2>评分走势</h2>
          {ds.date_range ? (
            <TrendChart dsId={ds.id} products={ds.products} aspects={ds.lexicon.aspects} selected={product} hasRating={ds.has_rating} />
          ) : (
            <p className="quiet">这份数据没有日期，无法看走势。</p>
          )}
        </section>

        <section id="advice" className="section">
          <h2>选品建议</h2>
          <Advice dsId={ds.id} products={ds.products} llm={llm} />
        </section>
      </div>

      <QuoteDrawer dsId={ds.id} target={drawer} productName={productName} onChange={setDrawer} onClose={closeDrawer} />
    </div>
  );
}

function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const seen = new Map<string, number>();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : Infinity));
      const visible = [...seen.entries()].filter(([, top]) => top !== Infinity).sort((a, b) => a[1] - b[1]);
      if (visible[0]) setActive(visible[0][0]);
    }, { rootMargin: "-20% 0px -55% 0px" });
    ids.forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [ids.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return active;
}
