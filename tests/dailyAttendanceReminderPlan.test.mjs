import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

const links = loadTypeScript("lib/dailyAttendanceReminderLinks.ts");
const { previewDailyAttendanceReminder: plan } = loadTypeScript("lib/server/dailyAttendanceReminderPlan.ts", { "@/lib/dailyAttendanceReminderLinks": links });
const sessionId = "dede0000-1212-4242-a343-000000000001";
const portalToken = "fictitious_learner_portal_123456";
const scope = { organisationId: "of-demo", sessionId, slotId: "pm", notificationsPaused: false, slotState: "due", deliveryState: "not_reserved", identity: "verified" };
const learner = { ...scope, role: "learner", enrolmentId: "learner-a", portal: { token: portalToken,
  organisationId: scope.organisationId, sessionId, enrolmentId: "learner-a", usable: true },
  presence: { status: "pending", signedAt: null, reviewState: null } };
const trainer = { ...scope, role: "trainer", trainerId: "trainer-a", assigned: true, signature: "missing" };

test("un apprenant et un formateur vont chacun à leur espace d’émargement", () => {
  assert.equal(plan(learner).url, `https://www.selen-editions.fr/daily/portail/apprenant/${portalToken}/presence`);
  assert.equal(plan(trainer).url, `https://www.selen-editions.fr/client/daily/formateur/suivi-sessions?session=${sessionId}#signer-ma-presence`);
  assert.notDeepEqual([...plan(learner).reservationScope], [...plan(trainer).reservationScope]);
  assert.notDeepEqual([...plan(trainer).reservationScope], [...plan({...trainer, trainerId: "trainer-b"}).reservationScope]);
});

test("une signature déjà donnée, une absence ou une preuve en validation ne déclenche pas de relance", () => {
  for (const presence of [null, { ...learner.presence, status: "present" }, { ...learner.presence, status: "absent" },
    { ...learner.presence, status: "excused" }, { ...learner.presence, signedAt: "2026-12-16T08:00:00Z" },
    { ...learner.presence, reviewState: "awaiting_validation" }]) assert.equal(plan({ ...learner, presence }), null);
  assert.equal(plan({ ...trainer, signature: "signed" }), null);
  assert.equal(plan({ ...trainer, signature: "unknown" }), null);
  assert.equal(plan({ ...trainer, assigned: false }), null);
});

test("aucune destination ambiguë, hors périmètre, inactive ou construite avec une URL externe", () => {
  const cases = [null, { ...learner.portal, usable: false }, { ...learner.portal, organisationId: "autre-of" },
    { ...learner.portal, enrolmentId: "autre-apprenant" }, { ...learner.portal, sessionId: "autre-session" },
    { ...learner.portal, token: "//example.com" }];
  for (const portal of cases) assert.equal(plan({ ...learner, portal }), null);
  assert.equal(plan({ ...trainer, sessionId: "https://example.com" }), null);
  for (const identity of ["ambiguous", "unavailable"]) {
    assert.equal(plan({ ...learner, identity }), null);
    assert.equal(plan({ ...trainer, identity }), null);
  }
});

test("respecte la pause, les créneaux non dus et les relances déjà réservées", () => {
  for (const target of [learner, trainer]) {
    for (const change of [{ notificationsPaused: true }, { notificationsPaused: null },
      { slotState: "not_due" }, { slotState: "unknown" }, { deliveryState: "reserved" }, { deliveryState: "unknown" }]) {
      assert.equal(plan({ ...target, ...change }), null);
    }
  }
});

test("la navigation formateur ne remplace jamais une session refusée par une autre", () => {
  const sessions = [{id: "autre-session"}, {id: sessionId}];
  assert.equal(links.selectDailyTrainerSession(sessions, sessionId), sessionId);
  assert.equal(links.selectDailyTrainerSession(sessions, "non-affectée"), null);
  assert.equal(links.selectDailyTrainerSession(sessions, ""), sessions[0].id);
  const page = readFileSync("app/client/daily/formateur/suivi-sessions/page.tsx", "utf8");
  assert.match(page, /response.status === 401.*TRAINER_ATTENDANCE_ANCHOR/);
  assert.match(page, /client\/login\?next=\$\{encodeURIComponent\(next\)\}/);
  assert.match(page, /attendanceSection\.current\?\.scrollIntoView\(\)/);
});
