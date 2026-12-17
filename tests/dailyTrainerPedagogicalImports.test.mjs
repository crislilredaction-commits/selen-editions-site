import assert from "node:assert/strict";
import test from "node:test";
import { File } from "node:buffer";
import { webcrypto } from "node:crypto";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

const org = "of-fixture";
const session = "session-fixture";
const learner = "person-fixture";
const positioningPdf = new File(["%PDF-1.7\nFixture"], "positionnement.pdf", { type: "application/pdf" });
const slidesMime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const slides = new File([new Uint8Array([80, 75, 3, 4, 0])], "support.pptx", { type: slidesMime });
const unexpected = () => { throw new Error("Unexpected side effect"); };

async function submit({ kind, file = positioningPdf, enrolment = learner, assigned = true, status = "confirmed",
  sessionStatus = "ready", insertError = false, lookupError = false, resourceFormat = "", resourceContent = "" }) {
  const effects = [];
  const admin = {
    from(table) {
      if (table === "daily_documents") return {
        insert(row) {
          effects.push(["insert", row]);
          return { select: () => ({ single: async () => ({ data: insertError ? null : { id: "document-test" },
            error: insertError ? { message: "insertion failed" } : null }) }) };
        },
      };
      assert.equal(table, "daily_session_enrolments");
      const filters = {};
      return {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        async maybeSingle() {
          assert.deepEqual(filters, { organisation_id: org, session_id: session, id: enrolment });
          return { data: enrolment === learner && !lookupError ? { id: learner, learner_id: "learner-test", status } : null,
            error: lookupError ? { message: "read failed" } : null };
        },
      };
    },
    rpc: unexpected,
    storage: { from(bucket) {
      assert.equal(bucket, "documents");
      return {
        async upload(path, _bytes, options) { effects.push(["upload", path, options]); return { error: null }; },
        async remove(paths) { effects.push(["remove", paths]); return { error: null }; },
      };
    } },
  };
  const form = new Map(Object.entries({ kind, file, enrolment_id: enrolment, session_id: session, resource_format: resourceFormat, resource_content: resourceContent, title: "Exercice", available_from: "2026-12-17T09:00:00+01:00" }));
  const route = loadTypeScript("app/api/client/daily/trainer-session-workspace/route.ts", {
    "next/server": { NextResponse: { json: (body, options) => ({ status: options?.status ?? 200, body }) } },
    "@/lib/server/dailyResourceRelease": loadTypeScript("lib/server/dailyResourceRelease.ts"),
    "@/lib/dailyPedagogicalResource": loadTypeScript("lib/dailyPedagogicalResource.ts"),
    "@/lib/server/dailyTrainerPersonalSignature": { recordDailyTrainerPersonalSignature: unexpected },
    "@/lib/server/dailyEndEvaluationLifecycle": { refreshDailyEndEvaluationsChecklist: unexpected, tryEnsureDailyPosttrainingDocuments: unexpected },
    "@/lib/server/dailyAttendanceChecklist": { refreshDailyAttendanceChecklist: unexpected },
    "@/lib/server/dailyEndEvaluations": { activeDailyEnrolment: value => !["declined", "cancelled", "abandoned"].includes(value) },
    "@/lib/server/dailyTrainerWorkspaceContext": {
      getDailyTrainerWorkspaceContext: async () => ({ ok: true, admin, orgId: org, trainerId: "trainer-test", user: { id: "user-test" } }),
      getAssignedDailyTrainerSession: async (_context, id) => assigned && id === session ? { id, status: sessionStatus, formation_id: "training-test" } : null,
    },
  }, { File, crypto: webcrypto, Uint8Array });
  const reply = await route.POST({ formData: async () => form });
  return { reply, effects };
}

test("un positionnement importé reste une preuve individuelle, pas une ressource publiée", async () => {
  const { reply, effects } = await submit({ kind: "external_positioning" });
  assert.equal(reply.status, 200);
  assert.deepEqual(effects.map(x => x[0]), ["upload", "insert"]);
  const row = effects[1][1];
  assert.equal(row.document_type, "positioning_evidence");
  assert.equal(row.enrolment_id, learner);
  assert.equal(row.linked_object_id, learner);
  assert.equal(row.status, "active");
  assert.equal(row.published_at, null);
  assert.equal(row.metadata.available_from, null);
  assert.match(row.storage_path, /^daily\/of-fixture\/trainer\/trainer-test\/session-fixture\//);
});

test("PowerPoint est publié comme ressource de session, avec date de disponibilité préservée", async () => {
  const { reply, effects } = await submit({ kind: "resource", file: slides, enrolment: "" });
  assert.equal(reply.status, 200);
  const row = effects[1][1];
  assert.equal(row.document_type, "trainer_resource");
  assert.equal(row.linked_object_id, session);
  assert.equal(row.status, "published");
  assert.equal(row.metadata.available_from, "2026-12-17T08:00:00.000Z");
  assert.equal(row.mime_type, slidesMime);
});

test("un refus de périmètre, un échec de lecture ou un format inadéquat ne stocke rien", async () => {
  for (const [options, expected] of [
    [{ assigned: false }, 404], [{ enrolment: "" }, 400], [{ enrolment: "autre" }, 404],
    [{ status: "cancelled" }, 404], [{ lookupError: true }, 500], [{ sessionStatus: "archived" }, 400],
    [{ file: slides }, 400], [{ file: new File(["wrong"], "proof.pdf", { type: "application/pdf" }) }, 400],
    [{ kind: "resource", file: new File(["wrong"], "support.pptx", { type: slidesMime }) }, 400],
  ]) {
    const { reply, effects } = await submit({ kind: "external_positioning", ...options });
    assert.equal(reply.status, expected);
    assert.deepEqual(effects, []);
  }
});

test("un stockage sans enregistrement est nettoyé sans changer d’évaluation ni d’émargement", async () => {
  const { reply, effects } = await submit({ kind: "external_positioning", insertError: true });
  assert.equal(reply.status, 500);
  assert.deepEqual(effects.map(x => x[0]), ["upload", "insert", "remove"]);
  assert.equal(effects[2][1][0], effects[0][1]);
});

test("texte et lien HTTPS se publient comme ressources privées et téléchargeables", async () => {
  for (const [resourceFormat, resourceContent, next] of [
    ["link", "https://example.test/fiche", "resource_url"],
    ["text", "Consigne : lire puis noter ses questions.", "resource_text"],
  ]) {
    const { reply, effects } = await submit({ kind: "resource", resourceFormat, resourceContent, enrolment: "" });
    assert.equal(reply.status, 200);
    assert.equal(effects[1][1].metadata[next], resourceContent);
    assert.equal(effects[1][1].mime_type, "text/plain");
    assert.equal(effects[1][1].document_type, "trainer_resource");
  }
  for (const resourceContent of ["http://example.test", "lien incomplet", "https://alice:secret@example.test"]) {
    const { reply, effects } = await submit({ kind: "resource", resourceFormat: "link", resourceContent });
    assert.equal(reply.status, 400);
    assert.deepEqual(effects, []);
  }
});
