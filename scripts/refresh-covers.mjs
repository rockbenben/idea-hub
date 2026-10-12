// Bulk-refresh delivered items' cover images from their GitHub social previews,
// with the same rules as worker/routes/admin.ts archiveCover(): same og:image
// parse, same content-addressed key (ideahub/covers/<sha256[0:8 hex]>.<ext>),
// same size/type limits. Images land in VAULT_DIR, the local mirror of the
// bucket that serves img.aishort.top — sync them there before trusting the
// updated cover_urls. Default is a dry run; --apply writes files and D1.
//
//   node scripts/refresh-covers.mjs [--apply]
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const execAsync = promisify(exec);
const APPLY = process.argv.includes('--apply');
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const COVERS_PUBLIC_BASE = 'https://img.aishort.top';
const COVERS_PREFIX = 'ideahub/covers/';
const VAULT_DIR = 'D:\\vault\\img-r2\\ideahub\\covers';
const UA = 'Mozilla/5.0 (compatible; IdeaHubBot/1.0)';

function extFromContentType(ct) {
  return { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif' }[ct] ?? null;
}

/** GitHub's asset CDN often answers binary/octet-stream; fall back to magic bytes. */
function sniffExt(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString() === 'GIF8') return 'gif';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  if (buf.subarray(4, 8).toString() === 'ftyp' && ['avif', 'avis'].includes(buf.subarray(8, 12).toString())) return 'avif';
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, attempts = 4) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      const retryable = /429|terminated|fetch failed|ECONN|socket|ETIMEDOUT|aborted/i.test(String(err.message));
      if (!retryable || i === attempts - 1) throw err;
      await sleep(1500 * (i + 1) + Math.random() * 1000);
    }
  }
  throw last;
}

async function d1Select(sql) {
  const cmd = `npx wrangler d1 execute 365-idea-hub --remote --command ${JSON.stringify(sql)} --json`;
  const { stdout } = await execAsync(cmd, { maxBuffer: 20e6 });
  return JSON.parse(stdout)[0].results;
}

async function fetchOgImage(pageUrl) {
  const res = await fetch(pageUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20_000), redirect: 'follow' });
  if (!res.ok) throw new Error(`page ${res.status}`);
  const html = (await res.text()).slice(0, 200_000);
  const m =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (!m) return null;
  return new URL(m[1], pageUrl).href;
}

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`image ${res.status}`);
  const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > MAX_COVER_BYTES) throw new Error(`size ${buf.length}`);
  const ext = ct.startsWith('image/') ? extFromContentType(ct) : null;
  if (ext) return { buf, ct, ext };
  const sniffed = sniffExt(buf);
  if (!sniffed) throw new Error(`not an image (${ct})`);
  return { buf, ct: `image/${sniffed === 'jpg' ? 'jpeg' : sniffed}`, ext: sniffed };
}

const keyOf = (buf) => createHash('sha256').update(buf).digest().subarray(0, 8).toString('hex');

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx], idx);
      }
    })
  );
  return out;
}

async function main() {
  console.log(APPLY ? 'APPLY mode' : 'DRY RUN (pass --apply to write)');
  const items = await d1Select(
    "SELECT id, number, product_name, github_url, demo_url, cover_url FROM items WHERE status = 'delivered' ORDER BY id"
  );
  console.log(`${items.length} delivered items`);

  const results = await mapLimit(items, 2, async (item) => {
    const src = item.github_url || item.demo_url;
    if (!src) return { item, skip: 'no source url' };
    try {
      const ogUrl = await withRetry(() => fetchOgImage(src));
      if (!ogUrl) return { item, skip: 'no og:image' };
      const { buf, ct, ext } = await withRetry(() => download(ogUrl));
      const key = `${COVERS_PREFIX}${keyOf(buf)}.${ext}`;
      if (item.cover_url === `${COVERS_PUBLIC_BASE}/${key}`) return { item, skip: 'unchanged' };
      return { item, src, ogUrl, key, buf, ct, ext, oldCover: item.cover_url };
    } catch (err) {
      return { item, skip: `error: ${err.message}` };
    }
  });

  const changed = results.filter((r) => !r.skip);
  for (const r of results) {
    if (r.skip) {
      if (r.skip !== 'unchanged') console.log(`  #${(r.item.number || '-').padEnd(3)} ${(r.item.product_name || '').padEnd(22)} ${r.skip}`);
    } else {
      console.log(`  #${(r.item.number || '-').padEnd(3)} ${(r.item.product_name || '').padEnd(22)} -> ${r.key}`);
    }
  }
  console.log(`\n${changed.length} to update, ${results.filter((r) => r.skip === 'unchanged').length} unchanged, ${results.length - changed.length} skipped`);
  if (!changed.length) return;
  if (!APPLY) {
    console.log('dry run — nothing written');
    return;
  }

  fs.mkdirSync(VAULT_DIR, { recursive: true });
  const updates = [];
  for (const r of changed) {
    fs.writeFileSync(path.join(VAULT_DIR, path.basename(r.key)), r.buf);
    updates.push(`UPDATE items SET cover_url = 'https://img.aishort.top/${r.key}' WHERE id = ${r.item.id};`);
    console.log(`saved ${r.key} to vault`);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'covers-'));
  const sqlFile = path.join(tmp, 'covers.sql');
  fs.writeFileSync(sqlFile, updates.join('\n') + '\n');
  await execAsync(`npx wrangler d1 execute 365-idea-hub --remote --file ${JSON.stringify(sqlFile)}`, { maxBuffer: 5e6 });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\napplied ${updates.length} cover_url updates to remote D1 — sync ${VAULT_DIR} to the serving bucket so the new URLs resolve`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
