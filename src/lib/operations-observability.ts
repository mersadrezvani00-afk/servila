import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getAlertSnapshot, type SystemAlert } from "./alerting";
import { getOperationalSignals, getSanitizedErrorLogs } from "./errors/error-logger";
import { getErrorIntelligenceSnapshot, getGroupedErrorLogs } from "./errors/error-log-query";
import { loadObservations } from "./errors/observation-store";
import type { ObservationSource } from "./operations-types";
import { intelligenceGroups } from "./operations-intelligence";

export type { ObservationSource } from "./operations-types";
export { intelligenceGroups } from "./operations-intelligence";
export async function readOperationalData(now = new Date()) {
  try {
    const data = await loadObservations(now);
    if (data) return { ...data, source: { storage: "postgres", available: true, truncated: data.truncated, historyDays: 30 } as ObservationSource };
  } catch { /* A database outage is an explicit degraded read, not an empty OK. */ }
  return { logs: getSanitizedErrorLogs(), signals: getOperationalSignals(), source: { storage: "memory", available: false, truncated: false, historyDays: 0 } as ObservationSource };
}

export async function getPersistentErrorSnapshot(now = new Date()) {
  const { logs, signals, source } = await readOperationalData(now);
  const snapshot = getErrorIntelligenceSnapshot({ logs, signals, groups: intelligenceGroups(logs), now });
  if (!source.available || source.truncated) {
    for (const health of Object.values(snapshot.moduleHealth)) if (health.status === "OK") health.status = "DEGRADED";
    for (const health of snapshot.providerHealth) if (health.status === "OK") health.status = "DEGRADED";
  }
  return { errors: getGroupedErrorLogs(logs), ...snapshot, observationSource: source };
}

async function lockAlerts(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('mizino:platform-alerts'))::text`;
}

export async function getPersistentAlertSnapshot(now = new Date()) {
  const data = await readOperationalData(now);
  const calculated = getAlertSnapshot(now, data);
  if (!data.source.available) return { ...calculated, observationSource: data.source };
  try {
    const records = await prisma.$transaction(async tx => {
      await lockAlerts(tx);
      for (const alert of calculated.alerts) {
        const payload = JSON.parse(JSON.stringify(alert)) as Prisma.InputJsonValue;
        const sequence = BigInt(alert.observationSequence ?? "0");
        const existing = await tx.operationalAlert.findUnique({ where: { id: alert.id } });
        if (existing && existing.lastSequence > sequence) continue;
        await tx.operationalAlert.upsert({ where: { id: alert.id },
          create: { id: alert.id, payload, lastSequence: sequence, firstSeenAt: new Date(alert.firstSeenAt), lastSeenAt: new Date(alert.lastSeenAt) },
          update: { payload, lastSequence: sequence, lastSeenAt: new Date(alert.lastSeenAt) } });
      }
      return tx.operationalAlert.findMany({ orderBy: { lastSeenAt: "desc" }, take: 500 });
    });
    const alerts: SystemAlert[] = records.map(record => ({ ...(record.payload as unknown as SystemAlert), firstSeenAt: record.firstSeenAt.toISOString(), lastSeenAt: record.lastSeenAt.toISOString(),
      resolutionStatus: record.resolvedAt && record.lastSequence <= record.resolvedSequence ? "RESOLVED" : "OPEN",
      resolvedAt: record.resolvedAt && record.lastSequence <= record.resolvedSequence ? record.resolvedAt.toISOString() : undefined }));
    return { ...calculated, alerts, openCount: alerts.filter(a => a.resolutionStatus === "OPEN").length,
      openCriticalCount: alerts.filter(a => a.resolutionStatus === "OPEN" && a.severity === "CRITICAL").length, observationSource: data.source };
  } catch {
    return { ...calculated, observationSource: { ...data.source, available: false } };
  }
}

export async function resolvePersistentAlert(alertId: string, actorUserId: string, now = new Date()) {
  if (!actorUserId || !alertId || alertId.length > 120) return false;
  // Do not pretend that a local resolve is durable when storage is unavailable.
  const snapshot = await getPersistentAlertSnapshot(now);
  if (!snapshot.observationSource.available) return false;
  return prisma.$transaction(async tx => {
    await lockAlerts(tx);
    const alert = await tx.operationalAlert.findUnique({ where: { id: alertId } });
    if (!alert) return false;
    await tx.operationalAlert.update({ where: { id: alertId }, data: { resolvedThrough: alert.lastSeenAt, resolvedSequence: alert.lastSequence, resolvedAt: now, resolvedBy: actorUserId } });
    await tx.auditLog.create({ data: { action: "operations.alert_resolved", entityType: "OperationalAlert", entityId: alertId, actorUserId, metadata: { through: alert.lastSeenAt.toISOString() } } });
    return true;
  });
}
