import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { setupDb } from './helpers';
import { CATEGORIES } from '../worker/db';

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      ADMIN_TOKEN: string;
    }
  }
}

describe('schema', () => {
  beforeAll(async () => {
    await setupDb();
  });

  it('creates all three tables', async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('items','votes','comments') ORDER BY name"
    ).all();
    expect(results.map((r: any) => r.name)).toEqual(['comments', 'items', 'votes']);
  });

  it('accepts every category in CATEGORIES (code allowlist must match the DB CHECK)', async () => {
    for (const cat of CATEGORIES) {
      await expect(
        env.DB.prepare('INSERT INTO items (request, category) VALUES (?, ?)').bind(`r-${cat}`, cat).run()
      ).resolves.toBeTruthy();
    }
  });

  it('rejects invalid category', async () => {
    await expect(
      env.DB.prepare("INSERT INTO items (request, category) VALUES ('r','ios')").run()
    ).rejects.toThrow();
  });

  it('rejects invalid status', async () => {
    await expect(
      env.DB.prepare("INSERT INTO items (request, status) VALUES ('r','approved')").run()
    ).rejects.toThrow();
  });

  it('enforces unique number', async () => {
    await env.DB.prepare("INSERT INTO items (request, number) VALUES ('r1','001')").run();
    await expect(
      env.DB.prepare("INSERT INTO items (request, number) VALUES ('r2','001')").run()
    ).rejects.toThrow();
  });

  it('enforces one vote per voter per item', async () => {
    await env.DB.prepare("INSERT INTO items (request) VALUES ('r')").run();
    const item = await env.DB.prepare('SELECT id FROM items LIMIT 1').first<{ id: number }>();
    await env.DB.prepare('INSERT INTO votes (item_id, voter_hash) VALUES (?, ?)').bind(item!.id, 'v1').run();
    await expect(
      env.DB.prepare('INSERT INTO votes (item_id, voter_hash) VALUES (?, ?)').bind(item!.id, 'v1').run()
    ).rejects.toThrow();
  });
});
