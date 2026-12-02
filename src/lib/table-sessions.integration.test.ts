import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { retryTableSessionTransaction, startOrTouchTableSession, TABLE_SESSION_TIMEOUT_MINUTES } from "./table-sessions";

test("independent phones share one session; expiry, active-table and tenant boundaries hold", { skip: process.env.TABLE_SESSION_DB_TESTS !== "1" }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55432");
  assert.equal(url.pathname, "/mizino_loadtest", "Never run these fixtures against an existing project database");
  const db = new PrismaClient();
  const marker = `table-session-test-${randomUUID()}`;
  const ids: string[] = [];
  const now = new Date();
  try {
    const identity = await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    assert.equal(identity[0].db, "mizino_loadtest");
    const a = await db.restaurant.create({ data: { name: marker, slug: `${marker}-a`, paymentMode: "CASH_ONLY" } }); ids.push(a.id);
    const b = await db.restaurant.create({ data: { name: marker, slug: `${marker}-b`, paymentMode: "CASH_ONLY" } }); ids.push(b.id);
    const table = await db.table.create({ data: { restaurantId: a.id, name: "synthetic shared table", code: "test-shared" } });
    const foreign = await db.table.create({ data: { restaurantId: b.id, name: "synthetic foreign table", code: "test-foreign" } });
    const disabled = await db.table.create({ data: { restaurantId: a.id, name: "synthetic disabled table", code: "test-disabled", status: "DISABLED" } });
    const open = (restaurantId: string, publicToken: string, clock?: Date) => retryTableSessionTransaction(() => db.$transaction(async tx => {
      // This mirrors the public-page callback: the tenant/token check is replayed too.
      const found = await tx.table.findFirst({ where: { restaurantId, publicToken, status: "ACTIVE" }, select: { id: true } });
      if (!found) return null;
      return startOrTouchTableSession(tx, restaurantId, found.id, clock);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));

    for (const count of [5, 10]) {
      await t.test(`${count} simultaneous first opens and ${count} renewals retain one shared ID`, async () => {
        await db.tableSession.deleteMany({ where: { restaurantId: a.id, tableId: table.id } });
        const created = await Promise.all(Array.from({ length: count }, () => open(a.id, table.publicToken)));
        assert(created.every(Boolean));
        assert.equal(new Set(created.map(s => s!.id)).size, 1);
        const id = created[0]!.id;
        const first = await db.tableSession.findUniqueOrThrow({ where: { id } });
        await new Promise(resolve => setTimeout(resolve, 25));
        const renewed = await Promise.all(Array.from({ length: count }, () => open(a.id, table.publicToken)));
        assert(renewed.every(s => s?.id === id));
        const active = await db.tableSession.findMany({ where: { restaurantId: a.id, tableId: table.id, status: "ACTIVE" } });
        assert.equal(active.length, 1);
        assert.equal(active[0].startedAt.valueOf(), first.startedAt.valueOf());
        assert(active[0].lastActivityAt > first.lastActivityAt);
      });
    }

    await t.test("foreign, disabled and unknown tokens cannot create or touch a session", async () => {
      const before = await db.tableSession.findMany({ where: { restaurantId: { in: ids } } });
      assert.equal(await open(a.id, foreign.publicToken), null);
      assert.equal(await open(b.id, table.publicToken), null);
      assert.equal(await open(a.id, disabled.publicToken), null);
      assert.equal(await open(a.id, "unknown-synthetic-token"), null);
      assert.deepEqual(await db.tableSession.findMany({ where: { restaurantId: { in: ids } } }), before);
    });

    await t.test("expiry closes only this tenant's sessions; simultaneous reopen shares one new ID", async () => {
      const old = new Date(now.valueOf() - (TABLE_SESSION_TIMEOUT_MINUTES + 1) * 60_000);
      await db.tableSession.updateMany({ where: { restaurantId: a.id, tableId: table.id }, data: { lastActivityAt: old } });
      const expired = await db.tableSession.findFirstOrThrow({ where: { restaurantId: a.id, tableId: table.id, status: "ACTIVE" } });
      const other = await db.tableSession.create({ data: { restaurantId: b.id, tableId: foreign.id, lastActivityAt: old } });
      const reopened = await Promise.all(Array.from({ length: 10 }, () => open(a.id, table.publicToken)));
      assert.equal(new Set(reopened.map(s => s!.id)).size, 1);
      assert.notEqual(reopened[0]!.id, expired.id);
      assert.equal((await db.tableSession.findUniqueOrThrow({ where: { id: expired.id } })).status, "CLOSED");
      assert.deepEqual(await db.tableSession.findUniqueOrThrow({ where: { id: other.id } }), other);
    });

    await t.test("a session exactly at the timeout boundary remains active", async () => {
      const current = await db.tableSession.findFirstOrThrow({ where: { restaurantId: a.id, tableId: table.id, status: "ACTIVE" } });
      const boundary = new Date(now.valueOf() - TABLE_SESSION_TIMEOUT_MINUTES * 60_000);
      await db.tableSession.update({ where: { id: current.id }, data: { lastActivityAt: boundary } });
      assert.equal((await open(a.id, table.publicToken, now))?.id, current.id);
    });
  } finally {
    if (ids.length) await db.restaurant.deleteMany({ where: { id: { in: ids }, slug: { startsWith: marker } } });
    await db.$disconnect();
  }
});
