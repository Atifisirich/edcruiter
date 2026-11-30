-- Teacher accounts: one account per teacher, across schools.
-- Only the server reads or writes these tables, with the service role key.
-- Row level security is on with no policies, so the anon and authenticated
-- keys can do nothing here.

create table public.teachers (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  email text,
  phone text,
  password_hash text not null,
  email_verified_at timestamptz,
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  -- The constraint names are read by supabaseStore.ts to tell which field was taken.
  constraint teachers_email_key unique (email),
  constraint teachers_phone_key unique (phone),
  constraint teachers_email_lower check (email = lower(email)),
  constraint teachers_phone_digits check (phone ~ '^[0-9]{10}$')
);

create table public.teacher_profiles (
  teacher_id text primary key references public.teachers (id) on delete cascade,
  location text not null default '',
  subjects text[] not null default '{}',
  grades text[] not null default '{}',
  boards text[] not null default '{}',
  languages text[] not null default '{}',
  qualification text not null default '',
  experience_band text not null default '',
  current_employer text not null default '',
  expected_salary_monthly numeric,
  notice_period text not null default '',
  about text not null default '',
  updated_at timestamptz not null default now()
);

-- candidate_id and school_id point at records in the main database, not here.
create table public.teacher_applications (
  candidate_id text primary key,
  teacher_id text not null references public.teachers (id) on delete cascade,
  school_id text not null,
  source text not null check (source in ('invite', 'job_board', 'email_match')),
  linked_at timestamptz not null default now()
);

create index teacher_applications_teacher_idx on public.teacher_applications (teacher_id);
create index teacher_applications_school_idx on public.teacher_applications (school_id);

create table public.teacher_consents (
  teacher_id text not null references public.teachers (id) on delete cascade,
  kind text not null check (kind in ('account_terms')),
  version text not null,
  granted_at timestamptz not null default now(),
  primary key (teacher_id, kind, version)
);

alter table public.teachers enable row level security;
alter table public.teacher_profiles enable row level security;
alter table public.teacher_applications enable row level security;
alter table public.teacher_consents enable row level security;

revoke all on table public.teachers, public.teacher_profiles, public.teacher_applications, public.teacher_consents from anon, authenticated;
grant select, insert, update, delete on table public.teachers, public.teacher_profiles, public.teacher_applications, public.teacher_consents to service_role;
