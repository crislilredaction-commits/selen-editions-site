import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const ids = Array.from({length:10},(_,i)=>`a59c5abc-9285-4516-b6db-f07a7601700${i}`);
const [org,session,slot,enrol,trainer,actor,object1,object2,other,wrongEnrol] = ids;
const name = "daily_record_supervised_attendance";
const consent="Je confirme être la personne désignée, être présente à ce créneau et tracer moi-même ma signature sur l’appareil du formateur. Ma signature et son horodatage seront conservés dans le dossier de formation.";
const migration = new URL("../supabase/migrations/20261217110000_daily_supervised_attendance.sql",import.meta.url);

test("shared attendance: assigned authenticated trainer, current in-person slot, immutable first proof", async () => {
  const db=new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table daily_trainer_profiles(id uuid, organisation_id uuid, user_id uuid, professional_email text, active boolean, status text);
      create table daily_sessions(id uuid, organisation_id uuid, status text, trainer_ids jsonb);
      create table daily_attendance_slots(id uuid, organisation_id uuid, session_id uuid, mode text, status text, slot_date date, starts_at time, ends_at time);
      create table daily_session_enrolments(id uuid, organisation_id uuid, session_id uuid, status text);
      create table daily_attendance_records(id uuid default gen_random_uuid(), organisation_id uuid, session_id uuid, slot_id uuid, enrolment_id uuid,
        status text, consent_text text, signature_storage_path text, signature_sha256 text, proof_sha256 text,
        signed_at timestamptz, evidence_metadata jsonb, updated_at timestamptz, validated_at timestamptz, unique(slot_id,enrolment_id));
    `);
    await db.exec(await readFile(migration,"utf8"));
    assert.deepEqual((await db.query(`select
      has_function_privilege('anon','public.${name}(uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,text,text,timestamptz,text)','execute') as anon,
      has_function_privilege('authenticated','public.${name}(uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,text,text,timestamptz,text)','execute') as user,
      has_function_privilege('service_role','public.${name}(uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,text,text,timestamptz,text)','execute') as service`)).rows,
      [{anon:false,user:false,service:true}]);
    await db.query("insert into daily_trainer_profiles values ($1,$2,$3,'trainer@example.invalid',true,'approved')",[trainer,org,actor]);
    await db.query("insert into daily_sessions values ($1,$2,'ready',$3::jsonb)",[session,org,JSON.stringify([trainer])]);
    await db.query("insert into daily_attendance_slots values ($1,$2,$3,'presentiel','open',(clock_timestamp() at time zone 'Europe/Paris')::date,'00:00','24:00')",[slot,org,session]);
    await db.query("insert into daily_session_enrolments values ($1,$2,$3,'confirmed'),($4,$2,$3,'pending')",[enrol,org,session,wrongEnrol]);
    const call=async ({entry=enrol,who=actor,object=object1}={}) => (await db.query(
      `select public.${name}($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,clock_timestamp(),$11) as result`,
      [org,session,slot,entry,trainer,who,"trainer@example.invalid",object,"a".repeat(64),"b".repeat(64),consent])).rows[0].result;
    assert.equal(await call({who:other}),"unavailable");
    assert.equal(await call({entry:wrongEnrol}),"unavailable");
    for (const [change,restore] of [
      ["update daily_attendance_slots set mode='distanciel_synchrone'","update daily_attendance_slots set mode='presentiel'"],
      ["update daily_attendance_slots set status='closed'","update daily_attendance_slots set status='open'"],
      ["update daily_attendance_slots set slot_date=slot_date-1","update daily_attendance_slots set slot_date=slot_date+1"],
      ["update daily_sessions set trainer_ids='[]'","update daily_sessions set trainer_ids="+ "'" + JSON.stringify([trainer]) + "'"],
    ]){await db.exec(change);assert.equal(await call(),"unavailable");await db.exec(restore);}
    await db.query("insert into daily_attendance_records (organisation_id,session_id,slot_id,enrolment_id,status,evidence_metadata) values ($1,$2,$3,$4,'pending','{}')",[org,session,slot,enrol]);
    const results=await Promise.all([call(),call({object:object2})]);
    assert.deepEqual(results.sort(),["saved","unavailable"]);
    const rows=(await db.query("select status, signature_storage_path,evidence_metadata from daily_attendance_records")).rows;
    assert.equal(rows.length,1); assert.equal(rows[0].status,"present");
    assert.ok([object1,object2].some(id=>rows[0].signature_storage_path === `daily/${org}/attendance/${session}/${slot}/${enrol}/${id}.png`));
    assert.equal(rows[0].evidence_metadata.channel,"trainer_shared_device");
    assert.equal(rows[0].evidence_metadata.actor_user_id,actor);
    assert.equal(await call(),"unavailable");
    await db.exec("update daily_attendance_records set status='pending',signed_at=null,signature_storage_path=null,evidence_metadata='{\"late_review\":{}}'");
    assert.equal(await call(),"unavailable");
  } finally { await db.close(); }
});
