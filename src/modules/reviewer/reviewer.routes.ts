import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import type { Env, AuthUser } from '../../types.js';
import { requireRole } from '../../middleware/authenticate.js';
import * as svc from './reviewer.service.js';
import { ok, err, notFound } from '../../utils/response.js';

type Vars = { user: AuthUser };

const reviewer = new Hono<{ Bindings: Env; Variables: Vars }>();

reviewer.use('*', requireRole('reviewer'));

reviewer.get('/queue', async (c) => {
  const user = c.get('user');
  const queue = await svc.getQueue(c.env.DB, user.id);
  return ok(queue);
});

reviewer.get('/history', async (c) => {
  const user = c.get('user');
  const history = await svc.getHistory(c.env.DB, user.id);
  return ok(history);
});

reviewer.get('/stats', async (c) => {
  const user = c.get('user');
  const stats = await svc.getReviewerStats(c.env.DB, user.id);
  return ok(stats);
});

reviewer.get('/profile', async (c) => {
  const user = c.get('user');
  const profile = await svc.getReviewerProfile(c.env.DB, user.id);
  if (!profile) return notFound('Reviewer profile not found');
  return ok(profile);
});

reviewer.get('/assignments/:id', async (c) => {
  const user = c.get('user');
  const data = await svc.getAssignment(c.env.DB, c.req.param('id'), user.id);
  if (!data) return notFound('Assignment not found');
  return ok(data);
});

reviewer.post('/assignments/:id/start', async (c) => {
  const user = c.get('user');
  await svc.startAssignment(c.env.DB, c.req.param('id'), user.id);
  return ok({ message: 'Started' });
});

const submitSchema = z.object({
  scores: z.object({
    portfolioScore:     z.number().min(1).max(10),
    resumeScore:        z.number().min(1).max(10),
    depthScore:         z.number().min(1).max(10),
    communicationScore: z.number().min(1).max(10),
  }),
  decision:     z.enum(['approved', 'rejected', 'revision_requested']),
  feedbackText: z.string().max(2000).optional(),
});

reviewer.post('/assignments/:id/submit', zValidator('json', submitSchema), async (c) => {
  const user = c.get('user');
  const { scores, decision, feedbackText } = c.req.valid('json');
  try {
    const result = await svc.submitReview(
      c.env.DB, c.req.param('id'), user.id, scores, decision, feedbackText
    );
    return ok(result);
  } catch (e) {
    return err((e as Error).message);
  }
});

export { reviewer };
