import test from "node:test";
import assert from "node:assert/strict";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

async function simulate({ assigned = true, incomplete = false } = {}) {
  const calls = [];
  const fixtures = {
    daily_attendance_slots: [{ id: "slot-a" }, { id: "slot-b" }],
    daily_session_enrolments: [{ id: "one" }, { id: "two" }],
    daily_attendance_records: [{ slot_id: "slot-a", enrolment_id: "one", status: "present", signed_at: "2026-12-16" },
      { slot_id: "slot-a", enrolment_id: "three", status: "present", signed_at: "2026-12-16" },
      { slot_id: "slot-b", enrolment_id: "two", status: "pending", signed_at: null }],
    daily_documents: [{ metadata: { trainer_profile_id: "trainer-a", slot_id: "slot-a" } },
      { metadata: { trainer_profile_id: "trainer-else", slot_id: "slot-b" } }],
  };
  const admin = { from(table) {
    const filters = {};
    return {
      select(_fields, options) { assert.equal(options.count, "exact"); return this; },
      eq(key, value) { filters[key] = value; return this; },
      neq() { return this; }, contains() { return this; }, in() { return this; },
      then(resolve) {
        assert.equal(filters.organisation_id, "org-a");
        assert.equal(filters.session_id, "session-a");
        calls.push(table);
        const data = fixtures[table];
        resolve({ data, count: data.length + (incomplete ? 1 : 0), error: null });
      },
    };
  } };
  const route = loadTypeScript("app/api/client/daily/trainer-attendance-progress/route.ts", {
    "next/server": { NextResponse: { json: (body, options) => ({ status: options?.status ?? 200, body }) } },
    "@/lib/server/dailyTrainerWorkspaceContext": {
      getDailyTrainerWorkspaceContext: async () => ({ ok: true, admin, orgId: "org-a", trainerId: "trainer-a" }),
      getAssignedDailyTrainerSession: async (_context, id) => assigned && id === "session-a" ? { id } : null,
    },
  });
  const reply = await route.GET({ url: "https://selen.test?session_id=session-a" });
  return { reply, calls };
}
test("carte en cours : agrégats exacts sans données nominatives et sans compter l’autre formateur", async () => {
  const { reply } = await simulate();
  assert.equal(reply.status, 200);
  assert.deepEqual({ ...reply.body }, { trainerSigned: 1, trainerExpected: 2, learnerSigned: 1, learnerExpected: 4 });
});
test("carte en cours : affectation et lecture complète obligatoires", async () => {
  const denied = await simulate({ assigned: false });
  assert.equal(denied.reply.status, 404);
  assert.deepEqual(denied.calls, []);
  const incomplete = await simulate({ incomplete: true });
  assert.equal(incomplete.reply.status, 503);
});
