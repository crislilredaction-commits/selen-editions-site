begin;
-- Only the authenticated application may pass actor identity, after workspace checks.
-- Recheck entitlement, current Paris time and row state inside the transaction.
create function public.daily_record_supervised_attendance(
  p_org uuid, p_session uuid, p_slot uuid, p_enrolment uuid,
  p_trainer uuid, p_actor uuid, p_actor_email text, p_object uuid,
  p_signature text, p_proof text, p_signed_at timestamptz, p_consent text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz;
  v_slot public.daily_attendance_slots%rowtype;
  v_id uuid;
begin
  if p_actor is null or p_object is null or p_signature is null or p_signature !~ '^[a-f0-9]{64}$'
    or p_proof is null or p_proof !~ '^[a-f0-9]{64}$' or p_signed_at is null
    or p_consent is distinct from 'Je confirme être la personne désignée, être présente à ce créneau et tracer moi-même ma signature sur l’appareil du formateur. Ma signature et son horodatage seront conservés dans le dossier de formation.'
  then raise exception 'invalid signature evidence' using errcode = '22023'; end if;

  perform 1 from public.daily_trainer_profiles t
    where t.id=p_trainer and t.organisation_id=p_org and t.active
      and t.status not in ('archived','rejected') and (t.user_id=p_actor or
      (t.user_id is null and nullif(btrim(p_actor_email),'') is not null and
       lower(btrim(t.professional_email))=lower(btrim(p_actor_email)))) for share;
  if not found then return 'unavailable'; end if;

  perform 1 from public.daily_sessions s
    where s.id=p_session and s.organisation_id=p_org and s.status='ready'
      and s.trainer_ids ? p_trainer::text for share;
  if not found then return 'unavailable'; end if;

  select s.* into v_slot from public.daily_attendance_slots s
    where s.id=p_slot and s.organisation_id=p_org and s.session_id=p_session
      and s.mode='presentiel' and s.status='open' for share;
  if not found then return 'unavailable'; end if;

  perform 1 from public.daily_session_enrolments e
    where e.id=p_enrolment and e.organisation_id=p_org and e.session_id=p_session
      and e.status='confirmed' for share;
  if not found then return 'unavailable'; end if;

  v_now:=clock_timestamp();
  if p_signed_at < v_now - interval '90 seconds' or p_signed_at > v_now
    or v_slot.ends_at <= v_slot.starts_at
    or v_now < (v_slot.slot_date + v_slot.starts_at) at time zone 'Europe/Paris'
    or v_now >= (v_slot.slot_date + v_slot.ends_at) at time zone 'Europe/Paris'
    or p_signed_at < (v_slot.slot_date + v_slot.starts_at) at time zone 'Europe/Paris'
  then return 'unavailable'; end if;

  insert into public.daily_attendance_records as r
    (organisation_id, session_id, slot_id, enrolment_id, status, consent_text,
     signature_storage_path, signature_sha256, proof_sha256, signed_at, evidence_metadata, updated_at)
  values (p_org,p_session,p_slot,p_enrolment,'present',p_consent,
    'daily/'||p_org||'/attendance/'||p_session||'/'||p_slot||'/'||p_enrolment||'/'||p_object||'.png',
    p_signature,p_proof,p_signed_at,jsonb_build_object(
      'channel','trainer_shared_device','access_type','supervised_in_person',
      'trainer_profile_id',p_trainer,'actor_user_id',p_actor,'identity_checked_in_person',true
    ),v_now)
  on conflict (slot_id,enrolment_id) do update set
    status=excluded.status,consent_text=excluded.consent_text,signature_storage_path=excluded.signature_storage_path,
    signature_sha256=excluded.signature_sha256,proof_sha256=excluded.proof_sha256,signed_at=excluded.signed_at,
    evidence_metadata=coalesce(r.evidence_metadata,'{}'::jsonb)||excluded.evidence_metadata,updated_at=excluded.updated_at
  where r.organisation_id=p_org and r.session_id=p_session and r.status='pending'
    and r.signed_at is null and r.signature_storage_path is null and r.validated_at is null
    and not (coalesce(r.evidence_metadata,'{}'::jsonb) ?| array['late_review','late_attendance'])
  returning id into v_id;

  if v_id is null then return 'unavailable'; end if;
  return 'saved';
end;
$$;
revoke all on function public.daily_record_supervised_attendance(uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,text,text,timestamptz,text)
  from public, anon, authenticated, service_role;
grant execute on function public.daily_record_supervised_attendance(uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,text,text,timestamptz,text)
  to service_role;
commit;
