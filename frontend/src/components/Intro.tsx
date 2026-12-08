import { ChartColumn, FileText, FileUp, Tags } from "lucide-react";

const STEPS = [
  { icon: FileUp, title: "上传评论", text: "CSV、Excel 或 JSON，一行一条英文评论" },
  { icon: Tags, title: "自动归类", text: "区分好评与差评，按耐用性、售后、噪音等方面归类" },
  { icon: ChartColumn, title: "对比竞品", text: "看每款被吐槽和被夸的地方，读买家原话" },
  { icon: FileText, title: "选品建议", text: "DeepSeek 根据统计结果写出结论" },
];

/** 首页：说明这是什么工具，从上传文件开始。 */
export function Intro({ onUpload, onSample }: { onUpload: () => void; onSample: () => void }) {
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
        <button type="button" className="btn btn-primary btn-lg" onClick={onUpload}>上传评论文件</button>
        <span className="quiet">或把文件拖进页面</span>
      </div>
      <p className="intro-sample">
        没有文件？
        <button type="button" className="btn-text" onClick={onSample}>用示例数据试试</button>
        <span className="quiet">亚马逊评论最多的 6 款便携制冰机，20,523 条评论</span>
      </p>
    </section>
  );
}
