import { scaleLinear, scaleUtc } from "d3-scale";
import { line as d3line } from "d3-shape";
import { useEffect, useMemo, useRef, useState } from "react";
import { get, qs, useOnce, type AspectDef, type Product, type Trend, type TrendPoint } from "../api";
import { pct } from "../format";

type Metric = "rating" | "neg" | `aspect:${string}`;
const MIN_REVIEWS = 15;            // 评论太少的季度不画，避免一两条评论造成的大起大落
const H = 320;
const M = { top: 16, right: 112, bottom: 28, left: 44 };

export function TrendChart({ title, dsId, products, aspects, selected, hasRating, onReady }: {
  title: string;
  dsId: string;
  products: Product[];
  aspects: AspectDef[];
  selected: string | null;
  hasRating: boolean;
  onReady?: () => void;
}) {
  const [metric, setMetric] = useState<Metric>(hasRating ? "rating" : "neg");
  const [series, setSeries] = useState<Record<string, TrendPoint[]> | null>(null);
  useOnce(series !== null, onReady);
  const [hover, setHover] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [width, setWidth] = useState(900);
  const box = useRef<HTMLDivElement>(null);

  const aspect = metric.startsWith("aspect:") ? metric.slice(7) : null;

  useEffect(() => {
    let alive = true;
    Promise.all(
      products.map((p) =>
        get<Trend>(`/api/datasets/${dsId}/trend${qs({ product: p.id, freq: "Q", aspect })}`).then((t) => [p.id, t.points] as const),
      ),
    ).then((pairs) => alive && setSeries(Object.fromEntries(pairs)));
    return () => { alive = false; };
  }, [dsId, products, aspect]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const value = (p: TrendPoint) =>
    metric === "rating" ? p.avg_rating : metric === "neg" ? p.neg_share : p.aspect_complaint_rate ?? null;

  const chart = useMemo(() => {
    if (!series) return null;
    const pts = Object.values(series).flat().filter((p) => p.reviews >= MIN_REVIEWS);
    if (!pts.length) return null;
    const dates = pts.map((p) => new Date(p.start));
    const x = scaleUtc()
      .domain([Math.min(...dates.map(Number)), Math.max(...dates.map(Number))])
      .range([M.left, width - M.right]);
    const vals = pts.map(value).filter((v): v is number => v !== null);
    const y = metric === "rating"
      ? scaleLinear().domain([1, 5]).range([H - M.bottom, M.top])
      : scaleLinear().domain([0, Math.max(...vals, 0.05)]).nice().range([H - M.bottom, M.top]);
    const gen = d3line<TrendPoint>()
      .defined((p) => p.reviews >= MIN_REVIEWS && value(p) !== null)
      .x((p) => x(new Date(p.start)))
      .y((p) => y(value(p) as number));
    const periods = [...new Set(pts.map((p) => p.start))].sort();
    return { x, y, gen, periods };
  }, [series, width, metric]); // eslint-disable-line react-hooks/exhaustive-deps

  const focus = hover ?? selected;

  // 没有选中商品时，默认标出整体表现最好和最差的两款（按评论数加权的平均值）
  const extremes = useMemo(() => {
    if (!series || products.length < 2) return { best: null as string | null, worst: null as string | null };
    const means = products.map((p) => {
      let sum = 0, n = 0;
      for (const q of series[p.id] ?? []) {
        const v = value(q);
        if (v !== null && q.reviews >= MIN_REVIEWS) { sum += v * q.reviews; n += q.reviews; }
      }
      return { id: p.id, mean: n ? sum / n : null };
    }).filter((m): m is { id: string; mean: number } => m.mean !== null).sort((a, b) => a.mean - b.mean);
    if (means.length < 2) return { best: null, worst: null };
    const lowIsGood = metric !== "rating";
    return {
      best: lowIsGood ? means[0].id : means[means.length - 1].id,
      worst: lowIsGood ? means[means.length - 1].id : means[0].id,
    };
  }, [series, metric, products]); // eslint-disable-line react-hooks/exhaustive-deps

  const role = (id: string) =>
    focus ? (focus === id ? "is-on" : "is-off") : id === extremes.best ? "is-best" : id === extremes.worst ? "is-worst" : "";
  const fmt = (v: number | null) => (v === null ? "—" : metric === "rating" ? v.toFixed(2) : pct(v, 1));
  const years = chart ? chart.x.ticks(6) : [];

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!chart) return;
    const r = e.currentTarget.getBoundingClientRect();
    const t = chart.x.invert(e.clientX - r.left).getTime();
    let best = 0;
    chart.periods.forEach((p, i) => {
      if (Math.abs(new Date(p).getTime() - t) < Math.abs(new Date(chart.periods[best]).getTime() - t)) best = i;
    });
    setAt(best);
  };

  const atPeriod = chart && at !== null ? chart.periods[at] : null;

  return (
    <div className="trend">
      <div className="section-head">
        <h2>{title}</h2>
        <label className="select-line">
          <span className="sr-only">指标</span>
          <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            {hasRating && <option value="rating">平均星级</option>}
            <option value="neg">差评占比</option>
            {aspects.map((a) => (
              <option key={a.id} value={`aspect:${a.id}`}>吐槽率：{a.name}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="trend-body">
        <div ref={box} className="trend-chart">
          {chart && (
            <svg width={width} height={H} onPointerMove={onMove} onPointerLeave={() => setAt(null)} role="img"
              aria-label="各商品指标随时间变化">
              {chart.y.ticks(5).map((t) => (
                <g key={t} className="grid">
                  <line x1={M.left} x2={width - M.right} y1={chart.y(t)} y2={chart.y(t)} />
                  <text x={M.left - 10} y={chart.y(t)} dy="0.32em" textAnchor="end">{fmt(t)}</text>
                </g>
              ))}
              {years.map((d) => (
                <text key={+d} className="axis" x={chart.x(d)} y={H - 6} textAnchor="middle">{d.getUTCFullYear()}</text>
              ))}
              {atPeriod && (
                <line className="cursor" x1={chart.x(new Date(atPeriod))} x2={chart.x(new Date(atPeriod))} y1={M.top} y2={H - M.bottom} />
              )}
              {products.map((p) => {
                const pts = series?.[p.id] ?? [];
                const r = products.length === 1 ? "is-on" : role(p.id);
                const d = chart.gen(pts) ?? "";
                const last = [...pts].reverse().find((q) => q.reviews >= MIN_REVIEWS && value(q) !== null);
                return (
                  <g key={p.id} className={`series ${r}`}
                    onPointerEnter={() => setHover(p.id)} onPointerLeave={() => setHover(null)}>
                    <path d={d} className="line" style={{ d: `path("${d}")` } as React.CSSProperties} />
                    <path d={d} className="hit" />
                    {last && (
                      <text className="end-label" x={chart.x(new Date(last.start)) + 8} y={chart.y(value(last) as number)} dy="0.32em">
                        {p.short_name}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        <ul className="trend-legend" aria-label="商品">
          {products.map((p) => {
            const pt = atPeriod ? series?.[p.id]?.find((q) => q.start === atPeriod) : undefined;
            return (
              <li key={p.id} className={role(p.id)}
                onPointerEnter={() => setHover(p.id)} onPointerLeave={() => setHover(null)}>
                <span>{p.short_name}</span>
                <span className="tnum">{pt && pt.reviews >= MIN_REVIEWS ? fmt(value(pt)) : ""}</span>
              </li>
            );
          })}
          {atPeriod && <li className="trend-period tnum">{atPeriod.slice(0, 4)} 年第 {Math.floor(Number(atPeriod.slice(5, 7)) / 3) + 1} 季度</li>}
        </ul>
      </div>
    </div>
  );
}
