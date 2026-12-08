import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DatasetBrief } from "../api";
import { num } from "../format";

interface Props {
  datasets: DatasetBrief[];
  currentId: string | null;
  page: "report" | "methods";
  onSwitch: (id: string) => void;
  onPage: (p: "report" | "methods") => void;
  onUpload: () => void;
  onDelete: (id: string) => void;
}

export function Header({ datasets, currentId, page, onSwitch, onPage, onUpload, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const current = datasets.find((d) => d.id === currentId);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <header className={`topbar ${scrolled ? "is-scrolled" : ""}`}>
      <div className="topbar-inner">
        <a className="wordmark" href="#" onClick={(e) => { e.preventDefault(); onPage("report"); }}>
          <svg viewBox="0 0 32 32" aria-hidden>
            <circle cx="12" cy="17" r="6" fill="var(--star)" />
            <circle cx="22" cy="12" r="4" fill="var(--accent)" />
          </svg>
          Review Insight
        </a>

        <div className="ds-menu" ref={menu}>
          <button type="button" className="ds-trigger" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <span className="ds-name">{current?.name ?? "选择数据"}</span>
            <ChevronDown size={16} aria-hidden />
          </button>
          <AnimatePresence>
            {open && (
              <motion.div
                className="popover"
                role="menu"
                initial={{ opacity: 0, transform: "translateY(-4px) scale(0.97)" }}
                animate={{ opacity: 1, transform: "translateY(0px) scale(1)" }}
                exit={{ opacity: 0, transform: "translateY(-4px) scale(0.97)" }}
                transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
              >
                {datasets.map((d) => (
                  <div key={d.id} className={`ds-item ${d.id === currentId ? "is-current" : ""}`}>
                    <button type="button" role="menuitem" onClick={() => { onSwitch(d.id); setOpen(false); }}>
                      <span>{d.name}</span>
                      <small>
                        {num(d.reviews)} 条评论，{d.products} 款商品
                      </small>
                    </button>
                    {d.kind === "upload" && (
                      <button type="button" className="icon-btn" aria-label={`删除 ${d.name}`} title="删除"
                        onClick={() => onDelete(d.id)}>
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className="ds-upload" onClick={() => { setOpen(false); onUpload(); }}>
                  上传新的评论文件
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <nav className="topnav" aria-label="页面">
          <button type="button" aria-current={page === "report" ? "page" : undefined} onClick={() => onPage("report")}>
            分析
          </button>
          <button type="button" aria-current={page === "methods" ? "page" : undefined} onClick={() => onPage("methods")}>
            数据与方法
          </button>
        </nav>

        <button type="button" className="btn btn-primary" onClick={onUpload}>
          <Upload size={16} aria-hidden />
          上传评论
        </button>
      </div>
    </header>
  );
}
