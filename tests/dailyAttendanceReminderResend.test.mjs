import assert from "node:assert/strict";
import test from "node:test";
import { createHash, timingSafeEqual } from "node:crypto";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
const urls = loadTypeScript("lib/dailyAttendanceReminderLinks.ts");
const handoff = loadTypeScript("lib/server/dailyAttendanceReminderHandoff.ts", {
  "node:crypto": { createHash, timingSafeEqual },
  "@/lib/server/dailyAttendanceReminderReader": { readDailyAttendanceReminderSimulation: admin => admin.eligible },
}, { Buffer });
const transport = loadTypeScript("lib/server/dailyAttendanceReminderTransport.ts", {
  "@/lib/dailyAttendanceReminderLinks": urls, "@/lib/server/dailyAttendanceReminderHandoff": handoff,
});
const { transmitApprovedAttendanceReminder: transmit } = loadTypeScript("lib/server/dailyAttendanceReminderResend.ts", {
  resend: { Resend: class { constructor() { throw Error("No real transport in this test"); } } },
  "@/lib/server/dailyAttendanceReminderTransport": transport,
});
const from = "Selen Editions <hello@selen-editions.fr>", email = "test@example.invalid";
const target = { role:"trainer", sessionId:"10000000-0000-4000-8000-000000000001", organisationId:"fake-of", slotId:"fake-slot", trainerId:"fake-trainer" };
const config = { enabled:true, from, apiKey:"fictitious-test-key" };
const draft = transport.prepareSelenAttendanceReminder({ configuredFrom:from, verifiedEmail:email, destination:target,
  trainingTitle:"Formation fictive", slotLabel:"Séance fictive" });
const ready = { target, configuredFrom:from, verified:{email}, review:draft,
  ownerApprovedDigest:handoff.dailyAttendanceReminderReviewDigest(target,draft), now:1 };
function fixture(response) {
  let claimed=false;
  const calls={clients:0, reservations:0, sends:[]};
  const admin={eligible:true, rpc:async(name, args)=>{
    assert.equal(name,"reserve_approved_daily_attendance_reminder");
    assert.equal(args.p_digest,ready.ownerApprovedDigest);
    calls.reservations++;const data=!claimed;claimed=true;return {data,error:null};
  }};
  const factory=key=>{
    calls.clients++; assert.equal(key,config.apiKey);
    return { emails:{send:async(envelope,options)=>{calls.sends.push({envelope,options});
      if(response instanceof Error) throw response; return response; }} };
  };
  return {calls, admin, factory};
}
test("a missing switch, missing key or incorrect configured sender never touches the provider or reservations",async()=>{
  const f=fixture({data:{id:"fake-provider-id"}});
  for(const settings of [{enabled:false},{from:undefined},{apiKey:undefined},{from:"fallback@gmail.com"}]){
    assert.equal((await transmit({...ready,admin:f.admin},{...config,...settings},f.factory)).outcome,"not_sent");
  }
  assert.deepEqual(f.calls,{clients:0,reservations:0,sends:[]});
});
test("approved exact payload reaches injected Resend once with Selen reply-to and stable key",async()=>{
  const f=fixture({data:{id:"fake-provider-id"},error:null});
  const input={...ready,admin:f.admin,review:{...draft,cc:"never@example.invalid"}};
  assert.equal((await transmit({...input,ownerApprovedDigest:undefined},config,f.factory)).outcome,"not_sent");
  assert.equal(f.calls.reservations,0); assert.equal(f.calls.sends.length,0);
  const first=await transmit(input,config,f.factory);
  assert.equal(first.outcome,"accepted");
  assert.equal(first.providerId,"fake-provider-id");
  assert.equal((await transmit(input,config,f.factory)).outcome,"not_sent");
  assert.equal(f.calls.sends.length,1);
  assert.deepEqual({...f.calls.sends[0].envelope},{...draft,replyTo:"hello@selen-editions.fr"});
  assert.match(f.calls.sends[0].options.idempotencyKey,/^daily-attendance-v1-[0-9a-f]{64}$/);
});
test("timeouts and provider refusals do not cause a second simulated send",async()=>{
  for(const response of [new Error("simulated network error"),{data:null,error:{name:"forbidden"}},{data:{},error:null}]){
    const f=fixture(response);
    assert.equal((await transmit({...ready,admin:f.admin},config,f.factory)).outcome,"uncertain");
    assert.equal((await transmit({...ready,admin:f.admin},config,f.factory)).outcome,"not_sent");
    assert.equal(f.calls.sends.length,1);
  }
});
