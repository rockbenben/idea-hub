import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setupDb, seedItem, api } from './helpers';

const AUTH = { Authorization: 'Bearer test-token' };
const JSON_AUTH = { ...AUTH, 'Content-Type': 'application/json' };

describe('admin auth', () => {
  beforeEach(setupDb);

  it('401s without token', async () => {
    expect((await api('/api/admin/items')).status).toBe(401);
  });

  it('401s with wrong token', async () => {
    expect((await api('/api/admin/items', { headers: { Authorization: 'Bearer nope' } })).status).toBe(401);
  });
});

describe('admin items', () => {
  beforeEach(setupDb);

  it('lists pending items with contact', async () => {
    await seedItem({ status: 'pending', contact: 'wx123' });
    const data = await (await api('/api/admin/items', { headers: AUTH })).json<any>();
    expect(data.items.length).toBe(1);
    expect(data.items[0].contact).toBe('wx123');
  });

  it('filters admin list by status', async () => {
    await seedItem({ status: 'pending' });
    await seedItem({ status: 'delivered' });
    const data = await (await api('/api/admin/items?status=pending', { headers: AUTH })).json<any>();
    expect(data.items.length).toBe(1);
    expect(data.items[0].status).toBe('pending');
  });

  it('updates status and number', async () => {
    const id = await seedItem({ status: 'pending' });
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'in_progress', number: '029' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const pub = await (await api(`/api/items/${id}`)).json<any>();
    expect(pub.item.status).toBe('in_progress');
    expect(pub.item.number).toBe('029');
  });

  it('rejects invalid status', async () => {
    const id = await seedItem();
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'nonsense' }),
    });
    expect(res.status).toBe(400);
  });

  it('updates request, request_detail, category via patch', async () => {
    const id = await seedItem({ status: 'queued' });
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ request: 'New request', request_detail: 'New detail', category: 'desktop' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const pub = await (await api(`/api/items/${id}`)).json<any>();
    expect(pub.item.request).toBe('New request');
    expect(pub.item.request_detail).toBe('New detail');
    expect(pub.item.category).toBe('desktop');
  });

  it('patches reject_reason and sponsor_name, exposed on public detail', async () => {
    const id = await seedItem({ status: 'rejected' });
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ reject_reason: '涉及版权,不做', sponsor_name: 'Alice' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const pub = await (await api(`/api/items/${id}`)).json<any>();
    expect(pub.item.reject_reason).toBe('涉及版权,不做');
    expect(pub.item.sponsor_name).toBe('Alice');
  });

  it('patches delivery-group fields (product_name/tagline/cover/github/demo)', async () => {
    const id = await seedItem({ status: 'delivered' });
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({
        product_name: '成品', product_name_en: 'Product',
        tagline: '简介', tagline_en: 'Tagline',
        cover_url: 'https://x/cover.webp', github_url: 'https://github.com/x/y', demo_url: 'https://x/demo',
        featured: 1,
      }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const pub = await (await api(`/api/items/${id}`)).json<any>();
    expect(pub.item.product_name).toBe('成品');
    expect(pub.item.tagline_en).toBe('Tagline');
    expect(pub.item.featured).toBe(1);
  });

  it('rejects a non-http(s) reference_url on patch', async () => {
    const id = await seedItem();
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ reference_url: 'javascript:x' }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects a non-http(s) github_url on patch', async () => {
    const id = await seedItem();
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ github_url: 'javascript:x' }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects a non-http(s) demo_url on patch', async () => {
    const id = await seedItem();
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ demo_url: 'javascript:x' }),
    });
    expect(res.status).toBe(400);
  });

  it('normalizes a bare-date delivered_at to midnight on patch', async () => {
    const id = await seedItem({ status: 'queued' });
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ delivered_at: '2026-07-01' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const pub = await (await api(`/api/items/${id}`)).json<any>();
    expect(pub.item.delivered_at).toBe('2026-07-01 00:00:00');
  });

  it('exposes product_name_en (nullable) on the public list', async () => {
    await seedItem({ status: 'queued' });
    const list = await (await api('/api/items')).json<any>();
    expect(list.items.length).toBe(1);
    expect(list.items[0]).toHaveProperty('product_name_en');
    expect(list.items[0].product_name_en).toBeNull();
  });

  it('rejects invalid category on patch', async () => {
    const id = await seedItem();
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ category: 'ios' }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects empty request on patch', async () => {
    const id = await seedItem();
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ request: '' }),
    });
    expect(res.status).toBe(400);
  });

  it('deletes an item', async () => {
    const id = await seedItem();
    await api(`/api/admin/items/${id}`, { method: 'DELETE', headers: AUTH });
    expect((await api(`/api/items/${id}`)).status).toBe(404);
  });

  it('sets delivered_at when status is patched to delivered', async () => {
    const id = await seedItem({ status: 'in_progress' });
    await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'delivered' }),
    });
    const pub = await (await api(`/api/items/${id}`)).json<any>();
    expect(pub.item.delivered_at).toBeTruthy();
  });

  it('keeps the original delivered_at across further status changes', async () => {
    const id = await seedItem({ status: 'in_progress' });
    await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'delivered' }),
    });
    const first = await (await api(`/api/items/${id}`)).json<any>();
    const firstDeliveredAt = first.item.delivered_at;
    expect(firstDeliveredAt).toBeTruthy();

    await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'in_progress' }),
    });
    await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'delivered' }),
    });
    const second = await (await api(`/api/items/${id}`)).json<any>();
    expect(second.item.delivered_at).toBe(firstDeliveredAt);
  });

  it('lets an explicit delivered_at win over the auto-stamp when status is patched to delivered', async () => {
    const id = await seedItem({ status: 'pending' });
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'delivered', delivered_at: '2026-01-05' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const pub = await (await api(`/api/items/${id}`)).json<any>();
    expect(pub.item.delivered_at).toBe('2026-01-05 00:00:00');
  });

  it('auto-stamps delivered_at when status is patched to delivered with no delivered_at in the body', async () => {
    const id = await seedItem({ status: 'pending' });
    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'delivered' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const pub = await (await api(`/api/items/${id}`)).json<any>();
    expect(pub.item.delivered_at).toBeTruthy();
  });

  it('lets an explicit empty delivered_at clear it even when status is patched to delivered', async () => {
    const id = await seedItem({ status: 'in_progress' });
    await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'delivered' }),
    });
    const before = await (await api(`/api/items/${id}`)).json<any>();
    expect(before.item.delivered_at).toBeTruthy();

    const res = await api(`/api/admin/items/${id}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'delivered', delivered_at: '' }),
    });
    expect((await res.json<any>()).success).toBe(true);
    const after = await (await api(`/api/items/${id}`)).json<any>();
    expect(after.item.delivered_at).toBeNull();
  });

  it('rejects a duplicate number with 409', async () => {
    await seedItem({ number: '030' });
    const id2 = await seedItem();
    const res = await api(`/api/admin/items/${id2}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ number: '030' }),
    });
    expect(res.status).toBe(409);
    const data = await res.json<any>();
    expect(data.success).toBe(false);
  });
});

describe('admin comments', () => {
  beforeEach(setupDb);

  it('hides a comment', async () => {
    const id = await seedItem();
    await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'visible me' }),
    });
    const all = await (await api(`/api/admin/comments?item_id=${id}`, { headers: AUTH })).json<any>();
    const cid = all.comments[0].id;
    await api(`/api/admin/comments/${cid}`, {
      method: 'PATCH',
      headers: JSON_AUTH,
      body: JSON.stringify({ status: 'hidden' }),
    });
    const detail = await (await api(`/api/items/${id}`)).json<any>();
    expect(detail.comments.length).toBe(0);
  });

  it('deletes a comment', async () => {
    const id = await seedItem();
    await api(`/api/items/${id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'to be deleted' }),
    });
    const all = await (await api(`/api/admin/comments?item_id=${id}`, { headers: AUTH })).json<any>();
    const cid = all.comments[0].id;
    await api(`/api/admin/comments/${cid}`, { method: 'DELETE', headers: AUTH });
    const after = await (await api(`/api/admin/comments?item_id=${id}`, { headers: AUTH })).json<any>();
    expect(after.comments.length).toBe(0);
  });
});

describe('admin id parameter guards', () => {
  beforeEach(setupDb);

  it('400s deleting an item with a non-numeric id', async () => {
    const res = await api('/api/admin/items/not-a-number', { method: 'DELETE', headers: AUTH });
    expect(res.status).toBe(400);
  });

  it('400s deleting a comment with a non-numeric id', async () => {
    const res = await api('/api/admin/comments/not-a-number', { method: 'DELETE', headers: AUTH });
    expect(res.status).toBe(400);
  });

  it('400s listing comments with a non-numeric item_id filter', async () => {
    const res = await api('/api/admin/comments?item_id=not-a-number', { headers: AUTH });
    expect(res.status).toBe(400);
  });

  it('still deletes with a valid numeric id', async () => {
    const id = await seedItem();
    const res = await api(`/api/admin/items/${id}`, { method: 'DELETE', headers: AUTH });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/admin/fetch-og', () => {
  beforeEach(setupDb);

  it('400s on missing url', async () => {
    const res = await api('/api/admin/fetch-og', {
      method: 'POST', headers: JSON_AUTH, body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('resolves a relative cover URL against the final page URL after redirects', async () => {
    const upstream = new Response('<meta property="og:image" content="cover.png"><title>Example</title>');
    Object.defineProperty(upstream, 'url', { value: 'https://example.com/new/page' });
    const mock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(upstream).mockResolvedValueOnce(new Response(null, { status: 404 }));
    try {
      const response = await api('/api/admin/fetch-og', {
        method: 'POST', headers: JSON_AUTH, body: JSON.stringify({ url: 'https://example.com/old' }),
      });
      expect(await response.json()).toEqual({ success: true, title: 'Example', image: 'https://example.com/new/cover.png' });
    } finally {
      mock.mockRestore();
    }
  });
});
