import assert from "node:assert/strict";
import test from "node:test";
import { heartbeatHealth } from "./operations-health-options";
import { observationEntry } from "./errors/observation-store";

test("unconfigured, missing, failed, partial and stale jobs never report healthy", () => {
  const now = new Date("2026-10-18T10:00:00Z");
  const row = { status: "OK", startedAt: now, finishedAt: now, lastSucceededAt: now };
  assert.equal(heartbeatHealth("operations", row, false, now), "NOT_CONFIGURED");
  assert.equal(heartbeatHealth("operations", null, true, now), "DEGRADED");
  assert.equal(heartbeatHealth("operations", { ...row, status: "FAILED" }, true, now), "DOWN");
  assert.equal(heartbeatHealth("operations", { ...row, status: "PARTIAL" }, true, now), "DEGRADED");
  assert.equal(heartbeatHealth("operations", { ...row, status: "RUNNING", startedAt: new Date(now.valueOf() - 700000) }, true, now), "DOWN");
  assert.equal(heartbeatHealth("operations", { ...row, lastSucceededAt: new Date(now.valueOf() - 700000) }, true, now), "DEGRADED");
  assert.equal(heartbeatHealth("operations", { ...row, lastSucceededAt: new Date(now.valueOf() + 1000) }, true, now), "DEGRADED");
  assert.equal(heartbeatHealth("operations", row, true, now), "OK");
});

test("persistent observations project safe fields only and retain stable grouping data", () => {
  const input = { createdAt: new Date().toISOString(), module: "payment" as const, success: false, provider: "zarinpal", code: "PAY_502", message: "درگاه در دسترس نیست", traceId: "test-trace", errorGroupId: "test-group", errorSignature: "timeout", severity: "HIGH" as const,
    rootCauseTag: "NETWORK_ISSUE" as const, affectedRestaurantIds: ["foreign"], occurrenceCount: 20, restaurantId: "owned", stack: "secret-stack", details: { password: "secret-password" } };
  const error = observationEntry("ERROR", input);
  const json = JSON.stringify(error);
  assert.equal(error.restaurantId, "owned");
  for (const secret of ["secret-stack", "secret-password", "foreign"]) assert.equal(json.includes(secret), false);
  assert.notEqual(error.id, observationEntry("ERROR", input).id);
  assert.deepEqual(observationEntry("SIGNAL", input).payload, { createdAt: input.createdAt, module: "payment", provider: "zarinpal", restaurantId: "owned", traceId: "test-trace", success: false });
});
