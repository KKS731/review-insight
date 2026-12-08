import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { FileSpreadsheet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { post, type DatasetInfo } from "../api";
import { num } from "../format";

interface Preview {
  columns: string[];
  rows: number;
  mapping: Record<string, string>;
  notes: string[];
  suggested_lexicon: string;
}

const FIELDS: { key: string; name: string; required?: boolean }[] = [
  { key: "text", name: "评论正文", required: true },
  { key: "rating", name: "星级" },
  { key: "title", name: "标题" },
  { key: "date", name: "日期" },
  { key: "product_id", name: "商品" },
  { key: "helpful_votes", name: "有用票数" },
  { key: "verified_purchase", name: "认证购买" },
];

const ACCEPT = ".csv,.tsv,.xlsx,.xls,.json,.jsonl";

export function Upload({ open, file: dropped, llm, onClose, onDone }: {
  open: boolean;
  file: File | null;
  llm: boolean;
  onClose: () => void;
  onDone: (ds: DatasetInfo) => void;
}) {
  const reduce = useReducedMotion();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [lexicon, setLexicon] = useState("generic");
  const [induce, setInduce] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setFile(null); setPreview(null); setMapping({}); setName(""); setError(null); setBusy(null);
  };

  useEffect(() => { if (!open) reset(); }, [open]);
  useEffect(() => { if (open && dropped) choose(dropped); }, [open, dropped]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  async function choose(f: File) {
    setFile(f);
    setError(null);
    setName(f.name.replace(/\.[^.]+$/, ""));
    setBusy("正在读取");
    try {
      const fd = new FormData();
      fd.append("file", f);
      const p = await post<Preview>("/api/datasets/preview", fd);
      setPreview(p);
      setMapping(p.mapping);
      setLexicon(p.suggested_lexicon === "ice_maker" ? "ice_maker" : "generic");
    } catch (e) {
      setError((e as Error).message);
      setPreview(null);
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    if (!file) return;
    setError(null);
    setBusy("正在分析");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("name", name);
      fd.append("lexicon", lexicon);
      fd.append("mapping", JSON.stringify(mapping));
      let ds = await post<DatasetInfo>("/api/datasets", fd);
      if (lexicon === "generic" && induce && llm) {
        setBusy("正在归纳评价方面");
        try {
          await post(`/api/datasets/${ds.id}/aspects/induce`);
          ds = await (await fetch(`/api/datasets/${ds.id}`)).json();
        } catch {
          /* 归纳失败时沿用通用词典，不影响结果 */
        }
      }
      onDone(ds);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const missingText = preview && !mapping.text;

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" onClick={() => !busy && onClose()}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <div className="modal-pos">
            <motion.div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="upload-title"
              initial={reduce ? { opacity: 0 } : { opacity: 0, transform: "translateY(8px) scale(0.97)" }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, transform: "translateY(0px) scale(1)" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, transform: "translateY(8px) scale(0.97)" }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            >
              <div className="modal-head">
                <h2 id="upload-title">上传评论</h2>
                <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose} disabled={!!busy}>
                  <X size={20} />
                </button>
              </div>

              {!file && (
                <div className="upload-start">
                  <FileSpreadsheet size={40} strokeWidth={1.25} aria-hidden />
                  <p>支持 CSV、Excel、JSON，需包含英文评论正文</p>
                  <button type="button" className="btn btn-primary" onClick={() => input.current?.click()}>
                    选择文件
                  </button>
                  <p className="quiet">或将文件拖入窗口</p>
                </div>
              )}

              {file && (
                <div className="upload-form">
                  <p className="upload-file">
                    <FileSpreadsheet size={18} strokeWidth={1.75} aria-hidden />
                    <span>{file.name}</span>
                    {preview && <span className="quiet tnum">{num(preview.rows)} 行</span>}
                    <button type="button" className="btn-text" disabled={!!busy} onClick={() => { reset(); input.current?.click(); }}>
                      换一个
                    </button>
                  </p>

                  {preview && (
                    <>
                      <div className="field-grid">
                        {FIELDS.map((f) => (
                          <label key={f.key} className="field">
                            <span>{f.name}</span>
                            <select
                              value={mapping[f.key] ?? ""}
                              onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))}
                              className={f.required && !mapping[f.key] ? "is-missing" : ""}
                            >
                              <option value="">{f.required ? "请选择" : "没有"}</option>
                              {preview.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                          </label>
                        ))}
                      </div>

                      <label className="field field-wide">
                        <span>名称</span>
                        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
                      </label>

                      <div className="field field-wide" role="radiogroup" aria-label="评价方面">
                        <span>评价方面</span>
                        <div className="choice">
                          <button type="button" role="radio" aria-checked={lexicon === "ice_maker"} onClick={() => setLexicon("ice_maker")}>
                            制冰机
                          </button>
                          <button type="button" role="radio" aria-checked={lexicon === "generic"} onClick={() => setLexicon("generic")}>
                            其他品类
                          </button>
                        </div>
                      </div>
                      {lexicon === "generic" && llm && (
                        <label className="check">
                          <input type="checkbox" checked={induce} onChange={(e) => setInduce(e.target.checked)} />
                          用 DeepSeek 归纳评价方面（约 10 秒）
                        </label>
                      )}
                    </>
                  )}

                  {error && <p className="error">{error}</p>}

                  <div className="modal-actions">
                    {busy && <span className="busy-text">{busy}<span className="progress-line" aria-hidden /></span>}
                    <button type="button" className="btn btn-primary" disabled={!preview || !!busy || !!missingText} onClick={submit}>
                      开始分析
                    </button>
                  </div>
                </div>
              )}

              {!file && error && <p className="error">{error}</p>}
              <input ref={input} type="file" accept={ACCEPT} hidden
                onChange={(e) => { const f = e.target.files?.[0]; if (f) choose(f); e.target.value = ""; }} />
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}
