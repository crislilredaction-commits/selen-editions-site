import {test} from "node:test";
import assert from "node:assert/strict";
import {timingSafeEqual} from "node:crypto";
import {loadTypeScript} from "./helpers/loadTypeScript.mjs";
const activation=loadTypeScript("lib/server/dailyAttendanceReminderActivation.ts");
const reader=loadTypeScript("lib/server/dailyAttendanceReminderReader.ts",{
  "@/lib/server/dailyAttendanceReminderSimulation":{},
});
const [org,session,slot,learner,enrol,trainer,user]=Array.from({length:7},(_,i)=>`12345678-1000-4000-8000-00000000000${i+1}`);
const now=Date.parse("2027-01-11T17:00:00+01:00");
const from="hello@selen-editions.fr";
const fixtures=()=>({
  daily_attendance_reminder_activation:[{singleton:true,activated_at:"2027-01-10T18:00:00+01:00"}],
  daily_attendance_slots:[{id:slot,organisation_id:org,session_id:session,slot_date:"2027-01-11",starts_at:"13:00",ends_at:"16:00",status:"open"}],
  daily_sessions:[{id:session,organisation_id:org,start_date:"2027-01-11",end_date:"2027-01-11",status:"ready",trainer_ids:[trainer],daily_formations:{title:"Cas fictif"}}],
  organisations:[{id:org,status:"active",client_notifications_paused:false}],
  daily_session_enrolments:[{id:enrol,learner_id:learner,organisation_id:org,session_id:session,status:"confirmed",daily_learners:{id:learner,organisation_id:org,email:"trainee@example.invalid"}}],
  daily_trainer_profiles:[{id:trainer,user_id:user,organisation_id:org,professional_email:"trainer@example.invalid",active:true,status:"approved"}],
  daily_portal_access_tokens:[{organisation_id:org,session_id:session,portal_type:"learner",entity_key:`learner:${learner}`,token:"canonical_test_token_001",
    entity_email:"trainee@example.invalid",expires_at:"2027-01-12T12:00:00+01:00",status:"pending",metadata:{learner_id:learner,enrolment_id:enrol}}],
});
function run(mutate=()=>{},filter=()=>true, approvals=true){
  const rows=fixtures();mutate(rows);const preps=[],reads=[],rpcs=[];
  const admin={from(table){
    reads.push(table);assert.ok(table in rows);
    let list=rows[table],cap=Infinity;const p={
      select(){return p;},eq(k,v){list=list.filter(x=>x[k]===v);return p;},
      neq(k,v){list=list.filter(x=>x[k]!==v);return p;},in(k,vs){list=list.filter(x=>vs.includes(x[k]));return p;},
      order(){return p;},limit(n){cap=n;return p;},then(ok,err){return Promise.resolve({error:null,data:list.slice(0,cap),count:list.length}).then(ok,err);},
      async maybeSingle(){return {error:list.length>1?{}:null,data:list.length===1?list[0]:null};},
    };return p;
  },async rpc(name,payload){
    rpcs.push({name,payload});
    if(name==="has_daily_attendance_reminder_approval")return {data:approvals,error:null};
    if(name==="record_daily_attendance_reminder_result")return {data:true,error:null};
    if(name==="prune_expired_daily_attendance_reminder_previews")return {data:0,error:null};
    throw Error("Unexpected RPC");
  },auth:{admin:{async getUserById(id){assert.equal(id,user);return {error:null,data:{user:{id,email:"trainer@example.invalid",email_confirmed_at:"2026-01-01"}}};}}}};
  const mod=loadTypeScript("lib/server/dailyAttendanceReminderCandidates.ts",{
    "@/lib/server/dailyAttendanceReminderActivation":activation,
    "@/lib/server/dailyAttendanceReminderTransport":{prepareSelenAttendanceReminder:i=>({from:i.configuredFrom,to:i.verifiedEmail,subject:"Fake",text:"Fake",html:"<p>Fake</p>"})},
    "@/lib/server/dailyAttendanceReminderHandoff":{dailyAttendanceReminderReviewDigest:()=>"a".repeat(64)},
    "@/lib/server/dailyAttendanceReminderResend":{transmitApprovedAttendanceReminder:()=>{throw Error("Live transport forbidden")}},
    "@/lib/server/dailyAttendanceReminderReader":{dueDailyReminder:reader.dueDailyReminder,readDailyAttendanceReminderSimulation:async(_a,t,v,n)=>{
      assert.equal(n,now);assert.equal(v.notificationsPaused,false);return filter(t);}},
    "@/lib/server/dailyAttendanceReminderStudioPreview":{publishPreparedAttendanceReminderPreview:async(input)=>{preps.push(input);return slot;}},
  });
  return {exec:()=>mod.prepareDueSelenAttendanceReminderPreviews(admin,from,now),preps,reads,rpcs,mod,admin};
}
test("a Paris end-of-slot pass prepares both verified roles with the correct personal access",async()=>{
  const f=run();const r=await f.exec();assert.equal(r.prepared,2);assert.equal(r.state,"ok");
  assert.deepEqual(f.preps.map(x=>x.target.role).sort(),["learner","trainer"]);
  assert.equal(f.preps.find(x=>x.target.role==="learner").destination.portalToken,"canonical_test_token_001");
  assert.equal(f.preps.find(x=>x.target.role==="trainer").verified.email,"trainer@example.invalid");
});
test("prior sessions, sessions before activation, paused organisations and earlier slots do not even read the candidate roster",async()=>{
  for(const m of [
    r=>{r.daily_sessions[0].start_date="2027-01-10";},
    r=>{r.daily_attendance_reminder_activation[0].activated_at="2027-01-12T18:00:00+01:00";},
    r=>{r.organisations[0].client_notifications_paused=true;},
    r=>{r.daily_attendance_slots[0].slot_date="2027-01-10";},
    r=>{r.daily_attendance_slots[0].ends_at="17:30";},
  ]){
    const f=run(m);assert.equal((await f.exec()).prepared,0);assert.ok(!f.reads.includes("daily_session_enrolments"));
  }
});
test("duplicate learner access, shared addresses and signature decisions fail closed per recipient",async()=>{
  const badPortal=run(r=>r.daily_portal_access_tokens.push({...r.daily_portal_access_tokens[0]}));
  assert.equal((await badPortal.exec()).prepared,1);assert.equal(badPortal.preps[0].target.role,"trainer");
  const shared=run(r=>r.daily_trainer_profiles[0].professional_email="trainee@example.invalid");
  assert.equal((await shared.exec()).prepared,0);
  const completed=run(()=>{},()=>false);assert.equal((await completed.exec()).prepared,0);
});
test("the internal preparation entry point is disabled and rejects wrong credentials without opening a DB connection",async()=>{
  let reads=0;
  const get=(flag)=>loadTypeScript("app/api/internal/daily/attendance-reminder-previews/route.ts",{
    "node:crypto":{timingSafeEqual},"@/lib/server/clientNdaAccess":{getAdminSupabase:()=>{reads++;return{rpc:async()=>({data:0,error:null})};}},
    "@/lib/server/dailyAttendanceReminderCandidates":{prepareDueSelenAttendanceReminderPreviews:async()=>({prepared:1,skipped:0,state:"ok"})},
  },{Request,Response,Buffer,process:{env:{SELEN_ATTENDANCE_PREVIEW_WORKER_ENABLED:flag,SELEN_ATTENDANCE_PREVIEW_WORKER_SECRET:"fake-key-extended-for-fixture-approval"}}});
  const auth=new Request("https://example.invalid/internal",{method:"POST",headers:{authorization:"Bearer fake-key-extended-for-fixture-approval"}});
  assert.equal((await get("false").POST(auth)).status,404);
  assert.equal((await get("true").POST(new Request("https://example.invalid/internal",{method:"POST"}))).status,401);
  assert.equal(reads,0);
  assert.equal((await get("true").POST(auth)).status,200);
  assert.equal(reads,1);
});

test("delivery pass only calls the fake provider after exact server approval and stores minimal receipts",async()=>{
  for(const approvals of [false,true]){
    const f=run(()=>{},()=>true,approvals), calls=[];
    const result=await f.mod.deliverDueSelenAttendanceReminders(f.admin,{from,enabled:true,apiKey:"test"},now,async input=>{
      calls.push(input);assert.equal(input.ownerApprovedDigest,"a".repeat(64));
      return input.target.role==="trainer"?{outcome:"accepted",providerId:"provider-fixture-1"}:{outcome:"uncertain"};
    });
    assert.equal(calls.length,approvals?2:0);
    assert.equal(result.accepted,approvals?1:0);assert.equal(result.uncertain,approvals?1:0);
    const receipts=f.rpcs.filter(x=>x.name==="record_daily_attendance_reminder_result");
    assert.equal(receipts.length,approvals?2:0);
    if(approvals){
      assert.equal(receipts.find(x=>x.payload.p_role==="learner").payload.p_recipient,learner);
      assert.equal(receipts.find(x=>x.payload.p_role==="trainer").payload.p_provider_id,"provider-fixture-1");
    }
    assert.doesNotMatch(JSON.stringify(receipts),/https|example\.invalid|canonical_test_token/);
  }
});

test("the delivery worker requires its own explicit switch and secret, not the preparation credential",async()=>{
  let reads=0;
  const get=(flag)=>loadTypeScript("app/api/internal/daily/attendance-reminder-delivery/route.ts",{
    "node:crypto":{timingSafeEqual},"@/lib/server/clientNdaAccess":{getAdminSupabase:()=>{reads++;return{};}},
    "@/lib/server/dailyAttendanceReminderCandidates":{deliverDueSelenAttendanceReminders:async()=>({accepted:0,uncertain:0,state:"ok"})},
  },{Request,Response,Buffer,process:{env:{SELEN_ATTENDANCE_DELIVERY_WORKER_ENABLED:flag,
    SELEN_ATTENDANCE_DELIVERY_WORKER_SECRET:"fake-delivery-key-extended-for-fixture",
    SELEN_ATTENDANCE_PREVIEW_WORKER_SECRET:"different-preview-key-extended-for-fixture"}}});
  const auth=(token)=>new Request("https://example.invalid/internal",{method:"POST",headers:{authorization:"Bearer "+token}});
  assert.equal((await get("false").POST(auth("fake-delivery-key-extended-for-fixture"))).status,404);
  assert.equal((await get("true").POST(auth("different-preview-key-extended-for-fixture"))).status,401);
  assert.equal(reads,0);
  assert.equal((await get("true").POST(auth("fake-delivery-key-extended-for-fixture"))).status,200);
  assert.equal(reads,1);
});
