import { useCallback, useEffect, useState } from "react";
import { qs, useApi, type AspectStat, type Compare, type DatasetInfo, type Overview, type ProductSummary } from "./api";
import { Advice } from "./components/Advice";
import { Competitors } from "./components/Competitors";
import { Hero } from "./components/Hero";
import { Intro } from "./components/Intro";
import { Matrix } from "./components/Matrix";
import { QuoteDrawer, type DrawerTarget } from "./components/QuoteDrawer";
import { Quotes } from "./components/Quotes";
import { Tabs } from "./components/Tabs";
import { TrendChart } from "./components/TrendChart";
import { Words } from "./components/Words";

export function ReportPage({ ds, llm, onUpload }: { ds: DatasetInfo; llm: boolean; onUpload: () => void }) {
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

  return (
    <div className="report">
      {ds.kind === "sample" && <Intro sample={ds} onUpload={onUpload} />}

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
          <div className="section-head"><h2>竞品</h2></div>
          <Competitors items={products.data} selected={product} onSelect={setProduct} />
        </section>
      )}

      <section id="map" className="section">
        <Matrix
          title="各方面口碑"
          compare={compare.data}
          overall={overall.data}
          selected={product}
          onSelectProduct={setProduct}
          onOpen={(aspect, prod, label) => setDrawer({ aspect, product: prod, label })}
        />
      </section>

      <section id="quotes" className="section">
        <div className="section-head"><h2>买家原话</h2></div>
        <Quotes dsId={ds.id} product={product} aspects={aspects.data} />
      </section>

      <section id="words" className="section">
        <div className="section-head"><h2>高频词对比</h2></div>
        <Words dsId={ds.id} product={product} />
      </section>

      {ds.date_range && (
        <section id="trend" className="section">
          <TrendChart title="评分变化" dsId={ds.id} products={ds.products} aspects={ds.lexicon.aspects}
            selected={product} hasRating={ds.has_rating} />
        </section>
      )}

      <section id="advice" className="section">
        <div className="section-head"><h2>选品建议</h2></div>
        <Advice dsId={ds.id} products={ds.products} llm={llm} />
      </section>

      <QuoteDrawer dsId={ds.id} target={drawer} productName={productName} onChange={setDrawer} onClose={closeDrawer} />
    </div>
  );
}
