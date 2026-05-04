export interface Env {
  DB: D1Database;
  STORAGE: R2Bucket;
  CLERK_SECRET_KEY: string;
  CLERK_PUBLISHABLE_KEY: string;
  CLERK_WEBHOOK_SECRET: string;
  RESEND_API_KEY: string;
  RESEND_FROM_EMAIL: string;
  FRONTEND_URL: string;
  ENVIRONMENT: string;
}

export type Role = 'designer' | 'reviewer' | 'hirer' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  fullName: string | null;
}

// ─── DB row shapes ────────────────────────────────────────────────────────────

export interface ProfileRow {
  id: string;
  role: Role;
  full_name: string | null;
  email: string;
  avatar_url: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface DesignerProfileRow {
  id: string;
  user_id: string;
  tagline: string | null;
  bio: string | null;
  specialties: string;       // JSON
  tools: string;             // JSON
  years_experience: string | null;
  timezone: string | null;
  location: string | null;
  availability_types: string; // JSON
  rate_type: string | null;
  rate_min: number | null;
  rate_max: number | null;
  rate_currency: string;
  portfolio_url: string | null;
  linkedin_url: string | null;
  is_live: number;
  status: string;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface UploadRow {
  id: string;
  designer_profile_id: string;
  file_type: string;
  r2_key: string;
  file_name: string;
  file_size: number;
  mime_type: string | null;
  created_at: string;
}

export interface ReviewerProfileRow {
  id: string;
  bio: string | null;
  specialties: string; // JSON
  is_active: number;
  created_at: string;
}

export interface ReviewAssignmentRow {
  id: string;
  designer_profile_id: string;
  reviewer_id: string;
  status: string;
  assigned_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface ReviewRow {
  id: string;
  assignment_id: string;
  designer_profile_id: string;
  reviewer_id: string;
  portfolio_score: number;
  resume_score: number;
  depth_score: number;
  communication_score: number;
  overall_score: number;
  decision: string;
  feedback_text: string | null;
  created_at: string;
}

export interface HirerProfileRow {
  id: string;
  company_name: string | null;
  website: string | null;
  industry: string | null;
  contact_name: string | null;
  logo_r2_key: string | null;
  description: string | null;
  is_verified: number;
  plan: string;
  invited_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HirerInviteRow {
  id: string;
  email: string;
  company_name: string | null;
  contact_name: string | null;
  token: string;
  invited_by: string | null;
  used: number;
  expires_at: string;
  created_at: string;
}

export interface JobRow {
  id: string;
  hirer_id: string;
  title: string;
  description: string | null;
  job_type: string;
  location: string;
  specialties: string; // JSON
  tools: string;       // JSON
  rate_min: number | null;
  rate_max: number | null;
  rate_type: string | null;
  rate_currency: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface JobApplicationRow {
  id: string;
  job_id: string;
  designer_profile_id: string;
  cover_note: string | null;
  status: string;
  applied_at: string;
  updated_at: string;
}

export interface ConnectionRequestRow {
  id: string;
  hirer_id: string;
  designer_profile_id: string;
  message: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  is_read: number;
  metadata: string; // JSON
  created_at: string;
}
