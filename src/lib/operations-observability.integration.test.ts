import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { prisma } from "./prisma";
import { AppError, logAppError } from "./errors";
import { recordOperationalSuccess } from "./errors/error-logger";
import { flushObservations } from "./errors/observation-store";
import { getPersistentAlertSnapshot, getPersistentErrorSnapshot, resolvePersistentAlert } from "./operations-observability";
import { withOperationalHeartbeat, getOperationsHealth } from "./operations-health";

test("durable observability: independent clients, restart-safe resolution and fail-safe monitoring", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.port, "15432"); assert.equal(url.pathname, "/qr_customer_insights_test");
  const marker = `operations-${randomUUID()}`, oldStorage = process.env.OBSERVABILITY_STORAGE;
  process.env.OBSERVABILITY_STORAGE = "postgres";
  const observer = new PrismaClient(); let actorId = "";
  try {
    const actor = await prisma.user.create({ data: { email: `${marker}@example.invalid`, role: "SUPER_ADMIN" } }); actorId = actor.id;
    await t.test("sanitized errors and success/failure signals survive outside process memory", async () => {
      for (let i = 0; i < 5; i++) logAppError(new AppError({ code: "PAY_502", message: "اختلال آزمایشی امن", module: "payment", severity: "HIGH", status: 502 }, { context: { restaurantId: marker }, details: { token: "must-not-persist" } }), marker);
      recordOperationalSuccess("payment", "zarinpal", { traceId: marker, restaurantId: marker });
      await flushObservations(10000);
      const saved = await observer.operationalObservation.findMany({ where: { traceId: marker, kind: "ERROR" } });
      assert.equal(saved.length, 5); assert.equal(JSON.stringify(saved, (_, value) => typeof value === "bigint" ? value.toString() : value).includes("must-not-persist"), false);
      // Drop legacy local stores: shared queries still return persisted events.
      const g = globalThis as unknown as Record<string, unknown>;
      g.__menuPilotErrorLogs = []; g.__menuPilotErrorGroups = new Map(); g.__menuPilotOperationalSignals = [];
      const snapshot = await getPersistentErrorSnapshot();
      assert.equal(snapshot.observationSource.storage, "postgres");
      assert.equal(snapshot.errors.find(row => row.traceId === marker)?.count, 5);
      assert(snapshot.errorGroups.some(group => group.affectedRestaurantIds.includes(marker) && group.count === 5));
      assert(snapshot.moduleHealth.payment.errorRate > 0);
    });
    await t.test("resolved incidents persist across clients, re-open only on newer observations and remain in history", async () => {
      const snapshot = await getPersistentAlertSnapshot();
      const alert = snapshot.alerts.find(row => row.id === "payment-pay-502-spike"); assert(alert);
      assert.equal(await resolvePersistentAlert(alert.id, actorId), true);
      const row = await observer.operationalAlert.findUniqueOrThrow({ where: { id: alert.id } }); assert.equal(row.resolvedBy, actorId);
      assert.equal((await getPersistentAlertSnapshot()).alerts.find(value => value.id === alert.id)?.resolutionStatus, "RESOLVED");
      logAppError(new AppError({ code: "PAY_502", message: "رویداد جدید", module: "payment", severity: "HIGH", status: 502 }, { context: { restaurantId: marker } }), marker);
      await flushObservations(10000);
      assert.equal((await getPersistentAlertSnapshot()).alerts.find(value => value.id === alert.id)?.resolutionStatus, "OPEN");
      const later = new Date(Date.now() + 20 * 60_000);
      assert((await getPersistentAlertSnapshot(later)).alerts.some(value => value.id === alert.id));
    });
    await t.test("heartbeat failure cannot hide a failed job and stale completion cannot overwrite a newer run", async () => {
      await assert.rejects(() => withOperationalHeartbeat("operations", async () => { throw new Error("synthetic"); }));
      assert.equal((await prisma.operationalHeartbeat.findUniqueOrThrow({ where: { name: "operations" } })).status, "FAILED");
      let release!: () => void;
      let started!: () => void; const hasStarted = new Promise<void>(resolve => { started = resolve; });
      const gate = new Promise<void>(resolve => { release = resolve; });
      const older = withOperationalHeartbeat("operations", async () => { started(); await gate; return "older"; });
      await hasStarted;
      await withOperationalHeartbeat("operations", async () => "newer");
      const newer = await observer.operationalHeartbeat.findUniqueOrThrow({ where: { name: "operations" } });
      release(); await older;
      assert.deepEqual(await observer.operationalHeartbeat.findUniqueOrThrow({ where: { name: "operations" } }), newer);
    });
    await t.test("probe results distinguish missing Redis/configuration from a successful DB probe", async () => {
      const redis = process.env.REDIS_URL, secret = process.env.OPERATIONS_CRON_SECRET;
      process.env.REDIS_URL = ""; delete process.env.OPERATIONS_CRON_SECRET;
      try {
        const health = await getOperationsHealth(); assert.equal(health.database.status, "OK"); assert.equal(health.redis.status, "NOT_CONFIGURED");
        assert.equal(health.jobs.find(job => job.name === "operations")?.status, "NOT_CONFIGURED"); assert.notEqual(health.status, "OK");
      } finally { if (redis === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = redis; if (secret !== undefined) process.env.OPERATIONS_CRON_SECRET = secret; }
    });
    await t.test("memory-only mode is visibly degraded and refuses fake durable resolutions", async () => {
      process.env.OBSERVABILITY_STORAGE = "memory";
      assert.equal((await getPersistentErrorSnapshot()).observationSource.available, false);
      assert.equal(await resolvePersistentAlert("payment-pay-502-spike", actorId), false);
    });
  } finally {
    await flushObservations(10000);
    await prisma.auditLog.deleteMany({ where: { actorUserId: actorId } });
    await prisma.operationalObservation.deleteMany({ where: { traceId: marker } });
    await prisma.operationalAlert.deleteMany({ where: { payload: { path: ["affectedRestaurantIds"], array_contains: marker } } });
    await prisma.operationalHeartbeat.deleteMany({ where: { name: "operations" } });
    if (actorId) await prisma.user.deleteMany({ where: { id: actorId } });
    if (oldStorage === undefined) delete process.env.OBSERVABILITY_STORAGE; else process.env.OBSERVABILITY_STORAGE = oldStorage;
    await observer.$disconnect(); await prisma.$disconnect();
  }
});
