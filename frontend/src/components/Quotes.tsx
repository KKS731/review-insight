import { useEffect, useState } from "react";
import { qs, useApi, useOnce, type AspectStat, type Examples } from "../api";
import { aspectIcon, num } from "../format";
import { QuoteList } from "./QuoteList";

/** 买家原话：选一个方面，左边看差评怎么说，右边看好评怎么说。 */
export function Quotes({ dsId, product, aspects, onReady }: {
  dsId: string;
  product: string | null;
  aspects: AspectStat[] | null;
  onReady?: () => void;
}) {
  const sorted = aspects ? [...aspects].sort((a, b) => b.mentions - a.mentions) : [];
  const topComplaint = aspects ? [...aspects].sort((a, b) => b.complaint_rate - a.complaint_rate)[0]?.id : undefined;
  const [aspect, setAspect] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!aspect && topComplaint) setAspect(topComplaint);
  }, [topComplaint, aspect]);

  const base = aspect ? `/api/datasets/${dsId}/aspects/${aspect}/examples` : null;
  const neg = useApi<Examples>(base && `${base}${qs({ product, label: "neg", limit: 3 })}`);
  const pos = useApi<Examples>(base && `${base}${qs({ product, label: "pos", limit: 3 })}`);
  useOnce(!!(neg.data && pos.data), onReady);

  if (!aspects) return null;
  const k = `${aspect}-${product}`;
  const ready = (e: typeof neg) => e.data && e.data.aspect.id === aspect;

  return (
    <div className="quotes-section">
      <div className="aspect-picker" role="tablist" aria-label="评价方面">
        {sorted.map((a) => {
          const Icon = aspectIcon(a.id);
          return (
            <button key={a.id} type="button" role="tab" aria-selected={a.id === aspect} onClick={() => setAspect(a.id)}>
              <Icon size={16} strokeWidth={1.75} aria-hidden />
              {a.name}
            </button>
          );
        })}
      </div>

      <div className="quote-cols">
        <div>
          <h3 className="col-title tone-neg">
            差评
            {ready(neg) && <small className="tnum">{num(neg.data!.total)} 条</small>}
          </h3>
          {ready(neg) && (
            <div key={k} className="fade-swap">
              <QuoteList items={neg.data!.examples} tone="neg" showProduct={!product} empty="没有差评提到这一点。" />
            </div>
          )}
        </div>
        <div>
          <h3 className="col-title tone-pos">
            好评
            {ready(pos) && <small className="tnum">{num(pos.data!.total)} 条</small>}
          </h3>
          {ready(pos) && (
            <div key={k} className="fade-swap">
              <QuoteList items={pos.data!.examples} tone="pos" showProduct={!product} empty="没有好评提到这一点。" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
