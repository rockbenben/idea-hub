<div align="center">

<img src="web/public/logo.png" alt="365 Idea Hub" width="96">

# 365 开源计划 · Idea Hub

中文 | [English](./README.en.md)

> 365 开源计划 #028 · 365 计划的创意收集与项目展示站，替代飞书表格

**提需求 → 24h 交付 → 全部开源**

[在线体验](https://365.aishort.top)

![og-card](web/public/og-card.png)

</div>

## 这是什么

365 开源计划的需求收集与项目展示站，替代原来的飞书表格收集流程。

- **访客**：提交工具需求、点赞、评论讨论、浏览全部已交付项目（在线体验与源码直达）
- **站长**：管理台一站式审核、排期、标记交付、登记成品信息（中英）、一键抓取封面
- **透明**：被拒绝的需求连同拒绝原因公开可查，给后来的投稿人参考

## 特性

- 🎫 **工单美学** — 牛皮纸、印章、钢印编号的生产登记单视觉系统；印章只标记例外状态（开发中/排队/拒绝/赞助）
- 🌐 **中英双语** — UI 全量双语（自动检测 + 手动切换，顺序 `?lang=` > `localStorage` > 浏览器语言）；成品名/简介中英分字段，英文界面优先英文内容
- 🗂 **单表工单模型** — 一条记录走完全生命周期，需求原文与成品信息共存一行
- 👍 **轻互动** — 点赞（cookie 身份，免登录）+ 评论（限速 + 后台管理），零外部依赖
- 🔔 **企业微信通知** — 新需求提交即推送（可选）
- 🛡 **防滥用** — 蜜罐字段、同 IP 限速、URL 白名单、编码校验；联系方式仅后台可见

## 技术栈

Cloudflare Workers（单 Worker:[Hono](https://hono.dev) API + Workers Assets 静态托管）· D1(SQLite)· Vite + 原生 TypeScript（无前端框架）· Vitest(workers-pool,81 项测试）

## 数据模型

单表 `items`，一个工单从提交到交付（或拒绝）全程是同一行：

| 分组 | 字段 | 说明 |
| --- | --- | --- |
| 登记（访客提交） | `request` / `request_detail` / `request_extra` / `reference_url` / `category` / `submitter` / `contact` | `contact` 仅后台可见 |
| 流程 | `status` / `reject_reason` / `priority` / `rush_amount` / `sponsor_name` / `votes_count` / `number` | `number` 在接单或交付时授予，拒绝件永远为 NULL |
| 交付（管理员填） | `product_name(_en)` / `tagline(_en)` / `cover_url` / `github_url` / `demo_url` / `featured` / `delivered_at` | |

状态机：`pending`（待审，仅后台可见）→ `queued` → `in_progress` → `delivered`，任意阶段可转 `rejected`（附拒绝原因，公开）。

## 分类

| key | 中文 | English |
|-----|------|---------|
| `web` | 网页工具 | Web |
| `extension` | 浏览器扩展 | Extension |
| `desktop` | 桌面应用 | Desktop |
| `script_cli` | 脚本/命令行 | Script & CLI |
| `game` | 游戏 | Game |
| `other` | 其他 | Other |

## API 概览

```
GET  /api/items                 列表(status/category/q/分页;pending 永不可见)
POST /api/items                 提交需求(蜜罐 + 同 IP 限速)
GET  /api/items/:id             详情(含可见评论;rejected 可读)
POST /api/items/:id/vote        点赞开关(cookie 身份)
POST /api/items/:id/comments    发表评论
GET  /api/stats                 统计
/api/admin/*                    管理(Bearer ADMIN_TOKEN):全字段编辑、评论管理、抓取 OG 封面
```

## 本地开发

```bash
npm install
npx wrangler d1 execute 365-idea-hub --local --file worker/schema.sql   # 初始化本地库
npx wrangler dev        # 全栈(API + 前端构建产物)
npm run dev             # 或:仅前端(Vite 热更新)
npm test                # 81 项测试
```

## 部署

```bash
# 一次性:建库、迁移、密钥
npx wrangler d1 execute 365-idea-hub --remote --file worker/schema.sql
npx wrangler secret put ADMIN_TOKEN            # 管理台口令
npx wrangler secret put WECHAT_WEBHOOK_URL     # 可选:企业微信通知

npm run deploy
```

### 封面归档（可选）

后台「抓取封面」默认把外链图片 URL 直接存下来；接一个绑定了自定义域名的 R2 桶，可以把图下载归档到自己的存储，不再依赖对方服务器：

```bash
npx wrangler r2 bucket create <你的桶名>
npx wrangler r2 bucket domain add <你的桶名> <你的域名>
```

然后把 `wrangler.jsonc` 里 `r2_buckets` 的 `bucket_name` 换成你的桶名，`worker/routes/admin.ts` 里的 `COVERS_PUBLIC_BASE` 换成你的域名。不需要这个功能就把 `r2_buckets` 整段删掉——抓取封面照常工作，只是不归档，直接返回原图外链。

> Fork 部署：在 `wrangler.jsonc` 改用你自己的 D1 `database_id`，并替换 `web/src/views/submit.ts` 中的赞助二维码。

### CI/CD

- `ci.yml`:push / PR 自动构建 + 测试
- `deploy.yml`:main 推送自动部署（需仓库 secret `CLOUDFLARE_API_TOKEN`;schema/数据迁移保持手动）

## 关于 365 开源计划

本项目是 [365 开源计划](https://github.com/rockbenben/365opensource) 的第 28 个项目。

一个人 + AI，一年 300+ 个开源项目。[提交你的需求 →](https://365.aishort.top/submit)

---

[@rockbenben](https://github.com/rockbenben) · 公众号「新效率」 · [MIT](./LICENSE)
