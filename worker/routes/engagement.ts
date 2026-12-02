import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { Env } from '../index';
import { INTERACTIVE_STATUSES, PUBLIC_STATUSES } from '../db';
import { hashIp } from '../ip';
import { isJsonObject, parseId } from '../input';

const eng = new Hono<{ Bindings: Env }>();
const INTERACTIVE_ITEM = `id = ? AND status IN (${INTERACTIVE_STATUSES.map(() => '?').join(',')})`;

type AppContext = Context<{ Bindings: Env }>;

function getVoter(c: AppContext): { voterId: string; isNew: boolean } {
  const existing = getCookie(c, 'voter_id');
  if (existing) return { voterId: existing, isNew: false };
  return { voterId: crypto.randomUUID(), isNew: true };
}

function persistVoter(c: AppContext, voterId: string) {
  setCookie(c, 'voter_id', voterId, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: new URL(c.req.url).protocol === 'https:',
    maxAge: 60 * 60 * 24 * 365,
  });
}

async function findInteractiveItem(db: D1Database, idParam: string) {
  const id = parseId(idParam);
  if (id === null) return null;
  return db
    .prepare(`SELECT id FROM items WHERE ${INTERACTIVE_ITEM}`)
    .bind(id, ...INTERACTIVE_STATUSES)
    .first<{ id: number }>();
}

/** Which items the current cookie has voted on. Kept separate from /api/items so the public
 *  item payloads can stay cacheable; this route is per-visitor and must never be cached. */
eng.get('/votes', async (c) => {
  c.header('Cache-Control', 'no-store');
  const voterId = getCookie(c, 'voter_id');
  if (!voterId) return c.json({ votes: [] });
  const { results } = await c.env.DB.prepare(
    `SELECT v.item_id, i.votes_count FROM votes v JOIN items i ON i.id = v.item_id
     WHERE v.voter_hash = ? AND i.status IN (${PUBLIC_STATUSES.map(() => '?').join(',')}) ORDER BY v.item_id`
  )
    .bind(voterId, ...PUBLIC_STATUSES)
    .all<{ item_id: number; votes_count: number }>();
  return c.json({ votes: results.map((r) => ({ id: r.item_id, count: r.votes_count })) });
});

eng.post('/items/:id/vote', async (c) => {
  const id = parseId(c.req.param('id'));
  if (id === null) return c.json({ error: 'not found' }, 404);

  const { voterId, isNew } = getVoter(c);
  const db = c.env.DB;
  const activeItem = [id, ...INTERACTIVE_STATUSES];
  // D1 executes the batch as a transaction. Add the vote only when the previous
  // statement did not remove one, then return the count from the same write.
  const [, inserted, updated] = await db.batch<{ votes_count: number }>([
    db.prepare(
      `DELETE FROM votes WHERE voter_hash = ? AND item_id IN (SELECT id FROM items WHERE ${INTERACTIVE_ITEM})`
    ).bind(voterId, ...activeItem),
    db.prepare(
      `INSERT INTO votes (item_id, voter_hash) SELECT id, ? FROM items WHERE ${INTERACTIVE_ITEM} AND changes() = 0`
    ).bind(voterId, ...activeItem),
    db.prepare(
      `UPDATE items SET votes_count = MAX(votes_count + CASE changes() WHEN 0 THEN -1 ELSE 1 END, 0)
       WHERE ${INTERACTIVE_ITEM} RETURNING votes_count`
    ).bind(...activeItem),
  ]);
  const row = updated.results[0];
  if (!row) return c.json({ error: 'not found' }, 404);
  if (isNew) persistVoter(c, voterId);
  return c.json({ voted: inserted.meta.changes > 0, votes_count: row.votes_count });
});

eng.post('/items/:id/comments', async (c) => {
  const item = await findInteractiveItem(c.env.DB, c.req.param('id'));
  if (!item) return c.json({ error: 'not found' }, 404);

  const body: unknown = await c.req.json().catch(() => null);
  if (!isJsonObject(body)) {
    return c.json({ success: false, error: 'invalid JSON' }, 400);
  }
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (!content || content.length > 1000)
    return c.json({ success: false, error: 'content required (1-1000 chars)' }, 400);
  const author =
    typeof body.author_name === 'string' && body.author_name.trim()
      ? body.author_name.trim().slice(0, 50)
      : null;

  const { voterId, isNew } = getVoter(c);
  if (isNew) persistVoter(c, voterId);

  const ipHash = await hashIp(c.req.header('CF-Connecting-IP') ?? 'unknown');
  const comment = await c.env.DB.prepare(
    `INSERT INTO comments (item_id, author_name, content, voter_hash, ip_hash)
     SELECT ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM comments WHERE item_id = ? AND voter_hash = ?) < 5
       AND (SELECT COUNT(*) FROM comments WHERE ip_hash = ? AND created_at > datetime('now','-1 hour')) < 10
     RETURNING id, item_id, author_name, content, created_at`
  )
    .bind(item.id, author, content, voterId, ipHash, item.id, voterId, ipHash)
    .first();
  if (!comment) return c.json({ success: false, error: 'rate limited' }, 429);

  return c.json({ success: true, comment });
});

export default eng;
