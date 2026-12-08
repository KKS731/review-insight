import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { streamText } from "../api";

type Status = "streaming" | "done" | "error";

/** 选品建议：DeepSeek 逐段返回 Markdown，边接收边显示。 */
export function Advice({ dsId, llm, onDone }: { dsId: string; llm: boolean; onDone?: () => void }) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>("streaming");
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const run = useCallback((regenerate: boolean) => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setText("");
    setError(null);
    setStatus("streaming");
    streamText(`/api/datasets/${dsId}/report${regenerate ? "?regenerate=true" : ""}`, (s) => setText((t) => t + s), ctl.signal)
      .then(() => { setStatus("done"); doneRef.current?.(); })
      .catch((e: Error) => {
        if (ctl.signal.aborted) return;
        setError(e.message);
        setStatus("error");
        doneRef.current?.();
      });
  }, [dsId]);

  useEffect(() => {
    run(false);
    return () => abort.current?.abort();
  }, [run]);

  return (
    <div className={`advice ${status === "streaming" ? "is-streaming" : ""}`}>
      {text && <Markdown text={text} />}
      {status === "streaming" && <span className="caret" aria-hidden />}
      {error && <p className="error">{error}</p>}
      {status === "done" && (
        <p className="advice-foot">
          <span>由 DeepSeek 根据本页统计数据撰写</span>
          {llm && <button type="button" className="btn-text" onClick={() => run(true)}>重新生成</button>}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 简易 Markdown

const VERDICT = /^\*\*(.+?)\*\*\s*(不推荐|谨慎|推荐)[：:]\s*/;
const TONE: Record<string, string> = { 推荐: "pos", 谨慎: "warn", 不推荐: "neg" };

function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4
      ? <b key={i}>{part.slice(2, -2)}</b>
      : <Fragment key={i}>{part.replace(/\*\*/g, "")}</Fragment>,
  );
}

function Item({ text }: { text: string }) {
  const m = text.match(VERDICT);
  if (!m) return <li>{inline(text)}</li>;
  return (
    <li className="verdict-item">
      <b>{m[1]}</b>
      <span className={`verdict-word tone-${TONE[m[2]]}`}>{m[2]}</span>
      <span>{inline(text.slice(m[0].length))}</span>
    </li>
  );
}

function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`ul${blocks.length}`}>{list.map((t, i) => <Item key={i} text={t} />)}</ul>);
    list = [];
  };
  text.split("\n").forEach((raw) => {
    const line = raw.trim();
    if (line.startsWith("- ")) { list.push(line.slice(2)); return; }
    flush();
    if (!line || line.startsWith("```")) return;
    if (line.startsWith("## ")) blocks.push(<h3 key={blocks.length} className="md-h2">{inline(line.slice(3))}</h3>);
    else if (line.startsWith("# ")) blocks.push(<p key={blocks.length} className="md-h1">{inline(line.slice(2))}</p>);
    else blocks.push(<p key={blocks.length} className="md-p">{inline(line.replace(/^概况[：:]\s*/, ""))}</p>);
  });
  flush();
  return <div className="md">{blocks}</div>;
}
