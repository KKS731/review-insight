import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { qs, useApi, type Examples } from "../api";
import { aspectIcon, num } from "../format";
import { QuoteList } from "./QuoteList";
import { Tabs } from "./Tabs";

export interface DrawerTarget {
  aspect: string;
  product: string | null;
  label: "neg" | "pos";
}

interface Props {
  dsId: string;
  target: DrawerTarget | null;
  productName: (id: string | null) => string;
  onChange: (t: DrawerTarget) => void;
  onClose: () => void;
}

export function QuoteDrawer({ dsId, target, productName, onChange, onClose }: Props) {
  const reduce = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const url = target
    ? `/api/datasets/${dsId}/aspects/${target.aspect}/examples${qs({ product: target.product, label: target.label, limit: 8 })}`
    : null;
  const { data, error } = useApi<Examples>(url);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [target, onClose]);

  const Icon = target ? aspectIcon(target.aspect) : null;
  const fresh = data && target && data.aspect.id === target.aspect && data.label === target.label;

  return (
    <AnimatePresence>
      {target && (
        <>
          <motion.div
            className="scrim"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
          <motion.aside
            ref={panel}
            tabIndex={-1}
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label="买家原话"
            initial={reduce ? { opacity: 0 } : { transform: "translateX(100%)" }}
            animate={reduce ? { opacity: 1 } : { transform: "translateX(0%)" }}
            exit={reduce ? { opacity: 0 } : { transform: "translateX(100%)" }}
            transition={{ duration: 0.36, ease: [0.32, 0.72, 0, 1] }}
          >
            <div className="drawer-head">
              <div>
                <p className="drawer-product">{productName(target.product)}</p>
                <h3>
                  {Icon && <Icon size={20} strokeWidth={1.75} aria-hidden />}
                  {data?.aspect.name ?? ""}
                </h3>
              </div>
              <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
                <X size={20} />
              </button>
            </div>

            <Tabs
              ariaLabel="差评或好评"
              value={target.label}
              tone={target.label}
              onChange={(label) => onChange({ ...target, label })}
              options={[{ value: "neg", label: "吐槽" }, { value: "pos", label: "夸赞" }]}
            />

            <div className="drawer-body">
              {error && <p className="error">{error}</p>}
              {fresh && (
                <div key={`${target.aspect}-${target.product}-${target.label}`} className="fade-swap">
                  <p className="drawer-count">
                    <span><b className="tnum">{num(data.total)}</b> 条{target.label === "neg" ? "差评" : "好评"}提到</span>
                    <span>按有用票数排序</span>
                  </p>
                  <QuoteList
                    items={data.examples}
                    tone={target.label}
                    showProduct={target.product === null}
                    empty={target.label === "neg" ? "没有差评提到这一点。" : "没有好评提到这一点。"}
                  />
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
