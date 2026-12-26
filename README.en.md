<div align="center">

<img src="web/public/logo.png" alt="365 Idea Hub" width="64">

# 365 Idea Hub

Request board & project showcase: submit and vote login-free; each card ships in place

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE) [![365 Open Source Plan #028](https://img.shields.io/badge/365%20Open%20Source%20Plan-%23028-1f6feb)](https://github.com/rockbenben/365opensource)

[▶ Live Demo](https://365.aishort.top/?lang=en) · [Self-hosting](SELF-HOSTING.en.md) · [简体中文](./README.md)

![365 Idea Hub project wall](docs/images/showcase-en.webp)

</div>

## What is this

A self-hosted **request board + project showcase**, where both halves share the same database row.

Visitors submit "I wish someone would build X" without signing in, while others vote and comment. The maintainer reviews, queues, and builds it. On delivery, the product name, tagline, cover, source, and demo links are filled into **that same record** — the request card becomes the product card in place, keeping the original request visible so anyone can see what problem it solved.

Rejected requests aren't deleted either: they stay public along with the rejection reason, so future submitters can see what won't get picked up. Built for the [365 Open Source Plan](https://github.com/rockbenben/365opensource), with nothing hardcoded to it — any "take user requests → build → show the result" workflow can fork and deploy as is.

## The life of a request

A single `items` table carries the whole lifecycle in one row — no syncing between a "requests" table and a "projects" table:

| Status | Who acts | What happens |
| --- | --- | --- |
| `pending` | Visitor submits | Awaiting review, **admin-only** — never appears in public listings |
| `queued` | Maintainer accepts | Enters the queue; serial number `#001`… assigned by hand in the console (`number` is unique table-wide) |
| `in_progress` | Maintainer starts | Card status switches to "In Progress" |
| `delivered` | Maintainer ships | Product name / tagline / cover / GitHub / demo links filled in; becomes a product card in place |
| `rejected` | Maintainer, at any stage | Rejection reason shown publicly, voting and comments closed; by convention `number` stays empty |

Without signing in, visitors can **vote** (cookie identity, sortable by "Most liked") and **comment** (nickname optional, rate-limited, hideable or deletable in admin). Submitters who want priority can sponsor a request — the card shows a "Sponsored" badge and the detail page credits the sponsor.

## Pages

| Path | What's there |
| --- | --- |
| `/` | The wall: stats bar, status/category filters, search, "Most liked" sort, with shareable filter URLs |
| `/submit` | Submit for free or sponsor. Drafts are saved automatically. Add `?mode=support` to preselect Sponsor. |
| `/item/:id` | Detail page: cover and links, original request, rejection reason (if rejected), votes, and comments |
| `/admin` | Admin console (`ADMIN_TOKEN` login): full-field editing, status changes, comment moderation, one-click cover fetching |

## Features

- 🗂 **Status & category views** — clean card grid showing serial numbers, category icons, status badges, covers, and Demo/Source links; supports status/category filters, search, most-liked sorting, and shareable filter URLs
- 🌐 **Bilingual** — fully localized UI (auto-detected, manually switchable; order `?lang=` > `localStorage` > browser language); product name and tagline are stored per language, and the English UI prefers English content
- 👍 **Login-free engagement** — votes identified by cookie, comments need no account and an optional nickname; no user table and no third-party auth
- 🖼 **One-click covers** — paste a project URL in the admin console to fetch its OG image; attach an R2 bucket with a custom domain to archive covers to your own storage instead of hotlinking
- 🔔 **WeCom notifications** — optional webhook push on every new submission; the webhook URL lives in a Worker Secret, never in the database and never sent to the frontend
- 🛡 **Abuse protection** — honeypot field, per-IP rate limits (5 requests / 10 comments per hour; up to 5 comments per visitor per item), `http(s)`-only links, encoding validation; contact details and IP hashes are excluded from every public endpoint

## Self-hosting

Just want to submit an idea or browse shipped projects? Open [365.aishort.top](https://365.aishort.top/?lang=en) — no account needed.

To run your own instance, see **[SELF-HOSTING.en.md](SELF-HOSTING.en.md)** for the data model, API overview, local development, optional R2 cover archiving, and Cloudflare Workers deployment. No Node server or separate database host is needed; it fits comfortably in Cloudflare's free tier.

## Stack

Deliberately small: **no frontend framework**, vanilla TypeScript with a hand-rolled router, roughly 3,400 lines of TS total.

```
Cloudflare Workers  ← runtime; serves both the API and the frontend assets
├── Hono            ← routing (three files under worker/routes: public / engagement / admin)
├── D1 (SQLite)     ← single items table + votes + comments
└── R2 (optional)   ← cover-image archive
Vite + TS           ← frontend build, output served directly by Workers Assets
Vitest              ← tests via @cloudflare/vitest-pool-workers, against a real Worker runtime
```

## Categories

| key | 中文 | English |
| --- | --- | --- |
| `web` | 网页工具 | Web |
| `extension` | 浏览器扩展 | Extension |
| `desktop` | 桌面应用 | Desktop |
| `mobile` | 移动端 | Mobile |
| `script_cli` | 脚本/命令行 | Script & CLI |
| `game` | 游戏 | Game |
| `other` | 其他 | Other |

## About the 365 Open Source Plan

Project **#028** of the [365 Open Source Plan](https://github.com/rockbenben/365opensource). I use AI to turn community requests into free, open-source tools. My goal is to publish 300+ projects in a year.

[Submit your idea →](https://365.aishort.top/) · [Discord](https://discord.gg/PZTQfJ4GjX) · [Telegram](https://t.me/aishort_top)

---
[@rockbenben](https://github.com/rockbenben) · WeChat channel 新效率 · [MIT](./LICENSE)
