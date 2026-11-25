# 自托管 · 365 Idea Hub

只是想提需求或看项目？直接去 [365.aishort.top](https://365.aishort.top)，不用读这里。

## 数据模型

单表 `items`，一个工单从提交到交付（或拒绝）全程是同一行：

| 分组 | 字段 | 说明 |
| --- | --- | --- |
| 登记（访客提交） | `request` / `request_detail` / `request_extra` / `reference_url` / `category` / `submitter` / `contact` | `contact` 仅后台可见 |
| 流程 | `status` / `reject_reason` / `priority` / `rush_amount` / `sponsor_name` / `votes_count` / `number` | `number` 由后台手动填写（全表 UNIQUE），约定在接单或交付时授予、拒绝件留 NULL |
| 交付（管理员填） | `product_name(_en)` / `tagline(_en)` / `cover_url` / `github_url` / `demo_url` / `featured` / `delivered_at` | |

状态机：`pending`（待审，仅后台可见）→ `queued` → `in_progress` → `delivered`，任意阶段可转 `rejected`（附拒绝原因，公开）。

## API 概览

```text
GET  /api/items                 列表(status/category/q/分页;pending 永不可见)
POST /api/items                 提交需求(蜜罐 + 同 IP 限速)
GET  /api/items/:id             详情(含可见评论;rejected 可读)
POST /api/items/:id/vote        点赞开关(cookie 身份)
POST /api/items/:id/comments    发表评论
GET  /api/votes                 当前访客已赞项目与最新赞数(no-store)
GET  /api/stats                 统计
/api/admin/*                    管理(Bearer ADMIN_TOKEN):全字段编辑、评论管理、抓取 OG 封面
```

## 本地开发

开发环境需要 Node.js 22.12 或更高版本。

```bash
npm ci
npx wrangler d1 execute 365-idea-hub --local --file worker/schema.sql   # 初始化本地库
npm run build
npx wrangler dev        # 全栈，默认端口 8787
npm run dev             # 在另一个终端启动 Vite 热更新，API 请求转发到 8787
npm test
```

如果 Wrangler 使用其他端口，将 `IDEA_HUB_API_ORIGIN` 设为对应地址后再启动 Vite。

## 部署

```bash
# 建库后初始化表并配置密钥
npx wrangler d1 execute 365-idea-hub --remote --file worker/schema.sql
npx wrangler secret put ADMIN_TOKEN            # 管理台口令
npx wrangler secret put WECHAT_WEBHOOK_URL     # 可选:企业微信通知

npm run deploy
```

`worker/schema.sql` 可重复执行并保留已有数据。现有表的结构变更需要应用专项迁移。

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
