import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDailyQualityReport, dailyQualityReportRow } from "../lib/server/dailyQualityReport.mjs";

test("rejects malformed, oversized and forged types", () => {
  for (const body of [null, [], {kind:"corrective_action",title:"A",message:"B"}, {kind:"incident",title:"  ",message:"B"}, {kind:"remark",title:"A",message:"B".repeat(4001)}]) {
    assert.equal(parseDailyQualityReport(body), null);
  }
});
test("derives assignment, actor and Paris day from trusted context", () => {
  const report = parseDailyQualityReport({kind:"remark",title:"  Essai ",message:" Test ",organisation_id:"forged",status:"closed"});
  const row = dailyQualityReportRow({session:{id:"session-fixture",organisation_id:"of-fixture"},actor:{role:"of",id:"actor-fixture"},report,now:new Date("2026-07-14T22:30:00Z")});
  assert.equal(row.session_id,"session-fixture");
  assert.equal(row.organisation_id,"of-fixture");
  assert.equal(row.source_id,"actor-fixture");
  assert.equal(row.event_date,"2026-07-15");
  assert.equal(row.category,"improvement");
  assert.equal(row.status,"open");
  assert.equal(row.observation,"Test");
});
test("fails closed without verified subject", () => {
  assert.equal(dailyQualityReportRow({session:{id:"fixture",organisation_id:"fixture"},actor:{role:"admin"},report:{kind:"incident"}}), null);
});
