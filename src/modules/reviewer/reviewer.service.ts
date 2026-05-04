import type { D1Database } from '@cloudflare/workers-types';
import { queryOne, queryMany, execute, uid, parseJson } from '../../lib/db.js';
import type {
  ReviewAssignmentRow, DesignerProfileRow, UploadRow,
  ReviewRow, ReviewerProfileRow,
} from '../../types.js';

export async function getQueue(db: D1Database, reviewerId: string) {
  return queryMany<ReviewAssignmentRow & {
    designer_tagline: string | null;
    designer_specialties: string;
    full_name: string | null;
    submitted_at: string;
  }>(
    db,
    `select ra.*, dp.tagline as designer_tagline, dp.specialties as designer_specialties,
            p.full_name, dp.created_at as submitted_at
     from review_assignments ra
     join designer_profiles dp on dp.id = ra.designer_profile_id
     join profiles p on p.id = dp.user_id
     where ra.reviewer_id = ? and ra.status != 'completed'
     order by ra.assigned_at asc`,
    reviewerId
  );
}

export async function getAssignment(db: D1Database, assignmentId: string, reviewerId: string) {
  const assignment = await queryOne<ReviewAssignmentRow>(
    db,
    `select * from review_assignments where id = ? and reviewer_id = ?`,
    assignmentId, reviewerId
  );
  if (!assignment) return null;

  const profile = await queryOne<DesignerProfileRow & { full_name: string | null; email: string }>(
    db,
    `select dp.*, p.full_name, p.email
     from designer_profiles dp
     join profiles p on p.id = dp.user_id
     where dp.id = ?`,
    assignment.designer_profile_id
  );
  if (!profile) return null;

  const uploads = await queryMany<UploadRow>(
    db,
    'select * from designer_uploads where designer_profile_id = ? order by created_at asc',
    assignment.designer_profile_id
  );

  return {
    assignment,
    designer: {
      ...profile,
      specialties: parseJson<string[]>(profile.specialties, []),
      tools: parseJson<string[]>(profile.tools, []),
      availabilityTypes: parseJson<string[]>(profile.availability_types, []),
    },
    uploads,
  };
}

export async function startAssignment(db: D1Database, assignmentId: string, reviewerId: string) {
  await execute(
    db,
    `update review_assignments
     set status = 'in_progress', started_at = datetime('now')
     where id = ? and reviewer_id = ? and status = 'assigned'`,
    assignmentId, reviewerId
  );
}

export async function submitReview(
  db: D1Database,
  assignmentId: string,
  reviewerId: string,
  scores: {
    portfolioScore: number;
    resumeScore: number;
    depthScore: number;
    communicationScore: number;
  },
  decision: 'approved' | 'rejected' | 'revision_requested',
  feedbackText: string | undefined
) {
  const assignment = await queryOne<ReviewAssignmentRow>(
    db,
    `select * from review_assignments where id = ? and reviewer_id = ?`,
    assignmentId, reviewerId
  );
  if (!assignment) throw new Error('Assignment not found');
  if (assignment.status === 'completed') throw new Error('Assignment already completed');

  const overall = (
    scores.portfolioScore + scores.resumeScore +
    scores.depthScore + scores.communicationScore
  ) / 4;

  const reviewId = uid();
  await execute(
    db,
    `insert into reviews
      (id, assignment_id, designer_profile_id, reviewer_id,
       portfolio_score, resume_score, depth_score, communication_score,
       overall_score, decision, feedback_text)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    reviewId, assignmentId, assignment.designer_profile_id, reviewerId,
    scores.portfolioScore, scores.resumeScore, scores.depthScore, scores.communicationScore,
    overall, decision, feedbackText ?? null
  );

  await execute(
    db,
    `update review_assignments
     set status = 'completed', completed_at = datetime('now')
     where id = ?`,
    assignmentId
  );

  // Update designer profile status
  const newStatus = decision === 'approved' ? 'approved'
    : decision === 'rejected' ? 'rejected'
    : 'revision_requested';

  const approvedAt = decision === 'approved' ? "datetime('now')" : 'null';

  await execute(
    db,
    `update designer_profiles
     set status = ?, is_live = ?, approved_at = ${approvedAt}, updated_at = datetime('now')
     where id = ?`,
    newStatus,
    decision === 'approved' ? 1 : 0,
    assignment.designer_profile_id
  );

  return {
    reviewId,
    decision,
    designerProfileId: assignment.designer_profile_id,
  };
}

export async function getHistory(db: D1Database, reviewerId: string) {
  return queryMany<ReviewRow & { full_name: string | null; tagline: string | null }>(
    db,
    `select r.*, p.full_name, dp.tagline
     from reviews r
     join designer_profiles dp on dp.id = r.designer_profile_id
     join profiles p on p.id = dp.user_id
     where r.reviewer_id = ?
     order by r.created_at desc`,
    reviewerId
  );
}

export async function getReviewerStats(db: D1Database, reviewerId: string) {
  const [queueCount, completedCount, avgScore] = await Promise.all([
    queryOne<{ count: number }>(
      db,
      `select count(*) as count from review_assignments
       where reviewer_id = ? and status != 'completed'`,
      reviewerId
    ),
    queryOne<{ count: number }>(
      db,
      `select count(*) as count from review_assignments
       where reviewer_id = ? and status = 'completed'`,
      reviewerId
    ),
    queryOne<{ avg: number | null }>(
      db,
      `select avg(overall_score) as avg from reviews where reviewer_id = ?`,
      reviewerId
    ),
  ]);
  return {
    queueCount: queueCount?.count ?? 0,
    completedCount: completedCount?.count ?? 0,
    avgScore: avgScore?.avg ? Math.round(avgScore.avg * 10) / 10 : null,
  };
}

export async function getReviewerProfile(db: D1Database, reviewerId: string) {
  const row = await queryOne<ReviewerProfileRow & { full_name: string | null; email: string }>(
    db,
    `select rp.*, p.full_name, p.email
     from reviewer_profiles rp
     join profiles p on p.id = rp.id
     where rp.id = ?`,
    reviewerId
  );
  if (!row) return null;
  return {
    id: row.id, fullName: row.full_name, email: row.email,
    bio: row.bio, isActive: !!row.is_active,
    specialties: parseJson<string[]>(row.specialties, []),
    createdAt: row.created_at,
  };
}
