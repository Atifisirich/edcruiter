-- The teacher network: school pages, follows, job alerts, talent invites,
-- posts, comments, reactions, groups, endorsements, recommendations, courses,
-- enrolments, reports and blocks. One table of records, like fair_records.
-- Only the server reads or writes it, with the service role key: row level
-- security is on with no policies.

create table public.network_records (
  -- Ids are built from what must be unique (one follow per teacher and school),
  -- so the primary key is what enforces it.
  id text primary key,
  kind text not null check (kind in (
    'school_page', 'follow', 'alert_pref', 'alert_sent', 'talent_invite', 'school_quota',
    'post', 'comment', 'reaction', 'group_member',
    'endorsement', 'recommendation',
    'course', 'enrolment',
    'report', 'block'
  )),
  teacher_id text,
  school_id text,
  -- What the record points at: a post, a course, a group, another teacher.
  ref_id text,
  data jsonb not null,
  created_at timestamptz not null default now()
);

create index network_records_kind_teacher_idx on public.network_records (kind, teacher_id);
create index network_records_kind_school_idx on public.network_records (kind, school_id);
create index network_records_kind_ref_idx on public.network_records (kind, ref_id);
create index network_records_kind_created_idx on public.network_records (kind, created_at desc);

alter table public.network_records enable row level security;
revoke all on table public.network_records from anon, authenticated;
grant select, insert, update, delete on table public.network_records to service_role;
