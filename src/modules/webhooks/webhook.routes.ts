import { Hono } from 'hono';
import type { Env } from '../../types.js';
import { verifyClerkWebhook } from '../../middleware/authenticate.js';
import { execute, queryOne } from '../../lib/db.js';
import type { ProfileRow } from '../../types.js';

const webhooks = new Hono<{ Bindings: Env }>();

webhooks.post('/clerk', async (c) => {
  const payload = await verifyClerkWebhook(c.req.raw, c.env.CLERK_WEBHOOK_SECRET);
  if (!payload) return c.json({ ok: false, error: 'Invalid signature' }, 401);

  const { type, data } = payload as {
    type: string;
    data: {
      id: string;
      email_addresses: { email_address: string }[];
      first_name: string | null;
      last_name: string | null;
      image_url: string | null;
      public_metadata: { role?: string };
    };
  };

  if (type === 'user.created') {
    const email = data.email_addresses[0]?.email_address ?? '';
    const fullName = [data.first_name, data.last_name].filter(Boolean).join(' ') || null;
    const role = data.public_metadata?.role ?? 'designer';

    await execute(
      c.env.DB,
      `insert or ignore into profiles (id, role, full_name, email, avatar_url)
       values (?, ?, ?, ?, ?)`,
      data.id, role, fullName, email, data.image_url
    );

    // If designer, create an empty designer_profile row
    if (role === 'designer') {
      const existing = await queryOne<ProfileRow>(
        c.env.DB,
        'select id from designer_profiles where user_id = ?',
        data.id
      );
      if (!existing) {
        await execute(
          c.env.DB,
          `insert or ignore into designer_profiles (user_id) values (?)`,
          data.id
        );
      }
    }
  }

  if (type === 'user.updated') {
    const fullName = [data.first_name, data.last_name].filter(Boolean).join(' ') || null;
    await execute(
      c.env.DB,
      `update profiles set full_name = ?, avatar_url = ?, updated_at = datetime('now')
       where id = ?`,
      fullName, data.image_url, data.id
    );
  }

  if (type === 'user.deleted') {
    await execute(c.env.DB, `delete from profiles where id = ?`, data.id);
  }

  return c.json({ ok: true });
});

export { webhooks };
