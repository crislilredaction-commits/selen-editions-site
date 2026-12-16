import assert from "node:assert/strict";
import test from "node:test";
import { createHash, timingSafeEqual } from "node:crypto";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
const urls=loadTypeScript("lib/dailyAttendanceReminderLinks.ts");
const handoff=loadTypeScript("lib/server/dailyAttendanceReminderHandoff.ts",{
  "node:crypto":{createHash,timingSafeEqual},"@/lib/server/dailyAttendanceReminderReader":{}
},{Buffer});
const transport=loadTypeScript("lib/server/dailyAttendanceReminderTransport.ts",{
  "@/lib/dailyAttendanceReminderLinks":urls,"@/lib/server/dailyAttendanceReminderHandoff":handoff
});
const {publishPreparedAttendanceReminderPreview:publish}=loadTypeScript("lib/server/dailyAttendanceReminderStudioPreview.ts",{
  "@/lib/dailyAttendanceReminderLinks":urls,
  "@/lib/server/dailyAttendanceReminderHandoff":handoff,
  "@/lib/server/dailyAttendanceReminderTransport":transport
});
const [organisationId,sessionId,slotId,enrolmentId,revision]=[1,2,3,4,5].map(n=>`12345678-1000-4000-8000-00000000000${n}`);
const target={role:"learner",organisationId,sessionId,slotId,enrolmentId};
const destination={role:"learner",portalToken:"synthetic_test_token_000"};
const verified={organisationId,sessionId,personId:enrolmentId,notificationsPaused:false,email:"fixture@example.invalid"};
const base={target,verified,destination,configuredFrom:"hello@selen-editions.fr",trainingTitle:"Formation de recette",slotLabel:"9 janvier, 14 h–17 h"};
const make=()=>{
  const rows=[];
  const client={from(table){assert.equal(table,"daily_attendance_reminder_review_previews");return{
    insert(payload){rows.push(payload);return{select(c){assert.equal(c,"id");return{single:async()=>({data:{id:revision},error:null})};}};}
  };}};
  return {rows,client};
};
test("Studio receives only the short-lived masked preview and the digest of the actual draft",async()=>{
  const f=make(); assert.equal(await publish({...base,client:f.client}),revision);
  assert.equal(f.rows.length,1);const row=f.rows[0];
  const exact=transport.prepareSelenAttendanceReminder({...base,verifiedEmail:verified.email});
  assert.equal(row.digest,handoff.dailyAttendanceReminderReviewDigest(target,exact));
  assert.match(row.display_text,/\[Lien personnel masqué\]/);
  assert.doesNotMatch(JSON.stringify(row),/synthetic_test_token_000|https:\/\/|html_body/);
});
test("wrong recipient, wrong role, paused notifications, alternate sender and leaked link fail closed",async()=>{
  const f=make();for(const change of [{verified:{...verified,personId:revision}},{verified:{...verified,notificationsPaused:true}},
    {configuredFrom:"alternate@gmail.com"},{destination:{role:"trainer",sessionId}},
    {trainingTitle:"Ne jamais afficher "+destination.portalToken}]){
    assert.equal(await publish({...base,client:f.client,...change}),null);
  }
  assert.equal(f.rows.length,0);
});
