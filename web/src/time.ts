// Timestamps are stored as UTC (SQLite datetime('now')).
// Public views render them in the visitor's own timezone; the admin panel pins UTC+8.

/** UTC+8 — pass as `tz` for operator-facing views, where the wall clock must not follow the browser. */
export const ADMIN_TZ = 'Asia/Shanghai';

/** UTC 'YYYY-MM-DD HH:MM:SS' → 'YYYY-MM-DD HH:MM' in `tz`, defaulting to the viewer's own timezone.
 *  Date-only and unparseable values pass through untouched (a bare date has no timezone to shift). */
export function fmtDateTime(s: string, tz?: string): string {
  if (!s.includes(' ')) return s;
  const d = new Date(s.replace(' ', 'T') + 'Z');
  return Number.isNaN(+d) ? s : d.toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16);
}

/** Date portion of a timestamp, in `tz` (default: the viewer's own timezone). */
export function fmtDate(s: string, tz?: string): string {
  return fmtDateTime(s, tz).slice(0, 10);
}
