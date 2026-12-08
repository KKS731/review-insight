import { ChartColumn, FileText, FileUp, Tags } from "lucide-react";
import type { DatasetInfo } from "../api";
import { num } from "../format";

const STEPS = [
  { icon: FileUp, title: "上传评论", text: "CSV、Excel 或 JSON，一行一条英文评论" },
  { icon: Tags, title: "自动归类", text: "区分好评与差评，按耐用性、售后、噪音等方面归类" },
  { icon: ChartColumn, title: "对比竞品", text: "看每款被吐槽和被夸的地方，读买家原话" },
  { icon: FileText, title: "选品建议", text: "DeepSeek 根据统计结果写出结论" },
];

/** 首页顶部的工具说明：第一次打开的人先知道这是做什么的。 */
export function Intro({ sample, onUpload }: { sample: DatasetInfo; onUpload: () => void }) {
  return (
    <section className="intro">
      <h1>亚马逊商品评论分析</h1>
      <p className="intro-lede">
        把同类商品的英文买家评论放在一起分析：统计好评和差评，找出各款商品被抱怨和被夸奖的地方，辅助跨境电商选品。
      </p>

      <ol className="steps">
        {STEPS.map(({ icon: Icon, title, text }) => (
          <li key={title}>
            <Icon size={26} strokeWidth={1.5} aria-hidden />
            <b>{title}</b>
            <span>{text}</span>
          </li>
        ))}
      </ol>

      <div className="intro-actions">
        <button type="button" className="btn btn-primary" onClick={onUpload}>上传评论文件</button>
        <a href="#overview" onClick={(e) => { e.preventDefault(); document.getElementById("overview")?.scrollIntoView({ behavior: "smooth" }); }}>
          查看示例分析
        </a>
      </div>

      <p className="intro-sample tnum">
        以下为示例：{sample.name}，共 {num(sample.reviews)} 条评论，来自 UCSD 公开的 Amazon Reviews 2023 数据集。
      </p>
    </section>
  );
}
