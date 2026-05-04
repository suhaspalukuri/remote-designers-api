import type { D1Database } from '@cloudflare/workers-types';
import { queryOne, queryMany, execute, countRows, uid, parseJson } from '../../lib/db.js';
import type { DesignerProfileRow, UploadRow, NotificationRow, JobRow, JobApplicationRow, ConnectionRequestRow } from '../../types.js';

// ─── Profile ──────────────────────────────────────────────────────────────────

export async function getOwnProfile(db: D1Database, userId: string) {
  const profile = await queryOne<DesignerProfileRow>(
    db,
    'select * from designer_profiles where user_id = ?',
    userId
  );
  if (!profile) return null;

  const uploads = await queryMany<UploadRow>(
    db,
    'select * from designer_uploads where designer_profile_id = ? order by created_at asc',
    profile.id
  );

  return serializeProfile(profile, uploads);
}

export async function upsertProfile(
  db: D1Database,
  userId: string,
  data: Partial<{
    tagline: string;
    bio: string;
    specialties: string[];
    tools: string[];
    years_experience: string;
    timezone: string;
    location: string;
    availability_types: string[];
    rate_type: string;
    rate_min: number;
    rate_max: number;
    rate_currency: string;
    portfolio_url: string;
    linkedin_url: string;
  }>
) {
  const existing = await queryOne<DesignerProfileRow>(
    db, 'select id from designer_profiles where user_id = ?', userId
  );

  if (!existing) {
    const id = uid();
    await execute(
      db,
      `insert into designer_profiles
        (id, user_id, tagline, bio, specialties, tools, years_experience, timezone,
         location, availability_types, rate_type, rate_min, rate_max, rate_currency,
         portfolio_url, linkedin_url)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, userId,
      data.tagline ?? null, data.bio ?? null,
      JSON.stringify(data.specialties ?? []),
      JSON.stringify(data.tools ?? []),
      data.years_experience ?? null, data.timezone ?? null, data.location ?? null,
      JSON.stringify(data.availability_types ?? []),
      data.rate_type ?? null, data.rate_min ?? null, data.rate_max ?? null,
      data.rate_currency ?? 'USD',
      data.portfolio_url ?? null, data.linkedin_url ?? null
    );
    return id;
  }

  const sets: string[] = ["updated_at = datetime('now')"];
  const vals: unknown[] = [];

  const strFields: [string, unknown][] = [
    ['tagline', data.tagline], ['bio', data.bio],
    ['years_experience', data.years_experience], ['timezone', data.timezone],
    ['location', data.location], ['rate_type', data.rate_type],
    ['portfolio_url', data.portfolio_url], ['linkedin_url', data.linkedin_url],
    ['rate_currency', data.rate_currency],
  ];
  for (const [col, val] of strFields) {
    if (val !== undefined) { sets.push(`${col} = ?`); vals.push(val); }
  }

  const numFields: [string, unknown][] = [
    ['rate_min', data.rate_min], ['rate_max', data.rate_max],
  ];
  for (const [col, val] of numFields) {
    if (val !== undefined) { sets.push(`${col} = ?`); vals.push(val); }
  }

  const jsonFields: [string, unknown[] | undefined][] = [
    ['specialties', data.specialties], ['tools', data.tools],
    ['availability_types', data.availability_types],
  ];
  for (const [col, val] of jsonFields) {
    if (val !== undefined) { sets.push(`${col} = ?`); vals.push(JSON.stringify(val)); }
  }

  vals.push(existing.id);
  await execute(db, `update designer_profiles set ${sets.join(', ')} where id = ?`, ...vals);
  return existing.id;
}

export async function submitApplication(db: D1Database, userId: string) {
  const profile = await queryOne<DesignerProfileRow>(
    db, 'select * from designer_profiles where user_id = ?', userId
  );
  if (!profile) throw new Error('Profile not found');
  if (profile.status !== 'pending' && profile.status !== 'revision_requested') {
    throw new Error('Application already submitted');
  }

  await execute(
    db,
    `update designer_profiles set status = 'pending', updated_at = datetime('now') where id = ?`,
    profile.id
  );
  return profile.id;
}

export async function getApplicationStatus(db: D1Database, userId: string) {
  const profile = await queryOne<DesignerProfileRow & { review_feedback?: string; review_decision?: string }>(
    db,
    `select dp.*, r.feedback_text as review_feedback, r.decision as review_decision
     from designer_profiles dp
     left join review_assignments ra on ra.designer_profile_id = dp.id
     left join reviews r on r.assignment_id = ra.id
     where dp.user_id = ?
     order by r.created_at desc limit 1`,
    userId
  );
  return profile;
}

// ─── Uploads ──────────────────────────────────────────────────────────────────

export async function saveUploadMeta(
  db: D1Database,
  profileId: string,
  fileId: string,
  fileType: string,
  r2Key: string,
  fileName: string,
  fileSize: number,
  mimeType: string
) {
  await execute(
    db,
    `insert into designer_uploads
      (id, designer_profile_id, file_type, r2_key, file_name, file_size, mime_type)
     values (?, ?, ?, ?, ?, ?, ?)`,
    fileId, profileId, fileType, r2Key, fileName, fileSize, mimeType
  );
}

export async function deleteUploadMeta(db: D1Database, uploadId: string, profileId: string) {
  const upload = await queryOne<UploadRow>(
    db, 'select * from designer_uploads where id = ? and designer_profile_id = ?', uploadId, profileId
  );
  if (!upload) return null;
  await execute(db, 'delete from designer_uploads where id = ?', uploadId);
  return upload.r2_key;
}

// ─── Notifications ────────────────────────────────────────────────────────────

export async function getNotifications(db: D1Database, userId: string) {
  return queryMany<NotificationRow>(
    db,
    'select * from notifications where user_id = ? order by created_at desc limit 50',
    userId
  );
}

export async function markNotificationRead(db: D1Database, notifId: string, userId: string) {
  await execute(
    db,
    `update notifications set is_read = 1 where id = ? and user_id = ?`,
    notifId, userId
  );
}

export async function markAllNotificationsRead(db: D1Database, userId: string) {
  await execute(db, `update notifications set is_read = 1 where user_id = ?`, userId);
}

// ─── Jobs ─────────────────────────────────────────────────────────────────────

export async function listJobs(
  db: D1Database,
  filters: {
    search?: string;
    jobType?: string;
    specialties?: string[];
    page?: number;
    limit?: number;
  }
) {
  const page = filters.page ?? 1;
  const limit = Math.min(filters.limit ?? 20, 50);
  const offset = (page - 1) * limit;

  const conditions: string[] = ['j.is_active = 1'];
  const params: unknown[] = [];

  if (filters.jobType) { conditions.push('j.job_type = ?'); params.push(filters.jobType); }
  if (filters.search) {
    conditions.push('(j.title like ? or hp.company_name like ?)');
    params.push(`%${filters.search}%`, `%${filters.search}%`);
  }

  const where = `where ${conditions.join(' and ')}`;

  const total = await countRows(
    db,
    `select count(*) as count from jobs j
     join hirer_profiles hp on hp.id = j.hirer_id ${where}`,
    ...params
  );

  const rows = await queryMany<JobRow & { company_name: string; company_logo: string | null }>(
    db,
    `select j.*, hp.company_name, hp.logo_r2_key as company_logo
     from jobs j
     join hirer_profiles hp on hp.id = j.hirer_id
     ${where}
     order by j.created_at desc
     limit ? offset ?`,
    ...params, limit, offset
  );

  return { rows: rows.map(serializeJob), total, page, limit };
}

export async function getJob(db: D1Database, jobId: string) {
  const row = await queryOne<JobRow & { company_name: string; company_logo: string | null; applicant_count: number }>(
    db,
    `select j.*, hp.company_name, hp.logo_r2_key as company_logo,
            count(ja.id) as applicant_count
     from jobs j
     join hirer_profiles hp on hp.id = j.hirer_id
     left join job_applications ja on ja.job_id = j.id
     where j.id = ? and j.is_active = 1
     group by j.id`,
    jobId
  );
  return row ? serializeJob(row) : null;
}

export async function applyToJob(
  db: D1Database,
  jobId: string,
  designerProfileId: string,
  coverNote?: string
) {
  const id = uid();
  await execute(
    db,
    `insert into job_applications (id, job_id, designer_profile_id, cover_note)
     values (?, ?, ?, ?)`,
    id, jobId, designerProfileId, coverNote ?? null
  );
  return id;
}

export async function withdrawApplication(
  db: D1Database,
  applicationId: string,
  designerProfileId: string
) {
  await execute(
    db,
    `delete from job_applications where id = ? and designer_profile_id = ?`,
    applicationId, designerProfileId
  );
}

export async function listMyApplications(db: D1Database, designerProfileId: string) {
  return queryMany<JobApplicationRow & { job_title: string; company_name: string }>(
    db,
    `select ja.*, j.title as job_title, hp.company_name
     from job_applications ja
     join jobs j on j.id = ja.job_id
     join hirer_profiles hp on hp.id = j.hirer_id
     where ja.designer_profile_id = ?
     order by ja.applied_at desc`,
    designerProfileId
  );
}

// ─── Invites ──────────────────────────────────────────────────────────────────

export async function listMyInvites(db: D1Database, designerProfileId: string) {
  return queryMany<ConnectionRequestRow & { company_name: string; contact_name: string }>(
    db,
    `select cr.*, hp.company_name, p.full_name as contact_name
     from connection_requests cr
     join hirer_profiles hp on hp.id = cr.hirer_id
     join profiles p on p.id = cr.hirer_id
     where cr.designer_profile_id = ?
     order by cr.created_at desc`,
    designerProfileId
  );
}

export async function respondToInvite(
  db: D1Database,
  inviteId: string,
  designerProfileId: string,
  accept: boolean
) {
  await execute(
    db,
    `update connection_requests
     set status = ?, updated_at = datetime('now')
     where id = ? and designer_profile_id = ? and status = 'pending'`,
    accept ? 'accepted' : 'declined', inviteId, designerProfileId
  );
}

// ─── Serializers ─────────────────────────────────────────────────────────────

function serializeProfile(p: DesignerProfileRow, uploads: UploadRow[]) {
  return {
    id: p.id, userId: p.user_id, tagline: p.tagline, bio: p.bio,
    specialties: parseJson<string[]>(p.specialties, []),
    tools: parseJson<string[]>(p.tools, []),
    yearsExperience: p.years_experience, timezone: p.timezone, location: p.location,
    availabilityTypes: parseJson<string[]>(p.availability_types, []),
    rateType: p.rate_type, rateMin: p.rate_min, rateMax: p.rate_max, rateCurrency: p.rate_currency,
    portfolioUrl: p.portfolio_url, linkedinUrl: p.linkedin_url,
    isLive: !!p.is_live, status: p.status, approvedAt: p.approved_at,
    createdAt: p.created_at, updatedAt: p.updated_at,
    uploads: uploads.map((u) => ({
      id: u.id, fileType: u.file_type, fileName: u.file_name,
      fileSize: u.file_size, mimeType: u.mime_type, createdAt: u.created_at,
    })),
  };
}

function serializeJob(j: JobRow & { company_name?: string; company_logo?: string | null; applicant_count?: number }) {
  return {
    id: j.id, title: j.title, description: j.description,
    jobType: j.job_type, location: j.location,
    specialties: parseJson<string[]>(j.specialties, []),
    tools: parseJson<string[]>(j.tools, []),
    rateMin: j.rate_min, rateMax: j.rate_max,
    rateType: j.rate_type, rateCurrency: j.rate_currency,
    companyName: j.company_name, companyLogo: j.company_logo ?? null,
    applicantCount: j.applicant_count ?? 0,
    createdAt: j.created_at,
  };
}
