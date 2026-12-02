-- Online hiring fairs. One table of records (fair, booth, registration,
-- application, booking, order). Only the server reads or writes it, with the
-- service role key: row level security is on with no policies.

create table public.fair_records (
  -- Ids are built from what must be unique (one booth per school, one teacher
  -- per interview slot), so the primary key is what enforces it.
  id text primary key,
  kind text not null check (kind in ('fair', 'booth', 'registration', 'application', 'booking', 'order')),
  fair_id text not null,
  school_id text,
  teacher_id text,
  data jsonb not null,
  created_at timestamptz not null default now()
);

create index fair_records_kind_fair_idx on public.fair_records (kind, fair_id);
create index fair_records_school_idx on public.fair_records (kind, school_id);
create index fair_records_teacher_idx on public.fair_records (kind, teacher_id);

alter table public.fair_records enable row level security;
revoke all on table public.fair_records from anon, authenticated;
grant select, insert, update, delete on table public.fair_records to service_role;
