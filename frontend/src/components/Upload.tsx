import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { FileSpreadsheet, X } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * 只在自动识别失败时出现：文件里找不到评论内容那一列，请用户指一下。
 */
export function ColumnPicker({ file, columns, onPick, onClose }: {
  file: File | null;
  columns: string[];
  onPick: (column: string) => void;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const [col, setCol] = useState("");
  const open = !!file && columns.length > 0;

  useEffect(() => { setCol(""); }, [file]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <div className="modal-pos">
            <motion.div
              className="modal modal-sm"
              role="dialog"
              aria-modal="true"
              aria-labelledby="pick-title"
              initial={reduce ? { opacity: 0 } : { opacity: 0, transform: "translateY(8px) scale(0.97)" }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, transform: "translateY(0px) scale(1)" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, transform: "translateY(8px) scale(0.97)" }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            >
              <div className="modal-head">
                <h2 id="pick-title">评论在哪一列？</h2>
                <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
                  <X size={20} />
                </button>
              </div>
              <p className="upload-file">
                <FileSpreadsheet size={18} strokeWidth={1.75} aria-hidden />
                <span>{file?.name}</span>
              </p>
              <p className="quiet">没能自动认出评论内容，请选出写着英文评论的那一列。</p>
              <div className="column-list" role="radiogroup" aria-label="列">
                {columns.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={col === c} onClick={() => setCol(c)}>
                    {c}
                  </button>
                ))}
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-primary" disabled={!col} onClick={() => onPick(col)}>
                  开始分析
                </button>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}
