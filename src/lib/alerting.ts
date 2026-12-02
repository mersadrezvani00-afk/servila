import type { ErrorModule } from "@/lib/errors/app-error";
import type { ObservationSource } from "./operations-types";
import {
  getOperationalSignals,
  getSanitizedErrorLogs,
  type OperationalSignal,
  type SanitizedErrorLog,
} from "@/lib/errors/error-logger";
import type { RootCauseTag } from "@/lib/errors/error-classification";

export type AlertSeverity = "CRITICAL" | "WARNING" | "INFO";
export type AlertResolutionStatus = "OPEN" | "RESOLVED";

export type SystemAlert = {
  observationSequence?: string;
  affectedRestaurantIds: string[];
  code: string;
  count: number;
  description: string;
  firstSeenAt: string;
  id: string;
  lastSeenAt: string;
  module: ErrorModule;
  provider?: string;
  resolutionStatus: AlertResolutionStatus;
  resolvedAt?: string;
  rootCauseTag?: RootCauseTag;
  severity: AlertSeverity;
  title: string;
  traceId?: string;
};

export type AlertSnapshot = {
  observationSource?: ObservationSource;
  alerts: SystemAlert[];
  generatedAt: string;
  openCount: number;
  openCriticalCount: number;
  windowMinutes: number;
};

type AlertCandidate = Omit<
  SystemAlert,
  "resolutionStatus" | "resolvedAt"
>;

type ResolutionRecord = {
  lastSeenAt: string;
  resolvedAt: string;
};

const ALERT_WINDOW_MINUTES = 10;
const FAILURE_THRESHOLD = 5;
const alertState = globalThis as typeof globalThis & {
  __menuPilotAlertResolutions?: Map<string, ResolutionRecord>;
};

function storedResolutions() {
  alertState.__menuPilotAlertResolutions ??= new Map();
  return alertState.__menuPilotAlertResolutions;
}

function percentage(failures: number, total: number) {
  return total > 0 ? Math.round((failures / total) * 10_000) / 100 : 0;
}

function highestObservationSequence(values: { sequence?: string }[]) {
  return values.reduce((max, item) => item.sequence && /^\d+$/.test(item.sequence) && BigInt(item.sequence) > max ? BigInt(item.sequence) : max, BigInt(0)).toString();
}

function candidateFromLogs(input: {
  code: string;
  description: string;
  id: string;
  logs: SanitizedErrorLog[];
  module: ErrorModule;
  provider?: string;
  severity: AlertSeverity;
  title: string;
}): AlertCandidate | null {
  if (input.logs.length < FAILURE_THRESHOLD) return null;
  const sorted = [...input.logs].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  );
  const latest = sorted.at(-1);
  if (!latest) return null;

  return {
    affectedRestaurantIds: [
      ...new Set(
        input.logs
          .map(({ restaurantId }) => restaurantId)
          .filter((id): id is string => Boolean(id)),
      ),
    ],
    code: input.code,
    observationSequence: highestObservationSequence(input.logs),
    count: input.logs.length,
    description: input.description,
    firstSeenAt: sorted[0].createdAt,
    id: input.id,
    lastSeenAt: latest.createdAt,
    module: input.module,
    provider: input.provider,
    rootCauseTag: latest.rootCauseTag,
    severity: input.severity,
    title: input.title,
    traceId: latest.traceId,
  };
}

function paymentSuccessRateCandidate(
  logs: SanitizedErrorLog[],
  signals: OperationalSignal[],
): AlertCandidate | null {
  const paymentSignals = signals.filter(
    (signal) => signal.module === "payment",
  );
  const failures = paymentSignals.filter((signal) => !signal.success);
  if (failures.length < FAILURE_THRESHOLD || paymentSignals.length === 0) {
    return null;
  }
  const failureRate = percentage(failures.length, paymentSignals.length);
  if (failureRate < 50) return null;
  const paymentLogs = logs.filter((log) => log.module === "payment");
  const latestSignal = [...paymentSignals].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  ).at(-1);
  if (!latestSignal) return null;
  const latestLog = [...paymentLogs].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  ).at(-1);

  return {
    affectedRestaurantIds: [
      ...new Set(
        paymentLogs
          .map(({ restaurantId }) => restaurantId)
          .filter((id): id is string => Boolean(id)),
      ),
    ],
    code: "PAY_SUCCESS_RATE_DROP",
    observationSequence: highestObservationSequence(failures),
    count: failures.length,
    description: `نرخ خطای پرداخت در ۱۰ دقیقه اخیر به ${failureRate}٪ رسیده است.`,
    firstSeenAt:
      paymentSignals
        .map(({ createdAt }) => createdAt)
        .sort()[0] ?? latestSignal.createdAt,
    id: "payment-success-rate-drop",
    lastSeenAt: latestSignal.createdAt,
    module: "payment",
    provider: latestLog?.provider,
    rootCauseTag: latestLog?.rootCauseTag,
    severity: failureRate >= 80 ? "CRITICAL" : "WARNING",
    title: "افت نرخ موفقیت پرداخت",
    traceId: latestLog?.traceId,
  };
}

function applyResolution(candidate: AlertCandidate): SystemAlert {
  const resolution = storedResolutions().get(candidate.id);
  const remainsResolved =
    resolution && candidate.lastSeenAt <= resolution.lastSeenAt;

  return {
    ...candidate,
    resolutionStatus: remainsResolved ? "RESOLVED" : "OPEN",
    resolvedAt: remainsResolved ? resolution.resolvedAt : undefined,
  };
}

export function getAlertSnapshot(now = new Date(), input?: { logs: SanitizedErrorLog[]; signals: OperationalSignal[] }): AlertSnapshot {
  const cutoff = new Date(
    now.getTime() - ALERT_WINDOW_MINUTES * 60_000,
  ).toISOString();
  const logs = (input?.logs ?? getSanitizedErrorLogs()).filter(
    (log) => log.createdAt >= cutoff,
  );
  const signals = (input?.signals ?? getOperationalSignals()).filter(
    (signal) => signal.createdAt >= cutoff,
  );

  const payment502 = logs.filter(
    (log) => log.module === "payment" && log.code === "PAY_502",
  );
  const zarinpalFailures = logs.filter(
    (log) => log.module === "payment" && log.provider === "zarinpal",
  );
  const orderFailures = logs.filter(
    (log) =>
      log.module === "order" &&
      log.code.startsWith("ORD_") &&
      log.rootCauseTag !== "VALIDATION_ERROR" &&
      (log.severity === "HIGH" || log.severity === "CRITICAL"),
  );
  const orderDatabaseFailures = logs.filter(
    (log) =>
      log.module === "order" && log.rootCauseTag === "DATABASE_ERROR",
  );
  const databaseFailures = logs.filter(
    (log) => log.rootCauseTag === "DATABASE_ERROR",
  );
  const apiCrashes = logs.filter(
    (log) =>
      log.module === "system" &&
      (log.code === "SYS_000" || log.severity === "CRITICAL"),
  );

  const candidates = [
    candidateFromLogs({
      code: "PAY_502",
      description:
        "خطای درخواست درگاه پرداخت حداقل ۵ بار در ۱۰ دقیقه تکرار شده است.",
      id: "payment-pay-502-spike",
      logs: payment502,
      module: "payment",
      provider: "zarinpal",
      severity: "CRITICAL",
      title: "افزایش خطای PAY_502",
    }),
    candidateFromLogs({
      code: "ZARINPAL_FAILURE_SPIKE",
      description:
        "تعداد خطاهای ثبت‌شده برای زرین‌پال از آستانه عملیاتی عبور کرده است.",
      id: "payment-zarinpal-failure-spike",
      logs: zarinpalFailures,
      module: "payment",
      provider: "zarinpal",
      severity: "CRITICAL",
      title: "افزایش خطای زرین‌پال",
    }),
    paymentSuccessRateCandidate(logs, signals),
    candidateFromLogs({
      code: "ORDER_FAILURE_SPIKE",
      description:
        "خطاهای ماژول سفارش حداقل ۵ بار در ۱۰ دقیقه تکرار شده‌اند.",
      id: "order-creation-failure-spike",
      logs: orderFailures,
      module: "order",
      severity: "WARNING",
      title: "افزایش خطای ایجاد سفارش",
    }),
    candidateFromLogs({
      code: "ORDER_DATABASE_ERROR",
      description:
        "خطاهای دیتابیس مرتبط با سفارش از آستانه مجاز عبور کرده‌اند.",
      id: "order-database-error-spike",
      logs: orderDatabaseFailures,
      module: "order",
      severity: "CRITICAL",
      title: "اختلال دیتابیس در سفارش‌ها",
    }),
    candidateFromLogs({
      code: "DATABASE_ERROR_SPIKE",
      description:
        "تعداد خطاهای دیتابیس در سطح سیستم طی ۱۰ دقیقه افزایش یافته است.",
      id: "system-database-error-spike",
      logs: databaseFailures,
      module: "system",
      severity: "CRITICAL",
      title: "افزایش خطاهای دیتابیس",
    }),
    candidateFromLogs({
      code: "API_CRASH_PATTERN",
      description:
        "الگوی تکرارشونده خطاهای بحرانی یا SYS_000 در API مشاهده شده است.",
      id: "system-api-crash-pattern",
      logs: apiCrashes,
      module: "system",
      severity: "CRITICAL",
      title: "الگوی ناپایداری API",
    }),
  ].filter((candidate): candidate is AlertCandidate => Boolean(candidate));

  const alerts = candidates
    .map(candidate => input ? { ...candidate, resolutionStatus: "OPEN" as const } : applyResolution(candidate))
    .sort((left, right) => right.lastSeenAt.localeCompare(left.lastSeenAt));

  return {
    alerts,
    generatedAt: now.toISOString(),
    openCount: alerts.filter(
      ({ resolutionStatus }) => resolutionStatus === "OPEN",
    ).length,
    openCriticalCount: alerts.filter(
      ({ resolutionStatus, severity }) =>
        resolutionStatus === "OPEN" && severity === "CRITICAL",
    ).length,
    windowMinutes: ALERT_WINDOW_MINUTES,
  };
}

export function resolveAlert(alertId: string, now = new Date()) {
  const alert = getAlertSnapshot(now).alerts.find(({ id }) => id === alertId);
  if (!alert) return false;

  storedResolutions().set(alertId, {
    lastSeenAt: alert.lastSeenAt,
    resolvedAt: now.toISOString(),
  });
  return true;
}
