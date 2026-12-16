import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("isolated PostgreSQL: one claim, no automatic uncertain retry, shared legacy gate", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table daily_sessions(id uuid primary key, organisation_id uuid, start_date date,end_date date,status text,trainer_ids uuid[]);
      create table daily_attendance_slots(id uuid primary key,session_id uuid, organisation_id uuid,slot_date date, starts_at time,ends_at time,status text);
      create table daily_session_enrolments(id uuid,session_id uuid,organisation_id uuid,status text,learner_id uuid);
      create table daily_communications(organisation_id uuid,session_id uuid,enrolment_id uuid,communication_type text,status text,metadata jsonb);
    `);
    for (const migration of ["20261216110000_daily_attendance_reminder_activation.sql", "20261216150000_daily_attendance_reminder_reservation.sql"]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
    }
    const ids = [1,2,3,4,5,6,7,8].map(i=>`12345678-1000-4000-8000-00000000000${i}`);
    const [org, session, slot, learner, trainer, legacyLearner, legacySlot, futureLearner] = ids;
    const claim = async (person=learner, role="learner", s=slot) =>
      (await db.query("select public.reserve_daily_attendance_reminder($1,$2,$3,$4,$5) as ok",[org,session,s,role,person])).rows[0].ok;
    assert.equal(await claim(),false);
    await db.query("insert into daily_attendance_reminder_activation(activated_at) values ((date_trunc('day', clock_timestamp() at time zone 'Europe/Paris') - interval '1 day') at time zone 'Europe/Paris')");
    const today = "(clock_timestamp() at time zone 'Europe/Paris')::date";
    await db.query(`insert into daily_sessions values ($1,$2,${today}-1,${today},'ready',array[$3::uuid])`, [session,org,trainer]);
    for (const id of [slot,legacySlot]) await db.query(`insert into daily_attendance_slots values ($1,$2,$3,${today},'00:00:00','00:00:00.000001','open')`,[id,session,org]);
    for (const id of [learner,legacyLearner,futureLearner]) await db.query("insert into daily_session_enrolments values ($1,$2,$3,'confirmed',$1)",[id,session,org]);
    assert.equal(await claim(),false);
    await assert.rejects(db.query(
      "insert into daily_communications values ($1,$2,$3,'attendance_reminder','queued',jsonb_build_object('attendance_slot_id',$4::text,'automation_phase','end'))",
      [org,session,learner,slot]), {code:"23505"});
    // Previous session: explicit manual reminders and corrections remain writable.
    // Use a different recipient/slot to avoid contaminating the new-path fixtures.
    for (const [type, metadata] of [
      ["attendance_reminder",{manual:true,attendance_slot_id:legacySlot}],
      ["attendance_correction_request",{automation_phase:"end",attendance_slot_id:legacySlot}],
    ]) await db.query("insert into daily_communications values ($1,$2,$3,$4,'queued',$5::jsonb)",
      [org,session,trainer,type,JSON.stringify(metadata)]);
    await db.exec(`update daily_sessions set start_date=${today}`);
    assert.equal(await claim("12345678-1000-4000-8000-000000000009","trainer"),false);
    const results = await Promise.all(Array.from({length: 8},()=>claim()));
    assert.equal(results.filter(Boolean).length,1);
    assert.equal(await claim(),false); // indistinguishable from a crashed/uncertain publisher; never reclaim.
    const duplicateEnrolment = "12345678-1000-4000-8000-000000000009";
    await db.query("insert into daily_session_enrolments values ($1,$2,$3,'confirmed',$4)",[duplicateEnrolment,session,org,learner]);
    assert.equal(await claim(duplicateEnrolment),false);
    assert.equal(await claim(trainer,"trainer"),true);
    const legacy = (person, id) => db.query("insert into daily_communications values ($1,$2,$3,'attendance_reminder','queued',jsonb_build_object('attendance_slot_id',$4::text,'automation_phase','end'))",[org,session,person,id]);
    await assert.rejects(legacy(learner,slot), {code:"23505"});
    await legacy(legacyLearner,legacySlot);
    await db.exec("update daily_communications set status='failed'");
    assert.equal(await claim(legacyLearner,"learner",legacySlot),false);
    const race = await Promise.allSettled([claim(futureLearner),legacy(futureLearner,slot)]);
    assert.equal(race[0].value,true);
    assert.equal(race[1].reason.code,"23505");
    await db.exec("set role authenticated");
    await assert.rejects(claim(),{code:"42501"});
  } finally { await db.close(); }
});
