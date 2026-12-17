-- No scheduler, sending, or activation is installed. Reservations are permanent
-- tombstones, including when a worker crashes or delivery cannot be confirmed.
create table public.daily_attendance_reminder_reservations (
  organisation_id uuid not null,
  session_id uuid not null,
  slot_id uuid not null,
  recipient_role text not null check (recipient_role in ('learner', 'trainer')),
  recipient_id uuid not null,
  reserved_at timestamptz not null default clock_timestamp(),
  primary key (organisation_id, session_id, slot_id, recipient_role, recipient_id)
);
alter table public.daily_attendance_reminder_reservations enable row level security;
revoke all on public.daily_attendance_reminder_reservations from public, anon, authenticated, service_role;
grant select on public.daily_attendance_reminder_reservations to service_role;

-- Fixed event: end-of-slot attendance reminder (not the attendance request,
-- application reminders, or late-attendance correction).
create function public.reserve_daily_attendance_reminder(
  p_org uuid, p_session uuid, p_slot uuid, p_role text, p_recipient uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_inserted integer;
  v_identity uuid := p_recipient;
begin
  if p_org is null or p_session is null or p_slot is null or p_recipient is null
    or p_role is null or p_role not in ('learner','trainer') then return false; end if;
  if not exists (
    select 1 from public.daily_attendance_reminder_activation a
    join public.daily_sessions s on s.id=p_session and s.organisation_id=p_org
    join public.daily_attendance_slots t on t.id=p_slot and t.session_id=s.id and t.organisation_id=s.organisation_id
    where a.singleton and a.activated_at <= v_now
      and s.start_date > (a.activated_at at time zone 'Europe/Paris')::date
      and t.slot_date between s.start_date and s.end_date
      and t.slot_date=(v_now at time zone 'Europe/Paris')::date
      and t.ends_at::time > t.starts_at::time
      and t.ends_at::time <= (v_now at time zone 'Europe/Paris')::time
      and t.status='open' and s.status='ready'
      and (p_role <> 'trainer' or to_jsonb(s.trainer_ids) ? p_recipient::text)
  ) then return false; end if;
  if p_role='learner' then
    -- The API receives the enrolment ID; the tombstone uses the learner profile
    -- so resubmission/re-enrolment can't reserve the slot twice.
    select e.learner_id into v_identity from public.daily_session_enrolments e
    where e.id=p_recipient and e.organisation_id=p_org and e.session_id=p_session
      and e.status='confirmed';
    if v_identity is null then return false; end if;
  end if;
  if exists (
    select 1 from public.daily_communications c
    where c.organisation_id=p_org and c.session_id=p_session
      and c.communication_type='attendance_reminder'
      and (c.enrolment_id is null or (p_role='learner' and (
        c.enrolment_id=p_recipient or exists (
          select 1 from public.daily_session_enrolments h where h.id=c.enrolment_id
            and h.organisation_id=p_org and h.session_id=p_session and h.learner_id=v_identity
        )
      )))
      and (jsonb_typeof(c.metadata -> 'attendance_slot_id') is distinct from 'string'
           or c.metadata ->> 'attendance_slot_id'=p_slot::text)
  ) then return false; end if;

  insert into public.daily_attendance_reminder_reservations
    (organisation_id, session_id, slot_id, recipient_role, recipient_id)
  values (p_org,p_session,p_slot,p_role,v_identity)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted=1;
end;
$$;
revoke all on function public.reserve_daily_attendance_reminder(uuid,uuid,uuid,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.reserve_daily_attendance_reminder(uuid,uuid,uuid,text,uuid) to service_role;

-- Legacy entry points reserve by inserting the queued communication. Bridge
-- that same transaction after cutover, before the existing route may send.
create function public.claim_legacy_daily_attendance_reminder()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_slot text;
begin
  if new.communication_type is distinct from 'attendance_reminder' or new.status is distinct from 'queued'
    or new.metadata ->> 'automation_phase' is distinct from 'end'
    or new.metadata ->> 'manual' is not null
    or not exists(select 1 from public.daily_attendance_reminder_activation where singleton) then return new; end if;
  v_slot := new.metadata ->> 'attendance_slot_id';
  if v_slot is null or v_slot !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
    not public.reserve_daily_attendance_reminder(new.organisation_id,new.session_id,v_slot::uuid,'learner',new.enrolment_id)
  then raise unique_violation using message='Attendance reminder unavailable or already reserved'; end if;
  return new;
end;
$$;
revoke all on function public.claim_legacy_daily_attendance_reminder() from public, anon, authenticated, service_role;
create trigger claim_legacy_daily_attendance_reminder
before insert on public.daily_communications
for each row execute function public.claim_legacy_daily_attendance_reminder();
