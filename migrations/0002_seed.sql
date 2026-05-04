-- Development seed data — local only
-- Run: npm run db:seed:local

insert or ignore into profiles (id, role, full_name, email) values
  ('admin_001', 'admin',    'Suhas Admin',    'admin@remotedesigners.com'),
  ('rev_001',   'reviewer', 'Marcus Webb',    'marcus@example.com'),
  ('rev_002',   'reviewer', 'Priya Nair',     'priya@example.com'),
  ('des_001',   'designer', 'Jane Smith',     'jane@example.com'),
  ('des_002',   'designer', 'Alex Torres',    'alex@example.com'),
  ('hir_001',   'hirer',    'Ben Foster',     'ben@acme.com');

insert or ignore into reviewer_profiles (id, bio, specialties) values
  ('rev_001', 'Senior product designer with 8 years at top SaaS companies.', '["UI Design","UX Design","Product"]'),
  ('rev_002', '10+ years UX leadership across fintech and e-commerce.',      '["UX Design","Research","Product"]');

insert or ignore into designer_profiles
  (id, user_id, tagline, bio, specialties, tools, years_experience, timezone,
   availability_types, rate_type, rate_min, rate_max, rate_currency,
   portfolio_url, linkedin_url, status, is_live)
values
  ('dp_001', 'des_001',
   'Senior Product Designer',
   'Product designer with 7 years shipping SaaS products at startups.',
   '["UI Design","UX Design","Product"]', '["Figma","Framer","Notion"]',
   '6-9', 'UTC-08:00',
   '["full_time","freelance"]', 'hourly', 90, 120, 'USD',
   'https://janesmith.design', 'https://linkedin.com/in/janesmith',
   'approved', 1),
  ('dp_002', 'des_002',
   'Brand & Motion Designer',
   'Brand designer with 5 years building visual identities for tech startups.',
   '["Brand","Motion"]', '["Figma","After Effects","Illustrator"]',
   '3-5', 'UTC+01:00',
   '["freelance"]', 'hourly', 60, 90, 'USD',
   'https://alextorres.design', null,
   'pending', 0);

insert or ignore into hirer_profiles
  (id, company_name, website, contact_name, is_verified, plan)
values
  ('hir_001', 'Acme Corp', 'https://acme.com', 'Ben Foster', 1, 'pro');

insert or ignore into review_assignments
  (id, designer_profile_id, reviewer_id, status, assigned_at)
values
  ('ra_001', 'dp_002', 'rev_001', 'assigned', datetime('now'));
