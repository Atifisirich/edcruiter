-- More kinds of fair record: discount codes, invitations, the fair-day desk
-- queue, chat, reports of bad behaviour, and the career pass work.

alter table public.fair_records drop constraint if exists fair_records_kind_check;
alter table public.fair_records add constraint fair_records_kind_check check (kind in (
  'fair', 'booth', 'registration', 'application', 'booking', 'order',
  'coupon', 'invite', 'queue', 'message', 'report', 'career', 'quiz'
));
