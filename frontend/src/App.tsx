import { useCallback, useEffect, useState } from "react";
import { del, get, invalidate, useApi, type DatasetBrief, type DatasetInfo, type Health } from "./api";
import { Header } from "./components/Header";
import { Methods } from "./components/Methods";
import { Upload } from "./components/Upload";
import { ReportPage } from "./ReportPage";

type Page = "report" | "methods";

/** 地址栏：#数据集id 或 #数据集id/methods，刷新和分享都能回到同一页 */
function readHash(): { id: string | null; page: Page } {
  const [id, page] = decodeURIComponent(location.hash.slice(1)).split("/");
  return { id: id || null, page: page === "methods" ? "methods" : "report" };
}

export function App() {
  const [route, setRoute] = useState(readHash);
  const [datasets, setDatasets] = useState<DatasetBrief[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dropped, setDropped] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const health = useApi<Health>("/api/health");

  const loadDatasets = useCallback(async () => {
    invalidate("/api/datasets");
    try {
      setDatasets(await get<DatasetBrief[]>("/api/datasets"));
    } catch (e) {
      setError(`连不上后端服务：${(e as Error).message}`);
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

  const currentId = route.id && datasets.some((d) => d.id === route.id) ? route.id : datasets[0]?.id ?? null;
  const ds = useApi<DatasetInfo>(currentId ? `/api/datasets/${currentId}` : null);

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
      if (f) { setDropped(f); setUploadOpen(true); }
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

  return (
    <>
      <a className="skip" href="#main">跳到正文</a>
      <Header
        datasets={datasets}
        currentId={currentId}
        page={route.page}
        onSwitch={(id) => go(id, route.page)}
        onPage={(p) => go(currentId, p)}
        onUpload={() => { setDropped(null); setUploadOpen(true); }}
        onDelete={onDelete}
      />

      <main id="main">
        {error && <p className="error page-error">{error}</p>}
        {ds.error && <p className="error page-error">{ds.error}</p>}
        {ds.data && ds.data.id === currentId && (
          route.page === "methods"
            ? <Methods ds={ds.data} />
            : <ReportPage key={ds.data.id} ds={ds.data} llm={!!health.data?.llm} onUpload={() => { setDropped(null); setUploadOpen(true); }} />
        )}
      </main>

      <Upload
        open={uploadOpen}
        file={dropped}
        llm={!!health.data?.llm}
        onClose={() => setUploadOpen(false)}
        onDone={async (info) => {
          setUploadOpen(false);
          await loadDatasets();
          go(info.id);
        }}
      />

      <div className={`drop-hint ${dragging ? "is-on" : ""}`} aria-hidden>
        <p>松开即可上传</p>
      </div>
    </>
  );
}
