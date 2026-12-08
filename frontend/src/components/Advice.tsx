import { useEffect, useState } from "react";
import { get, invalidate, post, type Product, type ReportDoc } from "../api";

const VERDICT_TONE: Record<string, string> = { 推荐: "pos", 谨慎: "warn", 不推荐: "neg" };

export function Advice({ dsId, products, llm }: { dsId: string; products: Product[]; llm: boolean }) {
  const [doc, setDoc] = useState<ReportDoc | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoaded(false);
    setDoc(null);
    get<{ llm: boolean; cached: ReportDoc | null }>(`/api/datasets/${dsId}/report`).then(
      (r) => { setDoc(r.cached); setLoaded(true); },
      (e: Error) => { setError(e.message); setLoaded(true); },
    );
  }, [dsId]);

  const generate = async (regenerate: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const r = await post<ReportDoc>(`/api/datasets/${dsId}/report${regenerate ? "?regenerate=true" : ""}`);
      invalidate(`/api/datasets/${dsId}/report`);
      setDoc(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const name = (id: string) => products.find((p) => p.id === id)?.short_name ?? id;

  if (!loaded) return <div className="advice" aria-busy />;

  if (!doc) {
    return (
      <div className="advice advice-empty">
        {llm ? (
          <>
            <p>根据上面的统计结果，由 DeepSeek 写一份选品分析。</p>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => generate(false)}>
              {busy ? "正在生成" : "生成选品建议"}
            </button>
          </>
        ) : (
          <p>未配置 DeepSeek API Key，无法生成。在项目根目录的 .env 中填写后重启服务。</p>
        )}
        {busy && <span className="progress-line" aria-hidden />}
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  const r = doc.report;
  return (
    <div className={`advice ${busy ? "is-busy" : ""}`}>
      {busy && <span className="progress-line" aria-hidden />}
      <p className="advice-headline">{r.headline}</p>
      <p className="advice-lede">{r.market_overview}</p>

      <div className="verdicts" role="table" aria-label="各款结论">
        {r.products.map((p) => (
          <div className="verdict" role="row" key={p.id}>
            <div className="verdict-name" role="rowheader">
              <span>{name(p.id)}</span>
              <span className={`verdict-word tone-${VERDICT_TONE[p.verdict] ?? "warn"}`}>{p.verdict}</span>
            </div>
            <p className="verdict-summary" role="cell">{p.summary}</p>
            <ul className="verdict-list plus" role="cell" aria-label="优势">
              {p.strengths.map((s) => <li key={s}>{s}</li>)}
            </ul>
            <ul className="verdict-list minus" role="cell" aria-label="短板">
              {p.weaknesses.map((s) => <li key={s}>{s}</li>)}
            </ul>
          </div>
        ))}
      </div>

      <h3 className="advice-h">还没人做好的地方</h3>
      <ol className="opportunities">
        {r.opportunities.map((o) => (
          <li key={o.title}>
            <h4>{o.title}</h4>
            <p className="evidence">{o.evidence}</p>
            <p>{o.suggestion}</p>
          </li>
        ))}
      </ol>

      <div className="advice-cols">
        <div>
          <h3 className="advice-h">选品</h3>
          <ul>{r.selection_advice.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
        <div>
          <h3 className="advice-h">Listing 卖点</h3>
          <ul>{r.listing_tips.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
        <div>
          <h3 className="advice-h">风险</h3>
          <ul>{r.risks.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
      </div>

      <p className="advice-foot">
        <span>由 DeepSeek 根据本页统计结果撰写，生成于 {doc.generated_at}</span>
        {llm && (
          <button type="button" className="btn-text" disabled={busy} onClick={() => generate(true)}>
            {busy ? "正在重新生成" : "重新生成"}
          </button>
        )}
      </p>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
