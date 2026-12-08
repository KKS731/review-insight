# Review Insight · 跨境电商英文评论洞察

上传亚马逊等平台的英文买家评论，自动统计好评 / 差评，提炼买家吐槽和夸赞的高频点，对比竞品，辅助选品。

> 开发中：后端搭建阶段，前端待定。

## 目录

```
backend/app/     FastAPI 后端
scripts/         数据准备与模型训练脚本
data/sample/     示例数据：亚马逊便携制冰机头部竞品评论
data/models/     训练好的情感分类模型
data/aspects/    评论方面词典
data/raw/        原始语料（不提交，需自行下载）
tests/           接口测试
```

## 数据来源

示例数据来自 UCSD McAuley Lab 公开的 [Amazon Reviews 2023](https://amazon-reviews-2023.github.io/) 数据集（Appliances 类）。
