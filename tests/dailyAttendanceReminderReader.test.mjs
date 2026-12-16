import test from "node:test";
import assert from "node:assert/strict";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
const links = loadTypeScript("lib/dailyAttendanceReminderLinks.ts");
const plan = loadTypeScript("lib/server/dailyAttendanceReminderPlan.ts", { "@/lib/dailyAttendanceReminderLinks": links });
const simulation = loadTypeScript("lib/server/dailyAttendanceReminderSimulation.ts", {
  "@/lib/server/dailyAttendanceReminderPlan": plan,
  "@/lib/server/dailyAttendanceReminderActivation": loadTypeScript("lib/server/dailyAttendanceReminderActivation.ts"),
});
const { dueDailyReminder, legacyReminderIsClear, readDailyAttendanceReminderSimulation: read } = loadTypeScript("lib/server/dailyAttendanceReminderReader.ts", {
  "@/lib/server/dailyAttendanceReminderSimulation": simulation,
});
const session = { organisation_id:"a", session_id:"dede0000-1212-4242-a343-000000000001" };
const fixture = {
  daily_attendance_reminder_activation: [{ singleton:true, activated_at:"2026-12-16T10:00:00Z" }],
  daily_sessions: [{ organisation_id:"a", id:"dede0000-1212-4242-a343-000000000001",status:"ready", start_date:"2026-12-17",end_date:"2026-12-17",trainer_ids:["t"] }],
  daily_attendance_slots: [{ ...session, id:"am", status:"open", slot_date:"2026-12-17", starts_at:"09:00:00", ends_at:"12:00:00" }],
  daily_session_enrolments: [{ ...session, id:"e", status:"confirmed", learner_id:"l", daily_learners:{ id:"l", organisation_id:"a", email:"test@example.invalid" } }],
  daily_attendance_records: [{...session, slot_id:"am",enrolment_id:"e",status:"pending",signed_at:null,evidence_metadata:null}],
  daily_portal_access_tokens: [{ organisation_id:"a", session_id:"dede0000-1212-4242-a343-000000000001", portal_type:"learner", entity_key:"learner:l", entity_email:"test@example.invalid", status:"pending", expires_at:null, metadata:{ enrolment_id:"e" } }],
};
const db = (overrides = {}) => ({ from(table) {
  let rows = overrides[table] ?? fixture[table] ?? [], max = 200;
  return { select(columns) { assert.ok(!columns.split(",").includes("token")); return this; },
    eq(key,value) { rows = rows.filter(row => row[key] === value); return this; }, not(){ return this; },neq(){ return this; },
    limit(value){ max=value; return this; },
    then(resolve){ return Promise.resolve(resolve({ data: rows.slice(0,max), count: rows.length, error: null })); },
  };
}});
const now = Date.parse("2026-12-17T11:00:00Z");
const target = { organisationId:"a",sessionId:"dede0000-1212-4242-a343-000000000001",slotId:"am",role:"learner",enrolmentId:"e" };
const identity = {organisationId:"a",sessionId:"dede0000-1212-4242-a343-000000000001",personId:"e",email:"test@example.invalid",notificationsPaused:false};
test("reuse end-of-slot Paris, no retrospective cadence", () => {
  const slot = fixture.daily_attendance_slots[0];
  assert.equal(dueDailyReminder(slot, now), true);
  assert.equal(dueDailyReminder(slot, now - 60_000), false);
  assert.equal(dueDailyReminder(slot, now + 86_400_000), false);
  assert.equal(dueDailyReminder({...slot,ends_at:"25:00"}, now), false);
});
test("legacy history blocks same slot and ambiguous historical metadata", () => {
  const row = metadata => ({communication_type:"attendance_reminder", metadata});
  assert.equal(legacyReminderIsClear([row({attendance_slot_id:"am"})],"am"), false);
  assert.equal(legacyReminderIsClear([row(null)],"am"), false);
  assert.equal(legacyReminderIsClear([row({attendance_slot_id:"pm"})],"am"), true);
});
test("queries reject wrong scope, paused preference, changed and duplicate portals", async () => {
  assert.equal(await read(db(),target,identity,now),true);
  assert.equal(await read(db(),target,{...identity,notificationsPaused:true},now),false);
  assert.equal(await read(db(),target,{...identity,organisationId:"b"},now),false);
  const p = fixture.daily_portal_access_tokens[0];
  for (const changes of [{metadata:{enrolment_id:"other"}},{status:"revoked"},{expires_at:"2026-12-17T10:59:59Z"}]) {
    assert.equal(await read(db({daily_portal_access_tokens:[{...p,...changes}]}),target,identity,now),false);
  }
  assert.equal(await read(db({daily_portal_access_tokens:[p,p]}),target,identity,now),false);
});

test("trainer assignment and evidence enforced by the real simulator", async () => {
  const trainer = {...target,role:"trainer",trainerId:"t"};
  const trainerIdentity = {...identity,personId:"t"};
  assert.equal(await read(db(),trainer,trainerIdentity,now),true);
  assert.equal(await read(db(),{...trainer,trainerId:"t2"},{...trainerIdentity,personId:"t2"},now),false);
  const proof = {...session,document_type:"trainer_signature_evidence",is_current:true,metadata:{trainer_profile_id:"t",slot_id:"am"}};
  assert.equal(await read(db({daily_documents:[proof]}),trainer,trainerIdentity,now),false);
  assert.equal(await read(db({daily_documents:[{...proof,organisation_id:"other"}]}),trainer,trainerIdentity,now),true);
});
