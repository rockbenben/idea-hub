import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import { setupDb, seedItem, api } from './helpers';

describe('GET /api/items', () => {
  beforeEach(setupDb);

  it('returns queued/in_progress/delivered items by default, newest first', async () => {
    await seedItem({ request: 'A', status: 'queued' });
    await seedItem({ request: 'B', status: 'delivered' });
    const res = await api('/api/items');
    expect(res.status).toBe(200);
    const data = await res.json<any>();
    expect(data.items.length).toBe(2);
    expect(data.total).toBe(2);
  });

  it('hides pending and rejected items by default', async () => {
    await seedItem({ status: 'pending' });
    await seedItem({ status: 'rejected' });
    await seedItem({ status: 'delivered' });
    const data = await (await api('/api/items')).json<any>();
    expect(data.items.length).toBe(1);
  });

  it('never exposes contact field', async () => {
    await seedItem({ contact: 'wechat123' });
    const data = await (await api('/api/items')).json<any>();
    expect(data.items[0].contact).toBeUndefined();
  });

  it('never exposes ip_hash field', async () => {
    await seedItem({ ip_hash: 'deadbeefdeadbeef' });
    const data = await (await api('/api/items')).json<any>();
    expect(data.items[0].ip_hash).toBeUndefined();
  });

  it('trims the list payload to what gallery cards render, and leaks no _total column', async () => {
    await seedItem({ request: 'A', request_detail: 'D', submitter: 'me', reject_reason: 'x' });
    const item = (await (await api('/api/items')).json<any>()).items[0];
    // Kept: card content + client-side search fields.
    for (const k of ['id', 'request', 'request_detail', 'category', 'status', 'votes_count', 'created_at'])
      expect(item).toHaveProperty(k);
    // Dropped: detail-only / long-form fields, still served by /api/items/:id.
    for (const k of ['request_extra', 'reject_reason', 'reference_url', 'submitter', 'sponsor_name', 'updated_at', '_total'])
      expect(item[k]).toBeUndefined();
  });

  it('filters by category and searches q against request/request_detail', async () => {
    await seedItem({ request: 'PDF tool', category: 'desktop' });
    await seedItem({ request: 'Chrome helper', category: 'extension' });
    const byCat = await (await api('/api/items?category=desktop')).json<any>();
    expect(byCat.items.length).toBe(1);
    expect(byCat.items[0].request).toBe('PDF tool');
    const byQ = await (await api('/api/items?q=chrome')).json<any>();
    expect(byQ.items.length).toBe(1);
  });

  it('keeps the filtered total on pages past the last match', async () => {
    await seedItem({ category: 'web' });
    await seedItem({ category: 'desktop' });
    await seedItem({ status: 'pending', category: 'web' });
    const data = await (await api('/api/items?category=web&limit=1&page=2')).json();
    expect(data).toEqual({ items: [], total: 1, page: 2, limit: 1 });
  });

  it('searches q against product_name and product_name_en (delivered items)', async () => {
    await seedItem({
      request: 'Something else',
      status: 'delivered',
      product_name: 'Json2Card',
      product_name_en: 'Json2Card EN',
    });
    const data = await (await api('/api/items?q=json2card')).json<any>();
    expect(data.items.length).toBe(1);
  });

  it('searches q against the tagline shown on delivered cards', async () => {
    await seedItem({
      request: 'Something else',
      status: 'delivered',
      tagline: '把乱掉的表格竖线排整齐',
      tagline_en: 'Line up messy tables',
    });
    const byZh = await (await api('/api/items?q=%E7%AB%96%E7%BA%BF')).json<any>();
    const byEn = await (await api('/api/items?q=messy%20tables')).json<any>();
    expect(byZh.items.length).toBe(1);
    expect(byEn.items.length).toBe(1);
  });

  it('status=active is an alias for queued + in_progress', async () => {
    await seedItem({ request: 'A', status: 'queued' });
    await seedItem({ request: 'B', status: 'in_progress' });
    await seedItem({ request: 'C', status: 'delivered' });
    await seedItem({ request: 'D', status: 'pending' });
    const data = await (await api('/api/items?status=active')).json<any>();
    expect(data.items.map((i: any) => i.request).sort()).toEqual(['A', 'B']);
  });

  it('default list excludes rejected but ?status=rejected returns only rejected', async () => {
    await seedItem({ request: 'Queued', status: 'queued' });
    await seedItem({ request: 'Rejected', status: 'rejected' });
    const defaultData = await (await api('/api/items')).json<any>();
    expect(defaultData.items.map((i: any) => i.request)).toEqual(['Queued']);

    const rejectedData = await (await api('/api/items?status=rejected')).json<any>();
    expect(rejectedData.items.map((i: any) => i.request)).toEqual(['Rejected']);
  });

  it('status=active alias never includes rejected', async () => {
    await seedItem({ request: 'A', status: 'queued' });
    await seedItem({ request: 'R', status: 'rejected' });
    const active = await (await api('/api/items?status=active')).json<any>();
    expect(active.items.map((i: any) => i.request)).toEqual(['A']);
  });

  it('pending is never reachable via any status param', async () => {
    await seedItem({ request: 'P', status: 'pending' });
    const data = await (await api('/api/items?status=pending')).json<any>();
    expect(data.items.length).toBe(0);
  });

  it('sort=old reverses to oldest first', async () => {
    await seedItem({ request: 'first' });
    await seedItem({ request: 'second' });
    const data = await (await api('/api/items?sort=old')).json<any>();
    expect(data.items.map((i: any) => i.request)).toEqual(['first', 'second']);
  });
});

describe('POST /api/items', () => {
  beforeEach(setupDb);

  it('creates a pending item', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 'New', category: 'web' }),
    });
    const data = await res.json<any>();
    expect(data.success).toBe(true);
    const list = await (await api('/api/items')).json<any>();
    expect(list.items.length).toBe(0); // pending → hidden from public list
  });

  it('rejects missing request', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'web' }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects bad category', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 'T', category: 'ios' }),
    });
    expect(res.status).toBe(400);
  });

  it('silently drops honeypot submissions', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 'Spam', category: 'web', website: 'http://spam' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const count = await (await api('/api/stats')).json<any>();
    expect(count.total).toBe(0);
  });

  it('rejects a javascript: reference_url', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 'T', category: 'web', reference_url: 'javascript:alert(1)' }),
    });
    expect(res.status).toBe(400);
  });

  it('accepts an http(s) reference_url', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 'T', category: 'web', reference_url: 'https://example.com/x' }),
    });
    const data = await res.json<any>();
    expect(data.success).toBe(true);
  });

  it('rate limits concurrent submissions from the same IP after five writes', async () => {
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' };
    const responses = await Promise.all(Array.from({ length: 8 }, (_, i) =>
      api('/api/items', {
        method: 'POST',
        headers,
        body: JSON.stringify({ request: `T${i}`, category: 'web' }),
      })
    ));
    expect(responses.map((res) => res.status).sort()).toEqual([200, 200, 200, 200, 200, 429, 429, 429]);
  });

  it('rejects a null JSON body with a validation response', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'null',
    });
    expect(res.status).toBe(400);
  });

  it('still allows submissions from a different IP once one IP is capped', async () => {
    const cappedHeaders = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' };
    for (let i = 1; i <= 5; i++) {
      await api('/api/items', {
        method: 'POST',
        headers: cappedHeaders,
        body: JSON.stringify({ request: `T${i}`, category: 'web' }),
      });
    }
    const otherRes = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '5.6.7.8' },
      body: JSON.stringify({ request: 'Other', category: 'web' }),
    });
    expect((await otherRes.json<any>()).success).toBe(true);
  });

  it('succeeds without throwing when WECHAT_WEBHOOK_URL is unset (webhook skipped)', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 'No webhook', category: 'web' }),
    });
    const data = await res.json<any>();
    expect(data.success).toBe(true);
  });

  it('rejects submissions containing invalid-encoding replacement chars', async () => {
    const res = await api('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 'bad�text', category: 'other', request_detail: 'x' }),
    });
    expect(res.status).toBe(400);
    const data = await res.json<any>();
    expect(data.error).toBe('invalid text encoding');
  });
});

describe('GET /api/items/:id and /api/stats', () => {
  beforeEach(setupDb);

  it('returns detail with empty comments', async () => {
    const id = await seedItem();
    const data = await (await api(`/api/items/${id}`)).json<any>();
    expect(data.item.id).toBe(id);
    expect(data.comments).toEqual([]);
  });

  it('never exposes ip_hash or contact on the detail endpoint', async () => {
    const id = await seedItem({ ip_hash: 'deadbeefdeadbeef', contact: 'wx1' });
    const data = await (await api(`/api/items/${id}`)).json<any>();
    expect(data.item.ip_hash).toBeUndefined();
    expect(data.item.contact).toBeUndefined();
  });

  it('404s on pending item', async () => {
    const id = await seedItem({ status: 'pending' });
    expect((await api(`/api/items/${id}`)).status).toBe(404);
  });

  it('returns 200 with the item for a rejected item, including reject_reason (publicly readable)', async () => {
    const id = await seedItem({ status: 'rejected', reject_reason: '涉及版权,不做' });
    const res = await api(`/api/items/${id}`);
    expect(res.status).toBe(200);
    const data = await res.json<any>();
    expect(data.item.id).toBe(id);
    expect(data.item.status).toBe('rejected');
    expect(data.item.reject_reason).toBe('涉及版权,不做');
  });

  it('exposes delivery-group fields on a delivered item', async () => {
    const id = await seedItem({
      status: 'delivered',
      number: '030',
      product_name: '成品',
      product_name_en: 'Product',
      tagline: '一句话简介',
      tagline_en: 'Tagline',
      cover_url: 'https://example.com/cover.webp',
      github_url: 'https://github.com/x/y',
      demo_url: 'https://example.com/demo',
    });
    const data = await (await api(`/api/items/${id}`)).json<any>();
    expect(data.item.product_name).toBe('成品');
    expect(data.item.product_name_en).toBe('Product');
    expect(data.item.tagline).toBe('一句话简介');
    expect(data.item.tagline_en).toBe('Tagline');
    expect(data.item.cover_url).toBe('https://example.com/cover.webp');
    expect(data.item.number).toBe('030');
  });

  it('computes stats with total excluding rejected and pending', async () => {
    await seedItem({ status: 'queued' });
    await seedItem({ status: 'in_progress' });
    await seedItem({ status: 'delivered' });
    await seedItem({ status: 'pending' });
    await seedItem({ status: 'rejected' });
    const s = await (await api('/api/stats')).json<any>();
    expect(s).toEqual({ total: 3, queued: 1, in_progress: 1, delivered: 1 });
  });
});

// Workers Cache stores any cacheable GET unless a route says otherwise, so each
// public read has to name its own policy — a headerless route silently gets
// Cloudflare's default TTL, which is how an edit stayed stale on the edge.
describe('edge cache policy', () => {
  beforeEach(setupDb);

  const PUBLIC_READ = 'public, max-age=30, stale-while-revalidate=300';

  it('serves the list and stats with a short public cache, and detail no-store', async () => {
    const id = await seedItem({ status: 'delivered' });
    for (const path of ['/api/items', '/api/stats']) {
      expect((await api(path)).headers.get('Cache-Control'), path).toBe(PUBLIC_READ);
    }
    expect((await api(`/api/items/${id}`)).headers.get('Cache-Control')).toBe('no-store');
  });

  it('marks health no-store so a probe never answers from the edge', async () => {
    expect((await api('/api/health')).headers.get('Cache-Control')).toBe('no-store');
  });
});
