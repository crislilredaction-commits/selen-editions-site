import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";
const attendance = loadTypeScript("lib/server/dailyAttendance.ts", { crypto: {} });
const { sharedAttendanceSlotIsOpen, canCollectSharedSignature } = loadTypeScript(
  "lib/server/dailySharedAttendanceRules.ts", { "@/lib/server/dailyAttendance": attendance });
const slot = { mode:"presentiel",status:"open",slot_date:"2026-12-17",starts_at:"09:00:00",ends_at:"12:30:00" };

test("only today's in-person half-day while open, in Paris time", () => {
  for (const [iso, ok] of [
    ["2026-12-17T07:59:59Z",false], ["2026-12-17T08:00:00Z",true],
    ["2026-12-17T11:29:59Z",true], ["2026-12-17T11:30:00Z",false],
    ["2026-12-18T08:00:00Z",false],
  ]) assert.equal(sharedAttendanceSlotIsOpen(slot,new Date(iso)),ok);
  for (const override of [{mode:"distanciel_synchrone"},{status:"draft"},{status:"closed"},{status:"cancelled"},{starts_at:"malformed"}])
    assert.equal(sharedAttendanceSlotIsOpen({...slot,...override},new Date("2026-12-17T08:30:00Z")),false);
});
test("shared device does not reopen signed, decided or correction records", () => {
  assert.equal(canCollectSharedSignature(),true);
  assert.equal(canCollectSharedSignature({status:"pending"}),true);
  for(const record of [
    {status:"present"},{status:"absent"},{status:"excused"},{status:"pending",signed_at:"x"},
    {status:"pending",signature_storage_path:"proof"},{status:"pending",validated_at:"x"},
    {status:"pending",evidence_metadata:{late_review:{}}},{status:"pending",evidence_metadata:{late_attendance:true}},
  ]) assert.equal(canCollectSharedSignature(record),false);
});
