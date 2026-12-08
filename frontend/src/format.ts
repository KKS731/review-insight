import {
  Archive, Droplets, Gauge, Hammer, Hand, Headset, Package, Palette, PartyPopper, Ruler, Snowflake,
  SprayCan, Tag, Timer, Volume2, Wrench, Dot, RotateCcw, Thermometer, BatteryFull, ShieldCheck, type LucideIcon,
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

// AI 归纳出的方面 id 不固定，按英文关键词匹配图标
const ICON_RULES: [RegExp, LucideIcon][] = [
  [/durab|reliab|broke|fail/, Wrench],
  [/warrant|return|refund/, RotateCcw],
  [/service|support|seller/, Headset],
  [/noise|sound|loud|quiet/, Volume2],
  [/size|capacity|space|dimension|fit/, Ruler],
  [/cool|cold|temp|freez|ice/, Snowflake],
  [/heat|warm/, Thermometer],
  [/appear|look|design|style|color/, Palette],
  [/damage|ship|deliver|packag/, Package],
  [/value|price|cost|money/, Tag],
  [/quality|build|material/, Hammer],
  [/ease|usab|setup|instruct|operat/, Hand],
  [/clean|hygien|smell|mold/, SprayCan],
  [/leak|water|drain/, Droplets],
  [/speed|fast|time/, Timer],
  [/batter|power|charg/, BatteryFull],
  [/perform|effect/, Gauge],
  [/safe/, ShieldCheck],
];

export const aspectIcon = (id: string): LucideIcon =>
  ICONS[id] ?? ICON_RULES.find(([re]) => re.test(id.toLowerCase()))?.[1] ?? Dot;

export const LABEL_TEXT = { neg: "差评", pos: "好评", neu: "中评" } as const;
