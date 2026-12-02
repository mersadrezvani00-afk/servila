import {
  getErrorIntelligenceGroups,
  getOperationalSignals,
  getSanitizedErrorLogs,
  type SanitizedErrorLog,
  type OperationalSignal,
  type ErrorIntelligenceGroup,
} from "@/lib/errors/error-logger";
import type { ErrorSeverity } from "@/lib/errors/app-error";
import type { RootCauseTag } from "@/lib/errors/error-classification";
import type { ObservationSource } from "../operations-types";

export type GroupedErrorLog = {
  code: string;
  count: number;
  createdAt: string;
  firstSeenAt: string;
  history: string[];
  message: string;
  module: SanitizedErrorLog["module"];
  errorGroupId: string;
  provider?: string;
  restaurantId?: string;
  rootCauseTag: RootCauseTag;
  severity: SanitizedErrorLog["severity"];
  traceId: string;
  userId?: string;
};

export function getGroupedErrorLogs(logs = getSanitizedErrorLogs()): GroupedErrorLog[] {
  const grouped = new Map<string, GroupedErrorLog>();

  for (const log of logs) {
    const key = `${log.traceId}:${log.code}`;
    const current = grouped.get(key);
    if (!current) {
      grouped.set(key, {
        code: log.code,
        count: 1,
        createdAt: log.createdAt,
        firstSeenAt: log.createdAt,
        history: [log.createdAt],
        message: log.message,
        module: log.module,
        errorGroupId: log.errorGroupId,
        provider: log.provider,
        restaurantId: log.restaurantId,
        rootCauseTag: log.rootCauseTag,
        severity: log.severity,
        traceId: log.traceId,
        userId: log.userId,
      });
      continue;
    }

    current.count += 1;
    current.history.push(log.createdAt);
    if (log.createdAt > current.createdAt) {
      current.createdAt = log.createdAt;
      current.message = log.message;
      current.module = log.module;
      current.errorGroupId = log.errorGroupId;
      current.provider = log.provider ?? current.provider;
      current.restaurantId = log.restaurantId ?? current.restaurantId;
      current.rootCauseTag = log.rootCauseTag;
      current.severity = log.severity;
      current.userId = log.userId ?? current.userId;
    }
    if (log.createdAt < current.firstSeenAt) {
      current.firstSeenAt = log.createdAt;
    }
  }

  return [...grouped.values()]
    .map((entry) => ({
      ...entry,
      history: entry.history.sort((left, right) => right.localeCompare(left)),
    }))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export type HealthStatus = "OK" | "DEGRADED" | "DOWN";

export type ModuleHealth = {
  errorRate: number;
  status: HealthStatus;
  topError: string;
};

export type ProviderHealth = {
  failureRate: number;
  lastErrorCode: string;
  provider: string;
  status: HealthStatus;
};

export type ErrorIntelligenceSnapshot = {
  observationSource?: ObservationSource;
  errorGroups: ReturnType<typeof getErrorIntelligenceGroups>;
  generatedAt: string;
  moduleHealth: Record<
    "payment" | "order" | "restaurant" | "subscription" | "system",
    ModuleHealth
  >;
  providerHealth: ProviderHealth[];
  windowMinutes: number;
};

const HEALTH_WINDOW_MINUTES = 15;
const HEALTH_MODULES = [
  "payment",
  "order",
  "restaurant",
  "subscription",
  "system",
] as const;

function percentage(failures: number, total: number) {
  return total > 0 ? Math.round((failures / total) * 10_000) / 100 : 0;
}

function healthStatus(input: {
  criticalFailures?: number;
  failureRate: number;
  failures: number;
  highestSeverity?: ErrorSeverity;
  total: number;
}): HealthStatus {
  if (input.total === 0) return "OK";
  if (
    (input.failures >= 3 && input.failureRate >= 80) ||
    (input.criticalFailures ?? 0) >= 2
  ) {
    return "DOWN";
  }
  if (
    input.failures > 0 &&
    (input.failureRate >= 20 ||
      input.highestSeverity === "HIGH" ||
      input.highestSeverity === "CRITICAL")
  ) {
    return "DEGRADED";
  }
  return "OK";
}

function highestSeverity(logs: SanitizedErrorLog[]) {
  const rank: Record<ErrorSeverity, number> = {
    LOW: 0,
    MEDIUM: 1,
    HIGH: 2,
    CRITICAL: 3,
  };
  return logs.reduce<ErrorSeverity | undefined>(
    (highest, log) =>
      !highest || rank[log.severity] > rank[highest]
        ? log.severity
        : highest,
    undefined,
  );
}

function topError(logs: SanitizedErrorLog[]) {
  const counts = new Map<string, number>();
  for (const log of logs) {
    counts.set(log.code, (counts.get(log.code) ?? 0) + 1);
  }
  return (
    [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ??
    "—"
  );
}

export function getErrorIntelligenceSnapshot(input?: { logs: SanitizedErrorLog[]; signals: OperationalSignal[]; groups: ErrorIntelligenceGroup[]; now?: Date }): ErrorIntelligenceSnapshot {
  const generatedAt = input?.now ?? new Date();
  const cutoff = new Date(
    generatedAt.getTime() - HEALTH_WINDOW_MINUTES * 60_000,
  ).toISOString();
  const signals = (input?.signals ?? getOperationalSignals()).filter(
    (signal) => signal.createdAt >= cutoff,
  );
  const logs = (input?.logs ?? getSanitizedErrorLogs()).filter(
    (log) => log.createdAt >= cutoff,
  );

  const moduleHealth = Object.fromEntries(
    HEALTH_MODULES.map((module) => {
      const moduleSignals = signals.filter(
        (signal) => signal.module === module,
      );
      const moduleLogs = logs.filter((log) => log.module === module);
      const failures = moduleSignals.filter((signal) => !signal.success).length;
      const rate = percentage(failures, moduleSignals.length);
      return [
        module,
        {
          errorRate: rate,
          status: healthStatus({
            criticalFailures: moduleLogs.filter(
              (log) => log.severity === "CRITICAL",
            ).length,
            failureRate: rate,
            failures,
            highestSeverity: highestSeverity(moduleLogs),
            total: moduleSignals.length,
          }),
          topError: topError(moduleLogs),
        },
      ];
    }),
  ) as ErrorIntelligenceSnapshot["moduleHealth"];

  const providers = new Set(
    signals
      .map((signal) => signal.provider)
      .filter((provider): provider is string => Boolean(provider)),
  );
  providers.add("zarinpal");
  const providerHealth = [...providers]
    .map((provider) => {
      const providerSignals = signals.filter(
        (signal) => signal.provider === provider,
      );
      const providerLogs = logs.filter((log) => log.provider === provider);
      const failures = providerSignals.filter(
        (signal) => !signal.success,
      ).length;
      const rate = percentage(failures, providerSignals.length);
      return {
        failureRate: rate,
        lastErrorCode:
          providerLogs.sort((left, right) =>
            right.createdAt.localeCompare(left.createdAt),
          )[0]?.code ?? "—",
        provider,
        status: healthStatus({
          failureRate: rate,
          failures,
          highestSeverity: highestSeverity(providerLogs),
          total: providerSignals.length,
        }),
      };
    })
    .sort((left, right) => left.provider.localeCompare(right.provider));

  return {
    errorGroups: (input?.groups ?? getErrorIntelligenceGroups()).sort((left, right) =>
      right.lastOccurrence.localeCompare(left.lastOccurrence),
    ),
    generatedAt: generatedAt.toISOString(),
    moduleHealth,
    providerHealth,
    windowMinutes: HEALTH_WINDOW_MINUTES,
  };
}
