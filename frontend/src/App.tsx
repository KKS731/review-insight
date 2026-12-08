import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { del, get, invalidate, post, streamLines, useApi, type DatasetBrief, type DatasetInfo, type Health, type JobEvent } from "./api";
import { Header } from "./components/Header";
import { Intro } from "./components/Intro";
import { Methods } from "./components/Methods";
import { Progress, type Step, type StepStatus } from "./components/Progress";
import { ColumnPicker } from "./components/Upload";
import { num } from "./format";
import { ReportPage, reportSteps } from "./ReportPage";

type Page = "report" | "methods";
const SAMPLE_ID = "ice-makers";

/** 地址栏：#数据集id 或 #数据集id/methods；空白即首页 */
function readHash(): { id: string | null; page: Page } {
  const [id, page] = decodeURIComponent(location.hash.slice(1)).split("/");
  return { id: id || null, page: page === "methods" ? "methods" : "report" };
}

const UPLOAD_STEPS: Step[] = [
  { key: "parse", label: "读取文件", status: "running" },
  { key: "sentiment", label: "判断好评与差评", status: "pending" },
  { key: "aspects", label: "归类评价方面", status: "pending" },
];

const ACCEPT = ".csv,.tsv,.xlsx,.xls,.json,.jsonl";

export function App() {
  const [route, setRoute] = useState(readHash);
  const [datasets, setDatasets] = useState<DatasetBrief[]>([]);
  const [picker, setPicker] = useState<{ file: File; columns: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const health = useApi<Health>("/api/health");

  // 进度面板
  const [steps, setSteps] = useState<Step[]>([]);
  const [progressTitle, setProgressTitle] = useState("");
  const [progressOpen, setProgressOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);   // 正在上传处理的文件名
  const carry = useRef<{ id: string; steps: Step[] } | null>(null); // 上传阶段已完成的步骤，交给分析阶段接着显示

  const loadDatasets = useCallback(async () => {
    invalidate("/api/datasets");
    try {
      const list = await get<DatasetBrief[]>("/api/datasets");
      setDatasets(list);
      return list;
    } catch (e) {
      setError(`连不上后端服务：${(e as Error).message}`);
      return [];
    }
  }, []);

  useEffect(() => { loadDatasets(); }, [loadDatasets]);
  useEffect(() => {
    const on = () => setRoute(readHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const go = (id: string | null, page: Page = "report") => {
    location.hash = id ? (page === "methods" ? `${id}/methods` : id) : "";
    window.scrollTo({ top: 0 });
  };

  const currentId = route.id && datasets.some((d) => d.id === route.id) ? route.id : null;
  const ds = useApi<DatasetInfo>(currentId ? `/api/datasets/${currentId}` : null);
  const info = ds.data && ds.data.id === currentId ? ds.data : null;

  // 打开一个数据集：进度面板列出要生成的各部分（上传来的会接着上传阶段的步骤）。
  // 用布局阶段的副作用，保证在页面各部分开始汇报进度之前先把步骤列表准备好。
  useLayoutEffect(() => {
    if (!info || route.page !== "report") return;
    const prev = carry.current?.id === info.id ? carry.current.steps : [];
    carry.current = null;
    setSteps([...prev, ...reportSteps(info)]);
    setProgressTitle(info.name);
    setProgressOpen(true);
  }, [info?.id, route.page]); // eslint-disable-line react-hooks/exhaustive-deps

  const setStep = useCallback((key: string, status: StepStatus, detail?: string) => {
    setSteps((list) => list.map((s) => (s.key === key ? { ...s, status, detail: detail ?? s.detail } : s)));
  }, []);

  // 全部完成后收起进度面板
  useEffect(() => {
    if (!progressOpen || !steps.length) return;
    if (steps.every((s) => s.status === "done" || s.status === "skipped")) {
      const t = window.setTimeout(() => setProgressOpen(false), 1600);
      return () => window.clearTimeout(t);
    }
  }, [steps, progressOpen]);

  /** 选好文件就直接分析：列、词典、名称都由后端自动决定 */
  async function startUpload(file: File, mapping?: Record<string, string>) {
    setPicker(null);
    setError(null);
    const name = file.name.replace(/\.[^.]+$/, "");
    setPending(name);
    setProgressTitle(name);
    let list = UPLOAD_STEPS;
    setSteps(list);
    setProgressOpen(true);
    location.hash = "";
    window.scrollTo({ top: 0 });

    const update = (key: string, status: StepStatus, detail?: string) => {
      if (!list.some((s) => s.key === key)) list = [...list, { key, label: "AI 归纳评价方面", status: "pending" }];
      list = list.map((s) => (s.key === key ? { ...s, status, detail: detail ?? s.detail } : s));
      setSteps(list);
    };

    const form = new FormData();
    form.append("file", file);
    form.append("name", name);
    form.append("lexicon", "auto");
    form.append("induce", "auto");
    if (mapping) form.append("mapping", JSON.stringify(mapping));

    try {
      await streamLines<JobEvent>("/api/datasets/stream", { method: "POST", body: form }, async (ev) => {
        if (ev.stage === "parse") {
          update("parse", "done", `${num(ev.rows ?? 0)} 条，${ev.products} 款商品`);
          update("sentiment", "running");
        } else if (ev.stage === "sentiment") {
          if (ev.status === "done") update("sentiment", "done", `差评 ${num(ev.neg ?? 0)} 条`);
          else update("sentiment", "running");
        } else if (ev.stage === "aspects") {
          if (ev.status === "done") update("aspects", "done", `${ev.aspects} 个方面`);
          else update("aspects", "running");
        } else if (ev.stage === "induce") {
          update("induce", ev.status === "start" ? "running" : ev.status === "done" ? "done" : "skipped",
            ev.status === "done" ? `${ev.aspects} 个方面` : undefined);
        } else if (ev.stage === "error") {
          throw new Error(ev.message);
        } else if (ev.stage === "done" && ev.dataset) {
          carry.current = { id: ev.dataset.id, steps: list };
          await loadDatasets();
          setPending(null);
          go(ev.dataset.id);
        }
      });
    } catch (e) {
      setPending(null);
      const msg = (e as Error).message;
      // 找不到评论正文那一列：问用户是哪一列，其余照旧自动
      if (msg.includes("评论正文")) {
        setProgressOpen(false);
        try {
          const fd = new FormData();
          fd.append("file", file);
          const pv = await post<{ columns: string[] }>("/api/datasets/preview", fd);
          if (pv.columns.length) { setPicker({ file, columns: pv.columns }); return; }
        } catch {
          /* 读不出列名就按普通错误处理 */
        }
      }
      const running = list.find((s) => s.status === "running");
      if (running) update(running.key, "error");
      setError(msg);
    }
  }

  const uploadRef = useRef(startUpload);
  uploadRef.current = startUpload;

  // 把文件拖进窗口任意位置即可上传
  useEffect(() => {
    let depth = 0;
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (hasFile(e)) { depth++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (hasFile(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const over = (e: DragEvent) => { if (hasFile(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const f = e.dataTransfer?.files[0];
      if (f) uploadRef.current(f);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const onDelete = async (id: string) => {
    const d = datasets.find((x) => x.id === id);
    if (!d || !confirm(`删除「${d.name}」？上传的文件和分析结果都会被删除。`)) return;
    await del(`/api/datasets/${id}`);
    invalidate(`/api/datasets/${id}`);
    await loadDatasets();
    if (id === currentId) go(null);
  };

  const openUpload = () => fileInput.current?.click();

  return (
    <>
      <a className="skip" href="#main">跳到正文</a>
      <Header
        datasets={datasets}
        currentId={currentId}
        page={route.page}
        onHome={() => go(null)}
        onSwitch={(id) => go(id, route.page)}
        onPage={(p) => go(currentId ?? SAMPLE_ID, p)}
        onUpload={openUpload}
        onDelete={onDelete}
      />

      <main id="main">
        {error && <p className="error page-error">{error}</p>}
        {ds.error && <p className="error page-error">{ds.error}</p>}

        {!currentId && !pending && (!route.id || datasets.length > 0) && <div className="report"><Intro onUpload={openUpload} onSample={() => go(SAMPLE_ID)} /></div>}

        {pending && (
          <div className="report">
            <section className="hero">
              <div className="hero-head">
                <h1>{pending}</h1>
                <p className="hero-meta"><span>正在分析</span></p>
              </div>
            </section>
          </div>
        )}

        {info && !pending && (
          route.page === "methods"
            ? <Methods ds={info} />
            : <ReportPage key={info.id} ds={info} llm={!!health.data?.llm} onStep={setStep} />
        )}
      </main>

      <input ref={fileInput} type="file" accept={ACCEPT} hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) startUpload(f); e.target.value = ""; }} />

      <ColumnPicker
        file={picker?.file ?? null}
        columns={picker?.columns ?? []}
        onPick={(col) => picker && startUpload(picker.file, { text: col })}
        onClose={() => setPicker(null)}
      />

      <Progress open={progressOpen} title={progressTitle} steps={steps} onClose={() => setProgressOpen(false)} />

      <div className={`drop-hint ${dragging ? "is-on" : ""}`} aria-hidden>
        <p>松开即可上传</p>
      </div>
    </>
  );
}
