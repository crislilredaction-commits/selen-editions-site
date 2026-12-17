import assert from "node:assert/strict";
import test from "node:test";
import { createHash, timingSafeEqual } from "node:crypto";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
const { dailyAttendanceReminderReviewDigest: digest, reserveReviewedDailyAttendanceReminder: reserve } =
  loadTypeScript("lib/server/dailyAttendanceReminderHandoff.ts", {
    "node:crypto": {createHash,timingSafeEqual},
    "@/lib/server/dailyAttendanceReminderReader": {readDailyAttendanceReminderSimulation: admin => admin.eligible},
  }, { Buffer });
const target={organisationId:"of",sessionId:"session",slotId:"slot",role:"trainer",trainerId:"t"};
const verified={email:"demo@example.invalid"};
const review={from:"hello@selen-editions.fr",to:verified.email,subject:"Émargement",text:"Lien test",html:"<p>Lien test</p>"};
const base={target,verified,review,configuredFrom:review.from,ownerApprovedDigest:digest(target,review),now:1};
test("requires exact approved sender, content and recipient, then calls canonical reservation", async()=>{
  const calls=[];
  const admin={eligible:true,rpc:async(...args)=>(calls.push(args),{data:true,error:null})};
  for (const change of [
    {configuredFrom:"selen@gmail.com"},{ownerApprovedDigest:undefined},
    {review:{...review,text:"Autre message"}},{review:{...review,to:"autre@example.invalid"}},
    {target:{...target,slotId:"other"}},{admin:{...admin,eligible:false}},
  ]) assert.equal(await reserve({...base,admin,...change}),"blocked");
  assert.deepEqual(calls,[]);
  assert.equal(await reserve({...base,admin}),"reserved");
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],"reserve_approved_daily_attendance_reminder");
  assert.equal(calls[0][1].p_recipient,"t");
  assert.equal(calls[0][1].p_digest,base.ownerApprovedDigest);
});
test("an uncertain reservation response never asks for another attempt", async()=>{
  let calls=0;
  const admin={eligible:true,rpc:async()=>{calls++;throw Error("transport uncertain")}};
  assert.equal(await reserve({...base,admin}),"blocked");
  assert.equal(calls,1);
});
