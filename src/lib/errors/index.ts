export {
  AppError,
  createAppError,
  createHttpAppError,
  detectErrorModule,
  normalizeAppError,
  type AppErrorContext,
  type AppErrorDefinition,
  type ErrorModule,
  type ErrorSeverity,
} from "@/lib/errors/app-error";
export { withApiErrorHandling } from "@/lib/errors/api-error-handler";
export { logAppError, reportAppError } from "@/lib/errors/error-logger";
export {
  getErrorIntelligenceSnapshot,
  getGroupedErrorLogs,
  type ErrorIntelligenceSnapshot,
  type GroupedErrorLog,
  type ModuleHealth,
  type ProviderHealth,
} from "@/lib/errors/error-log-query";
export type { RootCauseTag } from "@/lib/errors/error-classification";
export { attachErrorResponseSource } from "@/lib/errors/error-response-source";
