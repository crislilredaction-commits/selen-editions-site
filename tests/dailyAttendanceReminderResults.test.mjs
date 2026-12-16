import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
test("a transport receipt needs a prior exact claim and cannot be overwritten",async()=>{
  const db=new PGlite();
  try{
    await db.exec("create role anon;create role authenticated;create role service_role;");
    for(const f of ["20261216110000_daily_attendance_reminder_activation.sql","20261216150000_daily_attendance_reminder_reservation.sql","20261216190000_daily_attendance_reminder_results.sql"]){
      if(f.includes("reservation"))await db.exec("create table public.daily_communications(communication_type text,status text,metadata jsonb);");
      await db.exec(await readFile(new URL("../supabase/migrations/"+f,import.meta.url),"utf8"));
    }
    const ids=[1,2,3,4,5].map(i=>`12345678-1000-4000-8000-00000000000${i}`);
    const scope=[...ids.slice(0,3),"trainer",ids[3]],other=[...scope.slice(0,4),ids[4]];
    const claim=async values=>await db.query("insert into public.daily_attendance_reminder_reservations (organisation_id,session_id,slot_id,recipient_role,recipient_id) values ($1,$2,$3,$4,$5)",values);
    const record=async (...args)=>(await db.query("select public.record_daily_attendance_reminder_result($1,$2,$3,$4,$5,$6,$7) as ok",args)).rows[0].ok;
    await claim(scope);
    await db.exec("set role authenticated");
    await assert.rejects(record(...scope,"accepted","fake"),{code:"42501"});
    await db.exec("set role service_role");
    assert.equal(await record(...other,"accepted","fake"),false);
    assert.equal(await record(...scope,"accepted",null),false);
    assert.equal(await record(...scope,"uncertain","cannot-attach-id"),false);
    assert.equal(await record(...scope,"accepted","fake-provider-id"),true);
    assert.equal(await record(...scope,"uncertain",null),false);
    await db.exec("reset role");
    assert.deepEqual((await db.query("select outcome,provider_message_id from public.daily_attendance_reminder_reservations")).rows,[{outcome:"accepted",provider_message_id:"fake-provider-id"}]);
  }finally{await db.close();}
});

test("at cutover the historic scheduler cannot bypass approval, but manual and start-of-slot messages stay unchanged",async()=>{
  const db=new PGlite();
  try{
    await db.exec("create role anon;create role authenticated;create role service_role;");
    for(const f of ["20261216110000_daily_attendance_reminder_activation.sql","20261216150000_daily_attendance_reminder_reservation.sql","20261216190000_daily_attendance_reminder_results.sql"]){
      if(f.includes("reservation"))await db.exec("create table public.daily_communications(communication_type text,status text,metadata jsonb);");
      await db.exec(await readFile(new URL("../supabase/migrations/"+f,import.meta.url),"utf8"));
    }

    const insert=(kind,metadata)=>db.query("insert into public.daily_communications values ($1,'queued',$2::jsonb)",[kind,JSON.stringify(metadata)]);
    await insert("attendance_reminder",{automation_phase:"end"});
    await db.exec("insert into public.daily_attendance_reminder_activation(activated_at) values (clock_timestamp())");
    await assert.rejects(insert("attendance_reminder",{automation_phase:"end"}),{code:"23505"});
    await insert("attendance_reminder",{manual:true,automation_phase:"end"});
    await insert("attendance_request",{automation_phase:"start"});
    await insert("attendance_correction_request",{automation_phase:"end"});
    assert.equal((await db.query("select count(*)::int as n from public.daily_communications")).rows[0].n,4);
  }finally{await db.close();}
});
