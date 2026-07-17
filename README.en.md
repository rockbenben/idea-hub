<div align="center">

<img src="web/public/logo.png" alt="365 Idea Hub" width="96">

# 365 Idea Hub

[中文](./README.md) | English

> 365 Open Source Plan #028 · Request-collection and project-showcase site for the plan, replacing the original Feishu spreadsheet

**Request → Shipped in 24h → Open source**

[Live site](https://365.aishort.top)

![og-card](web/public/og-card.png)

</div>

## What is this

The request-collection and project-showcase site for the 365 Open Source Plan — replacing the original Feishu spreadsheet workflow.

- **Visitors** submit tool requests, upvote, comment, and browse every delivered project (live demo and source one click away)
- **The maintainer** reviews, queues, marks delivery, fills in bilingual product info, and grabs covers — all from one admin console
- **Transparent by default**: rejected requests stay publicly browsable together with the rejection reason, so future submitters know what won't fly

## Features

- 🎫 **Job-ticket aesthetic** — kraft paper, rubber stamps, serial plates; stamps mark exception states only (in progress / queued / rejected / sponsored)
- 🌐 **Bilingual** — fully localized UI (auto-detected, manually switchable; order `?lang=` > `localStorage` > browser language); product name/tagline stored per-language, the English UI prefers English content
- 🗂 **Single-table item model** — one row carries the full lifecycle; the original request and the shipped product live side by side
- 👍 **Lightweight engagement** — votes (cookie identity, no login) + comments (rate-limited, moderated), zero external dependencies
- 🔔 **WeCom notifications** — optional webhook push on every new submission
- 🛡 **Abuse protection** — honeypot field, per-IP rate limits, URL scheme allowlist, encoding validation; contact info is admin-only

## Tech stack

Cloudflare Workers (a single Worker: [Hono](https://hono.dev) API + Workers Assets static hosting) · D1 (SQLite) · Vite + vanilla TypeScript (no frontend framework) · Vitest (workers pool, 81 tests)

## Data model

One table, `items` — a ticket stays the same row from submission to delivery (or rejection):

| Group | Fields | Notes |
| --- | --- | --- |
| Request (visitor-submitted) | `request` / `request_detail` / `request_extra` / `reference_url` / `category` / `submitter` / `contact` | `contact` is admin-only |
| Process | `status` / `reject_reason` / `priority` / `rush_amount` / `sponsor_name` / `votes_count` / `number` | `number` is assigned when accepted or delivered; rejected items never get one |
| Delivery (admin-filled) | `product_name(_en)` / `tagline(_en)` / `cover_url` / `github_url` / `demo_url` / `featured` / `delivered_at` | |

State machine: `pending` (admin-only) → `queued` → `in_progress` → `delivered`, with `rejected` (public, with reason) reachable from any stage.

## Categories

| key | 中文 | English |
|-----|------|---------|
| `web` | 网页工具 | Web |
| `extension` | 浏览器扩展 | Extension |
| `desktop` | 桌面应用 | Desktop |
| `script_cli` | 脚本/命令行 | Script & CLI |
| `game` | 游戏 | Game |
| `other` | 其他 | Other |

## API overview

```
GET  /api/items                 list (status/category/q/pagination; pending is never exposed)
POST /api/items                 submit a request (honeypot + per-IP rate limit)
GET  /api/items/:id             detail (with visible comments; rejected readable)
POST /api/items/:id/vote        vote toggle (cookie identity)
POST /api/items/:id/comments    post a comment
GET  /api/stats                 stats
/api/admin/*                    admin (Bearer ADMIN_TOKEN): full-field editing, comment moderation, OG cover fetching
```

## Local development

```bash
npm install
npx wrangler d1 execute 365-idea-hub --local --file worker/schema.sql   # init local DB
npx wrangler dev        # full stack (API + built frontend)
npm run dev             # or: frontend only (Vite HMR)
npm test                # 81 tests
```

## Deploy

```bash
# one-time: database, migration, secrets
npx wrangler d1 execute 365-idea-hub --remote --file worker/schema.sql
npx wrangler secret put ADMIN_TOKEN            # admin console token
npx wrangler secret put WECHAT_WEBHOOK_URL     # optional WeCom notifications

npm run deploy
```

### Cover archiving (optional)

By default, the admin "fetch cover" action stores the remote image URL as-is. Attach an R2 bucket with a custom domain to download and archive covers into your own storage instead of hotlinking:

```bash
npx wrangler r2 bucket create <your-bucket>
npx wrangler r2 bucket domain add <your-bucket> <your-domain>
```

Then set `bucket_name` under `r2_buckets` in `wrangler.jsonc` to your bucket, and `COVERS_PUBLIC_BASE` in `worker/routes/admin.ts` to your domain. Don't need this? Delete the `r2_buckets` block entirely — fetch-og still works, it just returns the original remote image URL unarchived.

> Forking? Point `wrangler.jsonc` at your own D1 `database_id` and replace the sponsor QR codes in `web/src/views/submit.ts`.

### CI/CD

- `ci.yml`: build + tests on every push / PR
- `deploy.yml`: auto-deploy on push to main (requires the `CLOUDFLARE_API_TOKEN` repo secret; schema/data migrations stay manual)

## About the 365 Open Source Plan

This project is the 28th in the [365 Open Source Plan](https://github.com/rockbenben/365opensource).

One dev + AI, 300+ open source projects a year. [Submit your request →](https://365.aishort.top/submit)

---

[@rockbenben](https://github.com/rockbenben) · WeChat channel 新效率 · [MIT](./LICENSE)
