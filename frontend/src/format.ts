import {
  Archive, Droplets, Gauge, Hammer, Hand, Headset, Package, Palette, PartyPopper, Ruler, Snowflake,
  SprayCan, Tag, Timer, Volume2, Wrench, Dot, type LucideIcon,
} from "lucide-react";

export const num = (n: number) => n.toLocaleString("en-US");

export const pct = (x: number | null | undefined, digits = 0) =>
  x === null || x === undefined ? "—" : `${(x * 100).toFixed(digits)}%`;

/** 比例换成「每 100 条里有几条」，小于 1 时保留一位小数 */
export const per100 = (x: number) => {
  const v = x * 100;
  return v >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, "");
};

export const price = (p: number | null | undefined) => (p ? `$${p.toFixed(2)}` : null);

export function monthText(d: string) {
  const [y, m] = d.split("-");
  return `${y} 年 ${Number(m)} 月`;
}

const ICONS: Record<string, LucideIcon> = {
  durability: Wrench,
  service: Headset,
  speed: Timer,
  ice_quality: Snowflake,
  noise: Volume2,
  leak: Droplets,
  hygiene: SprayCan,
  storage: Archive,
  size: Ruler,
  usability: Hand,
  value: Tag,
  scenario: PartyPopper,
  quality: Hammer,
  performance: Gauge,
  design: Palette,
  shipping: Package,
};

export const aspectIcon = (id: string): LucideIcon => ICONS[id] ?? Dot;

export const LABEL_TEXT = { neg: "差评", pos: "好评", neu: "中评" } as const;
