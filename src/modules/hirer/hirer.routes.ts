import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import type { Env, AuthUser } from '../../types.js';
import { requireRole } from '../../middleware/authenticate.js';
import * as svc from './hirer.service.js';
import { ok, created, err, notFound } from '../../utils/response.js';

type Vars = { user: AuthUser };

const hirer = new Hono<{ Bindings: Env; Variables: Vars }>();

hirer.use('*', requireRole('hirer'));

// ─── Profile ──────────────────────────────────────────────────────────────────

hirer.get('/profile', async (c) => {
  const user = c.get('user');
  const profile = await svc.getOwnProfile(c.env.DB, user.id);
  if (!profile) return notFound('Profile not found');
  return ok(profile);
});

const profileSchema = z.object({
  company_name:    z.string().max(120).optional(),
  company_website: z.string().url().optional(),
  company_size:    z.string().optional(),
  industry:        z.string().optional(),
  bio:             z.string().max(1000).optional(),
});

hirer.patch('/profile', zValidator('json', profileSchema), async (c) => {
  const user = c.get('user');
  await svc.upsertProfile(c.env.DB, user.id, c.req.valid('json'));
  const profile = await svc.getOwnProfile(c.env.DB, user.id);
  return ok(profile);
});

// ─── Designer Discovery ───────────────────────────────────────────────────────

hirer.get('/designers', async (c) => {
  const { search, specialty, availability, page, limit } = c.req.query();
  const result = await svc.listDesigners(c.env.DB, {
    search, specialty, availability,
    page: page ? parseInt(page) : 1,
    limit: limit ? parseInt(limit) : 20,
  });
  return Response.json({
    ok: true, data: result.rows,
    pagination: { total: result.total, page: result.page, limit: result.limit },
  });
});

hirer.get('/designers/:id', async (c) => {
  const designer = await svc.getDesigner(c.env.DB, c.req.param('id'));
  if (!designer) return notFound('Designer not found');
  return ok(designer);
});

// ─── Jobs ─────────────────────────────────────────────────────────────────────

hirer.get('/jobs', async (c) => {
  const user = c.get('user');
  const jobs = await svc.listMyJobs(c.env.DB, user.id);
  return ok(jobs);
});

const jobSchema = z.object({
  title:         z.string().max(120),
  description:   z.string().max(5000),
  job_type:      z.enum(['full_time', 'part_time', 'freelance', 'contract']),
  location:      z.string().optional(),
  specialties:   z.array(z.string()).max(10).optional(),
  tools:         z.array(z.string()).max(15).optional(),
  rate_min:      z.number().positive().optional(),
  rate_max:      z.number().positive().optional(),
  rate_type:     z.enum(['hourly', 'monthly', 'project']).optional(),
  rate_currency: z.string().length(3).optional(),
});

hirer.post('/jobs', zValidator('json', jobSchema), async (c) => {
  const user = c.get('user');
  const id = await svc.createJob(c.env.DB, user.id, c.req.valid('json'));
  return created({ id });
});

hirer.patch('/jobs/:id', zValidator('json', jobSchema.partial().extend({ is_active: z.boolean().optional() })), async (c) => {
  const user = c.get('user');
  await svc.updateJob(c.env.DB, c.req.param('id'), user.id, c.req.valid('json'));
  return ok({ message: 'Updated' });
});

hirer.delete('/jobs/:id', async (c) => {
  const user = c.get('user');
  await svc.deleteJob(c.env.DB, c.req.param('id'), user.id);
  return ok({ message: 'Deleted' });
});

hirer.get('/jobs/:id/applications', async (c) => {
  const user = c.get('user');
  const apps = await svc.listJobApplications(c.env.DB, c.req.param('id'), user.id);
  if (apps === null) return notFound('Job not found');
  return ok(apps);
});

const appStatusSchema = z.object({ status: z.enum(['pending', 'accepted', 'declined']) });

hirer.patch('/applications/:id', zValidator('json', appStatusSchema), async (c) => {
  const user = c.get('user');
  const { status } = c.req.valid('json');
  await svc.updateApplicationStatus(c.env.DB, c.req.param('id'), user.id, status);
  return ok({ message: 'Updated' });
});

// ─── Invites ──────────────────────────────────────────────────────────────────

hirer.get('/invites', async (c) => {
  const user = c.get('user');
  const invites = await svc.listSentInvites(c.env.DB, user.id);
  return ok(invites);
});

const inviteSchema = z.object({
  designerProfileId: z.string(),
  message: z.string().max(500).optional(),
});

hirer.post('/invites', zValidator('json', inviteSchema), async (c) => {
  const user = c.get('user');
  const { designerProfileId, message } = c.req.valid('json');
  try {
    const id = await svc.sendInvite(c.env.DB, user.id, designerProfileId, message);
    return created({ id });
  } catch (e) {
    return err((e as Error).message);
  }
});

export { hirer };
