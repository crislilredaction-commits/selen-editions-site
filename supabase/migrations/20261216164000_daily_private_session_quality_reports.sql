-- Keep new report rows behind the scoped application routes; unchanged legacy
-- quality actions continue to use their existing policies.
drop policy if exists daily_quality_actions_private_session_reports on public.daily_quality_actions;
create policy daily_quality_actions_private_session_reports on public.daily_quality_actions
  as restrictive for all to authenticated
  using (source_type is distinct from 'session_quality_report')
  with check (source_type is distinct from 'session_quality_report');
