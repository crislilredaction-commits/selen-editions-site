import test from "node:test";
import assert from "node:assert/strict";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

const links = loadTypeScript("lib/dailyAttendanceReminderLinks.ts");
const plan = loadTypeScript("lib/server/dailyAttendanceReminderPlan.ts", { "@/lib/dailyAttendanceReminderLinks": links });
const { simulateDailyAttendanceFromSnapshot: rawSimulate } = loadTypeScript("lib/server/dailyAttendanceReminderSimulation.ts",
  { "@/lib/server/dailyAttendanceReminderPlan": plan,
    "@/lib/server/dailyAttendanceReminderActivation": loadTypeScript("lib/server/dailyAttendanceReminderActivation.ts") });
const simulate = (target, snapshot) => rawSimulate(target, snapshot, Date.parse("2026-12-17T10:00:00Z"));
const sessionId = "dede0000-1212-4242-a343-000000000001";
const scope = { organisation_id: "of-a", session_id: sessionId };
const common = { organisationId: "of-a", sessionId, slotId: "am", identity: "verified",
  notificationsPaused: false, slotState: "due", deliveryState: "not_reserved" };
const trainer = { ...common, role: "trainer", trainerId: "trainer-a" };
const learner = { ...common, role: "learner", enrolmentId: "enrol-a", portal: {
  organisationId: "of-a", sessionId, enrolmentId: "enrol-a", learnerId: "learner-a",
  usable: true, token: "fake_learner_portal_for_tests_only",
} };
const record = { ...scope, slot_id: "am", enrolment_id: "enrol-a", status: "pending", signed_at: null, evidence_metadata: null };
const doc = { ...scope, document_type: "trainer_signature_evidence", status: "signed", is_current: true,
  metadata: { trainer_profile_id: "trainer-a", slot_id: "am" } };
const result = (...rows) => ({ complete: true, rows });
const snapshot = {
  daily_attendance_reminder_activation: result({ singleton: true, activated_at: "2026-12-16T10:00:00Z" }),
  daily_sessions: result({ start_date: "2026-12-17", end_date: "2026-12-17", id: sessionId, organisation_id: "of-a", status: "ready", trainer_ids: ["trainer-a"] }),
  daily_attendance_slots: result({ ...scope, id: "am", status: "open", slot_date: "2026-12-17" }),
  daily_session_enrolments: result({ ...scope, id: "enrol-a", learner_id: "learner-a", status: "confirmed" }),
  daily_attendance_records: result(record),
  daily_documents: result(),
};
const withRows = (key, ...rows) => ({ ...snapshot, [key]: result(...rows) });

test("deux destinataires éligibles, aucune donnée personnelle dans le résultat", () => {
  assert.equal(simulate(learner, snapshot), true);
  assert.equal(simulate(trainer, snapshot), true);
  assert.equal(simulate({ ...trainer, trainerId: "hors-affectation" }, snapshot), false);
  assert.equal(simulate({ ...learner, notificationsPaused: true }, snapshot), false);
  assert.equal(simulate({ ...trainer, deliveryState: "unknown" }, snapshot), false);
});

test("l’inscription, l’accès et le créneau doivent tous correspondre", () => {
  const enrol = snapshot.daily_session_enrolments.rows[0];
  const slot = snapshot.daily_attendance_slots.rows[0];
  const session = snapshot.daily_sessions.rows[0];
  for (const change of [{ status: "pending" }, { organisation_id: "of-b" }, { session_id: "autre" }, { learner_id: "autre" }]) {
    assert.equal(simulate(learner, withRows("daily_session_enrolments", { ...enrol, ...change })), false);
  }
  assert.equal(simulate(learner, { ...snapshot, daily_session_enrolments: result(enrol, enrol) }), false);
  for (const change of [{ usable: false }, { sessionId: "autre" }, { enrolmentId: "autre" }, { organisationId: "of-b" }]) {
    assert.equal(simulate({ ...learner, portal: { ...learner.portal, ...change } }, snapshot), false);
  }
  for (const candidate of [learner, trainer]) {
    assert.equal(simulate(candidate, withRows("daily_attendance_slots", { ...slot, status: "draft" })), false);
    assert.equal(simulate(candidate, withRows("daily_attendance_slots", { ...slot, organisation_id: "of-b" })), false);
    assert.equal(simulate(candidate, withRows("daily_sessions", { ...session, status: "archived" })), false);
    assert.equal(simulate(candidate, withRows("daily_sessions", { ...session, status: "unknown" })), false);
  }
});

test("une signature apprenant, une absence, une revue ou une preuve inconnue bloque", () => {
  for (const change of [
    { signed_at: "2026-12-16T08:00:00Z" }, { status: "absent" }, { status: "excused" },
    { evidence_metadata: { late_review: { state: "awaiting_validation" } } },
    { evidence_metadata: { late_review: {} } }, { slot_id: "autre" }, { session_id: "autre" }, { organisation_id: "of-b" },
  ]) assert.equal(simulate(learner, withRows("daily_attendance_records", { ...record, ...change })), false);
  assert.equal(simulate(learner, withRows("daily_attendance_records", record, record)), false);
  assert.equal(simulate(learner, withRows("daily_attendance_records")), false);
});

test("les preuves formateur bloquent pour la personne et le créneau concernés, sans croiser les dossiers", () => {
  assert.equal(simulate(trainer, withRows("daily_documents", doc)), false);
  assert.equal(simulate(trainer, withRows("daily_documents", { ...doc, status: "pending" })), false);
  assert.equal(simulate(trainer, withRows("daily_documents", { ...doc, metadata: null })), false);
  for (const change of [
    { organisation_id: "of-b" }, { session_id: "autre" }, { is_current: false },
    { metadata: { ...doc.metadata, trainer_profile_id: "trainer-b" } },
    { metadata: { ...doc.metadata, slot_id: "pm" } },
    { document_type: "attendance_summary" },
  ]) assert.equal(simulate(trainer, withRows("daily_documents", { ...doc, ...change })), true);
});

test("une lecture incomplète ne vaut jamais absence de preuve", () => {
  for (const [candidate, reads] of [
    [learner, ["daily_sessions", "daily_attendance_slots", "daily_session_enrolments", "daily_attendance_records"]],
    [trainer, ["daily_sessions", "daily_attendance_slots", "daily_documents"]],
  ]) for (const key of reads) {
    assert.equal(simulate(candidate, { ...snapshot, [key]: { complete: false } }), false);
  }
});

test("coupure Paris stable, prudente et commune aux deux rôles", () => {
  const session = snapshot.daily_sessions.rows[0];
  const activation = snapshot.daily_attendance_reminder_activation.rows[0];
  for (const candidate of [learner, trainer]) {
    assert.equal(simulate(candidate, withRows("daily_sessions", { ...session, start_date: "2026-12-15" })), false);
    assert.equal(simulate(candidate, withRows("daily_sessions", { ...session, start_date: "2026-12-16" })), false);
    assert.equal(simulate(candidate, withRows("daily_sessions", { ...session, start_date: null })), false);
    assert.equal(simulate(candidate, withRows("daily_attendance_reminder_activation")), false);
    assert.equal(simulate(candidate, withRows("daily_attendance_reminder_activation", activation, activation)), false);
    for (const activated_at of ["2026-12-16T23:00:00Z", "2026-12-16T23:00:00", "2026-12-17T11:00:00Z", "2026-02-31T10:00:00Z"]) {
      assert.equal(simulate(candidate, withRows("daily_attendance_reminder_activation", { ...activation, activated_at })), false);
    }
    assert.equal(simulate(candidate, withRows("daily_attendance_reminder_activation", { ...activation,
      activated_at: "2026-12-16T23:59:59+01:00" })), true);
  }
});
