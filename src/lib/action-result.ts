import { reportAppError } from "@/lib/errors/error-logger";

export type ActionResult<T = unknown> = {
  success: boolean;
  message: string;
  data?: T;
  errorCode?: string;
};

export function actionSuccess<T = unknown>(
  message: string,
  data?: T,
): ActionResult<T> {
  return {
    success: true,
    message,
    ...(data === undefined ? {} : { data }),
  };
}

export function actionError<T = unknown>(
  message: string,
  errorCode = "ACTION_FAILED",
): ActionResult<T> {
  return {
    success: false,
    message,
    errorCode,
  };
}

export function unexpectedActionError(
  scope: string,
  error: unknown,
): ActionResult {
  const { traceId } = reportAppError(error, { module: "restaurant" });
  console.error(`[action-scope:${scope}] traceId=${traceId}`);
  return actionError("Unexpected error occurred", "UNEXPECTED_ERROR");
}
