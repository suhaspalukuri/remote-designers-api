-- Remote Designers — D1 Schema
-- Run: wrangler d1 migrations apply remote-designers-db

-- ─────────────────────────────────────────────────────────────────────────────
-- PROFILES  (one row per Clerk user, synced via webhook on user.created)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists profiles (
  id          text primary key,          -- Clerk user ID (user_xxxxx)
  role        text not null default 'designer'
                check (role in ('designer', 'reviewer', 'hirer', 'admin')),
  full_name   text,
  email       text not null,
  avatar_url  text,
  is_active   integer not null default 1,
  created_at  text not null default (datetime('now')),
  updated_at  text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- DESIGNER PROFILES
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists designer_profiles (
  id                  text primary key default (lower(hex(randomblob(16)))),
  user_id             text not null unique references profiles(id) on delete cascade,
  tagline             text,
  bio                 text,
  specialties         text default '[]',     -- JSON array: '["UI Design","UX Design"]'
  tools               text default '[]',     -- JSON array: '["Figma","Framer"]'
  years_experience    text,                  -- enum: 'less-than-1','1-2','3-5','6-9','10+'
  timezone            text,
  location            text,
  availability_types  text default '[]',     -- JSON array: '["full_time","freelance"]'
  rate_type           text check (rate_type in ('hourly','monthly','project') or rate_type is null),
  rate_min            real,
  rate_max            real,
  rate_currency       text not null default 'USD',
  portfolio_url       text,
  linkedin_url        text,
  is_live             integer not null default 0,  -- controls public visibility
  status              text not null default 'pending'
                        check (status in ('pending','under_review','approved','rejected','revision_requested')),
  approved_at         text,
  created_at          text not null default (datetime('now')),
  updated_at          text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- DESIGNER FILE UPLOADS  (metadata only — binaries live in R2)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists designer_uploads (
  id                    text primary key default (lower(hex(randomblob(16)))),
  designer_profile_id   text not null references designer_profiles(id) on delete cascade,
  file_type             text not null check (file_type in ('resume','portfolio','work_sample','other')),
  r2_key                text not null unique,    -- R2 object key
  file_name             text not null,
  file_size             integer not null,        -- bytes
  mime_type             text,
  created_at            text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- REVIEWER PROFILES
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists reviewer_profiles (
  id          text primary key references profiles(id) on delete cascade,
  bio         text,
  specialties text not null default '[]',   -- JSON array
  is_active   integer not null default 1,
  created_at  text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- REVIEW ASSIGNMENTS  (admin assigns a reviewer to a designer application)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists review_assignments (
  id                    text primary key default (lower(hex(randomblob(16)))),
  designer_profile_id   text not null references designer_profiles(id) on delete cascade,
  reviewer_id           text not null references reviewer_profiles(id),
  status                text not null default 'assigned'
                          check (status in ('assigned','in_progress','completed')),
  assigned_at           text not null default (datetime('now')),
  started_at            text,
  completed_at          text,
  unique (designer_profile_id, reviewer_id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- REVIEWS  (reviewer's scored rubric + decision)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists reviews (
  id                    text primary key default (lower(hex(randomblob(16)))),
  assignment_id         text not null unique references review_assignments(id),
  designer_profile_id   text not null references designer_profiles(id),
  reviewer_id           text not null references reviewer_profiles(id),
  portfolio_score       integer not null check (portfolio_score between 1 and 10),
  resume_score          integer not null check (resume_score between 1 and 10),
  depth_score           integer not null check (depth_score between 1 and 10),
  communication_score   integer not null check (communication_score between 1 and 10),
  overall_score         real not null,          -- avg of 4 scores, computed at insert
  decision              text not null
                          check (decision in ('approved','rejected','revision_requested')),
  feedback_text         text,
  created_at            text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- HIRER PROFILES
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists hirer_profiles (
  id            text primary key references profiles(id) on delete cascade,
  company_name  text,
  website       text,
  industry      text,
  contact_name  text,
  logo_r2_key   text,
  description   text,
  is_verified   integer not null default 0,
  plan          text not null default 'free'
                  check (plan in ('free','pro','enterprise')),
  invited_at    text,
  created_at    text not null default (datetime('now')),
  updated_at    text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- HIRER INVITES  (admin-only — hirers cannot self-register without token)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists hirer_invites (
  id            text primary key default (lower(hex(randomblob(16)))),
  email         text not null unique,
  company_name  text,
  contact_name  text,
  token         text not null unique,
  invited_by    text references profiles(id),
  used          integer not null default 0,
  expires_at    text not null default (datetime('now', '+7 days')),
  created_at    text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- JOBS  (hirers post jobs, designers apply)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists jobs (
  id            text primary key default (lower(hex(randomblob(16)))),
  hirer_id      text not null references hirer_profiles(id) on delete cascade,
  title         text not null,
  description   text,
  job_type      text not null check (job_type in ('full_time','part_time','freelance')),
  location      text not null default 'Remote',
  specialties   text not null default '[]',  -- JSON array
  tools         text not null default '[]',  -- JSON array
  rate_min      real,
  rate_max      real,
  rate_type     text check (rate_type in ('hourly','monthly','project') or rate_type is null),
  rate_currency text not null default 'USD',
  is_active     integer not null default 1,
  created_at    text not null default (datetime('now')),
  updated_at    text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- JOB APPLICATIONS  (designer applies to a specific job)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists job_applications (
  id                    text primary key default (lower(hex(randomblob(16)))),
  job_id                text not null references jobs(id) on delete cascade,
  designer_profile_id   text not null references designer_profiles(id) on delete cascade,
  cover_note            text,
  status                text not null default 'pending'
                          check (status in ('pending','accepted','declined')),
  applied_at            text not null default (datetime('now')),
  updated_at            text not null default (datetime('now')),
  unique (job_id, designer_profile_id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- CONNECTION REQUESTS  (hirer invites designer to interview — not tied to a job)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists connection_requests (
  id                    text primary key default (lower(hex(randomblob(16)))),
  hirer_id              text not null references hirer_profiles(id) on delete cascade,
  designer_profile_id   text not null references designer_profiles(id) on delete cascade,
  message               text,
  status                text not null default 'pending'
                          check (status in ('pending','accepted','declined')),
  created_at            text not null default (datetime('now')),
  updated_at            text not null default (datetime('now')),
  unique (hirer_id, designer_profile_id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- NOTIFICATIONS
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists notifications (
  id          text primary key default (lower(hex(randomblob(16)))),
  user_id     text not null references profiles(id) on delete cascade,
  type        text not null,   -- 'application_received','review_decision','invite_received', etc.
  title       text not null,
  body        text,
  is_read     integer not null default 0,
  metadata    text default '{}',  -- JSON string for extra context
  created_at  text not null default (datetime('now'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- INDEXES
-- ─────────────────────────────────────────────────────────────────────────────
create index if not exists idx_designer_profiles_user_id   on designer_profiles(user_id);
create index if not exists idx_designer_profiles_status    on designer_profiles(status);
create index if not exists idx_designer_profiles_is_live   on designer_profiles(is_live);
create index if not exists idx_designer_uploads_profile    on designer_uploads(designer_profile_id);
create index if not exists idx_review_assignments_reviewer on review_assignments(reviewer_id);
create index if not exists idx_review_assignments_designer on review_assignments(designer_profile_id);
create index if not exists idx_jobs_hirer                  on jobs(hirer_id);
create index if not exists idx_jobs_active                 on jobs(is_active);
create index if not exists idx_job_applications_job        on job_applications(job_id);
create index if not exists idx_job_applications_designer   on job_applications(designer_profile_id);
create index if not exists idx_connections_hirer           on connection_requests(hirer_id);
create index if not exists idx_connections_designer        on connection_requests(designer_profile_id);
create index if not exists idx_notifications_user_id       on notifications(user_id);
create index if not exists idx_notifications_unread        on notifications(user_id, is_read);
