import type { Context, MiddlewareHandler } from 'hono';
import type { Env, AuthUser, Role } from '../types.js';
import { queryOne } from '../lib/db.js';
import type { ProfileRow } from '../types.js';

type AppContext = Context<{ Bindings: Env; Variables: { user: AuthUser } }>;

export async function authenticate(c: AppContext): Promise<AuthUser | null> {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;

  const token = authHeader.slice(7);

  const clerkRes = await fetch('https://api.clerk.com/v1/tokens/verify', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${c.env.CLERK_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token }),
  });

  if (!clerkRes.ok) return null;

  const { subject: clerkUserId } = await clerkRes.json() as { subject: string };
  if (!clerkUserId) return null;

  const profile = await queryOne<ProfileRow>(
    c.env.DB,
    'select * from profiles where id = ? and is_active = 1',
    clerkUserId
  );

  if (!profile) return null;

  return {
    id: profile.id,
    email: profile.email,
    role: profile.role as Role,
    fullName: profile.full_name,
  };
}

export function requireAuth(): MiddlewareHandler<{ Bindings: Env; Variables: { user: AuthUser } }> {
  return async (c, next) => {
    const user = await authenticate(c);
    if (!user) {
      return c.json({ ok: false, error: 'Unauthorized' }, 401);
    }
    c.set('user', user);
    await next();
    return;
  };
}

export function requireRole(...roles: Role[]): MiddlewareHandler<{ Bindings: Env; Variables: { user: AuthUser } }> {
  return async (c, next) => {
    const user = await authenticate(c);
    if (!user) return c.json({ ok: false, error: 'Unauthorized' }, 401);
    if (!roles.includes(user.role)) return c.json({ ok: false, error: 'Forbidden' }, 403);
    c.set('user', user);
    await next();
    return;
  };
}

export async function verifyClerkWebhook(
  request: Request,
  secret: string
): Promise<Record<string, unknown> | null> {
  const svixId        = request.headers.get('svix-id');
  const svixTimestamp = request.headers.get('svix-timestamp');
  const svixSignature = request.headers.get('svix-signature');

  if (!svixId || !svixTimestamp || !svixSignature) return null;

  const body = await request.text();
  const signedContent = `${svixId}.${svixTimestamp}.${body}`;

  const secretBytes = Uint8Array.from(
    atob(secret.replace('whsec_', '')),
    (c) => c.charCodeAt(0)
  );

  const key = await crypto.subtle.importKey(
    'raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );

  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedContent));
  const computed = `v1,${btoa(String.fromCharCode(...new Uint8Array(mac)))}`;
  const signatures = svixSignature.split(' ');
  const valid = signatures.some((sig) => sig === computed);

  if (!valid) return null;
  return JSON.parse(body) as Record<string, unknown>;
}
