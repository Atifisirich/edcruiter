-- More kinds of network record: connections between teachers, message
-- threads and messages (teacher to teacher, school to teacher), and
-- notifications. School posts reuse 'post' with school_id set.

alter table public.network_records drop constraint network_records_kind_check;
alter table public.network_records add constraint network_records_kind_check check (kind in (
  'school_page', 'follow', 'alert_pref', 'alert_sent', 'talent_invite', 'school_quota',
  'post', 'comment', 'reaction', 'group_member',
  'endorsement', 'recommendation',
  'course', 'enrolment',
  'report', 'block',
  'connection', 'thread', 'message', 'notification'
));
