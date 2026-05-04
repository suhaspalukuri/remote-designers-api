import type { D1Database } from '@cloudflare/workers-types';
import { queryOne, queryMany, execute, countRows, uid } from '../../lib/db.js';
import type {
  DesignerProfileRow, ReviewAssignmentRow, ReviewerProfileRow,
  HirerProfileRow, HirerInviteRow,
} from '../../types.js';

// ─── Dashboard Stats ──────────────────────────────────────────────────────────

export async function getDashboardStats(db: D1Database) {
  const [pending, underReview, approved, rejected, reviewers, hirers] = await Promise.all([
    queryOne<{ count: number }>(db, `select count(*) as count from designer_profiles where status = 'pending'`),
    queryOne<{ count: number }>(db, `select count(*) as count from designer_profiles where status = 'under_review'`),
    queryOne<{ count: number }>(db, `select count(*) as count from designer_profiles where status = 'approved'`),
    queryOne<{ count: number }>(db, `select count(*) as count from designer_profiles where status = 'rejected'`),
    queryOne<{ count: number }>(db, `select count(*) as count from reviewer_profiles where is_active = 1`),
    queryOne<{ count: number }>(db, `select count(*) as count from hirer_profiles where is_verified = 1`),
  ]);
  return {
    applications: {
      pending: pending?.count ?? 0,
      underReview: underReview?.count ?? 0,
      approved: approved?.count ?? 0,
      rejected: rejected?.count ?? 0,
    },
    reviewers: reviewers?.count ?? 0,
    hirers: hirers?.count ?? 0,
  };
}

// ─── Applications ─────────────────────────────────────────────────────────────

export async function listApplications(
  db: D1Database,
  filters: { status?: string; page?: number; limit?: number }
) {
  const page = filters.page ?? 1;
  const limit = Math.min(filters.limit ?? 20, 50);
  const offset = (page - 1) * limit;

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.status && filters.status !== 'all') {
    conditions.push('dp.status = ?');
    params.push(filters.status);
  }

  const where = conditions.length ? `where ${conditions.join(' and ')}` : '';

  const total = await countRows(
    db,
    `select count(*) as count from designer_profiles dp ${where}`,
    ...params
  );

  const rows = await queryMany<DesignerProfileRow & { full_name: string | null; email: string }>(
    db,
    `select dp.*, p.full_name, p.email
     from designer_profiles dp
     join profiles p on p.id = dp.user_id
     ${where}
     order by dp.updated_at desc
     limit ? offset ?`,
    ...params, limit, offset
  );

  return { rows, total, page, limit };
}

export async function getApplicationDetail(db: D1Database, designerProfileId: string) {
  const profile = await queryOne<DesignerProfileRow & { full_name: string | null; email: string }>(
    db,
    `select dp.*, p.full_name, p.email
     from designer_profiles dp
     join profiles p on p.id = dp.user_id
     where dp.id = ?`,
    designerProfileId
  );
  if (!profile) return null;

  const uploads = await queryMany(
    db,
    'select * from designer_uploads where designer_profile_id = ? order by created_at asc',
    designerProfileId
  );

  const assignment = await queryOne<ReviewAssignmentRow & { reviewer_name: string | null }>(
    db,
    `select ra.*, p.full_name as reviewer_name
     from review_assignments ra
     join profiles p on p.id = ra.reviewer_id
     where ra.designer_profile_id = ?
     order by ra.assigned_at desc limit 1`,
    designerProfileId
  );

  return { profile, uploads, assignment };
}

export async function assignReviewer(
  db: D1Database,
  designerProfileId: string,
  reviewerId: string
) {
  const existing = await queryOne<{ id: string }>(
    db,
    `select id from review_assignments
     where designer_profile_id = ? and status != 'completed'`,
    designerProfileId
  );
  if (existing) throw new Error('An active assignment already exists for this designer');

  const id = uid();
  await execute(
    db,
    `insert into review_assignments (id, designer_profile_id, reviewer_id)
     values (?, ?, ?)`,
    id, designerProfileId, reviewerId
  );

  await execute(
    db,
    `update designer_profiles set status = 'under_review', updated_at = datetime('now') where id = ?`,
    designerProfileId
  );

  return id;
}

// ─── Reviewers ────────────────────────────────────────────────────────────────

export async function listReviewers(db: D1Database) {
  return queryMany<ReviewerProfileRow & { full_name: string | null; email: string; completed_count: number }>(
    db,
    `select rp.*, p.full_name, p.email,
            count(ra.id) as completed_count
     from reviewer_profiles rp
     join profiles p on p.id = rp.id
     left join review_assignments ra on ra.reviewer_id = rp.id and ra.status = 'completed'
     group by rp.id
     order by p.full_name asc`
  );
}

export async function createReviewerProfile(
  db: D1Database,
  userId: string,
  data: { bio?: string; specialties?: string[] }
) {
  await execute(
    db,
    `insert or ignore into reviewer_profiles (id, bio, specialties)
     values (?, ?, ?)`,
    userId, data.bio ?? null, JSON.stringify(data.specialties ?? [])
  );
}

export async function toggleReviewerStatus(db: D1Database, reviewerId: string, isActive: boolean) {
  await execute(
    db,
    `update reviewer_profiles set is_active = ? where id = ?`,
    isActive ? 1 : 0, reviewerId
  );
}

// ─── Hirers ───────────────────────────────────────────────────────────────────

export async function listHirers(db: D1Database) {
  return queryMany<HirerProfileRow & { full_name: string | null; email: string; job_count: number }>(
    db,
    `select hp.*, p.full_name, p.email,
            count(j.id) as job_count
     from hirer_profiles hp
     join profiles p on p.id = hp.id
     left join jobs j on j.hirer_id = hp.id
     group by hp.id
     order by hp.created_at desc`
  );
}

export async function toggleHirerVerification(db: D1Database, hirerId: string, verified: boolean) {
  await execute(
    db,
    `update hirer_profiles set is_verified = ? where id = ?`,
    verified ? 1 : 0, hirerId
  );
}

// ─── Hirer Invites ────────────────────────────────────────────────────────────

export async function createHirerInvite(db: D1Database, email: string) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(24)))
    .map((b) => b.toString(16).padStart(2, '0')).join('');

  const id = uid();
  await execute(
    db,
    `insert into hirer_invites (id, email, token)
     values (?, ?, ?)`,
    id, email, token
  );
  return { id, token };
}

export async function listHirerInvites(db: D1Database) {
  return queryMany<HirerInviteRow>(
    db, 'select * from hirer_invites order by created_at desc'
  );
}

export async function consumeHirerInvite(db: D1Database, token: string) {
  const invite = await queryOne<HirerInviteRow>(
    db,
    `select * from hirer_invites
     where token = ? and used = 0 and expires_at > datetime('now')`,
    token
  );
  if (!invite) return null;

  await execute(db, `update hirer_invites set used = 1 where id = ?`, invite.id);
  return invite;
}
