-- Teacher profile pages: the public face of a teacher account (work history,
-- education, certificates, photo, who may see it). One row per teacher, gone
-- with the account. Only the server reads or writes it, with the service role
-- key: row level security is on with no policies.

create table public.teacher_pages (
  teacher_id text primary key references public.teachers (id) on delete cascade,
  -- The address: /t/<handle>. Lower case letters, digits and dashes.
  handle text not null,
  visibility text not null default 'hidden' check (visibility in ('public', 'schools', 'hidden')),
  open_to_work boolean not null default false,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint teacher_pages_handle_key unique (handle),
  constraint teacher_pages_handle_form check (handle ~ '^[a-z0-9][a-z0-9-]{2,39}$')
);

create index teacher_pages_visibility_idx on public.teacher_pages (visibility, open_to_work);

alter table public.teacher_pages enable row level security;
revoke all on table public.teacher_pages from anon, authenticated;
grant select, insert, update, delete on table public.teacher_pages to service_role;
