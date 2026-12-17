-- Digest-only owner approvals. No row, timer, or mailer is enabled by migration.
create table public.daily_attendance_reminder_approvals (
  organisation_id uuid not null,
  session_id uuid not null,
  slot_id uuid not null,
  recipient_role text not null check (recipient_role in ('learner', 'trainer')),
  recipient_id uuid not null,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  owner_actor_id uuid not null,
  approved_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  primary key (organisation_id, session_id, slot_id, recipient_role, recipient_id, digest)
);
alter table public.daily_attendance_reminder_approvals enable row level security;
revoke all on public.daily_attendance_reminder_approvals from public, anon, authenticated, service_role;

-- This is NOT a user-facing RPC. The Studio server must verify its authenticated
-- owner, reconstruct the exact draft, and derive the scope before recording.
create function public.record_daily_attendance_reminder_approval(
  p_org uuid, p_session uuid, p_slot uuid, p_role text, p_recipient uuid, p_digest text, p_actor uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if p_org is null or p_session is null or p_slot is null or p_recipient is null or p_actor is null
    or p_role is null or p_role not in ('learner','trainer')
    or p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return false; end if;
  if not exists (
    select 1 from public.daily_sessions s
    join public.daily_attendance_slots t on t.session_id=s.id and t.organisation_id=s.organisation_id
    where s.organisation_id=p_org and s.id=p_session and t.id=p_slot
      and s.status='ready' and t.status in ('draft','open')
      and (p_role <> 'trainer' or to_jsonb(s.trainer_ids) ? p_recipient::text)
  ) or (p_role='learner' and not exists (
    select 1 from public.daily_session_enrolments e where e.id=p_recipient
      and e.organisation_id=p_org and e.session_id=p_session and e.status='confirmed'
  )) then return false; end if;
  insert into public.daily_attendance_reminder_approvals
    (organisation_id,session_id,slot_id,recipient_role,recipient_id,digest,owner_actor_id)
  values (p_org,p_session,p_slot,p_role,p_recipient,p_digest,p_actor)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count=1;
end;
$$;

create function public.has_daily_attendance_reminder_approval(
  p_org uuid, p_session uuid, p_slot uuid, p_role text, p_recipient uuid, p_digest text
) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.daily_attendance_reminder_approvals a
    where a.organisation_id=p_org and a.session_id=p_session and a.slot_id=p_slot
      and a.recipient_role=p_role and a.recipient_id=p_recipient and a.digest=p_digest
      and a.revoked_at is null and a.approved_at <= statement_timestamp()
      and a.approved_at > statement_timestamp() - interval '24 hours'
  )
$$;

create function public.revoke_daily_attendance_reminder_approval(
  p_org uuid, p_session uuid, p_slot uuid, p_role text, p_recipient uuid, p_digest text, p_actor uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  update public.daily_attendance_reminder_approvals a set revoked_at=clock_timestamp()
  where a.organisation_id=p_org and a.session_id=p_session and a.slot_id=p_slot
    and a.recipient_role=p_role and a.recipient_id=p_recipient and a.digest=p_digest
    and a.owner_actor_id=p_actor and a.revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count=1;
end;
$$;

revoke all on function public.record_daily_attendance_reminder_approval(uuid,uuid,uuid,text,uuid,text,uuid) from public, anon, authenticated, service_role;
revoke all on function public.has_daily_attendance_reminder_approval(uuid,uuid,uuid,text,uuid,text) from public, anon, authenticated, service_role;
revoke all on function public.revoke_daily_attendance_reminder_approval(uuid,uuid,uuid,text,uuid,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_daily_attendance_reminder_approval(uuid,uuid,uuid,text,uuid,text,uuid) to service_role;
grant execute on function public.has_daily_attendance_reminder_approval(uuid,uuid,uuid,text,uuid,text) to service_role;
grant execute on function public.revoke_daily_attendance_reminder_approval(uuid,uuid,uuid,text,uuid,text,uuid) to service_role;

-- Serialize withdrawal vs claim on the same approval row; withdrawal after a
-- successful claim cannot recall a message already handed to a transport.
create function public.reserve_approved_daily_attendance_reminder(
  p_org uuid, p_session uuid, p_slot uuid, p_role text, p_recipient uuid, p_digest text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_approved_at timestamptz;
begin
  select a.approved_at into v_approved_at from public.daily_attendance_reminder_approvals a
  where a.organisation_id=p_org and a.session_id=p_session and a.slot_id=p_slot
    and a.recipient_role=p_role and a.recipient_id=p_recipient and a.digest=p_digest
    and a.revoked_at is null
  for update;
  if not found or v_approved_at > clock_timestamp()
    or v_approved_at <= clock_timestamp() - interval '24 hours' then return false; end if;
  return public.reserve_daily_attendance_reminder(p_org,p_session,p_slot,p_role,p_recipient);
end;
$$;
revoke all on function public.reserve_approved_daily_attendance_reminder(uuid,uuid,uuid,text,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.reserve_approved_daily_attendance_reminder(uuid,uuid,uuid,text,uuid,text) to service_role;
