-- Job boosts (a school promoting a job in teachers' feeds) and saved jobs.

alter table public.network_records drop constraint network_records_kind_check;
alter table public.network_records add constraint network_records_kind_check check (kind in (
  'school_page', 'follow', 'alert_pref', 'alert_sent', 'talent_invite', 'school_quota',
  'post', 'comment', 'reaction', 'group_member',
  'endorsement', 'recommendation',
  'course', 'enrolment',
  'report', 'block',
  'connection', 'thread', 'message', 'notification',
  'job_boost', 'saved_job'
));
