import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import type { Env, AuthUser } from '../../types.js';
import { requireRole } from '../../middleware/authenticate.js';
import * as svc from './designer.service.js';
import { buildR2Key, extFromMime, uploadFile, deleteFile, StorageError } from '../../lib/storage.js';
import { uid } from '../../lib/db.js';
import { ok, created, err, notFound, serverError } from '../../utils/response.js';
import { sendEmail, applicationReceivedEmail } from '../../lib/email.js';
import { queryOne } from '../../lib/db.js';
import type { ProfileRow } from '../../types.js';

type Vars = { user: AuthUser };

const designer = new Hono<{ Bindings: Env; Variables: Vars }>();

designer.use('*', requireRole('designer'));

// ─── Profile ──────────────────────────────────────────────────────────────────

designer.get('/profile', async (c) => {
  const user = c.get('user');
  const profile = await svc.getOwnProfile(c.env.DB, user.id);
  if (!profile) return notFound('Profile not found');
  return ok(profile);
});

const updateProfileSchema = z.object({
  tagline:            z.string().max(120).optional(),
  bio:                z.string().max(1000).optional(),
  specialties:        z.array(z.string()).max(10).optional(),
  tools:              z.array(z.string()).max(15).optional(),
  years_experience:   z.enum(['less-than-1','1-2','3-5','6-9','10+']).optional(),
  timezone:           z.string().optional(),
  location:           z.string().optional(),
  availability_types: z.array(z.enum(['full_time','part_time','freelance'])).optional(),
  rate_type:          z.enum(['hourly','monthly','project']).optional(),
  rate_min:           z.number().positive().optional(),
  rate_max:           z.number().positive().optional(),
  rate_currency:      z.string().length(3).optional(),
  portfolio_url:      z.string().url().optional(),
  linkedin_url:       z.string().url().optional(),
});

designer.patch('/profile', zValidator('json', updateProfileSchema), async (c) => {
  const user = c.get('user');
  const data = c.req.valid('json');
  await svc.upsertProfile(c.env.DB, user.id, data);
  const profile = await svc.getOwnProfile(c.env.DB, user.id);
  return ok(profile);
});

// ─── Application submit ───────────────────────────────────────────────────────

designer.post('/apply', async (c) => {
  const user = c.get('user');
  try {
    await svc.submitApplication(c.env.DB, user.id);

    // Send confirmation email
    const profile = await queryOne<ProfileRow>(
      c.env.DB, 'select * from profiles where id = ?', user.id
    );
    if (profile) {
      await sendEmail(c.env.RESEND_API_KEY, c.env.RESEND_FROM_EMAIL, {
        to: profile.email,
        subject: "We've received your application — Remote Designers",
        html: applicationReceivedEmail(profile.full_name ?? 'there'),
      });
    }

    return ok({ message: 'Application submitted' });
  } catch (e) {
    return err((e as Error).message);
  }
});

designer.get('/application-status', async (c) => {
  const user = c.get('user');
  const status = await svc.getApplicationStatus(c.env.DB, user.id);
  if (!status) return notFound();
  return ok(status);
});

// ─── File uploads ─────────────────────────────────────────────────────────────

designer.post('/uploads', async (c) => {
  const user = c.get('user');

  const profile = await queryOne<{ id: string }>(
    c.env.DB, 'select id from designer_profiles where user_id = ?', user.id
  );
  if (!profile) return err('Profile not found. Complete your profile first.', 404);

  let formData: FormData;
  try { formData = await c.req.formData(); }
  catch { return err('Invalid multipart form data'); }

  const file = formData.get('file') as File | null;
  const fileType = formData.get('fileType') as string | null;

  if (!file) return err('No file provided');
  if (!fileType || !['resume','portfolio','work_sample','other'].includes(fileType)) {
    return err('fileType must be one of: resume, portfolio, work_sample, other');
  }

  const mimeType = file.type;
  const buffer   = await file.arrayBuffer();
  const fileId   = uid();
  const ext      = extFromMime(mimeType);
  const r2Key    = buildR2Key(user.id, fileId, ext);

  try {
    await uploadFile(c.env.STORAGE, r2Key, buffer, mimeType, file.size);
  } catch (e) {
    if (e instanceof StorageError) return err(e.message, e.status);
    console.error(e);
    return serverError('Upload failed');
  }

  await svc.saveUploadMeta(
    c.env.DB, profile.id, fileId, fileType, r2Key,
    file.name, file.size, mimeType
  );

  return created({ id: fileId, fileName: file.name, fileType, fileSize: file.size });
});

designer.delete('/uploads/:id', async (c) => {
  const user = c.get('user');
  const uploadId = c.req.param('id');

  const profile = await queryOne<{ id: string }>(
    c.env.DB, 'select id from designer_profiles where user_id = ?', user.id
  );
  if (!profile) return notFound();

  const r2Key = await svc.deleteUploadMeta(c.env.DB, uploadId, profile.id);
  if (!r2Key) return notFound('Upload not found');

  await deleteFile(c.env.STORAGE, r2Key);
  return ok({ message: 'Deleted' });
});

// ─── Jobs ─────────────────────────────────────────────────────────────────────

designer.get('/jobs', async (c) => {
  const { search, jobType, page, limit } = c.req.query();
  const result = await svc.listJobs(c.env.DB, {
    search, jobType,
    page: page ? parseInt(page) : 1,
    limit: limit ? parseInt(limit) : 20,
  });
  return Response.json({
    ok: true, data: result.rows,
    pagination: { total: result.total, page: result.page, limit: result.limit },
  });
});

designer.get('/jobs/:id', async (c) => {
  const job = await svc.getJob(c.env.DB, c.req.param('id'));
  if (!job) return notFound('Job not found');
  return ok(job);
});

const applySchema = z.object({
  coverNote: z.string().max(500).optional(),
});

designer.post('/jobs/:id/apply', zValidator('json', applySchema), async (c) => {
  const user = c.get('user');
  const profile = await queryOne<{ id: string; status: string }>(
    c.env.DB, 'select id, status from designer_profiles where user_id = ?', user.id
  );
  if (!profile) return err('Profile not found', 404);
  if (profile.status !== 'approved') return err('Your profile must be approved before you can apply', 403);

  const { coverNote } = c.req.valid('json');
  try {
    const id = await svc.applyToJob(c.env.DB, c.req.param('id'), profile.id, coverNote);
    return created({ id });
  } catch (e) {
    return err((e as Error).message);
  }
});

designer.delete('/jobs/:id/apply', async (c) => {
  const user = c.get('user');
  const profile = await queryOne<{ id: string }>(
    c.env.DB, 'select id from designer_profiles where user_id = ?', user.id
  );
  if (!profile) return notFound();

  const app = await queryOne<{ id: string }>(
    c.env.DB,
    'select id from job_applications where job_id = ? and designer_profile_id = ?',
    c.req.param('id'), profile.id
  );
  if (!app) return notFound('Application not found');

  await svc.withdrawApplication(c.env.DB, app.id, profile.id);
  return ok({ message: 'Application withdrawn' });
});

designer.get('/applications', async (c) => {
  const user = c.get('user');
  const profile = await queryOne<{ id: string }>(
    c.env.DB, 'select id from designer_profiles where user_id = ?', user.id
  );
  if (!profile) return ok([]);
  const apps = await svc.listMyApplications(c.env.DB, profile.id);
  return ok(apps);
});

// ─── Invites ──────────────────────────────────────────────────────────────────

designer.get('/invites', async (c) => {
  const user = c.get('user');
  const profile = await queryOne<{ id: string }>(
    c.env.DB, 'select id from designer_profiles where user_id = ?', user.id
  );
  if (!profile) return ok([]);
  const invites = await svc.listMyInvites(c.env.DB, profile.id);
  return ok(invites);
});

const respondSchema = z.object({ accept: z.boolean() });

designer.post('/invites/:id/respond', zValidator('json', respondSchema), async (c) => {
  const user = c.get('user');
  const profile = await queryOne<{ id: string }>(
    c.env.DB, 'select id from designer_profiles where user_id = ?', user.id
  );
  if (!profile) return notFound();
  const { accept } = c.req.valid('json');
  await svc.respondToInvite(c.env.DB, c.req.param('id'), profile.id, accept);
  return ok({ message: accept ? 'Accepted' : 'Declined' });
});

// ─── Notifications ────────────────────────────────────────────────────────────

designer.get('/notifications', async (c) => {
  const user = c.get('user');
  const notifs = await svc.getNotifications(c.env.DB, user.id);
  return ok(notifs);
});

designer.patch('/notifications/:id/read', async (c) => {
  const user = c.get('user');
  await svc.markNotificationRead(c.env.DB, c.req.param('id'), user.id);
  return ok({ message: 'Marked read' });
});

designer.patch('/notifications/read-all', async (c) => {
  const user = c.get('user');
  await svc.markAllNotificationsRead(c.env.DB, user.id);
  return ok({ message: 'All marked read' });
});

export { designer };
