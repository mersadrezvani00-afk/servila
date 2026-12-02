import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { retryTableSessionTransaction, startOrTouchTableSession, TABLE_SESSION_TRANSACTION_ATTEMPTS } from "./table-sessions";

const conflict = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError("synthetic conflict", { code, clientVersion: "test", meta });

test("session transaction returns successful shared session without replay", async () => {
  let calls = 0;
  const value = { sessionId: "shared-session" };
  assert.equal(await retryTableSessionTransaction(async () => { calls++; return value; }), value);
  assert.equal(calls, 1);
});

test("creation and renewal serialization conflicts restart the entire operation", async () => {
  for (const label of ["create", "renew"]) {
    const snapshots: number[] = [];
    const value = await retryTableSessionTransaction(async () => {
      snapshots.push(snapshots.length + 1);
      if (snapshots.length < 3) throw conflict("P2034");
      return label;
    });
    assert.equal(value, label);
    assert.deepEqual(snapshots, [1, 2, 3]);
  }
});

test("the active-table unique-index collision is retried outside the transaction", async () => {
  for (const meta of [{ modelName: "TableSession", target: ["tableId"] }, { target: "table_sessions_one_active_per_table_idx" }]) {
    let calls = 0;
    assert.equal(await retryTableSessionTransaction(async () => {
      if (++calls === 1) throw conflict("P2002", meta);
      return "winning-session";
    }), "winning-session");
    assert.equal(calls, 2);
  }
});

test("domain, connection and unrelated unique errors are never replayed", async () => {
  for (const error of [new Error("invalid/inactive table"), conflict("P2028"), conflict("P2002", { modelName: "User", target: ["email"] }), conflict("P2002", { modelName: "OtherModel", target: ["tableId"] }), { code: "P2034" }]) {
    let calls = 0;
    await assert.rejects(retryTableSessionTransaction(async () => { calls++; throw error; }), e => e === error);
    assert.equal(calls, 1);
  }
});

test("persistent conflicts stop at the bounded attempt budget and preserve the error", async () => {
  let calls = 0;
  const error = conflict("P2034");
  await assert.rejects(retryTableSessionTransaction(async () => { calls++; throw error; }), e => e === error);
  assert.equal(calls, TABLE_SESSION_TRANSACTION_ATTEMPTS);
});

test("a failed session insert does not query the aborted transaction", async () => {
  let reads = 0;
  const error = conflict("P2002", { modelName: "TableSession", target: ["tableId"] });
  const tx = { tableSession: {
    updateMany: async () => ({ count: 0 }),
    findFirst: async () => { reads++; return null; },
    create: async () => { throw error; },
  } } as unknown as Parameters<typeof startOrTouchTableSession>[0];
  await assert.rejects(startOrTouchTableSession(tx, "tenant-a", "table-a"), e => e === error);
  assert.equal(reads, 1, "only the initial lookup is allowed; collision recovery needs a new transaction");
});
