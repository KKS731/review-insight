import { useEffect, useRef, useState } from "react";

export type Label = "pos" | "neu" | "neg";

export interface Product {
  id: string;
  title: string;
  short_name: string;
  brand?: string | null;
  price?: number | null;
  average_rating?: number | null;
  rating_number?: number | null;
  image?: string | null;
  url?: string | null;
}

export interface AspectDef {
  id: string;
  name: string;
  en: string;
  terms: string[];
}

export interface DatasetInfo {
  id: string;
  name: string;
  kind: "sample" | "upload";
  source: string;
  created_at: string;
  reviews: number;
  products: Product[];
  has_rating: boolean;
  date_range: [string, string] | null;
  lexicon: { name: string; title: string; aspects: AspectDef[] };
  mapping: Record<string, string>;
  notes: string[];
}

export interface DatasetBrief {
  id: string;
  name: string;
  kind: "sample" | "upload";
  reviews: number;
  products: number;
  created_at: string;
}

export interface Overview {
  reviews: number;
  avg_rating: number | null;
  rating_distribution: Record<"1" | "2" | "3" | "4" | "5", number> | null;
  sentiment: Record<Label, number>;
  sentiment_share: Record<Label, number>;
  label_source: "rating" | "model" | "mixed";
  model_agreement: number | null;
  rating_text_mismatch: number;
  verified_share: number | null;
  date_range: [string, string] | null;
}

export interface ProductSummary extends Product {
  reviews: number;
  avg_rating: number | null;
  sentiment_share: Record<Label, number>;
  top_complaints: { id: string; name: string; rate: number }[];
  top_praises: { id: string; name: string; rate: number }[];
}

export interface AspectStat {
  id: string;
  name: string;
  en: string;
  mentions: number;
  mention_rate: number;
  neg_mentions: number;
  pos_mentions: number;
  complaint_rate: number;
  praise_rate: number;
  share_of_neg: number;
  share_of_pos: number;
  net: number | null;
  top_terms_neg: { term: string; docs: number }[];
  top_terms_pos: { term: string; docs: number }[];
}

export interface CompareCell {
  complaint_rate: number;
  praise_rate: number;
  net: number | null;
  mentions: number;
}

export interface Compare {
  aspects: AspectDef[];
  rows: {
    product: Product;
    reviews: number;
    avg_rating: number | null;
    neg_share: number;
    pos_share: number;
    aspects: Record<string, CompareCell>;
  }[];
}

export interface Example {
  rid: number;
  product_id: string;
  product: string;
  rating: number | null;
  label: Label;
  title: string;
  date: string | null;
  helpful_votes: number;
  verified_purchase: boolean;
  sentence: string;
  highlights: [number, number][];
}

export interface Examples {
  aspect: AspectDef;
  label: Label;
  total: number;
  examples: Example[];
}

export interface KeyTerm {
  term: string;
  ll: number;
  target_docs: number;
  reference_docs: number;
  target_share: number;
  reference_share: number;
  log_ratio: number;
}

export interface Keyness {
  target: Label;
  reference: Label;
  n_target: number;
  n_reference: number;
  terms: KeyTerm[];
}

export interface KwicLine {
  left: string;
  match: string;
  right: string;
  rid: number;
  rating: number | null;
  label: Label;
  product: string;
}

export interface Kwic {
  term: string;
  total_hits: number;
  reviews: number;
  reviews_by_label: Partial<Record<Label, number>>;
  lines: KwicLine[];
}

export interface TrendPoint {
  period: string;
  start: string;
  reviews: number;
  avg_rating: number | null;
  neg_share: number;
  pos_share: number;
  aspect_complaint_rate?: number;
}

export interface Trend {
  freq: string | null;
  points: TrendPoint[];
}

/** 上传处理过程中后端逐行返回的进度 */
export interface JobEvent {
  stage: "parse" | "sentiment" | "aspects" | "induce" | "done" | "error";
  status: "start" | "done" | "skipped" | "error";
  rows?: number;
  products?: number;
  pos?: number;
  neg?: number;
  neu?: number;
  aspects?: number;
  matched?: number;
  message?: string;
  dataset?: DatasetInfo;
}

export interface ModelMetrics {
  train: { source: string; per_class: number; n_train: number; n_test: number; features: number; label_rule: string };
  results: { set: string; model: string; n: number; accuracy: number; f1_neg: number }[];
  top_features: { pos: string[]; neg: string[] };
}

export interface Health {
  ok: boolean;
  llm: boolean;
  model: boolean;
}

// ---------------------------------------------------------------- 请求

export class ApiError extends Error {}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `请求失败（${res.status}）`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") msg = body.detail;
    } catch {
      /* 非 JSON 响应 */
    }
    throw new ApiError(msg);
  }
  return res.json() as Promise<T>;
}

const cache = new Map<string, Promise<unknown>>();

export function get<T>(url: string): Promise<T> {
  if (!cache.has(url)) {
    const p = request<T>(url);
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return cache.get(url) as Promise<T>;
}

export function post<T>(url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method: "POST" };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  return request<T>(url, init);
}

export async function del(url: string): Promise<void> {
  await request(url, { method: "DELETE" });
}

async function openStream(url: string, init?: RequestInit, onOpen?: (res: Response) => void) {
  const res = await fetch(url, init);
  if (res.ok) onOpen?.(res);
  if (!res.ok || !res.body) {
    let msg = `请求失败（${res.status}）`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") msg = body.detail;
    } catch {
      /* 非 JSON 响应 */
    }
    throw new ApiError(msg);
  }
  return res.body.pipeThrough(new TextDecoderStream()).getReader();
}

/** 逐段读取文本流（选品建议） */
export async function streamText(url: string, onChunk: (s: string) => void, signal?: AbortSignal,
  onOpen?: (res: Response) => void) {
  const reader = await openStream(url, { signal }, onOpen);
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) onChunk(value);
  }
}

/** 逐行读取 NDJSON 流（上传处理进度） */
export async function streamLines<T>(url: string, init: RequestInit, onLine: (v: T) => void) {
  const reader = await openStream(url, init);
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onLine(JSON.parse(line) as T);
    }
  }
}

/** 清掉某个数据集的缓存（上传、删除、重新归纳方面之后） */
export function invalidate(prefix: string) {
  for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k);
}

export function qs(params: Record<string, string | number | boolean | null | undefined>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
}

/** 条件第一次成立时调用一次（用于通知父组件「这一块已经加载好」） */
export function useOnce(cond: boolean, fn?: () => void) {
  const fired = useRef(false);
  useEffect(() => {
    if (cond && !fired.current) {
      fired.current = true;
      fn?.();
    }
  }, [cond]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * 读取接口数据。url 变化时保留上一次的数据直到新数据到达，切换筛选时画面不闪空白。
 */
export function useApi<T>(url: string | null) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: !!url,
  });
  const current = useRef(url);

  useEffect(() => {
    current.current = url;
    if (!url) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    get<T>(url).then(
      (data) => current.current === url && setState({ data, error: null, loading: false }),
      (e: Error) => current.current === url && setState((s) => ({ ...s, error: e.message, loading: false })),
    );
  }, [url]);

  return state;
}
