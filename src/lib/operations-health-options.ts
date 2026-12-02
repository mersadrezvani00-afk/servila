export type DependencyStatus = "OK" | "DEGRADED" | "DOWN" | "NOT_CONFIGURED";
export const JOB_INTERVALS = { "customer-campaigns": 10 * 60_000, operations: 10 * 60_000, backup: 36 * 3600_000, "restore-check": 35 * 86_400_000 } as const;
export type OperationalJob = keyof typeof JOB_INTERVALS;
export function heartbeatHealth(job: OperationalJob, row: { status: string; startedAt: Date; finishedAt: Date | null; lastSucceededAt: Date | null } | null, configured: boolean, now = new Date()): DependencyStatus {
  if (!configured) return "NOT_CONFIGURED";
  if (!row) return "DEGRADED";
  if (row.status === "FAILED") return "DOWN";
  if (row.status === "PARTIAL") return "DEGRADED";
  if (row.status === "RUNNING" && now.valueOf() - row.startedAt.valueOf() > 10 * 60_000) return "DOWN";
  if (!row.lastSucceededAt || row.lastSucceededAt > now || now.valueOf() - row.lastSucceededAt.valueOf() > JOB_INTERVALS[job]) return "DEGRADED";
  return "OK";
}
