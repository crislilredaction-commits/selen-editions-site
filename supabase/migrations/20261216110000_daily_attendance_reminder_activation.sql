-- Schema only: a migration or redeploy must never activate the mailer.
create table public.daily_attendance_reminder_activation (
  singleton boolean primary key default true check (singleton),
  activated_at timestamptz not null default clock_timestamp()
);
alter table public.daily_attendance_reminder_activation enable row level security;
revoke all on public.daily_attendance_reminder_activation from public, anon, authenticated, service_role;
grant select on public.daily_attendance_reminder_activation to service_role;
-- Deliberate, one-time privileged activation AFTER approval and staging:
-- insert into public.daily_attendance_reminder_activation (singleton) values (true)
-- on conflict (singleton) do nothing;
-- A later pause must not delete/reset this cutoff.
