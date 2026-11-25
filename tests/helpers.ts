import { env } from 'cloudflare:test';
import schema from '../worker/schema.sql?raw';
import app from '../worker/index';

export async function applySchema() {
  const stmts = schema.split(';').map((s) => s.trim()).filter(Boolean);
  for (const s of stmts) await env.DB.prepare(s).run();
}

export async function setupDb() {
  await applySchema();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM comments'),
    env.DB.prepare('DELETE FROM votes'),
    env.DB.prepare('DELETE FROM items'),
    env.DB.prepare("DELETE FROM sqlite_sequence WHERE name IN ('comments', 'votes', 'items')"),
  ]);
}

export async function seedItem(overrides: Record<string, unknown> = {}): Promise<number> {
  const row = {
    request: 'Test request',
    request_detail: 'Test detail',
    category: 'web',
    status: 'queued',
    ...overrides,
  } as Record<string, unknown>;
  const keys = Object.keys(row);
  const placeholders = keys.map(() => '?').join(',');
  const res = await env.DB.prepare(
    `INSERT INTO items (${keys.join(',')}) VALUES (${placeholders}) RETURNING id`
  ).bind(...keys.map((k) => row[k])).first<{ id: number }>();
  return res!.id;
}

export async function api(path: string, init?: RequestInit): Promise<Response> {
  return app.request(path, init, env);
}
