import assert from "node:assert/strict";
import test from "node:test";
import { createHash, timingSafeEqual } from "node:crypto";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
const urls = loadTypeScript("lib/dailyAttendanceReminderLinks.ts");
const handoff = loadTypeScript("lib/server/dailyAttendanceReminderHandoff.ts", {
  "node:crypto": { createHash, timingSafeEqual },
  "@/lib/server/dailyAttendanceReminderReader": { readDailyAttendanceReminderSimulation: admin => admin.eligible },
}, { Buffer });
const { prepareSelenAttendanceReminder: prepare, deliverReviewedSelenAttendanceReminder: deliver } =
  loadTypeScript("lib/server/dailyAttendanceReminderTransport.ts", {
    "@/lib/dailyAttendanceReminderLinks": urls, "@/lib/server/dailyAttendanceReminderHandoff": handoff,
  });

const sessionId = "10000000-0000-4000-8000-000000000001";
const profile = { configuredFrom: "hello@selen-editions.fr", verifiedEmail: " Fictif@EXAMPLE.INVALID ",
  trainingTitle: "Atelier <photo>", slotLabel: "18 décembre : 14 h à 17 h", destination: { role: "trainer", sessionId } };
const review = prepare(profile);
const target = { role: "trainer", organisationId: "of", sessionId, slotId: "slot", trainerId: "trainer" };
const verified = { email: "fictif@example.invalid" };
const base = { target, verified, review, configuredFrom: profile.configuredFrom,
  ownerApprovedDigest: handoff.dailyAttendanceReminderReviewDigest(target, review), now: 1 };

test("trainer and learner previews use only their official links, with safe HTML and no fallback sender", () => {
  assert.equal(review.to, "fictif@example.invalid");
  assert.match(review.text, /suivi-sessions\?session=.*#signer-ma-presence/);
  assert.match(review.html, /Atelier &lt;photo&gt;/);
  assert.doesNotMatch(review.html, /<photo>/);
  const learner = prepare({ ...profile, destination: { role: "learner", portalToken: "fake_token_test_1234" } });
  assert.match(learner.text, /https:\/\/www.selen-editions.fr\/daily\/portail\/apprenant\/fake_token_test_1234\/presence/);
  for (const change of [{ configuredFrom: undefined }, { configuredFrom: "fallback@gmail.com" },
    { verifiedEmail: "bad@example.invalid,other@example.invalid" },
    { destination: { role: "learner", portalToken: "https://example.invalid/leak" } }]) {
    assert.equal(prepare({ ...profile, ...change }), null);
  }
});

test("no mock delivery without an exact approval, current eligibility, Selen sender and reservation", async () => {
  let claims = 0, calls = 0;
  const admin = { eligible: true, rpc: async () => ({ data: ++claims === 1, error: null }) };
  const provider = { send: async (message, options) => {
    calls++;
    assert.deepEqual({ ...message }, { ...review, replyTo: "hello@selen-editions.fr" });
    assert.match(options.idempotencyKey, /^daily-attendance-v1-[0-9a-f]{64}$/);
    return { data: { id: "fake-provider-id" } };
  }};
  for (const change of [{ ownerApprovedDigest: undefined }, { configuredFrom: "fallback@gmail.com" },
    { review: { ...review, text: review.text + " Changement." } }, { admin: { ...admin, eligible: false } }]) {
    assert.equal((await deliver({ ...base, admin, ...change }, provider)).outcome, "not_sent");
  }
  assert.equal((await deliver({ ...base, admin }, null)).outcome, "not_sent");
  assert.equal(calls, 0); assert.equal(claims, 0);
  assert.equal((await deliver({ ...base, admin }, provider)).outcome, "accepted");
  assert.equal((await deliver({ ...base, admin }, provider)).outcome, "not_sent");
  assert.equal(calls, 1);
});

test("a timeout after provider acceptance is uncertain and never retried", async () => {
  let claimed = false, calls = 0;
  const admin = { eligible: true, rpc: async () => { const data = !claimed; claimed = true; return { data, error: null }; } };
  const provider = { send: async () => { calls++; throw Error("simulated network timeout"); } };
  assert.equal((await deliver({ ...base, admin }, provider)).outcome, "uncertain");
  assert.equal((await deliver({ ...base, admin }, provider)).outcome, "not_sent");
  assert.equal(calls, 1);
});
