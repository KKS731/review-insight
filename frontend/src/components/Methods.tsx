import { useApi, type DatasetInfo, type ModelMetrics } from "../api";
import { aspectIcon, num, pct } from "../format";

const MAPPING_NAMES: Record<string, string> = {
  text: "评论正文", title: "标题", rating: "星级", date: "日期", product_id: "商品",
  helpful_votes: "有用票数", verified_purchase: "认证购买",
};

export function Methods({ ds }: { ds: DatasetInfo }) {
  const { data: m } = useApi<ModelMetrics>("/api/model");
  const sets = m ? [...new Set(m.results.map((r) => r.set))] : [];
  const models = m ? [...new Set(m.results.map((r) => r.model))] : [];
  const acc = (set: string, model: string) => m?.results.find((r) => r.set === set && r.model === model)?.accuracy;

  return (
    <article className="methods">
      <h1>数据与方法</h1>

      <section>
        <h2>这份数据</h2>
        <dl className="facts">
          <dt>名称</dt><dd>{ds.name}</dd>
          <dt>评论</dt><dd className="tnum">{num(ds.reviews)} 条，{ds.products.length} 款商品</dd>
          {ds.date_range && <><dt>时间</dt><dd className="tnum">{ds.date_range[0]} 至 {ds.date_range[1]}</dd></>}
          <dt>来源</dt>
          <dd>
            {ds.kind === "sample" ? (
              <>UCSD McAuley Lab 公开的 <a href="https://amazon-reviews-2023.github.io/" target="_blank" rel="noreferrer">Amazon Reviews 2023</a>（Appliances 类），选取评论数最多的 6 个品牌各一款便携制冰机。</>
            ) : (
              <>上传的文件 {ds.source}</>
            )}
          </dd>
          {ds.kind === "upload" && Object.keys(ds.mapping).length > 0 && (
            <>
              <dt>列对应</dt>
              <dd>{Object.entries(ds.mapping).map(([k, v]) => `${MAPPING_NAMES[k] ?? k}：${v}`).join("；")}</dd>
            </>
          )}
          {ds.notes.length > 0 && <><dt>说明</dt><dd>{ds.notes.join("；")}</dd></>}
        </dl>
      </section>

      <section>
        <h2>好评和差评怎么分</h2>
        <p>有星级时，4–5 星算好评，1–2 星算差评，3 星算中评。没有星级时，由情感模型根据文字判断：模型给出的好评概率高于 65% 算好评，低于 35% 算差评，中间算中评。</p>
        <p>模型同时会对每条有星级的评论再判断一次，两者明显矛盾的（比如 5 星但文字在抱怨）单独标出来。</p>
      </section>

      <section>
        <h2>情感模型</h2>
        {m && (
          <>
            <p>
              从 Amazon Reviews 2023 的小家电类评论中随机抽取好评、差评各 {num(m.train.per_class)} 条训练（不含示例的 6 款商品），
              特征为 {num(m.train.features)} 个一元和二元词组的 TF-IDF 值。下表为各方法在不同测试集上的准确率：
            </p>
            <div className="table-scroll">
              <table className="metrics">
                <thead>
                  <tr><th>方法</th>{sets.map((s) => <th key={s}>{s}</th>)}</tr>
                </thead>
                <tbody>
                  {models.map((mo) => (
                    <tr key={mo}>
                      <th scope="row">{mo}</th>
                      {sets.map((s) => <td key={s} className="tnum">{acc(s, mo) !== undefined ? pct(acc(s, mo)!, 1) : ""}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>逻辑回归和 DeepSeek 只差 1.5 个百分点，但大模型每条评论都要调用一次接口，所以批量判断用本地模型，大模型只用来写选品建议。</p>
            <div className="feature-words">
              <p><b className="tone-neg">差评特征词</b>{m.top_features.neg.slice(0, 18).join("，")}</p>
              <p><b className="tone-pos">好评特征词</b>{m.top_features.pos.slice(0, 18).join("，")}</p>
            </div>
          </>
        )}
      </section>

      <section>
        <h2>指标</h2>
        <dl className="facts">
          <dt>吐槽率</dt><dd>差评中提到该方面的评论数 ÷ 全部评论数，即每 100 条评论里有几条在吐槽它。</dd>
          <dt>夸赞率</dt><dd>好评中提到该方面的评论数 ÷ 全部评论数。</dd>
          <dt>用词差异</dt><dd>比较一个词在差评和好评中出现的评论数，用对数似然比（Dunning, 1993）检验差异是否显著，只保留 p &lt; 0.001 的词。</dd>
          <dt>原话排序</dt><dd>按「有用」票数排序；每条评论只取一句，差评取模型判断最负面的句子，好评取最正面的。</dd>
        </dl>
      </section>

      <section>
        <h2>评价方面：{ds.lexicon.title}</h2>
        <p>评论经过分词、去停用词和词形还原后，与下面的词条比对，命中任一词条即算提到该方面。</p>
        <dl className="lexicon">
          {ds.lexicon.aspects.map((a) => {
            const Icon = aspectIcon(a.id);
            return (
              <div key={a.id}>
                <dt><Icon size={17} strokeWidth={1.75} aria-hidden />{a.name}</dt>
                <dd>{a.terms.join(", ")}</dd>
              </div>
            );
          })}
        </dl>
      </section>
    </article>
  );
}
