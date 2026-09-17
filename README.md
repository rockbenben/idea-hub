<div align="center">

<img src="web/public/logo.png" alt="365 Idea Hub" width="96">

# 365 开源计划 · Idea Hub

> 一个「提需求」和「晒成品」合在一起的站点：用户提需求，你做出来，同一张卡片直接变成作品展示

[English](./README.en.md) · **简体中文**

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE) [![365 开源计划 #028](https://img.shields.io/badge/365%20%E5%BC%80%E6%BA%90%E8%AE%A1%E5%88%92-%23028-1f6feb)](https://github.com/rockbenben/365opensource)

[在线体验](https://365.aishort.top)

![og-card](web/public/og-card.png)

</div>

## 这是什么

一个自托管的**需求收集板 + 作品展示墙**，两件事共用一条数据。

访客提交「我想要一个 XX 工具」，其他人点赞、评论；站长在后台审核、排队、开发；做完后把成品名、简介、封面、源码和体验链接填回**同一条记录**——那张需求卡片就地变成作品卡片，需求原文仍然留在上面，谁提的、当初想解决什么，一眼可查。

被拒绝的需求也不删，连同拒绝理由一起公开，后来的投稿人能看到什么样的需求不会被接。

原本这套流程是「飞书表格收集 + 另做一个页面展示作品」两张皮，这个项目把它合成了一个站。它是为 [365 开源计划](https://github.com/rockbenben/365opensource) 做的，但没有绑死——任何「接受用户提需求 → 做出来 → 展示出来」的场景都能直接 fork 用。

## 一条需求的一生

单表 `items`，一行记录走完全程，不存在「需求表」和「项目表」的同步问题：

| 状态 | 谁在动 | 发生了什么 |
| --- | --- | --- |
| `pending` | 访客提交 | 待审核，**仅后台可见**，公开列表里查不到 |
| `queued` | 站长接单 | 进入排队，后台手动授予钢印编号 `001`…（`number` 全表唯一） |
| `in_progress` | 站长开工 | 卡片盖「开发中」印章 |
| `delivered` | 站长交付 | 补齐成品名/简介/封面/GitHub/Demo，变成作品卡片 |
| `rejected` | 站长任意阶段可转 | 公开展示拒绝理由；按约定不给编号，`number` 留空 |

访客侧还有两件事：**点赞**（cookie 身份，免登录）和**评论**（限速 + 后台可删）。想插队的可以赞助加急，卡片上会盖「赞助」印章并署名。

## 页面

| 路径 | 内容 |
| --- | --- |
| `/` | 项目墙：统计条 + 按状态/分类筛选 + 搜索，需求与成品混排 |
| `/submit` | 提交需求表单（含赞助加急入口） |
| `/item/:id` | 详情：需求原文、成品信息、点赞、评论 |
| `/admin` | 管理台：全字段编辑、改状态、评论管理、一键抓取封面 |

## 特性

- 🎫 **工单美学** — 牛皮纸、印章、钢印编号的生产登记单视觉系统；印章只标记例外状态（开发中 / 排队 / 拒绝 / 赞助），交付件保持干净
- 🌐 **中英双语** — UI 全量双语（自动检测 + 手动切换，优先级 `?lang=` > `localStorage` > 浏览器语言）；成品名/简介中英分字段存储，英文界面优先取英文内容
- 👍 **零登录互动** — 点赞用 cookie 认身份，评论只要昵称，没有账号体系也没有第三方登录
- 🖼 **一键抓封面** — 后台输入项目地址即可抓取 OG 图；接上 R2 还能把图归档到自己的存储，不依赖对方服务器
- 🔔 **企业微信通知** — 新需求提交即推送（可选）；webhook 地址存 Worker Secret，不入库也不下发前端
- 🛡 **防滥用** — 蜜罐字段、同 IP 限速（每小时 5 条需求 / 10 条评论）、链接仅允许 http(s)、编码校验；联系方式和 IP 哈希不进任何公开接口

## 技术栈

刻意做小：**没有前端框架**，vanilla TypeScript + 手写路由，全站约 2500 行 TS。

```
Cloudflare Workers  ← 运行时，同时托管 API 和前端静态资源
├── Hono            ← 路由（worker/routes 三个文件：public / engagement / admin）
├── D1 (SQLite)     ← 单表 items + votes + comments
└── R2 (可选)       ← 封面图归档
Vite + TS           ← 前端构建，产物由 Workers Assets 直接吐出
Vitest              ← 测试（@cloudflare/vitest-pool-workers，跑真 Worker 环境）
```

不需要 Node 服务器、不需要数据库实例，Cloudflare 免费额度足够跑起来。

## 分类

| key | 中文 | English |
|-----|------|---------|
| `web` | 网页工具 | Web |
| `extension` | 浏览器扩展 | Extension |
| `desktop` | 桌面应用 | Desktop |
| `mobile` | 移动端 | Mobile |
| `script_cli` | 脚本/命令行 | Script & CLI |
| `game` | 游戏 | Game |
| `other` | 其他 | Other |

## 自托管

数据模型、API 概览、本地开发与部署见 **[SELF-HOSTING.md](SELF-HOSTING.md)**。

只是想提需求或看项目，直接去 [365.aishort.top](https://365.aishort.top) 就行。

## 关于 365 开源计划

[365 开源计划](https://github.com/rockbenben/365opensource) 的第 **#028** 个项目——一个人 + AI，一年 300+ 个开源项目，提需求 → 24h 交付 → 全部开源。[提交你的需求 →](https://365.aishort.top/) · [Discord](https://discord.gg/PZTQfJ4GjX) · [Telegram](https://t.me/aishort_top)

---
[@rockbenben](https://github.com/rockbenben) · 公众号「新效率」 · [MIT](./LICENSE)
