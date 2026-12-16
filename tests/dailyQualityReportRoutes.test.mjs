import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
import * as reportLogic from "../lib/server/dailyQualityReport.mjs";
import { isActivePortalAttendanceToken } from "../lib/daily/portalAttendanceAccess.mjs";
import { resolveEnterprisePortalCompany } from "../lib/daily/enterprisePortalIdentity.mjs";
const id = "123e4567-e89b-42d3-a456-426614174000";
const trainerId = "023e4567-e89b-42d3-a456-426614174000";
const accessId = "923e4567-e89b-42d3-a456-426614174000";
const companyEmail = "entreprise@example.test";
const trainerEmail = "formateur@example.test";
const payload = {kind:"incident",title:"Essai",message:"Description fictive",sessionId:id,organisation_id:"untrusted"};
const mockResponse = { NextResponse: { json:(body, options) => ({ body, ...options, status:options?.status ?? 200 }) } };

function fixture({ role="learner", tokenStatus="viewed", expiresAt=null, wrongOf=false, assigned=true, learnerStatus="active", ofAssisted=false, signedIn=true, learnerEmail="apprenant@example.test" }={}) {
  const calls = [];
  const admin = {
    from(table) {
      const call={table,filters:{},selected:""};
      calls.push(call);
      const query={
        select(value){call.selected=value;return this;},
        eq(key,value){call.filters[key]=value;return this;},
        neq(){return this;},in(){return this;},not(){return this;},order(){return this;},limit(){return this;},
        insert(row){call.row=row;return this;},
        async single(){return {data:{id:"report-fixture"}};},
        async maybeSingle(){
          if(table==="daily_portal_access_tokens") return {data:{id:accessId,organisation_id:wrongOf?"other-of":"fixture-of",portal_type:role,session_id:id,status:tokenStatus,expires_at:expiresAt,entity_email:role==="trainer"?trainerEmail:role==="learner"?"apprenant@example.test":companyEmail,entity_key:role==="trainer"?`trainer:${trainerId}`:undefined}};
          if(table==="daily_sessions") return {data:call.filters.organisation_id==="fixture-of"&&call.filters.id===id?{id,organisation_id:"fixture-of",companies:[{name:"Entreprise fictive",email:companyEmail}],trainer_ids:assigned?[trainerId]:[]}:null};
          throw Error("Unexpected maybeSingle");
        },
        then(resolve){
          if(table==="daily_session_enrolments") return resolve({data:[{id:"fixture-enrolment",status:learnerStatus}]});
          if(table==="daily_trainer_profiles") return resolve({data:[{id:trainerId,professional_email:trainerEmail}]});
          if(table==="daily_quality_actions") return resolve({data:[{id:"existing-report",title:"Test"}]});
          throw Error("Unexpected query");
        }
      };
      return query;
    },
  };
  const shared={"next/server":mockResponse,"@/lib/server/dailyQualityReport.mjs":reportLogic};
  const portal=loadTypeScript("app/api/daily-portal/[token]/quality-reports/route.ts",{
    ...shared,"@/lib/supabase/server": { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: signedIn ? { id, email: learnerEmail } : null }, error: null }) } }) },"@/lib/server/clientNdaAccess":{getAdminSupabase:()=>admin},
    "@/lib/server/dailyPortalLearnerIdentity":{findUniqueDailyLearnerPortalEnrolment:(_access, rows)=>rows[0]},
    "@/lib/daily/enterprisePortalIdentity.mjs":{resolveEnterprisePortalCompany},
    "@/lib/daily/portalAttendanceAccess.mjs":{isActivePortalAttendanceToken},
  });
  const of=loadTypeScript("app/api/client/daily/quality-reports/route.ts",{
    ...shared,"@/lib/server/dailyOrganisationContext":{getDailyOrganisationContext:async()=>({ok:true,admin,organisationId:"fixture-of",assisted:ofAssisted,user:{id:accessId}})},
  });
  const trainer=loadTypeScript("app/api/client/daily/trainer-quality-reports/route.ts",{
    ...shared,"@/lib/server/dailyTrainerWorkspaceContext":{
      getDailyTrainerWorkspaceContext:async()=>({ok:true,admin,orgId:"fixture-of",trainerId}),
      getAssignedDailyTrainerSession:async(_context,value)=>assigned && value===id ? {id} : null,
    },
  });
  return { calls, postTrainer:(body=payload)=>trainer.POST({json:async()=>body}), postPortal:(body=payload)=>portal.POST({json:async()=>body},{params:Promise.resolve({token:"fiction"})}),
    postOf:()=>of.POST({json:async()=>payload}),
    readOf:(session=id)=>of.GET({url:`https://test.invalid/api?session_id=${session}`}) };
}
test("the three portal roles write one session-scoped quality item and only return its ID", async()=>{
  for (const role of ["learner","enterprise","trainer"]) {
    const f=fixture({role});
    const result=await f.postPortal();
    assert.equal(result.status,201,role);
    const writes=f.calls.filter(c=>c.row);
    assert.equal(writes.length,1);
    assert.equal(writes[0].table,"daily_quality_actions");
    assert.equal(writes[0].row.organisation_id,"fixture-of");
    assert.equal(writes[0].row.source_id,accessId);
    assert.equal(writes[0].row.session_id,id);
    assert.equal(JSON.stringify(result.body),JSON.stringify({id:"report-fixture"}));
  }
});
test("inactive, expired, wrong-OF, unassigned and declined context cannot write",async()=>{
  for (const options of [{tokenStatus:"revoked"},{expiresAt:"2001-01-01T00:00:00Z"},{wrongOf:true},{learnerStatus:"declined"},{role:"trainer",assigned:false},{role:"unknown"}]) {
    const f=fixture(options);
    assert.equal((await f.postPortal()).status,403,JSON.stringify(options));
    assert.equal(f.calls.some(c=>c.row),false);
  }
  const f=fixture();
  assert.equal((await f.postPortal({...payload,sessionId:trainerId})).status,403);
  assert.equal(f.calls.some(c=>c.row),false);
});
test("the OF independently checks session ownership and reads only reports, without author IDs",async()=>{
  const f=fixture();
  assert.equal((await f.postOf()).status,201);
  assert.equal((await f.readOf(trainerId)).status,404);
  assert.equal((await f.readOf()).status,200);
  const read=f.calls.find(c=>c.table==="daily_quality_actions"&&!c.row);
  assert.deepEqual(read.filters,{organisation_id:"fixture-of",session_id:id,source_type:"session_quality_report"});
  assert.doesNotMatch(read.selected,/source_id|created_by/);
  const assisted=fixture({ofAssisted:true});
  assert.equal((await assisted.readOf()).status,403);
  assert.equal((await assisted.postOf()).status,403);
  assert.equal(assisted.calls.length,0);
});

test("le portail apprenant exige le bon compte connecté avant toute écriture", async () => {
  for (const [options, status] of [[{ signedIn: false }, 401], [{ learnerEmail: "other@example.test" }, 403]]) {
    const f = fixture(options);
    assert.equal((await f.postPortal()).status, status);
    assert.equal(f.calls.some(c => c.row), false);
  }
});
test("le dashboard formateur écrit seulement sur une session affectée, sans exposer de liste privée", async () => {
  const valid = fixture();
  assert.equal((await valid.postTrainer()).status, 201);
  const [write] = valid.calls.filter(c=>c.row);
  assert.equal(write.row.source_id, trainerId);
  assert.equal(write.row.session_id, id);
  const invalid = fixture({ assigned: false });
  assert.equal((await invalid.postTrainer()).status, 404);
  assert.equal(invalid.calls.some(c => c.row), false);
});
