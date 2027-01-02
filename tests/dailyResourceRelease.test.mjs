import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
import { isActivePortalAttendanceToken, isValidPortalExpiry } from "../lib/daily/portalAttendanceAccess.mjs";

const {isDailyPortalResourceVisible: visible}=loadTypeScript("lib/server/dailyPortalResourceVisibility.ts");
const {resolveDailyResourceRelease: release}=loadTypeScript("lib/server/dailyResourceRelease.ts");
const session={id:"session",organisation_id:"of",start_date:"2026-03-28",end_date:"2026-03-30"};
const before=new Date("2026-03-27T13:40:00Z");
test("les choix utilisent les jours civils réels à Paris même en changeant d'heure",()=>{
  assert.equal(release("before","",session,before).availableFrom,before.toISOString());
  assert.equal(release("first_day","",session,before).availableFrom,"2026-03-27T23:00:00.000Z");
  assert.equal(release("last_day","",session,before).availableFrom,"2026-03-29T22:00:00.000Z");
  const sameDay={...session,end_date:session.start_date};
  assert.equal(release("first_day","",sameDay,before).availableFrom,release("last_day","",sameDay,before).availableFrom);
  assert.equal(release("before","",session,new Date("2026-03-27T23:00:00Z")).ok,false);
  assert.equal(release("last_day","",null,before).ok,false);
  assert.equal(release("last_day","",{...session,end_date:"2026-03-27"},before).ok,false);
});
test("une date personnalisée invalide, inexistante ou ambiguë ne publie jamais",()=>{
  for (const date of ["","2026-02-30T12:15","2026-03-29T02:25","2026-10-25T02:25","2026-07-12T12:15Z"]) {
    assert.equal(release("custom",date,null,before).ok,false,date);
  }
  assert.equal(release("custom","2026-07-12T12:15",null,before).availableFrom,"2026-07-12T10:15:00.000Z");
  assert.equal(release("custom","2026-12-12T12:15",null,before).availableFrom,"2026-12-12T11:15:00.000Z");
  assert.equal(release("last_day","2026-07-12T12:15",session,before).ok,false);
  assert.equal(release("","2026-12-17T09:00:00+01:00",null,before).availableFrom,"2026-12-17T08:00:00.000Z");
  assert.equal(release("","2026-02-30T09:00:00+01:00",null,before).ok,false);
});

test("l'apprenant ne voit ni la ressource ni un lien de téléchargement avant la date",async()=>{
  const available_from=release("last_day","",session,before).availableFrom;
  const boundary=Date.parse(available_from);
  let now=boundary-1;
  class Clock extends Date { constructor(...args){ super(...(args.length?args:[now])); } }
  const visibility=loadTypeScript("lib/server/dailyPortalResourceVisibility.ts",{}, {Date:Clock});
  const entries=[
    {id:"trainer",document_type:"trainer_resource",session_id:session.id,metadata:{available_from},status:"published"},
    {id:"of",document_type:"organisation_shared",metadata:{available_from,distribution_scope:"session",session_id:session.id},status:"published"},
    {id:"elsewhere",document_type:"trainer_resource",session_id:"another-session",metadata:{available_from},status:"published"},
  ].map(row=>({...row, logical_name:row.id,bucket:"documents",storage_path:"daily/of/"+row.id,organisation_id:"of"}));
  const rows={
    daily_portal_access_tokens:[{portal_type:"learner",status:"viewed",expires_at:null,session_id:session.id}],
    daily_documents:entries,daily_sessions:[session],
    daily_session_enrolments:[{id:"registration",learner_id:"learner",status:"confirmed"}],
  };
  const signed=[];
  const admin={from(table){
    let filtered=rows[table]??[];
    return { select(){return this;}, neq(){return this;}, is(){return this;}, in(){return this;},order(){return this;},
      eq(key,value){if(table==="daily_documents"&&key==="id")filtered=filtered.filter(row=>row.id===value);return this;},
      async maybeSingle(){return {data:filtered[0]??null};},
      then(ok,err){return Promise.resolve({data:filtered}).then(ok,err);},
    };
  },storage:{from(){return {async createSignedUrl(path){signed.push(path);return {data:{signedUrl:"https://recette.example/"+path}};}};}}};
  const deps={
    "next/server":{NextResponse:{json:Response.json,redirect:Response.redirect}},
    "@/lib/server/clientNdaAccess":{getAdminSupabase:()=>admin},
    "@/lib/server/dailyPortalResourceVisibility":visibility,
    "@/lib/server/dailyPersonalAttendance":{isPostsessionDownloadAvailable:()=>false,personalAttendanceEnrolmentId:()=>null,personalSignatureStorageObjectPath:path=>path},
    "@/lib/server/dailyPersonalAssessment":{personalAssessmentEvidenceSourceId:()=>null,personalAssessmentResultEnrolmentId:()=>null},
    "@/lib/server/dailyPortalLearnerIdentity":{matchesDailyLearnerPortalAccess:()=>true,hasUniqueDailyLearnerRecipientEmail:()=>false},
    "@/lib/daily/portalAttendanceAccess.mjs":{isActivePortalAttendanceToken,isValidPortalExpiry},
    "@/lib/daily/enterprisePortalIdentity.mjs":{},
  };
  deps["next/server"].NextResponse.redirect=url=>Response.redirect(url);
  const list=loadTypeScript("app/api/daily-portal/[token]/resources/route.ts",deps).GET;
  const download=loadTypeScript("app/api/daily-portal/[token]/document/route.ts",deps).GET;
  const params={params:Promise.resolve({token:"learner-token"})};
  const documents=async()=> (await (await list(new Request("https://recette.example/resources"),params)).json()).documents.map(doc=>doc.id);
  const get=id=>download(new Request("https://recette.example/document?id="+id),params);
  assert.deepEqual(await documents(),[]);
  for(const id of ["trainer","of"]) assert.equal((await get(id)).status,404);
  assert.deepEqual(signed,[]);
  now=boundary;
  assert.deepEqual(await documents(),["trainer","of"]);
  for(const id of ["trainer","of"]) assert.equal((await get(id)).status,302);
  assert.equal((await get("elsewhere")).status,404);
  assert.deepEqual(signed,["daily/of/trainer","daily/of/of"]);
});

test("les vrais points de dépôt OF et formateur refusent avant d'écrire, puis enregistrent la bonne échéance",async()=>{
  const {createHash}=await import("node:crypto");
  const writes=[];
  const admin={from(table){
    return { select(){return this;}, neq(){return this;},
      eq(key,value){if(table==="daily_sessions"&&key==="organisation_id")assert.equal(value,"of");return this;},
      async maybeSingle(){return {data:session};},
      insert(row){writes.push([table,row]);return this;},
      async single(){return {data:{id:"resource"}};},
    };
  },storage:{from(bucket){assert.equal(bucket,"documents");return {async upload(path){writes.push(["storage",path]);return {};}};}}};
  const context={ok:true,admin,organisationId:"of",orgId:"of",trainerId:"t1",user:{id:"user"}};
  const deps={
    "node:crypto":{createHash},
    "next/server":{NextResponse:{json:Response.json}},
    "@/lib/server/dailyResourceRelease":{resolveDailyResourceRelease:release},
    "@/lib/server/dailyOrganisationContext":{getDailyOrganisationContext:()=>context},
    "@/lib/dailyPedagogicalResource":{},
    "@/lib/server/dailyTrainerPersonalSignature":{},
    "@/lib/server/dailyEndEvaluationLifecycle":{},
    "@/lib/server/dailyAttendanceChecklist":{},
    "@/lib/server/dailyEndEvaluations":{},
    "@/lib/server/dailyTrainerWorkspaceContext":{getDailyTrainerWorkspaceContext:()=>context,getAssignedDailyTrainerSession:()=>session},
  };
  const make=(path, fields)=>{
    const form=new FormData();
    for(const [key,value] of Object.entries({title:"Livret fictif",session_id:session.id,...fields}))form.set(key,value);
    form.set("file",new File(["%PDF-recette"],"recette.pdf",{type:"application/pdf"}));
    return new Request("https://recette.example/"+path,{method:"POST",body:form});
  };
  for (const [path,kind] of [["learner-shared-documents",{scope:"session",audience:"learner"}],["trainer-session-workspace",{kind:"resource"}]]) {
    const {POST}=loadTypeScript("app/api/client/daily/"+path+"/route.ts",deps,{File,Buffer,crypto});
    writes.length=0;
    assert.equal((await POST(make(path,{...kind,release_mode:"custom",available_from:"2026-03-29T02:25"}))).status,400);
    assert.deepEqual(writes,[]);
    const response=await POST(make(path,{...kind,release_mode:"last_day"}));
    assert.equal(response.status,path==="trainer-session-workspace"?200:201,await response.text());
    assert.equal(writes.length,2);
    assert.equal(writes[1][1].metadata.available_from,"2026-03-29T22:00:00.000Z");
    if (path === "learner-shared-documents") {
      const row = writes[1][1];
      assert.equal(row.metadata.resource_audience,"learner");
      const check=(role,sessionId=session.id)=>visible({resource:row,role,sessionId,now:new Date("2026-03-31T12:00Z")});
      assert.equal(check("learner"),true);
      assert.equal(check("learner","another-session"),false);
      assert.equal(check("enterprise"),false);
      assert.equal(check("trainer"),false);
      writes.length=0;
      assert.equal((await POST(make(path,{scope:"organisation",audience:"learner"}))).status,403);
      context.assisted=true;
      assert.equal((await POST(make(path,kind))).status,403);
      assert.deepEqual(writes,[]);
      context.assisted=false;
    }
  }
});
