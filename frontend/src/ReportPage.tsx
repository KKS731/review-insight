import { useCallback, useEffect, useRef, useState } from "react";
import { qs, useApi, type AspectStat, type Compare, type DatasetInfo, type Overview, type ProductSummary } from "./api";
import { Advice } from "./components/Advice";
import { Competitors } from "./components/Competitors";
import { Hero } from "./components/Hero";
import { Matrix } from "./components/Matrix";
import type { Step, StepStatus } from "./components/Progress";
import { QuoteDrawer, type DrawerTarget } from "./components/QuoteDrawer";
import { Quotes } from "./components/Quotes";
import { Tabs } from "./components/Tabs";
import { TrendChart } from "./components/TrendChart";
import { Words } from "./components/Words";

const SECTION_LABELS: Record<string, string> = {
  overview: "概况",
  products: "竞品对比",
  map: "各方面口碑",
  quotes: "买家原话",
  words: "高频词",
  trend: "评分变化",
  advice: "选品建议",
};

/** 这个数据集会依次生成哪些部分 */
export function sectionOrder(ds: DatasetInfo) {
  return [
    "overview",
    ...(ds.products.length > 1 ? ["products"] : []),
    "map",
    "quotes",
    "words",
    ...(ds.date_range ? ["trend"] : []),
    "advice",
  ];
}

export function reportSteps(ds: DatasetInfo): Step[] {
  return sectionOrder(ds).map((key) => ({ key, label: SECTION_LABELS[key], status: "pending" }));
}

const GAP = 260;   // 相邻两部分出现的最短间隔，让顺序看得出来

export function ReportPage({ ds, llm, onStep }: {
  ds: DatasetInfo;
  llm: boolean;
  onStep: (key: string, status: StepStatus, detail?: string) => void;
}) {
  const [product, setProduct] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const base = `/api/datasets/${ds.id}`;
  const p = qs({ product });

  const overview = useApi<Overview>(`${base}/overview${p}`);
  const aspects = useApi<AspectStat[]>(`${base}/aspects${p}`);
  const overall = useApi<AspectStat[]>(`${base}/aspects`);
  const products = useApi<ProductSummary[]>(`${base}/products`);
  const compare = useApi<Compare>(`${base}/compare`);

  // ---------- 按顺序逐块生成
  const order = sectionOrder(ds);
  const [cursor, setCursor] = useState(0);
  const [ready, setReady] = useState<Set<string>>(() => new Set());
  const markReady = useCallback((key: string) => setReady((s) => (s.has(key) ? s : new Set(s).add(key))), []);
  const stepRef = useRef(onStep);
  stepRef.current = onStep;

  const dataReady: Record<string, boolean> = {
    overview: !!(overview.data && aspects.data),
    products: !!products.data,
    map: !!(compare.data && overall.data),
  };

  useEffect(() => {
    const key = order[cursor];
    if (!key) return;
    stepRef.current(key, "running");
  }, [cursor]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const key = order[cursor];
    if (!key || !(dataReady[key] || ready.has(key))) return;
    const t = window.setTimeout(() => {
      stepRef.current(key, "done");
      setCursor((c) => c + 1);
    }, GAP);
    return () => window.clearTimeout(t);
  }); // 每次渲染检查当前这块是否已就绪

  const shown = (key: string) => order.indexOf(key) !== -1 && order.indexOf(key) <= cursor;

  // ---------- 其他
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
      {multi && shown("products") && (
        <div className="product-bar reveal">
          <Tabs
            ariaLabel="选择商品"
            value={product ?? "__all"}
            onChange={(v) => setProduct(v === "__all" ? null : v)}
            options={[{ value: "__all", label: "全部商品" }, ...ds.products.map((x) => ({ value: x.id, label: x.short_name, title: x.title }))]}
          />
        </div>
      )}

      <Hero ds={ds} product={current} overview={dataReady.overview ? overview.data : null} aspects={aspects.data} />

      {multi && shown("products") && (
        <section id="products" className="section reveal">
          <div className="section-head"><h2>竞品</h2></div>
          <Competitors items={products.data} selected={product} onSelect={setProduct} />
        </section>
      )}

      {shown("map") && (
        <section id="map" className="section reveal">
          <Matrix
            title="各方面口碑"
            compare={compare.data}
            overall={overall.data}
            selected={product}
            onSelectProduct={setProduct}
            onOpen={(aspect, prod, label) => setDrawer({ aspect, product: prod, label })}
          />
        </section>
      )}

      {shown("quotes") && (
        <section id="quotes" className="section reveal">
          <div className="section-head"><h2>买家原话</h2></div>
          <Quotes dsId={ds.id} product={product} aspects={aspects.data} onReady={() => markReady("quotes")} />
        </section>
      )}

      {shown("words") && (
        <section id="words" className="section reveal">
          <div className="section-head"><h2>高频词对比</h2></div>
          <Words dsId={ds.id} product={product} onReady={() => markReady("words")} />
        </section>
      )}

      {shown("trend") && (
        <section id="trend" className="section reveal">
          <TrendChart title="评分变化" dsId={ds.id} products={ds.products} aspects={ds.lexicon.aspects}
            selected={product} hasRating={ds.has_rating} onReady={() => markReady("trend")} />
        </section>
      )}

      {shown("advice") && (
        <section id="advice" className="section reveal">
          <div className="section-head"><h2>选品建议</h2></div>
          <Advice dsId={ds.id} llm={llm} products={ds.products.length} aspects={ds.lexicon.aspects.length}
            onDone={() => markReady("advice")} />
        </section>
      )}

      <QuoteDrawer dsId={ds.id} target={drawer} productName={productName} onChange={setDrawer} onClose={closeDrawer} />
    </div>
  );
}
