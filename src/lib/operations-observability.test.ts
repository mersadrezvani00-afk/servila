import assert from "node:assert/strict";
import test from "node:test";
import { intelligenceGroups } from "./operations-intelligence";
import type { SanitizedErrorLog } from "./errors/error-logger";

function error(traceId: string, minute: number): SanitizedErrorLog {
  return {
    code: "PAY_502", message: "درگاه در دسترس نیست", module: "payment", severity: "HIGH",
    createdAt: new Date(Date.UTC(2026, 9, 19, 0, minute)).toISOString(), traceId,
    errorGroupId: "PAY_502_TIMEOUT", errorSignature: "PAY_502|timeout", rootCauseTag: "NETWORK_ISSUE",
    occurrenceCount: 1, affectedRestaurantIds: [],
  };
}

test("shared error groups expose the most recent trace first, including a repeated trace", () => {
  const logs = [error("second", 2), error("first", 1), error("first", 3)];
  const [group] = intelligenceGroups(logs);
  assert.equal(group.count, 3);
  assert.equal(group.traceIds[0], "first");
  assert.deepEqual(group.traceIds, ["first", "second"]);
  assert.equal(group.lastOccurrence, logs[2].createdAt);
});

test("shared error group trace history is bounded without discarding the newest trace", () => {
  const [group] = intelligenceGroups(Array.from({ length: 60 }, (_, minute) => error(`trace-${minute}`, minute)));
  assert.equal(group.traceIds.length, 50);
  assert.equal(group.traceIds[0], "trace-59");
  assert.equal(group.traceIds.at(-1), "trace-10");
});
