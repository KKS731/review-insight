import { useEffect, useRef, useState } from "react";
import type { AspectStat, Compare } from "../api";
import { aspectIcon, per100 } from "../format";
import { Tabs } from "./Tabs";

type Mode = "neg" | "pos";

interface Props {
  compare: Compare | null;
  overall: AspectStat[] | null;
  selected: string | null;
  onSelectProduct: (id: string | null) => void;
  onOpen: (aspect: string, product: string | null, label: Mode) => void;
}

/**
 * 问题地图：行是评价方面，列是商品。圆点面积 = 每 100 条评论中吐槽（或夸赞）该方面的条数。
 */
export function Matrix({ compare, overall, selected, onSelectProduct, onOpen }: Props) {
  const [mode, setMode] = useState<Mode>("neg");
  const [entered, setEntered] = useState(false);
  const [staggering, setStaggering] = useState(true);
  const ref = useRef<HTMLDivElement>(null);

  // 第一次进入视口时让圆点依次长出来；之后切换不再延迟
  useEffect(() => {
    const el = ref.current;
    if (!el || entered) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        setEntered(true);
        io.disconnect();
        window.setTimeout(() => setStaggering(false), 1200);
      }
    }, { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, [entered, compare]);

  if (!compare || !overall) return <div className="matrix" ref={ref} aria-busy />;

  const key = mode === "neg" ? "complaint_rate" : "praise_rate";
  const all = Object.fromEntries(overall.map((a) => [a.id, a]));
  const max = Math.max(
    ...compare.rows.flatMap((r) => Object.values(r.aspects).map((c) => c[key])),
    ...overall.map((a) => a[key]),
    0.001,
  );
  const scale = (v: number) => (entered ? Math.max(Math.sqrt(v / max), 0.06) : 0.2);
  const word = mode === "neg" ? "吐槽" : "夸赞";
  const multi = compare.rows.length > 1;

  const cols = [
    ...(multi ? [{ id: null as string | null, name: "全部商品", get: (a: string) => all[a]?.[key] ?? 0 }] : []),
    ...compare.rows.map((r) => ({ id: r.product.id as string | null, name: r.product.short_name, get: (a: string) => r.aspects[a]?.[key] ?? 0 })),
  ];

  return (
    <div className="matrix-wrap">
      <div className="matrix-controls">
        <Tabs
          ariaLabel="看吐槽还是夸赞"
          value={mode}
          onChange={setMode}
          tone={mode}
          options={[{ value: "neg", label: "吐槽" }, { value: "pos", label: "夸赞" }]}
        />
        <p className="matrix-legend">
          <span className={`legend-dot legend-${mode}`} aria-hidden />
          圆点越大，{word}的人越多。点一下看原话。
        </p>
      </div>

      <div
        ref={ref}
        className={`matrix mode-${mode} ${entered ? "is-in" : ""} ${staggering ? "is-staggering" : ""} ${selected ? "has-selection" : ""}`}
        style={{ "--cols": cols.length } as React.CSSProperties}
        role="table"
        aria-label={`各商品在各方面的${word}率`}
      >
        <div className="m-row m-head" role="row">
          <span className="m-corner" role="columnheader" />
          {cols.map((c) => (
            <button
              key={c.id ?? "all"}
              type="button"
              role="columnheader"
              className={`m-col-head ${c.id === null ? "is-all" : ""} ${selected === c.id ? "is-selected" : ""}`}
              title={c.name}
              onClick={() => c.id !== null && onSelectProduct(selected === c.id ? null : c.id)}
              disabled={c.id === null}
            >
              {c.name}
            </button>
          ))}
        </div>

        {compare.aspects.map((a, row) => {
          const Icon = aspectIcon(a.id);
          return (
            <div className="m-row" role="row" key={a.id}>
              <span className="m-aspect" role="rowheader">
                <Icon size={17} strokeWidth={1.75} aria-hidden />
                {a.name}
              </span>
              {cols.map((c, col) => {
                const v = c.get(a.id);
                const dim = selected !== null && c.id !== null && c.id !== selected;
                return (
                  <button
                    type="button"
                    role="cell"
                    key={c.id ?? "all"}
                    className={`m-cell ${c.id === null ? "is-all" : ""} ${dim ? "is-dim" : ""}`}
                    onClick={() => onOpen(a.id, c.id, mode)}
                    aria-label={`${c.name}，${a.name}：每 100 条评论 ${per100(v)} 条${word}`}
                    style={{ "--d": `${row * 35 + col * 12}ms` } as React.CSSProperties}
                  >
                    <span className="m-dot" style={{ transform: `scale(${scale(v)})` }} />
                    <span className="m-val tnum">{per100(v)}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="matrix-foot">数字为每 100 条评论中{word}该方面的条数。</p>
    </div>
  );
}
