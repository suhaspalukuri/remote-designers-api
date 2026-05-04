import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import type { Env, AuthUser } from '../../types.js';
import { requireRole } from '../../middleware/authenticate.js';
import * as svc from './admin.service.js';
import { sendEmail, hirerInviteEmail } from '../../lib/email.js';
import { ok, created, err, notFound } from '../../utils/response.js';

type Vars = { user: AuthUser };

const admin = new Hono<{ Bindings: Env; Variables: Vars }>();

admin.use('*', requireRole('admin'));

// ─── Dashboard ────────────────────────────────────────────────────────────────

admin.get('/stats', async (c) => {
  const stats = await svc.getDashboardStats(c.env.DB);
  return ok(stats);
});

// ─── Applications ─────────────────────────────────────────────────────────────

admin.get('/applications', async (c) => {
  const { status, page, limit } = c.req.query();
  const result = await svc.listApplications(c.env.DB, {
    status,
    page: page ? parseInt(page) : 1,
    limit: limit ? parseInt(limit) : 20,
  });
  return Response.json({
    ok: true, data: result.rows,
    pagination: { total: result.total, page: result.page, limit: result.limit },
  });
});

admin.get('/applications/:id', async (c) => {
  const data = await svc.getApplicationDetail(c.env.DB, c.req.param('id'));
  if (!data) return notFound('Application not found');
  return ok(data);
});

const assignSchema = z.object({ reviewerId: z.string() });

admin.post('/applications/:id/assign', zValidator('json', assignSchema), async (c) => {
  const { reviewerId } = c.req.valid('json');
  try {
    const assignmentId = await svc.assignReviewer(c.env.DB, c.req.param('id'), reviewerId);
    return created({ assignmentId });
  } catch (e) {
    return err((e as Error).message);
  }
});

// ─── Reviewers ────────────────────────────────────────────────────────────────

admin.get('/reviewers', async (c) => {
  const reviewers = await svc.listReviewers(c.env.DB);
  return ok(reviewers);
});

admin.patch('/reviewers/:id/toggle', async (c) => {
  const { active } = await c.req.json<{ active: boolean }>();
  await svc.toggleReviewerStatus(c.env.DB, c.req.param('id'), active);
  return ok({ message: 'Updated' });
});

// ─── Hirers ───────────────────────────────────────────────────────────────────

admin.get('/hirers', async (c) => {
  const hirers = await svc.listHirers(c.env.DB);
  return ok(hirers);
});

admin.patch('/hirers/:id/verify', async (c) => {
  const { verified } = await c.req.json<{ verified: boolean }>();
  await svc.toggleHirerVerification(c.env.DB, c.req.param('id'), verified);
  return ok({ message: 'Updated' });
});

// ─── Hirer Invites ────────────────────────────────────────────────────────────

admin.get('/hirer-invites', async (c) => {
  const invites = await svc.listHirerInvites(c.env.DB);
  return ok(invites);
});

const hirerInviteSchema = z.object({ email: z.string().email() });

admin.post('/hirer-invites', zValidator('json', hirerInviteSchema), async (c) => {
  const { email } = c.req.valid('json');
  const { id, token } = await svc.createHirerInvite(c.env.DB, email);

  const inviteUrl = `${c.env.FRONTEND_URL}/employer/register?token=${token}`;
  await sendEmail(c.env.RESEND_API_KEY, c.env.RESEND_FROM_EMAIL, {
    to: email,
    subject: "You're invited to Remote Designers",
    html: hirerInviteEmail('there', inviteUrl),
  });

  return created({ id });
});

export { admin };
