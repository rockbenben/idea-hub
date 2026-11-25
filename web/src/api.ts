import { getLang } from './i18n';

export interface Item {
  id: number;
  number: string | null;
  request: string;
  request_detail: string | null;
  request_extra: string | null;
  reference_url: string | null;
  category: string;
  submitter: string | null;
  status: string;
  reject_reason: string | null;
  priority: number;
  rush_amount: number;
  sponsor_name: string | null;
  votes_count: number;
  product_name: string | null;
  product_name_en: string | null;
  tagline: string | null;
  tagline_en: string | null;
  cover_url: string | null;
  github_url: string | null;
  demo_url: string | null;
  featured: number;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Comment {
  id: number;
  author_name: string | null;
  content: string;
  created_at: string;
}

/** delivered + product_name → the shipped product's title (EN falls back to product_name), else the raw request. */
export function displayTitle(i: Item): string {
  if (i.status === 'delivered' && i.product_name) {
    return getLang() === 'en' && i.product_name_en ? i.product_name_en : i.product_name;
  }
  return i.request;
}

/** delivered + tagline → the shipped product's one-liner (EN falls back to tagline), else the request detail. */
export function displayDesc(i: Item): string {
  if (i.status === 'delivered' && i.tagline) {
    return getLang() === 'en' && i.tagline_en ? i.tagline_en : i.tagline;
  }
  return i.request_detail || '';
}

/** Gallery order: status rank (in_progress, queued, rest), then numbered items by number desc, unnumbered by id desc. */
export function compareItems(a: Item, b: Item): number {
  const statusRank = (status: string) => {
    if (status === 'in_progress') return 0;
    if (status === 'queued') return 1;
    return 2; // delivered / rejected / other
  };
  const rank = statusRank(a.status) - statusRank(b.status);
  if (rank !== 0) return rank;

  // number is only granted on 接单/交付 — queued and rejected items fall through to id (newest first).
  const numA = a.number ? parseInt(a.number, 10) : 0;
  const numB = b.number ? parseInt(b.number, 10) : 0;
  return numB - numA || b.id - a.id;
}

async function json<T>(res: Response, ...handledStatuses: number[]): Promise<T> {
  if (!res.ok && !handledStatuses.includes(res.status)) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export function fetchItems(params: Record<string, string> = {}) {
  const qs = new URLSearchParams(params).toString();
  return fetch(`/api/items${qs ? `?${qs}` : ''}`).then((r) =>
    json<{ items: Item[]; total: number; page: number; limit: number }>(r)
  );
}

export function fetchItem(id: number) {
  return fetch(`/api/items/${id}`).then((r) => {
    if (r.status === 404) throw new Error('not found');
    return json<{ item: Item; comments: Comment[] }>(r);
  });
}

export function submitItem(payload: Record<string, string>) {
  return fetch('/api/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then((r) => json<{ success: boolean; id?: number; error?: string }>(r, 400, 429));
}

export function vote(id: number) {
  return fetch(`/api/items/${id}/vote`, { method: 'POST' }).then((r) =>
    json<{ voted: boolean; votes_count: number }>(r)
  );
}

/** Fresh counts for items the current voter already liked — id -> votes_count. */
export function fetchMyVotes() {
  return fetch('/api/votes', { cache: 'no-store' })
    .then((r) => json<{ votes: { id: number; count: number }[] }>(r))
    .then((r) => new Map<number, number>(r.votes.map((v): [number, number] => [v.id, v.count])));
}

export function postComment(id: number, payload: { author_name?: string; content: string }) {
  return fetch(`/api/items/${id}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then((r) => json<{ success: boolean; comment?: Comment; error?: string }>(r, 400, 429));
}

export function fetchStats() {
  return fetch('/api/stats').then((r) =>
    json<{ total: number; queued: number; in_progress: number; delivered: number }>(r)
  );
}

export function adminApi(token: string) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  return {
    listItems: (status?: string) =>
      fetch(`/api/admin/items${status ? `?status=${status}` : ''}`, { headers }).then((r) => {
        if (r.status === 401) throw new Error('unauthorized');
        return json<{ items: (Item & { contact: string | null; ip_hash: string | null })[] }>(r);
      }),
    patchItem: (id: number, body: Record<string, unknown>) =>
      fetch(`/api/admin/items/${id}`, { method: 'PATCH', headers, body: JSON.stringify(body) }).then((r) =>
        json<{ success: boolean; error?: string }>(r, 400, 409)
      ),
    deleteItem: (id: number) =>
      fetch(`/api/admin/items/${id}`, { method: 'DELETE', headers }).then((r) => json<{ success: boolean }>(r)),
    listComments: (itemId?: number) =>
      fetch(`/api/admin/comments${itemId ? `?item_id=${itemId}` : ''}`, { headers }).then((r) =>
        json<{ comments: (Comment & { item_id: number; status: string })[] }>(r)
      ),
    patchComment: (id: number, status: 'visible' | 'hidden') =>
      fetch(`/api/admin/comments/${id}`, { method: 'PATCH', headers, body: JSON.stringify({ status }) }).then((r) =>
        json<{ success: boolean }>(r)
      ),
    deleteComment: (id: number) =>
      fetch(`/api/admin/comments/${id}`, { method: 'DELETE', headers }).then((r) => json<{ success: boolean }>(r)),
    fetchOg: (url: string) =>
      fetch('/api/admin/fetch-og', { method: 'POST', headers, body: JSON.stringify({ url }) }).then((r) =>
        json<{ success: boolean; title?: string | null; image?: string | null }>(r)
      ),
  };
}
