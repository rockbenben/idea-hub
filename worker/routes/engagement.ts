import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { Env } from '../index';
import { hashIp } from '../ip';

const eng = new Hono<{ Bindings: Env }>();
const INTERACTIVE_STATUSES = ['queued', 'in_progress', 'delivered'];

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
    maxAge: 60 * 60 * 24 * 365,
  });
}

async function findInteractiveItem(db: D1Database, idParam: string) {
  const id = parseInt(idParam, 10);
  if (!Number.isInteger(id)) return null;
  return db
    .prepare(`SELECT id FROM items WHERE id = ? AND status IN (${INTERACTIVE_STATUSES.map(() => '?').join(',')})`)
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
    'SELECT v.item_id, i.votes_count FROM votes v JOIN items i ON i.id = v.item_id WHERE v.voter_hash = ? ORDER BY v.item_id'
  )
    .bind(voterId)
    .all<{ item_id: number; votes_count: number }>();
  return c.json({ votes: results.map((r) => ({ id: r.item_id, count: r.votes_count })) });
});

eng.post('/items/:id/vote', async (c) => {
  const item = await findInteractiveItem(c.env.DB, c.req.param('id'));
  if (!item) return c.json({ error: 'not found' }, 404);

  const { voterId, isNew } = getVoter(c);
  if (isNew) persistVoter(c, voterId);

  // Conditional writes (not SELECT-then-branch) so two concurrent POSTs from the
  // same voter can't both observe "no vote" and both attempt an INSERT that
  // collides on the UNIQUE (item_id, voter_hash) constraint.
  let voted: boolean;
  const del = await c.env.DB.prepare('DELETE FROM votes WHERE item_id = ? AND voter_hash = ?')
    .bind(item.id, voterId)
    .run();

  if (del.meta.changes > 0) {
    // This request removed an existing vote.
    await c.env.DB.prepare('UPDATE items SET votes_count = MAX(votes_count - 1, 0) WHERE id = ?')
      .bind(item.id)
      .run();
    voted = false;
  } else {
    const ins = await c.env.DB.prepare('INSERT OR IGNORE INTO votes (item_id, voter_hash) VALUES (?, ?)')
      .bind(item.id, voterId)
      .run();
    if (ins.meta.changes > 0) {
      // This request created the vote.
      await c.env.DB.prepare('UPDATE items SET votes_count = votes_count + 1 WHERE id = ?')
        .bind(item.id)
        .run();
    }
    // If ins.meta.changes === 0, a concurrent request already inserted the row
    // (lost the race) — don't double-count, but the vote does exist now.
    voted = true;
  }

  const row = await c.env.DB.prepare('SELECT votes_count FROM items WHERE id = ?')
    .bind(item.id)
    .first<{ votes_count: number }>();
  return c.json({ voted, votes_count: row?.votes_count ?? 0 });
});

eng.post('/items/:id/comments', async (c) => {
  const item = await findInteractiveItem(c.env.DB, c.req.param('id'));
  if (!item) return c.json({ error: 'not found' }, 404);

  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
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

  // Rate limit: max 5 comments per voter per item, enforced via a count query.
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE item_id = ? AND voter_hash = ?')
    .bind(item.id, voterId)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= 5) return c.json({ success: false, error: 'rate limited' }, 429);

  // Per-IP backstop: max 10 comments per hour across all items/voters from one IP
  // (cookies are trivially cleared, so the per-voter cap alone isn't sufficient).
  const ipHash = await hashIp(c.req.header('CF-Connecting-IP') ?? 'unknown');
  const ipCount = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM comments WHERE ip_hash = ? AND created_at > datetime('now','-1 hour')`
  )
    .bind(ipHash)
    .first<{ n: number }>();
  if ((ipCount?.n ?? 0) >= 10) return c.json({ success: false, error: 'rate limited' }, 429);

  const comment = await c.env.DB.prepare(
    `INSERT INTO comments (item_id, author_name, content, voter_hash, ip_hash) VALUES (?, ?, ?, ?, ?)
     RETURNING id, item_id, author_name, content, created_at`
  )
    .bind(item.id, author, content, voterId, ipHash)
    .first();

  return c.json({ success: true, comment });
});

export default eng;
