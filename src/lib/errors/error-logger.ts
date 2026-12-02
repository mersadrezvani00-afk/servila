import { randomUUID } from "node:crypto";
import { persistObservation } from "./observation-store";

import {
  AppError,
  normalizeAppError,
  type AppErrorContext,
  type ErrorModule,
  type ErrorSeverity,
} from "@/lib/errors/app-error";
import {
  createErrorGroupId,
  createErrorSignature,
  detectErrorProvider,
  detectRootCauseTag,
  type RootCauseTag,
} from "@/lib/errors/error-classification";

export type SanitizedErrorLog = {
  sequence?: string;
  code: string;
  createdAt: string;
  errorGroupId: string;
  errorSignature: string;
  message: string;
  module: ErrorModule;
  occurrenceCount: number;
  affectedRestaurantIds: string[];
  provider?: string;
  restaurantId?: string;
  rootCauseTag: RootCauseTag;
  severity: ErrorSeverity;
  traceId: string;
  userId?: string;
};

export type ErrorIntelligenceGroup = {
  affectedRestaurantIds: string[];
  code: string;
  count: number;
  errorGroupId: string;
  errorSignature: string;
  firstSeenAt: string;
  history: string[];
  lastOccurrence: string;
  message: string;
  module: ErrorModule;
  provider?: string;
  rootCauseTag: RootCauseTag;
  severity: ErrorSeverity;
  traceIds: string[];
};

export type OperationalSignal = {
  sequence?: string;
  createdAt: string;
  module: ErrorModule;
  provider?: string;
  success: boolean;
  restaurantId?: string;
  traceId?: string;
};

const MAX_ERROR_LOGS = 500;
const MAX_ERROR_GROUPS = 250;
const MAX_OPERATIONAL_SIGNALS = 2_000;
const errorLogStore = globalThis as typeof globalThis & {
  __menuPilotErrorGroups?: Map<string, ErrorIntelligenceGroup>;
  __menuPilotErrorLogs?: SanitizedErrorLog[];
  __menuPilotOperationalSignals?: OperationalSignal[];
};

function storedErrorLogs() {
  errorLogStore.__menuPilotErrorLogs ??= [];
  return errorLogStore.__menuPilotErrorLogs;
}

function storedErrorGroups() {
  errorLogStore.__menuPilotErrorGroups ??= new Map();
  return errorLogStore.__menuPilotErrorGroups;
}

function storedOperationalSignals() {
  errorLogStore.__menuPilotOperationalSignals ??= [];
  return errorLogStore.__menuPilotOperationalSignals;
}

function recordSignal(signal: OperationalSignal) {
  persistObservation("SIGNAL", signal);
  const signals = storedOperationalSignals();
  signals.push(signal);
  if (signals.length > MAX_OPERATIONAL_SIGNALS) {
    signals.splice(0, signals.length - MAX_OPERATIONAL_SIGNALS);
  }
}

export function recordOperationalSuccess(
  module: ErrorModule,
  provider?: string,
  context?: AppErrorContext & { traceId?: string },
) {
  recordSignal({
    createdAt: new Date().toISOString(),
    module,
    provider,
    success: true,
    restaurantId: context?.restaurantId,
    traceId: context?.traceId,
  });
}

function retainSanitizedError(
  error: AppError,
  traceId: string,
  createdAt: string,
  trackHealth = true,
) {
  const errorGroupId = createErrorGroupId(error);
  const errorSignature = createErrorSignature(error);
  const provider = detectErrorProvider(error);
  const rootCauseTag = detectRootCauseTag(error);
  const groups = storedErrorGroups();
  const existing = groups.get(errorGroupId);
  const affectedRestaurantIds = new Set(existing?.affectedRestaurantIds ?? []);
  if (error.context?.restaurantId) {
    affectedRestaurantIds.add(error.context.restaurantId);
  }
  const traceIds = new Set(existing?.traceIds ?? []);
  traceIds.add(traceId);
  const occurrenceCount = (existing?.count ?? 0) + 1;
  groups.set(errorGroupId, {
    affectedRestaurantIds: [...affectedRestaurantIds],
    code: error.code,
    count: occurrenceCount,
    errorGroupId,
    errorSignature,
    firstSeenAt: existing?.firstSeenAt ?? createdAt,
    history: [createdAt, ...(existing?.history ?? [])].slice(0, 50),
    lastOccurrence: createdAt,
    message: error.message,
    module: error.module,
    provider,
    rootCauseTag,
    severity: error.severity,
    traceIds: [...traceIds].slice(-50),
  });
  if (groups.size > MAX_ERROR_GROUPS) {
    const oldest = [...groups.values()].sort((left, right) =>
      left.lastOccurrence.localeCompare(right.lastOccurrence),
    )[0];
    if (oldest) groups.delete(oldest.errorGroupId);
  }

  const logs = storedErrorLogs();
  const retained: SanitizedErrorLog = {
    affectedRestaurantIds: [...affectedRestaurantIds],
    code: error.code,
    createdAt,
    errorGroupId,
    errorSignature,
    message: error.message,
    module: error.module,
    occurrenceCount,
    provider,
    restaurantId: error.context?.restaurantId,
    rootCauseTag,
    severity: error.severity,
    traceId,
    userId: error.context?.userId,
  };
  logs.push(retained);
  persistObservation("ERROR", retained);
  if (logs.length > MAX_ERROR_LOGS) {
    logs.splice(0, logs.length - MAX_ERROR_LOGS);
  }
  if (trackHealth) {
    recordSignal({
      createdAt,
      module: error.module,
      provider,
      success: false,
      restaurantId: error.context?.restaurantId,
      traceId,
    });
  }
  return {
    affectedRestaurantIds: [...affectedRestaurantIds],
    errorGroupId,
    errorSignature,
    occurrenceCount,
    provider,
    rootCauseTag,
  };
}

export function getSanitizedErrorLogs() {
  return [...storedErrorLogs()];
}

export function getErrorIntelligenceGroups() {
  return [...storedErrorGroups().values()].map((group) => ({
    ...group,
    affectedRestaurantIds: [...group.affectedRestaurantIds],
    history: [...group.history],
    traceIds: [...group.traceIds],
  }));
}

export function getOperationalSignals() {
  return [...storedOperationalSignals()];
}

function safeDetails(value: unknown) {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(
      JSON.stringify(value, (_key, entry) => {
        if (typeof entry === "bigint") return entry.toString();
        if (entry instanceof Error) {
          return { message: entry.message, name: entry.name };
        }
        return entry;
      }),
    ) as unknown;
  } catch {
    return { type: typeof value };
  }
}

export function logAppError(
  error: AppError,
  traceId: string,
  options: { trackHealth?: boolean } = {},
) {
  const timestamp = new Date().toISOString();
  const intelligence = retainSanitizedError(
    error,
    traceId,
    timestamp,
    options.trackHealth !== false,
  );
  console.error(
    JSON.stringify({
      timestamp,
      traceId,
      module: error.module,
      code: error.code,
      severity: error.severity,
      retryable: error.retryable ?? false,
      errorGroupId: intelligence.errorGroupId,
      errorSignature: intelligence.errorSignature,
      rootCauseTag: intelligence.rootCauseTag,
      occurrenceCount: intelligence.occurrenceCount,
      affectedRestaurantIds: intelligence.affectedRestaurantIds,
      provider: intelligence.provider,
      restaurantId: error.context?.restaurantId,
      userId: error.context?.userId,
      internal: {
        cause:
          error.cause instanceof Error
            ? error.cause.name
            : error.cause
              ? typeof error.cause
              : undefined,
        details: safeDetails(error.details),
      },
    }),
  );
}

export function reportAppError(
  error: unknown,
  options: {
    context?: AppErrorContext;
    module?: ErrorModule;
    trackHealth?: boolean;
    traceId?: string;
  } = {},
) {
  const traceId = options.traceId || randomUUID();
  const normalized = normalizeAppError(error, options.module);
  const appError =
    options.context && !normalized.context
      ? new AppError(
          {
            code: normalized.code,
            message: normalized.message,
            module: normalized.module,
            retryable: normalized.retryable,
            severity: normalized.severity,
            status: normalized.status,
          },
          {
            cause: normalized.cause,
            context: options.context,
            details: normalized.details,
          },
        )
      : normalized;

  logAppError(appError, traceId, { trackHealth: options.trackHealth });
  return { appError, traceId };
}
