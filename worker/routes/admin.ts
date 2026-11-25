import { Hono } from 'hono';
import type { Env } from '../index';
import { CATEGORIES, ITEM_STATUSES } from '../db';
import { isJsonObject, parseId } from '../input';

const admin = new Hono<{ Bindings: Env }>();

admin.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  const auth = c.req.header('Authorization') || '';
  if (!c.env.ADMIN_TOKEN || auth !== `Bearer ${c.env.ADMIN_TOKEN}`) return c.json({ error: 'unauthorized' }, 401);
  await next();
});

admin.get('/items', async (c) => {
  const status = c.req.query('status');
  let sql = 'SELECT * FROM items';
  const binds: unknown[] = [];
  if (status && (ITEM_STATUSES as readonly string[]).includes(status)) {
    sql += ' WHERE status = ?';
    binds.push(status);
  }
  sql += ' ORDER BY created_at DESC';
  const { results } = await c.env.DB.prepare(sql).bind(...binds).all();
  return c.json({ items: results });
});

const ITEM_PATCH_FIELDS = new Set([
  // 登记组
  'request', 'request_detail', 'request_extra', 'reference_url', 'category', 'submitter', 'contact',
  // 流程组
  'status', 'reject_reason', 'priority', 'rush_amount', 'sponsor_name', 'number',
  // 交付组
  'product_name', 'product_name_en', 'tagline', 'tagline_en', 'cover_url', 'github_url', 'demo_url',
  'featured', 'delivered_at',
]);

/** Free-text fields: trimmed, empty string becomes NULL, no length limit (admin-trusted). */
const FREE_TEXT_FIELDS = new Set([
  'request_detail', 'request_extra', 'submitter', 'contact', 'reject_reason', 'sponsor_name', 'number',
  'product_name', 'product_name_en', 'tagline', 'tagline_en',
]);

const URL_FIELDS = new Set(['reference_url', 'github_url', 'demo_url']);

const DELIVERED_AT_RE = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

admin.patch('/items/:id', async (c) => {
  const id = parseId(c.req.param('id'));
  const body: unknown = await c.req.json().catch(() => null);
  if (id === null || !isJsonObject(body)) return c.json({ success: false, error: 'bad request' }, 400);

  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const [k, v] of Object.entries(body)) {
    if (!ITEM_PATCH_FIELDS.has(k)) continue;
    if (k === 'status' && !(ITEM_STATUSES as readonly string[]).includes(v as string))
      return c.json({ success: false, error: 'invalid status' }, 400);
    if (k === 'category' && !(CATEGORIES as readonly string[]).includes(v as string))
      return c.json({ success: false, error: 'invalid category' }, 400);
    if (k === 'request' && (typeof v !== 'string' || !v.trim()))
      return c.json({ success: false, error: 'request required' }, 400);
    if ((k === 'priority' || k === 'rush_amount') && !Number.isSafeInteger(v))
      return c.json({ success: false, error: `${k} must be an integer` }, 400);
    if (k === 'featured' && v !== 0 && v !== 1)
      return c.json({ success: false, error: 'featured must be 0 or 1' }, 400);

    let value = v;
    if (URL_FIELDS.has(k)) {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s && !/^https?:\/\//i.test(s)) return c.json({ success: false, error: `${k} must be http(s)` }, 400);
      value = s || null;
    } else if (k === 'delivered_at') {
      const s = typeof v === 'string' ? v.trim() : '';
      if (!s) {
        value = null;
      } else if (!DELIVERED_AT_RE.test(s)) {
        return c.json({ success: false, error: 'delivered_at must be YYYY-MM-DD or YYYY-MM-DD HH:MM:SS' }, 400);
      } else {
        value = DATE_ONLY_RE.test(s) ? `${s} 00:00:00` : s;
      }
    } else if (FREE_TEXT_FIELDS.has(k)) {
      const s = typeof v === 'string' ? v.trim() : '';
      value = s || null;
    }

    sets.push(`${k} = ?`);
    binds.push(value);
  }
  if (!sets.length) return c.json({ success: false, error: 'no valid fields' }, 400);
  if (body.status === 'delivered' && !('delivered_at' in body))
    sets.push(`delivered_at = COALESCE(delivered_at, datetime('now'))`);
  sets.push(`updated_at = datetime('now')`);

  let res;
  try {
    res = await c.env.DB.prepare(`UPDATE items SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, id).run();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('UNIQUE')) return c.json({ success: false, error: 'number already exists' }, 409);
    throw e;
  }
  if (!res.meta.changes) return c.json({ success: false, error: 'not found' }, 404);
  return c.json({ success: true });
});

admin.delete('/items/:id', async (c) => {
  const id = parseId(c.req.param('id'));
  if (id === null) return c.json({ success: false, error: 'bad id' }, 400);
  await c.env.DB.prepare('DELETE FROM items WHERE id = ?').bind(id).run();
  return c.json({ success: true });
});

admin.get('/comments', async (c) => {
  const itemId = c.req.query('item_id');
  let sql = 'SELECT * FROM comments';
  const binds: unknown[] = [];
  if (itemId !== undefined) {
    const id = parseId(itemId);
    if (id === null) return c.json({ success: false, error: 'bad id' }, 400);
    sql += ' WHERE item_id = ?';
    binds.push(id);
  }
  sql += ' ORDER BY created_at DESC';
  const { results } = await c.env.DB.prepare(sql).bind(...binds).all();
  return c.json({ comments: results });
});

admin.patch('/comments/:id', async (c) => {
  const id = parseId(c.req.param('id'));
  if (id === null) return c.json({ success: false, error: 'bad id' }, 400);
  const body = (await c.req.json().catch(() => null)) as { status?: string } | null;
  if (!body || !['visible', 'hidden'].includes(body.status ?? ''))
    return c.json({ success: false, error: 'status must be visible|hidden' }, 400);
  await c.env.DB.prepare('UPDATE comments SET status = ? WHERE id = ?')
    .bind(body.status, id)
    .run();
  return c.json({ success: true });
});

admin.delete('/comments/:id', async (c) => {
  const id = parseId(c.req.param('id'));
  if (id === null) return c.json({ success: false, error: 'bad id' }, 400);
  await c.env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id).run();
  return c.json({ success: true });
});

const MAX_COVER_BYTES = 5 * 1024 * 1024;
const MAX_HTML_BYTES = 200_000;

async function readPrefix(res: Response, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(limit);
  const reader = res.body?.getReader();
  if (!reader) return bytes.subarray(0, 0);
  let length = 0;
  try {
    while (length < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, limit - length);
      bytes.set(chunk, length);
      length += chunk.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return bytes.subarray(0, length);
}

function httpUrl(value: unknown, base?: string): URL | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const url = URL.parse(value, base);
  return url && (url.protocol === 'http:' || url.protocol === 'https:') ? url : null;
}

/**
 * Extension for the archive key, or `null` to refuse the image.
 *
 * `image/svg+xml` is refused deliberately: an SVG can carry inline `<script>`, and archived
 * covers are served from img.aishort.top — the same registrable domain as the site — so
 * storing one turns a remote page's asset into stored XSS here. Archiving is best-effort and
 * the caller falls back to the remote URL, so refusing costs nothing but the archive copy.
 */
function extFromContentType(contentType: string): string | null {
  switch (contentType.split(';')[0].trim().toLowerCase()) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    case 'image/gif':
      return 'gif';
    case 'image/svg+xml':
      return null;
    default:
      return 'img';
  }
}

/**
 * Public base URL for the R2 bucket bound as COVERS — must have a custom domain attached
 * (`wrangler r2 bucket domain add <bucket> <domain>`) so archived images are served directly
 * by R2/CDN, no worker proxy route needed. Forking? Point this at your own bucket's domain,
 * or leave COVERS unbound in wrangler.jsonc to disable archiving (fetch-og still works,
 * it just returns the original remote image URL instead of archiving it).
 */
const COVERS_PUBLIC_BASE = 'https://img.aishort.top';
const COVERS_PREFIX = 'ideahub/covers/';

/**
 * Best-effort archive of a remote cover image into the shared `img` R2 bucket, under the
 * same ideahub/covers/ prefix as the site's other covers — one bucket, one convention.
 * Returns the public URL on success, or null on ANY failure (timeout, non-2xx, wrong
 * content-type, refused type, too large, R2 error) — callers must fall back to the remote
 * URL silently.
 */
async function archiveCover(covers: R2Bucket, remoteUrl: string): Promise<string | null> {
  try {
    const res = await fetch(remoteUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; IdeaHubBot/1.0)' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) return null;

    const type = contentType.split(';')[0].trim().toLowerCase();
    const ext = extFromContentType(type);
    if (!ext || Number(res.headers.get('content-length')) > MAX_COVER_BYTES) {
      await res.body?.cancel();
      return null;
    }
    const buf = await readPrefix(res, MAX_COVER_BYTES + 1);
    if (buf.byteLength === 0 || buf.byteLength > MAX_COVER_BYTES) return null;

    // Content-addressed key: archiving the same image twice reuses one object, so re-running
    // fetch-og on an item — or two items sharing a project homepage — stops growing the
    // bucket, and the `immutable` below becomes literally true. The date is dropped from the
    // key because it would defeat that; R2 keeps its own upload timestamp anyway.
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const hash = Array.from(new Uint8Array(digest, 0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
    const key = `${COVERS_PREFIX}${hash}.${ext}`;

    // Keys are content-addressed, so an object never changes — cache it for a year.
    await covers.put(key, buf, {
      httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' },
    });
    return `${COVERS_PUBLIC_BASE}/${key}`;
  } catch {
    return null;
  }
}

admin.post('/fetch-og', async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  const url = isJsonObject(body) ? httpUrl(body.url) : null;
  if (!url) return c.json({ success: false, error: 'valid url required' }, 400);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; IdeaHubBot/1.0)' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return c.json({ success: false, error: `upstream ${res.status}` }, 502);
    const html = new TextDecoder().decode(await readPrefix(res, MAX_HTML_BYTES));
    const pick = (prop: string) => {
      const m =
        html.match(new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i')) ||
        html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${prop}["']`, 'i'));
      return m?.[1] ?? null;
    };
    const title = pick('og:title') ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? null;
    const remoteUrl = httpUrl(pick('og:image'), res.url || url.href)?.href ?? null;

    if (remoteUrl && c.env.COVERS) {
      const archived = await archiveCover(c.env.COVERS, remoteUrl);
      if (archived) return c.json({ success: true, title, image: archived, source: remoteUrl });
    }

    return c.json({ success: true, title, image: remoteUrl });
  } catch {
    return c.json({ success: false, error: 'fetch failed' }, 502);
  }
});

export default admin;
