import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export interface TabOption<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
}

interface Props<T extends string> {
  options: TabOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** 选中项与下划线的颜色：accent / neg / pos */
  tone?: "accent" | "neg" | "pos";
  size?: "md" | "lg";
  className?: string;
  ariaLabel: string;
}

/** 纯文字选项 + 滑动下划线。下划线用 transform 移动和缩放，不触发布局。 */
export function Tabs<T extends string>({ options, value, onChange, tone = "accent", size = "md", className = "", ariaLabel }: Props<T>) {
  const wrap = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const btn = el.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(value)}"]`);
      if (btn) setBar({ x: btn.offsetLeft, w: btn.offsetWidth });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options.length]);

  return (
    <div ref={wrap} className={`tabs tabs-${size} tone-${tone} ${className}`} role="tablist" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          data-value={o.value}
          aria-selected={o.value === value}
          title={o.title}
          className="tab"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
      {bar && (
        <span
          className="tab-bar"
          aria-hidden
          style={{ transform: `translateX(${bar.x}px) scaleX(${bar.w / 100})` }}
        />
      )}
    </div>
  );
}
