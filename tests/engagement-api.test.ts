import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import { setupDb, seedItem, api } from './helpers';

function cookieOf(res: Response): string {
  return res.headers.get('set-cookie')?.split(';')[0] ?? '';
}

describe('POST /api/items/:id/vote', () => {
  beforeEach(setupDb);

  it('votes then un-votes with same cookie', async () => {
    const id = await seedItem();
    const r1 = await api(`/api/items/${id}/vote`, { method: 'POST' });
    const d1 = await r1.json<any>();
    expect(d1).toEqual({ voted: true, votes_count: 1 });
    const cookie = cookieOf(r1);
    expect(cookie).toContain('voter_id=');

    const r2 = await api(`/api/items/${id}/vote`, { method: 'POST', headers: { cookie } });
    expect(await r2.json<any>()).toEqual({ voted: false, votes_count: 0 });
  });

  it('two different voters both count', async () => {
    const id = await seedItem();
    await api(`/api/items/${id}/vote`, { method: 'POST' });
    const r2 = await api(`/api/items/${id}/vote`, { method: 'POST' });
    expect((await r2.json<any>()).votes_count).toBe(2);
  });

  it('404s on pending item', async () => {
    const id = await seedItem({ status: 'pending' });
    expect((await api(`/api/items/${id}/vote`, { method: 'POST' })).status).toBe(404);
  });

  it('404s on rejected item (publicly readable but not votable)', async () => {
    const id = await seedItem({ status: 'rejected' });
    expect((await api(`/api/items/${id}/vote`, { method: 'POST' })).status).toBe(404);
  });

  it('votes on delivered items too', async () => {
    const id = await seedItem({ status: 'delivered' });
    const res = await api(`/api/items/${id}/vote`, { method: 'POST' });
    expect((await res.json<any>()).voted).toBe(true);
  });

  it('stays consistent under concurrent double-clicks from the same voter', async () => {
    const id = await seedItem();

    // Establish a voter cookie first so every concurrent request shares the same voter_hash.
    const first = await api(`/api/items/${id}/vote`, { method: 'POST' });
    const cookie = cookieOf(first);
    expect(cookie).toContain('voter_id=');

    // Fire several concurrent toggles with the SAME voter cookie (simulated double-click).
    const CONCURRENCY = 5;
    const responses = await Promise.all(
      Array.from({ length: CONCURRENCY }, () =>
        api(`/api/items/${id}/vote`, { method: 'POST', headers: { cookie } })
      )
    );

    expect(responses.every((res) => res.ok)).toBe(true);
    const results = await Promise.all(responses.map((res) => res.json<{ voted: boolean; votes_count: number }>()));
    expect(results.filter((result) => result.voted)).toHaveLength(2);
    expect(results.every((result) => result.votes_count === Number(result.voted))).toBe(true);

    const detail = await (await api(`/api/items/${id}`)).json<any>();
    const { count } = (await env.DB.prepare(
      'SELECT COUNT(*) AS count FROM votes WHERE item_id = ?'
    )
      .bind(id)
      .first<{ count: number }>())!;

    // An odd number of toggles reverses the existing vote.
    expect(detail.item.votes_count).toBe(count);
    expect(count).toBe(0);
  });
});

describe('GET /api/votes', () => {
  beforeEach(setupDb);

  it('returns only the current cookie’s votes and is never cached', async () => {
    const id = await seedItem();
    const vote = await api(`/api/items/${id}/vote`, { method: 'POST' });
    const cookie = cookieOf(vote);

    const mine = await api('/api/votes', { headers: { cookie } });
    expect(mine.headers.get('cache-control')).toContain('no-store');
    expect((await mine.json<any>()).votes).toEqual([{ id, count: 1 }]);

    const anonymous = await api('/api/votes');
    expect((await anonymous.json<any>()).votes).toEqual([]);
  });

  it('drops the item again after the same voter un-votes', async () => {
    const id = await seedItem();
    const first = await api(`/api/items/${id}/vote`, { method: 'POST' });
    const cookie = cookieOf(first);
    await api(`/api/items/${id}/vote`, { method: 'POST', headers: { cookie } });
    const after = await api('/api/votes', { headers: { cookie } });
    expect((await after.json<any>()).votes).toEqual([]);
  });

  it('follows item visibility when a previously liked item returns to moderation', async () => {
    const id = await seedItem();
    const vote = await api(`/api/items/${id}/vote`, { method: 'POST' });
    const headers = { cookie: cookieOf(vote) };
    for (const status of ['pending', 'queued']) {
      await env.DB.prepare('UPDATE items SET status = ? WHERE id = ?').bind(status, id).run();
      const res = await api('/api/votes', { headers });
      expect(await res.json()).toEqual({ votes: status === 'pending' ? [] : [{ id, count: 1 }] });
    }
  });
});

describe('POST /api/items/:id/comments', () => {
  beforeEach(setupDb);

  it('adds a visible comment returned by detail', async () => {
    const id = await seedItem();
    const res = await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ author_name: 'Ben', content: 'Great idea' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const detail = await (await api(`/api/items/${id}`)).json<any>();
    expect(detail.comments.length).toBe(1);
    expect(detail.comments[0].content).toBe('Great idea');
  });

  it('rejects empty content', async () => {
    const id = await seedItem();
    const res = await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '' }),
    });
    expect(res.status).toBe(400);
  });

  it('404s on pending item', async () => {
    const id = await seedItem({ status: 'pending' });
    const res = await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'hello' }),
    });
    expect(res.status).toBe(404);
  });

  it('404s on rejected item (publicly readable but not commentable)', async () => {
    const id = await seedItem({ status: 'rejected' });
    const res = await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'hello' }),
    });
    expect(res.status).toBe(404);
  });

  it('limits one voter to 5 comments per item', async () => {
    const id = await seedItem();
    const r1 = await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'c1' }),
    });
    const cookie = cookieOf(r1);
    for (let i = 2; i <= 5; i++) {
      await api(`/api/items/${id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ content: `c${i}` }),
      });
    }
    const r6 = await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ content: 'c6' }),
    });
    expect(r6.status).toBe(429);
  });

  it('rate limits after 10 comments from the same IP across different voters', async () => {
    const id = await seedItem();
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' };
    for (let i = 1; i <= 10; i++) {
      // No cookie sent, so each request is a distinct voter (well under the 5/voter cap)
      // but they all share the same IP, so the IP cap should kick in at request 11.
      const res = await api(`/api/items/${id}/comments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ content: `c${i}` }),
      });
      expect((await res.json<any>()).success).toBe(true);
    }
    const res11 = await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: 'c11' }),
    });
    expect(res11.status).toBe(429);
    expect((await res11.json<any>()).success).toBe(false);
  });

  it('never exposes ip_hash or voter_hash on the comment response', async () => {
    const id = await seedItem();
    const res = await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'hello' }),
    });
    const data = await res.json<any>();
    expect(data.comment.ip_hash).toBeUndefined();
    expect(data.comment.voter_hash).toBeUndefined();
  });

  it('never exposes ip_hash on public item detail comments', async () => {
    const id = await seedItem();
    await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'hello' }),
    });
    const detail = await (await api(`/api/items/${id}`)).json<any>();
    expect(detail.comments[0].ip_hash).toBeUndefined();
    expect(detail.comments[0].voter_hash).toBeUndefined();
  });
});
