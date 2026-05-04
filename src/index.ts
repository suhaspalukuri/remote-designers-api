import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './types.js';
import { designer } from './modules/designer/designer.routes.js';
import { reviewer } from './modules/reviewer/reviewer.routes.js';
import { hirer } from './modules/hirer/hirer.routes.js';
import { admin } from './modules/admin/admin.routes.js';
import { webhooks } from './modules/webhooks/webhook.routes.js';
import { authenticate } from './middleware/authenticate.js';
import { getSignedUrl } from './lib/storage.js';
import { queryOne } from './lib/db.js';
import type { UploadRow } from './types.js';
import * as adminSvc from './modules/admin/admin.service.js';

const app = new Hono<{ Bindings: Env }>();

// ─── CORS ─────────────────────────────────────────────────────────────────────

app.use('*', cors({
  origin: (origin, c) => {
    const allowed = [
      c.env.FRONTEND_URL,
      'http://localhost:3000',
      'http://localhost:3001',
    ];
    return allowed.includes(origin) ? origin : allowed[0];
  },
  allowHeaders: ['Content-Type', 'Authorization'],
  allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  credentials: true,
}));

// ─── Health ───────────────────────────────────────────────────────────────────

app.get('/health', (c) => c.json({ ok: true, ts: new Date().toISOString() }));

// ─── Hirer invite token validation (public) ──────────────────────────────────

app.get('/invites/validate', async (c) => {
  const token = c.req.query('token');
  if (!token) return c.json({ ok: false, error: 'Missing token' }, 400);
  const invite = await adminSvc.consumeHirerInvite(c.env.DB, token);
  if (!invite) return c.json({ ok: false, error: 'Invalid or expired invite' }, 400);
  return c.json({ ok: true, data: { email: invite.email } });
});

// ─── File serving (authenticated) ────────────────────────────────────────────

app.get('/files/:uploadId', async (c) => {
  const user = await authenticate(c as never);
  if (!user) return c.json({ ok: false, error: 'Unauthorized' }, 401);

  const upload = await queryOne<UploadRow>(
    c.env.DB, 'select * from designer_uploads where id = ?', c.req.param('uploadId')
  );
  if (!upload) return c.json({ ok: false, error: 'Not found' }, 404);

  // Only the designer themselves, reviewers, hirers (approved profiles), and admins can access files
  const canAccess = user.role === 'admin' || user.role === 'reviewer'
    || user.role === 'hirer'
    || (user.role === 'designer' && await ownsUpload(c.env.DB, user.id, upload.id));

  if (!canAccess) return c.json({ ok: false, error: 'Forbidden' }, 403);

  const url = await getSignedUrl(c.env.STORAGE, upload.r2_key);
  if (!url) return c.json({ ok: false, error: 'File not available' }, 404);
  return Response.redirect(url, 302);
});

// ─── Routers ──────────────────────────────────────────────────────────────────

app.route('/designer', designer);
app.route('/reviewer', reviewer);
app.route('/hirer', hirer);
app.route('/admin', admin);
app.route('/webhooks', webhooks);

// ─── 404 ──────────────────────────────────────────────────────────────────────

app.notFound((c) => c.json({ ok: false, error: 'Not found' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ ok: false, error: 'Internal server error' }, 500);
});

// ─── Scheduled: auto-assign pending applications ──────────────────────────────

async function autoAssign(env: Env) {
  const { queryMany, execute, uid } = await import('./lib/db.js');

  // Find pending profiles with no active assignment
  const pending = await queryMany<{ id: string }>(
    env.DB,
    `select dp.id from designer_profiles dp
     where dp.status = 'pending'
     and not exists (
       select 1 from review_assignments ra
       where ra.designer_profile_id = dp.id and ra.status != 'completed'
     )
     limit 10`
  );
  if (!pending.length) return;

  // Round-robin across active reviewers
  const reviewers = await queryMany<{ id: string }>(
    env.DB,
    `select id from reviewer_profiles where is_active = 1`
  );
  if (!reviewers.length) return;

  let i = 0;
  for (const profile of pending) {
    const reviewer = reviewers[i % reviewers.length];
    i++;

    const id = uid();
    await execute(
      env.DB,
      `insert into review_assignments (id, designer_profile_id, reviewer_id) values (?, ?, ?)`,
      id, profile.id, reviewer.id
    );
    await execute(
      env.DB,
      `update designer_profiles set status = 'under_review', updated_at = datetime('now') where id = ?`,
      profile.id
    );
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function ownsUpload(db: Env['DB'], userId: string, uploadId: string) {
  const { queryOne } = await import('./lib/db.js');
  const row = await queryOne<{ id: string }>(
    db,
    `select du.id from designer_uploads du
     join designer_profiles dp on dp.id = du.designer_profile_id
     where du.id = ? and dp.user_id = ?`,
    uploadId, userId
  );
  return !!row;
}

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env, _ctx: ExecutionContext) {
    await autoAssign(env);
  },
};
