export const CATEGORIES = ['web', 'extension', 'desktop', 'mobile', 'script_cli', 'game', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

export const INTERACTIVE_STATUSES = ['queued', 'in_progress', 'delivered'] as const;
export const PUBLIC_STATUSES = [...INTERACTIVE_STATUSES, 'rejected'] as const;
export const ITEM_STATUSES = ['pending', ...PUBLIC_STATUSES] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export interface ItemRow {
  id: number;
  number: string | null;
  request: string;
  request_detail: string | null;
  request_extra: string | null;
  reference_url: string | null;
  category: Category;
  submitter: string | null;
  contact: string | null;
  ip_hash: string | null;
  status: ItemStatus;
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

export interface CommentRow {
  id: number;
  item_id: number;
  author_name: string | null;
  content: string;
  status: 'visible' | 'hidden';
  voter_hash: string | null;
  created_at: string;
}

/** Columns safe to expose on public routes (everything except contact/ip_hash). */
export const PUBLIC_ITEM_COLS =
  'id, number, request, request_detail, request_extra, reference_url, category, submitter, ' +
  'status, reject_reason, priority, rush_amount, sponsor_name, votes_count, ' +
  'product_name, product_name_en, tagline, tagline_en, cover_url, github_url, demo_url, ' +
  'featured, delivered_at, created_at, updated_at';

/** Subset of PUBLIC_ITEM_COLS the gallery cards actually render. Omits the long-form and
 *  detail-only fields (request_extra, reject_reason, reference_url, submitter, sponsor_name,
 *  updated_at) so a 20-item page stays small; /items/:id still returns everything. */
export const LIST_ITEM_COLS =
  'id, number, request, request_detail, category, status, priority, rush_amount, votes_count, ' +
  'product_name, product_name_en, tagline, tagline_en, cover_url, github_url, demo_url, ' +
  'featured, delivered_at, created_at';
