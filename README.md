# Review Insight · 跨境电商英文评论洞察

打开首页上传亚马逊等平台的英文买家评论，分析结果按顺序逐块生成：自动统计好评 / 差评，提炼买家**吐槽**和**夸赞**的高频点，对比竞品，并由大模型生成选品报告，辅助跨境卖家选品。

内置示例：亚马逊评论数最多的 6 款便携制冰机（AGLUCKY、GE Profile Opal、EUHOMY、Silonn、hOmeLabs、Frigidaire），共 20,523 条真实买家评论。

## 功能

| 功能 | 说明 | 用到的方法 |
|---|---|---|
| 上传评论 | CSV / Excel / JSON / JSONL，自动识别评论、星级、日期、商品等列；兼容亚马逊导出格式（`4.0 out of 5 stars`、`Reviewed in … on March 3, 2023`） | 规则解析 |
| 好评 / 差评 | 有星级按星级（4–5 好评、1–2 差评）；没有星级用情感模型判断；标出「星级与文字矛盾」的评论 | TF-IDF + 逻辑回归 |
| 吐槽点 / 夸赞点 | 12 个评价方面（耐用性、售后、制冰速度、噪音、漏水……）的吐槽率、夸赞率、净口碑和代表原句 | 方面词典 + 词形还原 |
| 关键性分析 | 差评中显著多于好评的词，反之亦然 | 对数似然比（Dunning 1993） |
| 竞品对比 | 商品 × 方面 的吐槽率矩阵，指出每个方面最好 / 最差的竞品 | 统计 |
| 趋势 | 评分、差评占比、某方面吐槽率随时间的变化 | 统计 |
| 索引行 | 关键词在评论中的上下文（KWIC） | 语料库检索 |
| 选品建议 | 把统计结果交给 DeepSeek，逐字流式写出结论、各款优劣、共有问题、选品和 Listing 建议 | 大模型 |
| 自动归纳方面 | 上传其他品类时，由 DeepSeek 根据关键词归纳评价方面 | 关键性分析 + 大模型 |

## 运行

**便携版（Windows，免安装）**：解压 `评论分析_便携版.zip`，双击 `评论分析.exe`，浏览器会自动打开；关掉黑色窗口即退出。

**从源码运行**：需要 Python 3.10+ 和 Node.js 18+。

```bash
# 后端依赖
pip install -r requirements.txt
python -c "import nltk; [nltk.download(p) for p in ['stopwords', 'wordnet', 'omw-1.4', 'vader_lexicon']]"
cp .env.example .env          # 可选：填入 DeepSeek API Key，用于生成选品建议

# 前端打包（产物在 frontend/dist，由后端直接托管）
cd frontend && npm install && npm run build && cd ..

# 启动
uvicorn backend.app.main:app --port 8000
```

打开 http://127.0.0.1:8000 使用；接口文档在 http://127.0.0.1:8000/docs 。

开发前端时另开一个终端运行 `cd frontend && npm run dev`，访问 http://127.0.0.1:5173（接口自动转发到 8000 端口）。

测试：`python -m pytest -q`；界面截图检查：`cd frontend && npm run shot`

打包便携版（需先构建前端并 `pip install pyinstaller`）：

```bash
python scripts/package.py --out ../评论分析_便携版.zip --extra 测试评论.xlsx
```

加 `--with-env` 会把本地 `.env` 里的 DeepSeek 密钥一起打进压缩包。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 服务状态（是否配置了大模型、情感模型） |
| GET | `/api/model` | 情感模型训练信息与各方法准确率对比 |
| POST | `/api/classify` | 对任意英文文本判断好评 / 差评，可返回判断依据 |
| GET | `/api/lexicons` | 可用的方面词典 |
| GET | `/api/datasets` | 数据集列表 |
| POST | `/api/datasets` | 上传评论文件（表单字段：`file`、`name`、`lexicon`、`mapping`） |
| POST | `/api/datasets/stream` | 上传并分析，逐行返回处理进度（NDJSON），最后一行是数据集信息 |
| POST | `/api/datasets/preview` | 只解析不保存，查看自动识别的列 |
| GET / DELETE | `/api/datasets/{id}` | 数据集信息 / 删除上传的数据集 |
| POST | `/api/datasets/{id}/aspects/induce` | DeepSeek 自动归纳方面词典 |
| GET | `/api/datasets/{id}/overview` | 总览（可加 `?product=`） |
| GET | `/api/datasets/{id}/products` | 各商品概况与主要吐槽 / 夸赞点 |
| GET | `/api/datasets/{id}/trend` | 趋势（`freq=auto/M/Q/Y`，`aspect=`） |
| GET | `/api/datasets/{id}/keyness` | 关键性分析（`target=neg&reference=pos`） |
| GET | `/api/datasets/{id}/aspects` | 各方面吐槽率、夸赞率 |
| GET | `/api/datasets/{id}/aspects/{aspect}/examples` | 代表性原句（带高亮区间） |
| GET | `/api/datasets/{id}/compare` | 竞品 × 方面 对比矩阵 |
| GET | `/api/datasets/{id}/kwic` | 索引行（`term=stopped working`） |
| GET | `/api/datasets/{id}/reviews` | 评论检索（按商品、好差评、星级、方面、关键词、矛盾评论筛选） |
| GET | `/api/datasets/{id}/reviews/{rid}` | 单条评论详情与模型判断依据 |
| GET | `/api/datasets/{id}/report` | 选品建议，Markdown 逐段流式返回（`?regenerate=true` 重新生成） |

指标定义：
- **吐槽率**：差评且提到该方面的评论数 ÷ 该商品全部评论数（每 100 条评论里有几条在吐槽它）
- **夸赞率**：好评且提到该方面的评论数 ÷ 全部评论数
- **净口碑**：(好评提及 − 差评提及) ÷ (好评提及 + 差评提及)，−1 全是吐槽，+1 全是夸赞

## 情感模型

在 Amazon Reviews 2023 小家电类中随机抽取好评、差评各 50,000 条（排除示例的 6 款商品）训练，`scripts/train_sentiment.py` 可复现：

| 方法 | 同类其他商品 | 制冰机评论 | 制冰机评论标题（短文本） |
|---|---|---|---|
| TF-IDF + 逻辑回归（采用） | 93.5% | 91.6% | 90.9% |
| TF-IDF + 朴素贝叶斯 | 92.2% | 88.9% | 88.8% |
| VADER 情感词典 | 74.7% | 78.7% | 75.0% |

在 200 条制冰机评论抽样上，DeepSeek 零样本 94.0%，逻辑回归 92.5%。大模型只高 1.5 个百分点但每条都要调用 API，所以批量判断用本地模型，大模型只用于写报告。

## 目录

```
frontend/src/    前端（React + Vite）
backend/app/
  main.py        接口
  loader.py      上传文件解析、列识别
  store.py       数据集管理
  analysis.py    统计分析
  aspects.py     方面词典与高亮
  sentiment.py   情感模型
  report.py      AI 报告、自动归纳方面
  llm.py         DeepSeek 调用
  textutil.py    清洗、分词、词形还原
scripts/
  build_sample.py     从原始语料抽取示例数据
  train_sentiment.py  训练并评估情感模型
  build_test_file.py  从原始语料导出某类商品的上传测试表格
  package.py          打包 Windows 便携版
launcher.py      便携版启动器
data/
  sample/   示例数据（评论、商品信息、一份已生成的 AI 报告）
  models/   情感模型及评估结果
  aspects/  方面词典（制冰机专用、通用）
  raw/      原始语料（不提交）
tests/      接口测试
```

## 数据准备（仅重新生成示例数据或重新训练时需要）

原始语料来自 UCSD McAuley Lab 公开的 [Amazon Reviews 2023](https://amazon-reviews-2023.github.io/)（Appliances 类，约 1.2GB），国内可从镜像下载到 `data/raw/`：

```bash
BASE=https://hf-mirror.com/datasets/McAuley-Lab/Amazon-Reviews-2023/resolve/main/raw
curl -L -C - -o data/raw/meta_Appliances.jsonl $BASE/meta_categories/meta_Appliances.jsonl
curl -L -C - -o data/raw/Appliances.jsonl      $BASE/review_categories/Appliances.jsonl
python scripts/build_sample.py
python scripts/train_sentiment.py --deepseek
```

数据引用：Hou, Y., Li, J., He, Z., Yan, A., Chen, X., & McAuley, J. (2024). *Bridging Language and Items for Retrieval and Recommendation*. arXiv:2403.03952.
