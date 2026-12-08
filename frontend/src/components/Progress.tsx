import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Minus, X } from "lucide-react";

export type StepStatus = "pending" | "running" | "done" | "skipped" | "error";

export interface Step {
  key: string;
  label: string;
  status: StepStatus;
  detail?: string;
}

/** 右下角的分析进度。只在分析进行中显示，完成后由调用方收起。 */
export function Progress({ open, title, steps, onClose }: {
  open: boolean;
  title: string;
  steps: Step[];
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const failed = steps.some((s) => s.status === "error");

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          className="progress"
          role="status"
          aria-live="polite"
          initial={reduce ? { opacity: 0 } : { opacity: 0, transform: "translateY(12px)" }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, transform: "translateY(0px)" }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, transform: "translateY(12px)" }}
          transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
        >
          <div className="progress-head">
            <p>{title}</p>
            {failed && (
              <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
                <X size={16} />
              </button>
            )}
          </div>
          <ol>
            {steps.map((s) => (
              <li key={s.key} className={`step is-${s.status}`}>
                <span className="step-mark" aria-hidden>
                  {s.status === "done" && <Check size={13} strokeWidth={2.5} />}
                  {s.status === "skipped" && <Minus size={13} strokeWidth={2.5} />}
                  {s.status === "error" && <X size={13} strokeWidth={2.5} />}
                </span>
                <span className="step-label">{s.label}</span>
                {s.detail && <span className="step-detail tnum">{s.detail}</span>}
              </li>
            ))}
          </ol>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
