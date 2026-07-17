import { Hono } from 'hono';
import pub from './routes/public';
import eng from './routes/engagement';
import admin from './routes/admin';

export type Env = {
  DB: D1Database;
  ASSETS: Fetcher;
  ADMIN_TOKEN: string;
  WECHAT_WEBHOOK_URL?: string;
  /** Optional: cover-image archive (R2 bucket with a public custom domain attached).
   * Absent for forkers who skip R2 setup — all code paths must degrade gracefully. */
  COVERS?: R2Bucket;
};

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) => c.json({ ok: true }));

app.route('/api/admin', admin);
app.route('/api', pub);
app.route('/api', eng);

export default app;
