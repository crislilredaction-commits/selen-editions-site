import { test } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
const attendance = loadTypeScript("lib/server/dailyAttendance.ts", {crypto}, {Buffer});
const rules = loadTypeScript("lib/server/dailySharedAttendanceRules.ts", {"@/lib/server/dailyAttendance":attendance});
const [org,session,slot,enrol,trainer,user,learner,other] = Array.from({length:8},(_,i)=>`a59c5abc-9285-4516-b6db-f07a7601700${i}`);
const base = "https://selen.example.invalid";
const path = `${base}/api/client/daily/trainer-shared-attendance?session_id=${session}`;
const signature = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA3sAAAAASUVORK5CYII=";
const body = {slotId:slot,enrolmentId:enrol,trainerConfirmed:true,consent:true,signature};
function fixture({ enabled=true, auth=true, assigned=true, linked=true, inPerson=true, record, rpcResult="saved", rpcError=null }={}) {
  const calls={auth:0,uploads:[],deletes:[],rpc:[],checklist:0};
  const rows={
    daily_trainer_profiles:[{organisation_id:org,id:trainer,user_id:linked?user:other,professional_email:"trainer@example.invalid",active:true,status:"approved"}],
    daily_attendance_slots:[{organisation_id:org,session_id:session,id:slot,slot_date:"2026-12-17",starts_at:"09:00",ends_at:"12:30",mode:inPerson?"presentiel":"distanciel_synchrone",status:"open"}],
    daily_session_enrolments:[{organisation_id:org,session_id:session,id:enrol,learner_id:learner,status:"confirmed",
      daily_learners:{id:learner,organisation_id:org,first_name:"Lou",last_name:"Recette",email:"private@example.invalid"}}],
    daily_attendance_records:record?[{organisation_id:org,session_id:session,slot_id:slot,enrolment_id:enrol,...record}]:[],
  };
  const admin={from(table){
    let roster=rows[table]; assert.ok(roster);
    const q={select(){return q},eq(k,v){roster=roster.filter(x=>x[k]===v);return q},
      not(){return q},order(){return q},limit(){return q},
      async maybeSingle(){return {data:roster[0]??null,error:null};},
      then(ok,err){return Promise.resolve({data:roster,error:null,count:roster.length}).then(ok,err)}};
    return q;
  },storage:{from(bucket){assert.equal(bucket,"documents");return {
    async upload(path,data,opts){calls.uploads.push([path,data.length,opts]);return {error:null};},
    async remove(paths){calls.deletes.push(...paths);return {error:null};},
  };}},async rpc(name,p){calls.rpc.push([name,p]);return {data:rpcResult,error:rpcError};}};
  const fixed = new Date("2026-12-17T10:00:00Z");
  class FixedDate extends Date { constructor(...args){ super(...(args.length?args:[fixed.getTime()])); } }
  const route=loadTypeScript("app/api/client/daily/trainer-shared-attendance/route.ts",{
    "node:crypto":crypto,"@/lib/server/dailyAttendance":{...attendance,attendanceParisClock:(date=fixed)=>attendance.attendanceParisClock(date)},
    "@/lib/server/dailySharedAttendanceRules":{...rules,sharedAttendanceSlotIsOpen:(slot,date=fixed)=>rules.sharedAttendanceSlotIsOpen(slot,date)},
    "@/lib/server/dailyTrainerWorkspaceContext":{
      getDailyTrainerWorkspaceContext:async()=>{calls.auth++;return auth?{ok:true,admin,orgId:org,trainerId:trainer,user:{id:user,email:"trainer@example.invalid",email_confirmed_at:"2026-01-01"}}:{ok:false,status:401,error:"Connexion requise."};},
      getAssignedDailyTrainerSession:async()=>assigned?{id:session,status:"ready"}:null,
    },"@/lib/server/dailyAttendanceChecklist":{refreshDailyAttendanceChecklist:async()=>{calls.checklist++;}},
  },{Response,Date:FixedDate,process:{env:{SELEN_DAILY_SHARED_ATTENDANCE_ENABLED:String(enabled)}}});
  return {route,calls,post:(value=body,origin=base)=>route.POST(new Request(path,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(value)})),
    get:(headers={})=>route.GET(new Request(path+"&slot_id="+slot,{headers}))};
}

test("only the assigned personal trainer can open the shared sheet; no private contacts or proof are returned",async()=>{
  for (const [options, status] of [[{enabled:false},404],[{auth:false},401],[{assigned:false},404],[{linked:false},403],[{inPerson:false},409]]) {
    const f=fixture(options);assert.equal((await f.get()).status,status);assert.equal(f.calls.uploads.length,0);
  }
  const f=fixture({record:{status:"present",signed_at:"x",signature_storage_path:"must-not-be-shared"}});
  assert.equal((await f.get({"x-selen-agent-assistance":"test"})).status,403);
  const r=await f.get();assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"private, no-store");
  const actual=await r.json();assert.deepEqual(actual.participants,[{id:enrol,name:"Lou Recette",eligible:false,signed:true}]);
  assert.doesNotMatch(JSON.stringify(actual),/private@example|must-not|trainer@example/);
});

test("supervised POST needs consent and correct origin; saves ordinary proof on the same slot without email",async()=>{
  const f=fixture();assert.equal((await f.post(body,"https://other.example.invalid")).status,403);
  for (const missing of ["consent","trainerConfirmed","signature"])
    assert.equal((await f.post({...body,[missing]:undefined})).status,400);
  assert.equal(f.calls.uploads.length,0);
  assert.equal((await f.post()).status,200);
  assert.equal(f.calls.uploads.length,1);assert.equal(f.calls.rpc.length,1);assert.equal(f.calls.checklist,1);
  const [name,p]=f.calls.rpc[0];assert.equal(name,"daily_record_supervised_attendance");
  assert.equal(p.p_enrolment,enrol);assert.equal(p.p_slot,slot);assert.equal(p.p_trainer,trainer);
  assert.match(p.p_signature,/^[a-f0-9]{64}$/);assert.match(p.p_proof,/^[a-f0-9]{64}$/);
  assert.equal(f.calls.uploads[0][0],`daily/${org}/attendance/${session}/${slot}/${enrol}/${p.p_object}.png`);
});

test("an explicit conflict removes only the unused new proof; ambiguous DB response keeps it",async()=>{
  const known=fixture({rpcResult:"unavailable"});assert.equal((await known.post()).status,409);
  assert.deepEqual(known.calls.deletes,[known.calls.uploads[0][0]]);
  assert.equal(known.calls.checklist,0);
  const unknown=fixture({rpcError:{code:"gateway"},rpcResult:null});
  assert.equal((await unknown.post()).status,503);assert.deepEqual(unknown.calls.deletes,[]);assert.equal(unknown.calls.checklist,0);
});
