import "server-only";
import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { heartbeatHealth, JOB_INTERVALS, type OperationalJob, type DependencyStatus } from "./operations-health-options";

async function boundedProbe(task: () => Promise<unknown>, timeout = 2000) {
  const started = Date.now(); let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([task(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("PROBE_TIMEOUT")), timeout); })]);
    return { status: "OK" as DependencyStatus, latencyMs: Date.now() - started };
  } catch { return { status: "DOWN" as DependencyStatus, latencyMs: Date.now() - started }; }
  finally { if (timer) clearTimeout(timer); }
}

export async function getOperationsHealth(now = new Date()) {
  const redisUrl = process.env.REDIS_URL?.trim();
  const [database, redis] = await Promise.all([
    boundedProbe(() => prisma.$queryRaw`SELECT 1`),
    redisUrl ? boundedProbe(async () => {
      const client = createClient({ url: redisUrl, socket: { connectTimeout: 1000, reconnectStrategy: false } });
      client.on("error", () => undefined);
      const destroy = setTimeout(() => { if (client.isOpen) client.destroy(); }, 1800);
      try { await client.connect(); await client.ping(); } finally { clearTimeout(destroy); if (client.isOpen) client.destroy(); }
    }) : Promise.resolve({ status: "NOT_CONFIGURED" as DependencyStatus, latencyMs: 0 }),
  ]);
  const configured: Record<OperationalJob, boolean> = {
    "customer-campaigns": (process.env.CUSTOMER_CAMPAIGN_CRON_SECRET?.trim().length ?? 0) >= 32,
    operations: (process.env.OPERATIONS_CRON_SECRET?.trim().length ?? 0) >= 32,
    backup: Boolean(process.env.BACKUP_DIRECTORY && /^[A-Za-z0-9+/]{43}=$/.test(process.env.BACKUP_ENCRYPTION_KEY ?? "") && Buffer.from(process.env.BACKUP_ENCRYPTION_KEY ?? "", "base64").length === 32),
    "restore-check": Boolean(process.env.BACKUP_DIRECTORY && /^[A-Za-z0-9+/]{43}=$/.test(process.env.BACKUP_ENCRYPTION_KEY ?? "") && Buffer.from(process.env.BACKUP_ENCRYPTION_KEY ?? "", "base64").length === 32),
  };
  const rows = database.status === "OK" ? await prisma.operationalHeartbeat.findMany().catch(() => []) : [];
  const jobs = (Object.keys(JOB_INTERVALS) as OperationalJob[]).map(name => {
    const row = rows.find(row => row.name === name) ?? null;
    return { name, status: heartbeatHealth(name, row, configured[name], now), lastStartedAt: row?.startedAt.toISOString() ?? null,
      lastFinishedAt: row?.finishedAt?.toISOString() ?? null, lastSucceededAt: row?.lastSucceededAt?.toISOString() ?? null };
  });
  const statuses = [database.status, redis.status, ...jobs.map(job => job.status)];
  return { generatedAt: now.toISOString(), database, redis, jobs,
    status: statuses.includes("DOWN") ? "DOWN" : statuses.some(value => value !== "OK") ? "DEGRADED" : "OK" };
}

// Monitoring must never prevent the existing scheduled job from running.
export async function withOperationalHeartbeat<T>(name: OperationalJob, task: () => Promise<T>, summarize?: (value: T) => Record<string, number>) {
  const runId = randomUUID();
  await prisma.operationalHeartbeat.upsert({ where: { name }, create: { name, runId, status: "RUNNING", startedAt: new Date() },
    update: { runId, status: "RUNNING", startedAt: new Date(), finishedAt: null } }).catch(() => undefined);
  try {
    const result = await task();
    const summary = summarize?.(result) ?? {};
    const partial = (summary.failed ?? 0) > 0 || (summary.unknown ?? 0) > 0;
    await prisma.operationalHeartbeat.updateMany({ where: { name, runId }, data: { status: partial ? "PARTIAL" : "OK", finishedAt: new Date(),
      ...(partial ? {} : { lastSucceededAt: new Date() }), summary: summary as Prisma.InputJsonValue } }).catch(() => undefined);
    return result;
  } catch (error) {
    await prisma.operationalHeartbeat.updateMany({ where: { name, runId }, data: { status: "FAILED", finishedAt: new Date() } }).catch(() => undefined);
    throw error;
  }
}
