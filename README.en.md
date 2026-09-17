<div align="center">

<img src="web/public/logo.png" alt="365 Idea Hub" width="96">

# 365 Idea Hub

> A request board and a showcase wall in one: users ask for a tool, you build it, and the same card turns into the finished product

**English** · [简体中文](./README.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE) [![365 Open Source Plan #028](https://img.shields.io/badge/365%20Open%20Source%20Plan-%23028-1f6feb)](https://github.com/rockbenben/365opensource)

[Live site](https://365.aishort.top)

![og-card](web/public/og-card.png)

</div>

## What is this

A self-hosted **request board + project showcase**, where both halves are the same row of data.

Visitors submit "I wish someone would build X"; others upvote and comment. The maintainer reviews, queues, and builds it. On delivery, the product name, tagline, cover, source and demo links are filled into **that same record** — the request card becomes the product card in place, with the original request still on it. Who asked, and what problem they wanted solved, stays visible forever.

Rejected requests aren't deleted either: they stay public along with the rejection reason, so future submitters can see what won't get picked up.

This workflow used to be a Feishu spreadsheet for collection plus a separate page for showing off the results — two disconnected things. This project merges them into one site. It was built for the [365 Open Source Plan](https://github.com/rockbenben/365opensource), but nothing is hardcoded to it: any "take user requests → build → show the result" setup can fork it as is.

## The life of a request

A single `items` table carries the whole lifecycle in one row — no syncing between a "requests" table and a "projects" table:

| Status | Who acts | What happens |
| --- | --- | --- |
| `pending` | Visitor submits | Awaiting review, **admin-only** — never appears in public listings |
| `queued` | Maintainer accepts | Enters the queue; serial number `001`… assigned by hand in the console (`number` is unique table-wide) |
| `in_progress` | Maintainer starts | Card gets the "in progress" stamp |
| `delivered` | Maintainer ships | Product name / tagline / cover / GitHub / demo filled in; becomes a product card |
| `rejected` | Maintainer, at any stage | Rejection reason shown publicly; by convention no serial number is given and `number` stays empty |

Visitors get two more things: **votes** (cookie identity, no login) and **comments** (rate-limited, moderated). Anyone who wants to jump the queue can sponsor a rush — the card then carries a "sponsored" stamp with their name.

## Pages

| Path | What's there |
| --- | --- |
| `/` | The wall: stats bar, status/category filters, search; requests and shipped products side by side |
| `/submit` | Request form (including the rush-sponsor path) |
| `/item/:id` | Detail: original request, product info, votes, comments |
| `/admin` | Console: edit every field, change status, moderate comments, fetch covers |

## Features

- 🎫 **Job-ticket aesthetic** — kraft paper, rubber stamps, serial plates; stamps mark exception states only (in progress / queued / rejected / sponsored), so delivered items stay clean
- 🌐 **Bilingual** — fully localized UI (auto-detected, manually switchable; order `?lang=` > `localStorage` > browser language); product name and tagline are stored per-language, and the English UI prefers English content
- 👍 **Login-free engagement** — votes identified by cookie, comments need only a nickname; no accounts, no third-party auth
- 🖼 **One-click covers** — paste a project URL in the admin console to grab its OG image; attach an R2 bucket and covers are archived to your own storage instead of hotlinking
- 🔔 **WeCom notifications** — optional webhook push on every new submission; the webhook URL lives in a Worker Secret, never in the database and never sent to the frontend
- 🛡 **Abuse protection** — honeypot field, per-IP rate limits (5 requests / 10 comments per hour), http(s)-only links, encoding validation; contact details and IP hashes are excluded from every public endpoint

## Stack

Deliberately small: **no frontend framework**, vanilla TypeScript with a hand-rolled router, roughly 2,500 lines of TS total.

```
Cloudflare Workers  ← runtime; serves both the API and the frontend assets
├── Hono            ← routing (three files under worker/routes: public / engagement / admin)
├── D1 (SQLite)     ← single items table + votes + comments
└── R2 (optional)   ← cover-image archive
Vite + TS           ← frontend build, output served directly by Workers Assets
Vitest              ← tests via @cloudflare/vitest-pool-workers, against a real Worker runtime
```

No Node server, no database instance to run. It fits comfortably in Cloudflare's free tier.

## Categories

| key | 中文 | English |
|-----|------|---------|
| `web` | 网页工具 | Web |
| `extension` | 浏览器扩展 | Extension |
| `desktop` | 桌面应用 | Desktop |
| `mobile` | 移动端 | Mobile |
| `script_cli` | 脚本/命令行 | Script & CLI |
| `game` | 游戏 | Game |
| `other` | 其他 | Other |

## Self-hosting

The data model, API overview, local development and deployment are in **[SELF-HOSTING.en.md](SELF-HOSTING.en.md)**.

Just want to submit an idea or browse the projects? Go to [365.aishort.top](https://365.aishort.top) — no need to read further.

## About the 365 Open Source Plan

Project **#028** of the [365 Open Source Plan](https://github.com/rockbenben/365opensource) — one person + AI, 300+ open-source projects in a year: request → shipped in 24h → open source. [Submit your idea →](https://365.aishort.top/) · [Discord](https://discord.gg/PZTQfJ4GjX) · [Telegram](https://t.me/aishort_top)

---
[@rockbenben](https://github.com/rockbenben) · WeChat channel 新效率 · [MIT](./LICENSE)
