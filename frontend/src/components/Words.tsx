import { useEffect, useState } from "react";
import { qs, useApi, useOnce, type Keyness, type KeyTerm, type Kwic, type Label } from "../api";
import { num, pct } from "../format";
import { Stars } from "./Marked";

const TOP = 14;

export function Words({ dsId, product, onReady }: { dsId: string; product: string | null; onReady?: () => void }) {
  const base = `/api/datasets/${dsId}/keyness`;
  const neg = useApi<Keyness>(`${base}${qs({ product, target: "neg", reference: "pos", top: TOP })}`);
  const pos = useApi<Keyness>(`${base}${qs({ product, target: "pos", reference: "neg", top: TOP })}`);
  useOnce(!!(neg.data && pos.data), onReady);
  const [pick, setPick] = useState<{ term: string; tone: Label } | null>(null);

  // 换商品后默认选中差评第一个词
  useEffect(() => {
    const first = neg.data?.terms[0];
    if (first && (!pick || !hasTerm(neg.data, pos.data, pick.term))) setPick({ term: first.term, tone: "neg" });
  }, [neg.data, pos.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!neg.data || !pos.data) return <div className="words" aria-busy />;
  const max = Math.max(...neg.data.terms.map((t) => t.ll), ...pos.data.terms.map((t) => t.ll), 1);

  return (
    <div className="words-section">
      <div className="butterfly">
        <TermColumn title="差评高频词" terms={neg.data.terms} max={max} tone="neg" n={neg.data.n_target}
          pick={pick} onPick={(term) => setPick({ term, tone: "neg" })} />
        <TermColumn title="好评高频词" terms={pos.data.terms} max={max} tone="pos" n={pos.data.n_target}
          pick={pick} onPick={(term) => setPick({ term, tone: "pos" })} />
      </div>
      {pick && <Concordance dsId={dsId} product={product} term={pick.term} tone={pick.tone} />}
    </div>
  );
}

function hasTerm(a: Keyness | null, b: Keyness | null, term: string) {
  return !!(a?.terms.some((t) => t.term === term) || b?.terms.some((t) => t.term === term));
}

function TermColumn({ title, terms, max, tone, n, pick, onPick }: {
  title: string;
  terms: KeyTerm[];
  max: number;
  tone: Label;
  n: number;
  pick: { term: string } | null;
  onPick: (t: string) => void;
}) {
  return (
    <div className={`term-col tone-${tone}`}>
      <h3 className="col-title">
        {title}
        <small className="tnum">{num(n)} 条</small>
      </h3>
      <div className="term term-head" aria-hidden>
        <span>词</span>
        <span>差异显著性</span>
        <span>{tone === "neg" ? "差评中 / 好评中" : "好评中 / 差评中"}</span>
      </div>
      <ol>
        {terms.map((t, i) => (
          <li key={t.term}>
            <button
              type="button"
              className={`term ${pick?.term === t.term ? "is-picked" : ""}`}
              onClick={() => onPick(t.term)}
              title={`${pct(t.target_share, 1)} 的${tone === "neg" ? "差评" : "好评"}提到，另一类为 ${pct(t.reference_share, 1)}`}
            >
              <span className="term-word">{t.term}</span>
              <span className="term-track">
                <span className="term-fill grow-x" style={{ transform: `scaleX(${t.ll / max})`, "--d": `${i * 30}ms` } as React.CSSProperties} />
              </span>
              <span className="term-share tnum">
                <b>{pct(t.target_share)}</b> / {pct(t.reference_share)}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Concordance({ dsId, product, term, tone }: { dsId: string; product: string | null; term: string; tone: Label }) {
  const [limit, setLimit] = useState(12);
  const { data } = useApi<Kwic>(`/api/datasets/${dsId}/kwic${qs({ term, product, limit, width: 70 })}`);
  useEffect(() => setLimit(12), [term, product]);
  if (!data || data.term !== term) return <div className="kwic" aria-busy />;
  const by = data.reviews_by_label;

  return (
    <div className="kwic" key={term}>
      <h3 className="kwic-title">
        <span className={`kwic-term tone-${tone}`}>{term}</span>
        <small className="tnum">
          {num(data.reviews)} 条评论　差评 {num(by.neg ?? 0)}　好评 {num(by.pos ?? 0)}　中评 {num(by.neu ?? 0)}
        </small>
      </h3>
      <div className="kwic-lines fade-swap">
        {data.lines.map((l, i) => (
          <div key={`${l.rid}-${i}`} className={`kwic-line lab-${l.label}`}>
            <span className="kwic-meta"><Stars rating={l.rating} /></span>
            <span className="kwic-left">{l.left}</span>
            <span className="kwic-match">{l.match}</span>
            <span className="kwic-right">{l.right}</span>
          </div>
        ))}
      </div>
      {data.total_hits > data.lines.length && limit < 60 && (
        <button type="button" className="btn-text" onClick={() => setLimit(60)}>
          显示更多
        </button>
      )}
    </div>
  );
}
