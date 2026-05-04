import type { D1Database } from '@cloudflare/workers-types';
import { queryOne, queryMany, execute, countRows, uid, parseJson } from '../../lib/db.js';
import type {
  HirerProfileRow, JobRow, JobApplicationRow,
  ConnectionRequestRow, DesignerProfileRow, UploadRow,
} from '../../types.js';

// ─── Profile ──────────────────────────────────────────────────────────────────

export async function getOwnProfile(db: D1Database, hirerId: string) {
  return queryOne<HirerProfileRow>(
    db, 'select * from hirer_profiles where id = ?', hirerId
  );
}

export async function upsertProfile(
  db: D1Database,
  hirerId: string,
  data: Partial<{
    company_name: string;
    company_website: string;
    company_size: string;
    industry: string;
    bio: string;
  }>
) {
  const existing = await queryOne<{ id: string }>(
    db, 'select id from hirer_profiles where id = ?', hirerId
  );

  if (!existing) {
    await execute(
      db,
      `insert into hirer_profiles (id, company_name, company_website, company_size, industry, bio)
       values (?, ?, ?, ?, ?, ?)`,
      hirerId,
      data.company_name ?? null, data.company_website ?? null,
      data.company_size ?? null, data.industry ?? null, data.bio ?? null
    );
    return;
  }

  const sets: string[] = ["updated_at = datetime('now')"];
  const vals: unknown[] = [];
  const fields: [string, unknown][] = [
    ['company_name', data.company_name], ['company_website', data.company_website],
    ['company_size', data.company_size], ['industry', data.industry], ['bio', data.bio],
  ];
  for (const [col, val] of fields) {
    if (val !== undefined) { sets.push(`${col} = ?`); vals.push(val); }
  }
  vals.push(hirerId);
  await execute(db, `update hirer_profiles set ${sets.join(', ')} where id = ?`, ...vals);
}

// ─── Designer Discovery ───────────────────────────────────────────────────────

export async function listDesigners(
  db: D1Database,
  filters: {
    search?: string;
    specialty?: string;
    availability?: string;
    page?: number;
    limit?: number;
  }
) {
  const page = filters.page ?? 1;
  const limit = Math.min(filters.limit ?? 20, 50);
  const offset = (page - 1) * limit;

  const conditions: string[] = ['dp.is_live = 1', 'dp.status = \'approved\''];
  const params: unknown[] = [];

  if (filters.search) {
    conditions.push('(p.full_name like ? or dp.tagline like ?)');
    params.push(`%${filters.search}%`, `%${filters.search}%`);
  }
  if (filters.specialty) {
    conditions.push('dp.specialties like ?');
    params.push(`%${filters.specialty}%`);
  }
  if (filters.availability) {
    conditions.push('dp.availability_types like ?');
    params.push(`%${filters.availability}%`);
  }

  const where = `where ${conditions.join(' and ')}`;

  const total = await countRows(
    db,
    `select count(*) as count from designer_profiles dp
     join profiles p on p.id = dp.user_id ${where}`,
    ...params
  );

  const rows = await queryMany<DesignerProfileRow & { full_name: string | null }>(
    db,
    `select dp.*, p.full_name
     from designer_profiles dp
     join profiles p on p.id = dp.user_id
     ${where}
     order by dp.approved_at desc
     limit ? offset ?`,
    ...params, limit, offset
  );

  return {
    rows: rows.map(serializeDesignerSummary),
    total, page, limit,
  };
}

export async function getDesigner(db: D1Database, designerProfileId: string) {
  const row = await queryOne<DesignerProfileRow & { full_name: string | null }>(
    db,
    `select dp.*, p.full_name
     from designer_profiles dp
     join profiles p on p.id = dp.user_id
     where dp.id = ? and dp.is_live = 1`,
    designerProfileId
  );
  if (!row) return null;

  const uploads = await queryMany<UploadRow>(
    db,
    'select * from designer_uploads where designer_profile_id = ? order by created_at asc',
    designerProfileId
  );

  return serializeDesignerFull(row, uploads);
}

// ─── Jobs ─────────────────────────────────────────────────────────────────────

export async function listMyJobs(db: D1Database, hirerId: string) {
  return queryMany<JobRow & { applicant_count: number }>(
    db,
    `select j.*, count(ja.id) as applicant_count
     from jobs j
     left join job_applications ja on ja.job_id = j.id
     where j.hirer_id = ?
     group by j.id
     order by j.created_at desc`,
    hirerId
  );
}

export async function createJob(
  db: D1Database,
  hirerId: string,
  data: {
    title: string;
    description: string;
    job_type: string;
    location?: string;
    specialties?: string[];
    tools?: string[];
    rate_min?: number;
    rate_max?: number;
    rate_type?: string;
    rate_currency?: string;
  }
) {
  const id = uid();
  await execute(
    db,
    `insert into jobs
      (id, hirer_id, title, description, job_type, location, specialties, tools,
       rate_min, rate_max, rate_type, rate_currency)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, hirerId,
    data.title, data.description, data.job_type,
    data.location ?? null,
    JSON.stringify(data.specialties ?? []),
    JSON.stringify(data.tools ?? []),
    data.rate_min ?? null, data.rate_max ?? null,
    data.rate_type ?? null, data.rate_currency ?? 'USD'
  );
  return id;
}

export async function updateJob(
  db: D1Database,
  jobId: string,
  hirerId: string,
  data: Partial<{
    title: string;
    description: string;
    job_type: string;
    location: string;
    specialties: string[];
    tools: string[];
    rate_min: number;
    rate_max: number;
    rate_type: string;
    rate_currency: string;
    is_active: boolean;
  }>
) {
  const sets: string[] = ["updated_at = datetime('now')"];
  const vals: unknown[] = [];

  const strFields: [string, unknown][] = [
    ['title', data.title], ['description', data.description],
    ['job_type', data.job_type], ['location', data.location],
    ['rate_type', data.rate_type], ['rate_currency', data.rate_currency],
  ];
  for (const [col, val] of strFields) {
    if (val !== undefined) { sets.push(`${col} = ?`); vals.push(val); }
  }

  if (data.rate_min !== undefined) { sets.push('rate_min = ?'); vals.push(data.rate_min); }
  if (data.rate_max !== undefined) { sets.push('rate_max = ?'); vals.push(data.rate_max); }
  if (data.is_active !== undefined) { sets.push('is_active = ?'); vals.push(data.is_active ? 1 : 0); }
  if (data.specialties !== undefined) { sets.push('specialties = ?'); vals.push(JSON.stringify(data.specialties)); }
  if (data.tools !== undefined) { sets.push('tools = ?'); vals.push(JSON.stringify(data.tools)); }

  vals.push(jobId, hirerId);
  await execute(db, `update jobs set ${sets.join(', ')} where id = ? and hirer_id = ?`, ...vals);
}

export async function deleteJob(db: D1Database, jobId: string, hirerId: string) {
  await execute(db, 'delete from jobs where id = ? and hirer_id = ?', jobId, hirerId);
}

export async function listJobApplications(db: D1Database, jobId: string, hirerId: string) {
  const job = await queryOne<{ id: string }>(
    db, 'select id from jobs where id = ? and hirer_id = ?', jobId, hirerId
  );
  if (!job) return null;

  return queryMany<JobApplicationRow & { full_name: string | null; tagline: string | null; designer_profile_id: string }>(
    db,
    `select ja.*, p.full_name, dp.tagline, dp.id as designer_profile_id
     from job_applications ja
     join designer_profiles dp on dp.id = ja.designer_profile_id
     join profiles p on p.id = dp.user_id
     where ja.job_id = ?
     order by ja.applied_at desc`,
    jobId
  );
}

export async function updateApplicationStatus(
  db: D1Database,
  applicationId: string,
  hirerId: string,
  status: 'pending' | 'accepted' | 'declined'
) {
  await execute(
    db,
    `update job_applications
     set status = ?, updated_at = datetime('now')
     where id = ? and job_id in (select id from jobs where hirer_id = ?)`,
    status, applicationId, hirerId
  );
}

// ─── Connection Requests ──────────────────────────────────────────────────────

export async function sendInvite(
  db: D1Database,
  hirerId: string,
  designerProfileId: string,
  message?: string
) {
  const existing = await queryOne<{ id: string }>(
    db,
    'select id from connection_requests where hirer_id = ? and designer_profile_id = ? and status = \'pending\'',
    hirerId, designerProfileId
  );
  if (existing) throw new Error('An invite is already pending for this designer');

  const id = uid();
  await execute(
    db,
    `insert into connection_requests (id, hirer_id, designer_profile_id, message)
     values (?, ?, ?, ?)`,
    id, hirerId, designerProfileId, message ?? null
  );
  return id;
}

export async function listSentInvites(db: D1Database, hirerId: string) {
  return queryMany<ConnectionRequestRow & { full_name: string | null; tagline: string | null }>(
    db,
    `select cr.*, p.full_name, dp.tagline
     from connection_requests cr
     join designer_profiles dp on dp.id = cr.designer_profile_id
     join profiles p on p.id = dp.user_id
     where cr.hirer_id = ?
     order by cr.created_at desc`,
    hirerId
  );
}

// ─── Serializers ─────────────────────────────────────────────────────────────

function serializeDesignerSummary(d: DesignerProfileRow & { full_name: string | null }) {
  return {
    id: d.id, fullName: d.full_name, tagline: d.tagline,
    specialties: parseJson<string[]>(d.specialties, []),
    availabilityTypes: parseJson<string[]>(d.availability_types, []),
    yearsExperience: d.years_experience, location: d.location,
    rateType: d.rate_type, rateMin: d.rate_min, rateMax: d.rate_max, rateCurrency: d.rate_currency,
    approvedAt: d.approved_at,
  };
}

function serializeDesignerFull(
  d: DesignerProfileRow & { full_name: string | null },
  uploads: UploadRow[]
) {
  return {
    ...serializeDesignerSummary(d),
    bio: d.bio, timezone: d.timezone,
    tools: parseJson<string[]>(d.tools, []),
    portfolioUrl: d.portfolio_url, linkedinUrl: d.linkedin_url,
    uploads: uploads.map((u) => ({
      id: u.id, fileType: u.file_type, fileName: u.file_name,
      fileSize: u.file_size, mimeType: u.mime_type, createdAt: u.created_at,
    })),
  };
}
