import test from "node:test";
import assert from "node:assert/strict";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

async function run({ assigned = true, readError = false } = {}) {
  const calls = [];
  const admin = { from(table) {
    const filters = {};
    const mock = {
      select(fields) { assert.doesNotMatch(fields, /notes|score|answers/); return this; },
      eq(key, value) { filters[key] = value; return this; },
      not() { return this; },
      then(resolve) {
        assert.deepEqual(filters, { organisation_id: "org-fixture", session_id: "session-fixture" });
        calls.push(table);
        const data = table === "daily_session_enrolments" ? [{ id: "one" }, { id: "two" }, { id: "three" }] :
          table === "daily_learning_assessment_responses" ? [{ enrolment_id: "one", submitted_at: "2026-12-16" }, { enrolment_id: "outside", submitted_at: "2026-12-16" }] :
          [{ enrolment_id: "one", outcome: "achieved", assessed_at: "2026-12-16" }, { enrolment_id: "two", outcome: "not_achieved", assessed_at: "2026-12-16" }, { enrolment_id: "three", outcome: "pending", assessed_at: null }];
        resolve({ data: readError ? null : data, error: readError ? new Error("private") : null });
      },
    };
    return mock;
  } };
  const route = loadTypeScript("app/api/client/daily/trainer-evaluation-progress/route.ts", {
    "next/server": { NextResponse: { json: (body, options) => ({ status: options?.status ?? 200, body }) } },
    "@/lib/server/dailyTrainerWorkspaceContext": {
      getDailyTrainerWorkspaceContext: async () => ({ ok: true, admin, orgId: "org-fixture" }),
      getAssignedDailyTrainerSession: async (_context, id) => assigned && id === "session-fixture" ? { id } : null,
    },
  });
  const reply = await route.GET({ url: "https://selen.test?session_id=session-fixture" });
  return { reply, calls };
}
test("suivi des évaluations : soumission ou résultat final, sans doublon ni réponse privée", async () => {
  const { reply } = await run();
  assert.equal(reply.status, 200);
  assert.deepEqual([...reply.body.completed_enrolment_ids], ["one", "two"]);
});
test("suivi des évaluations : aucune lecture en dehors des affectations", async () => {
  const { reply, calls } = await run({ assigned: false });
  assert.equal(reply.status, 404);
  assert.deepEqual(calls, []);
});
test("suivi des évaluations : panne de lecture signalée, pas de faux zéro", async () => {
  const { reply } = await run({ readError: true });
  assert.equal(reply.status, 503);
  assert.equal(reply.body.completed_enrolment_ids, undefined);
});
