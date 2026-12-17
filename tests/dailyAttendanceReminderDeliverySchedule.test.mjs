import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/deliver-approved-daily-attendance-reminders.sh", import.meta.url));
const workflow = fileURLToPath(new URL("../.github/workflows/daily-attendance-reminder-delivery.yml", import.meta.url));
const key = "test-delivery-secret-never-used-outside-tests";
const ok = { state: "ok", accepted: 0, uncertain: 0, receiptFailure: 0, skipped: 2 };

function run({ enabled = "true", secret = key, code = "200", reply = JSON.stringify(ok), fail = false } = {}) {
  const temp = mkdtempSync(join(tmpdir(), "selen-delivery-schedule-"));
  const seen = join(temp, "seen");
  try {
    writeFileSync(join(temp, "curl"), `#!/usr/bin/env bash
set -euo pipefail
out=''
printf '%s\\n' "$*" >> "$SEEN"
while (( $# )); do
  case "$1" in
    --output) out="$2"; shift ;;
    --retry|--location|*attendance-reminder-previews*) exit 42 ;;
  esac
  shift
done
read -r line
[[ "$line" == "Authorization: Bearer $SELEN_ATTENDANCE_DELIVERY_WORKER_SECRET" ]]
[[ "$FAIL" != yes ]] || exit 28
printf '%s' "$REPLY" > "$out"
printf '%s' "$CODE"
`, { mode: 0o700 });
    const child = spawnSync("bash", [script], { encoding: "utf8", env: {
      PATH: temp + ":/usr/bin:/bin", SEEN: seen, REPLY: reply, CODE: code, FAIL: fail ? "yes" : "no",
      SELEN_ATTENDANCE_DELIVERY_SCHEDULE_ENABLED: enabled, SELEN_ATTENDANCE_DELIVERY_WORKER_SECRET: secret,
    }});
    assert.ifError(child.error);
    return { status: child.status, output: child.stdout + child.stderr, calls: existsSync(seen) ? readFileSync(seen, "utf8").trim().split("\n") : [] };
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

test("the schedule is separate, restricted to default branch and off unless explicitly enabled", () => {
  const y = readFileSync(workflow, "utf8");
  assert.match(y, /cron: "21,51 \* \* \* \*"/);
  assert.match(y, /github\.ref_name == github\.event\.repository\.default_branch && vars\.SELEN_ATTENDANCE_DELIVERY_SCHEDULE_ENABLED == 'true'/);
  assert.match(y, /secrets\.SELEN_ATTENDANCE_DELIVERY_WORKER_SECRET/);
  assert.doesNotMatch(y, /PREVIEW_WORKER_SECRET|RESEND_API_KEY|persist-credentials: true/);
  const off = run({ enabled: "" });
  assert.equal(off.status, 0); assert.deepEqual(off.calls, []);
  const invalid = run({ secret: "short" });
  assert.equal(invalid.status, 1); assert.deepEqual(invalid.calls, []);
});

test("one POST to the approval-gated delivery worker, only aggregate counts in logs", () => {
  const r = run({ reply: JSON.stringify({ ...ok, address: "private@example.test" }) });
  assert.equal(r.status, 0, r.output);
  assert.equal(r.calls.length, 1);
  assert.match(r.calls[0], /--request POST .* https:\/\/www\.selen-editions\.fr\/api\/internal\/daily\/attendance-reminder-delivery$/);
  for (const str of [key, "private@example.test"]) assert.ok(!r.output.includes(str));
});

for (const [label, fixture] of Object.entries({
  disabledWorker: { code: "404", reply: "private@example.test" },
  inactive: { reply: JSON.stringify({ ...ok, state: "inactive" }) },
  invalidResponse: { reply: "private@example.test" },
  batchedResponse: { reply: JSON.stringify(ok) + "\n" + JSON.stringify(ok) },
  dbUnavailable: { code: "503" },
  timeout: { fail: true },
  uncertain: { reply: JSON.stringify({ ...ok, uncertain: 1 }) },
  receiptFailure: { reply: JSON.stringify({ ...ok, receiptFailure: 1 }) },
})) test(label + ": fails visibly without retry or private output", () => {
  const r = run(fixture);
  assert.equal(r.status, 1, r.output); assert.equal(r.calls.length, 1);
  for (const str of [key, "private@example.test"]) assert.ok(!r.output.includes(str));
});
