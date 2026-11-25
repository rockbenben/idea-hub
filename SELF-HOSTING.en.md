# Self-hosting · 365 Idea Hub

Just want to submit an idea or browse the projects? Go to [365.aishort.top](https://365.aishort.top) — you do not need this page.

## Data model

One table, `items` — a ticket stays the same row from submission to delivery (or rejection):

| Group | Fields | Notes |
| --- | --- | --- |
| Request (visitor-submitted) | `request` / `request_detail` / `request_extra` / `reference_url` / `category` / `submitter` / `contact` | `contact` is admin-only |
| Process | `status` / `reject_reason` / `priority` / `rush_amount` / `sponsor_name` / `votes_count` / `number` | `number` is filled in by hand from the console (UNIQUE table-wide); by convention it is granted on acceptance or delivery and left NULL for rejected items |
| Delivery (admin-filled) | `product_name(_en)` / `tagline(_en)` / `cover_url` / `github_url` / `demo_url` / `featured` / `delivered_at` | |

State machine: `pending` (admin-only) → `queued` → `in_progress` → `delivered`, with `rejected` (public, with reason) reachable from any stage.

## API overview

```text
GET  /api/items                 list (status/category/q/pagination; pending is never exposed)
POST /api/items                 submit a request (honeypot + per-IP rate limit)
GET  /api/items/:id             detail (with visible comments; rejected readable)
POST /api/items/:id/vote        vote toggle (cookie identity)
POST /api/items/:id/comments    post a comment
GET  /api/votes                 this visitor's votes with fresh counts (no-store)
GET  /api/stats                 stats
/api/admin/*                    admin (Bearer ADMIN_TOKEN): full-field editing, comment moderation, OG cover fetching
```

## Local development

Development requires Node.js 22.12 or later.

```bash
npm ci
npx wrangler d1 execute 365-idea-hub --local --file worker/schema.sql   # init local DB
npm run build
npx wrangler dev        # full stack on port 8787
npm run dev             # in another terminal for Vite HMR and API forwarding to 8787
npm test
```

If Wrangler uses another port, set `IDEA_HUB_API_ORIGIN` to its address before starting Vite.

## Deploy

```bash
# Initialize tables after creating the database, then set secrets
npx wrangler d1 execute 365-idea-hub --remote --file worker/schema.sql
npx wrangler secret put ADMIN_TOKEN            # admin console token
npx wrangler secret put WECHAT_WEBHOOK_URL     # optional WeCom notifications

npm run deploy
```

Reapplying `worker/schema.sql` preserves existing data. Apply a dedicated migration for changes to existing tables.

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
