import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

import {
  AppError,
  createHttpAppError,
  detectErrorModule,
  type AppErrorContext,
  type ErrorModule,
} from "@/lib/errors/app-error";
import {
  logAppError,
  recordOperationalSuccess,
  reportAppError,
} from "@/lib/errors/error-logger";
import { consumeErrorResponseSource } from "@/lib/errors/error-response-source";
import { flushObservations } from "@/lib/errors/observation-store";

type RouteHandler<TContext = unknown> = (
  request: Request,
  context: TContext,
) => Promise<Response> | Response;

type ErrorResponseBody = Record<string, unknown> & {
  error?: unknown;
  errorCode?: unknown;
  message?: unknown;
};

type HandlerOptions<TContext> = {
  context?: (
    request: Request,
    routeContext: TContext,
  ) => AppErrorContext | Promise<AppErrorContext>;
  module?: ErrorModule;
  provider?: string;
  trackHealth?: boolean;
};

function safeMessage(body: ErrorResponseBody, fallback: string) {
  if (typeof body.message === "string" && body.message.trim()) {
    return body.message;
  }
  if (typeof body.error === "string" && body.error.trim()) {
    return body.error;
  }
  return fallback;
}

function safeExistingCode(body: ErrorResponseBody) {
  return typeof body.errorCode === "string" && body.errorCode.trim()
    ? body.errorCode
    : undefined;
}

function errorPayload(error: AppError, traceId: string) {
  return {
    code: error.code,
    message: error.message,
    module: error.module,
    severity: error.severity,
    traceId,
    ...(error.retryable === undefined
      ? {}
      : { retryable: error.retryable }),
  };
}

async function enrichErrorResponse(
  response: Response,
  module: ErrorModule,
  traceId: string,
  context?: AppErrorContext,
  sourceError?: unknown,
  trackHealth = true,
) {
  if (response.status < 400) return response;

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) return response;

  const body = (await response
    .clone()
    .json()
    .catch(() => ({}))) as ErrorResponseBody;
  const fallback = createHttpAppError({
    context,
    module,
    status: response.status,
  });
  const source = sourceError
      ? reportAppError(sourceError, {
        context,
        module,
        trackHealth,
        traceId,
      }).appError
    : null;
  const appError = source
    ? new AppError(
        {
          code: source.code,
          message: safeMessage(body, source.message),
          module: source.module,
          retryable: source.retryable,
          severity: source.severity,
          status: response.status,
        },
        {
          cause: source.cause,
          context: source.context ?? context,
          details: source.details,
        },
      )
    : createHttpAppError({
        code: safeExistingCode(body),
        context,
        message: safeMessage(body, fallback.message),
        module,
        status: response.status,
      });
  if (!source) logAppError(appError, traceId, { trackHealth });
  const structuredError = errorPayload(appError, traceId);
  const hasLegacyStringError = typeof body.error === "string";

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("x-trace-id", traceId);
  return NextResponse.json(
    {
      ...body,
      success: false,
      message: safeMessage(body, appError.message),
      errorCode: safeExistingCode(body) || appError.code,
      error: hasLegacyStringError ? body.error : structuredError,
      appError: structuredError,
    },
    { headers, status: response.status, statusText: response.statusText },
  );
}

export function withApiErrorHandling<TContext = unknown>(
  handler: RouteHandler<TContext>,
  options: HandlerOptions<TContext> = {},
): RouteHandler<TContext> {
  return async (request, routeContext) => {
    const traceId = randomUUID();
    const errorModule =
      options.module || detectErrorModule(new URL(request.url).pathname);
    let context: AppErrorContext | undefined;

    try {
      context = options.context
        ? await options.context(request, routeContext)
        : undefined;
      const response = await handler(request, routeContext);
      const source = consumeErrorResponseSource(response);
      if (source && response.status < 400) {
        reportAppError(source.error, {
          context,
          module: errorModule,
          trackHealth: options.trackHealth,
          traceId,
        });
      } else if (response.status < 400 && options.trackHealth !== false) {
        recordOperationalSuccess(
          errorModule,
          options.provider ??
            (errorModule === "payment" || errorModule === "subscription"
              ? "zarinpal"
              : undefined),
          { ...context, traceId },
        );
      }
      return await enrichErrorResponse(
        response,
        errorModule,
        traceId,
        context,
        source?.error,
        options.trackHealth !== false,
      );
    } catch (error) {
      const { appError: contextualError } = reportAppError(error, {
        context,
        module: errorModule,
        trackHealth: options.trackHealth,
        traceId,
      });
      const structuredError = errorPayload(contextualError, traceId);

      return NextResponse.json(
        {
          success: false,
          message: contextualError.message,
          errorCode: contextualError.code,
          error: structuredError,
          appError: structuredError,
        },
        {
          headers: { "x-trace-id": traceId },
          status: contextualError.status,
        },
      );
    } finally {
      await flushObservations(250);
    }
  };
}
