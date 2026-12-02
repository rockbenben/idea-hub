import { Hono } from 'hono';
import type { Env } from '../index';
import { CATEGORIES, INTERACTIVE_STATUSES, PUBLIC_STATUSES, PUBLIC_ITEM_COLS, LIST_ITEM_COLS } from '../db';
import { hashIp } from '../ip';
import { isJsonObject, parseId } from '../input';

const pub = new Hono<{ Bindings: Env }>();

pub.get('/items', async (c) => {
  const { category, status, q } = c.req.query();
  const sort = c.req.query('sort') === 'old' ? 'created_at ASC, id ASC' : 'created_at DESC, id DESC';
  const page = parseId(c.req.query('page') ?? '') ?? 1;
  const limit = Math.min(100, Math.max(1, parseInt(c.req.query('limit') || '20', 10) || 20));

  const where: string[] = [];
  const binds: unknown[] = [];
  if (status === 'active') {
    where.push('status IN (?,?)');
    binds.push('queued', 'in_progress');
  } else if (status && (PUBLIC_STATUSES as readonly string[]).includes(status)) {
    where.push('status = ?');
    binds.push(status);
  } else {
    where.push(`status IN (${INTERACTIVE_STATUSES.map(() => '?').join(',')})`);
    binds.push(...INTERACTIVE_STATUSES);
  }
  if (category && (CATEGORIES as readonly string[]).includes(category)) {
    where.push('category = ?');
    binds.push(category);
  }
  if (q) {
    where.push(
      '(request LIKE ? OR request_detail LIKE ? OR product_name LIKE ? OR product_name_en LIKE ? OR tagline LIKE ? OR tagline_en LIKE ?)'
    );
    binds.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;

  // One D1 batch keeps the page and its total on the same snapshot, including empty pages.
  const db = c.env.DB;
  const offset = Math.min(Number.MAX_SAFE_INTEGER, (page - 1) * limit);
  const [count, rows] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT COUNT(*) AS total FROM items ${whereSql}`).bind(...binds),
    db.prepare(`SELECT ${LIST_ITEM_COLS} FROM items ${whereSql} ORDER BY ${sort} LIMIT ? OFFSET ?`)
      .bind(...binds, limit, offset),
  ]);

  c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=300');
  return c.json({ items: rows.results, total: count.results[0].total, page, limit });
});

pub.post('/items', async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  if (!isJsonObject(body)) {
    return c.json({ success: false, error: 'invalid JSON' }, 400);
  }

  // Honeypot: pretend success, insert nothing.
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    return c.json({ success: true });
  }

  const request = typeof body.request === 'string' ? body.request.trim() : '';
  const category = typeof body.category === 'string' ? body.category : '';
  const submitterValue = typeof body.submitter === 'string' ? body.submitter : '';
  const requestDetailValue = typeof body.request_detail === 'string' ? body.request_detail : '';

  // Check for invalid encoding replacement character (U+FFFD)
  if (request.includes('�') || requestDetailValue.includes('�') || submitterValue.includes('�')) {
    return c.json({ success: false, error: 'invalid text encoding' }, 400);
  }

  if (!request || request.length > 100) return c.json({ success: false, error: 'request required (1-100 chars)' }, 400);
  if (!(CATEGORIES as readonly string[]).includes(category))
    return c.json({ success: false, error: 'invalid category' }, 400);

  const opt = (k: string, max = 200) =>
    typeof body[k] === 'string' && (body[k] as string).trim() ? (body[k] as string).trim().slice(0, max) : null;

  const requestDetail = opt('request_detail', 2000);

  const referenceUrl = opt('reference_url');
  if (referenceUrl && !/^https?:\/\//i.test(referenceUrl))
    return c.json({ success: false, error: 'reference_url must be http(s)' }, 400);

  const ipHash = await hashIp(c.req.header('CF-Connecting-IP') ?? 'unknown');
  const row = await c.env.DB.prepare(
    `INSERT INTO items (request, request_detail, request_extra, category, reference_url, submitter, contact, ip_hash)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM items WHERE ip_hash = ? AND created_at > datetime('now','-1 hour')) < 5
     RETURNING id`
  )
    .bind(
      request,
      requestDetail,
      opt('request_extra', 2000),
      category,
      referenceUrl,
      opt('submitter', 50),
      opt('contact', 100),
      ipHash,
      ipHash
    )
    .first<{ id: number }>();
  if (!row) return c.json({ success: false, error: 'rate limited' }, 429);

  if (c.env.WECHAT_WEBHOOK_URL) {
    const content = `新需求 #${row.id}:${request}`;
    c.executionCtx.waitUntil(
      fetch(c.env.WECHAT_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'text', text: { content } }),
      }).catch(() => {})
    );
  }

  return c.json({ success: true, id: row.id });
});

pub.get('/items/:id', async (c) => {
  const id = parseId(c.req.param('id'));
  if (id === null) return c.json({ error: 'not found' }, 404);
  const item = await c.env.DB.prepare(
    `SELECT ${PUBLIC_ITEM_COLS} FROM items WHERE id = ? AND status IN (${PUBLIC_STATUSES.map(() => '?').join(',')})`
  )
    .bind(id, ...PUBLIC_STATUSES)
    .first<Record<string, unknown>>();
  if (!item) return c.json({ error: 'not found' }, 404);

  const { results: comments } = await c.env.DB.prepare(
    `SELECT id, item_id, author_name, content, created_at FROM comments WHERE item_id = ? AND status = 'visible' ORDER BY created_at ASC, id ASC`
  )
    .bind(id)
    .all();

  // Detail carries comments and vote counts; a refresh right after interacting must not replay
  // the pre-interaction copy. The list/stats stay cacheable; per-visitor votes use /api/votes.
  c.header('Cache-Control', 'no-store');
  return c.json({ item, comments });
});

pub.get('/stats', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT
       COUNT(*) FILTER (WHERE status NOT IN ('rejected','pending')) AS total,
       COUNT(*) FILTER (WHERE status = 'queued') AS queued,
       COUNT(*) FILTER (WHERE status = 'in_progress') AS in_progress,
       COUNT(*) FILTER (WHERE status = 'delivered') AS delivered
     FROM items`
  ).first<{ total: number; queued: number; in_progress: number; delivered: number }>();
  c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=300');
  return c.json({
    total: row?.total ?? 0,
    queued: row?.queued ?? 0,
    in_progress: row?.in_progress ?? 0,
    delivered: row?.delivered ?? 0,
  });
});

export default pub;
