-- No mail, worker, trigger or activation. Store only provider acceptance/uncertainty.
alter table public.daily_attendance_reminder_reservations
  add column outcome text check (outcome in ('accepted','uncertain')),
  add column provider_message_id text,
  add column recorded_at timestamptz,
  add constraint daily_attendance_reminder_result_shape check (
    case
      when outcome is null then provider_message_id is null and recorded_at is null
      when outcome='accepted' then provider_message_id is not null and length(provider_message_id) between 1 and 150 and recorded_at is not null
      when outcome='uncertain' then provider_message_id is null and recorded_at is not null
      else false
    end
  );

create function public.record_daily_attendance_reminder_result(
  p_org uuid, p_session uuid, p_slot uuid, p_role text, p_recipient uuid, p_outcome text, p_provider_id text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare hits integer;
begin
  if p_outcome is null or p_outcome not in ('accepted','uncertain')
    or (p_outcome='accepted' and (p_provider_id is null or p_provider_id !~ '^[A-Za-z0-9_-]{1,150}$'))
    or (p_outcome='uncertain' and p_provider_id is not null) then return false; end if;
  update public.daily_attendance_reminder_reservations r
  set outcome=p_outcome,provider_message_id=p_provider_id,recorded_at=clock_timestamp()
  where r.organisation_id=p_org and r.session_id=p_session and r.slot_id=p_slot
    and r.recipient_role=p_role and r.recipient_id=p_recipient and r.outcome is null;
  get diagnostics hits = row_count;
  return hits=1;
end;
$$;
revoke all on function public.record_daily_attendance_reminder_result(uuid,uuid,uuid,text,uuid,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.record_daily_attendance_reminder_result(uuid,uuid,uuid,text,uuid,text,text) to service_role;

-- Cutover: the historic end-of-slot sender cannot verify a Studio agreement.
-- Once the activation marker exists, it must never deliver around the new gate.
-- Manual follow-ups, late corrections and start-of-slot requests are unchanged.
create or replace function public.claim_legacy_daily_attendance_reminder()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.communication_type='attendance_reminder' and new.status='queued'
    and new.metadata ->> 'automation_phase' = 'end'
    and coalesce(new.metadata ->> 'manual','false') <> 'true'
    and exists(select 1 from public.daily_attendance_reminder_activation where singleton)
  then raise unique_violation using message='Attendance reminders require Studio approval'; end if;
  return new;
end;
$$;
