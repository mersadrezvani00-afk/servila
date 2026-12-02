import { Prisma } from "@prisma/client";

import { PaymentProviderError } from "@/lib/payments/provider";

export type ErrorModule =
  | "auth"
  | "order"
  | "payment"
  | "restaurant"
  | "subscription"
  | "system"
  | "upload"
  | "waiter";

export type ErrorSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type AppErrorDefinition = {
  code: string;
  message: string;
  module: ErrorModule;
  retryable?: boolean;
  severity: ErrorSeverity;
  status: number;
};

export type AppErrorContext = {
  restaurantId?: string;
  userId?: string;
};

const moduleFallbacks: Record<ErrorModule, AppErrorDefinition> = {
  auth: {
    code: "AUT_000",
    message: "Authentication request failed.",
    module: "auth",
    severity: "MEDIUM",
    status: 401,
  },
  order: {
    code: "ORD_000",
    message: "Order request failed.",
    module: "order",
    retryable: true,
    severity: "HIGH",
    status: 500,
  },
  payment: {
    code: "PAY_000",
    message: "Payment request failed.",
    module: "payment",
    retryable: true,
    severity: "HIGH",
    status: 500,
  },
  restaurant: {
    code: "RES_000",
    message: "Restaurant request failed.",
    module: "restaurant",
    severity: "MEDIUM",
    status: 500,
  },
  subscription: {
    code: "SUB_000",
    message: "Subscription request failed.",
    module: "subscription",
    retryable: true,
    severity: "HIGH",
    status: 500,
  },
  system: {
    code: "SYS_000",
    message: "Unexpected error occurred.",
    module: "system",
    retryable: true,
    severity: "CRITICAL",
    status: 500,
  },
  upload: {
    code: "UPL_000",
    message: "File upload failed.",
    module: "upload",
    retryable: true,
    severity: "MEDIUM",
    status: 500,
  },
  waiter: {
    code: "WTR_000",
    message: "Waiter request failed.",
    module: "waiter",
    retryable: true,
    severity: "MEDIUM",
    status: 500,
  },
};

const paymentErrorCodes: Record<string, string> = {
  ORDER_ALREADY_PAID: "PAY_102",
  ORDER_PAYMENT_METHOD_CASH: "PAY_103",
  ORDER_PAYMENT_UNAVAILABLE: "PAY_101",
  PAYMENT_AMOUNT_INVALID: "PAY_201",
  PAYMENT_CURRENCY_UNSUPPORTED: "PAY_202",
  PAYMENT_INITIALIZATION_IN_PROGRESS: "PAY_301",
  PAYMENT_INITIALIZATION_STALE: "PAY_302",
  SUBSCRIPTION_PAYMENT_ALREADY_PENDING: "SUB_101",
  SUBSCRIPTION_PAYMENT_UNAVAILABLE: "SUB_102",
  ZARINPAL_CONNECTION_ERROR: "PAY_501",
  ZARINPAL_HTTP_ERROR: "PAY_502",
  ZARINPAL_NOT_CONFIGURED: "PAY_503",
  ZARINPAL_REQUEST_REJECTED: "PAY_504",
  ZARINPAL_VERIFY_INVALID_RESPONSE: "PAY_505",
};

function statusSeverity(status: number): ErrorSeverity {
  if (status >= 500) return "HIGH";
  if (status === 401 || status === 403) return "MEDIUM";
  return "LOW";
}

function statusRetryable(status: number) {
  return status === 408 || status === 429 || status >= 500;
}

function statusCode(module: ErrorModule, status: number) {
  const prefix: Record<ErrorModule, string> = {
    auth: "AUT",
    order: "ORD",
    payment: "PAY",
    restaurant: "RES",
    subscription: "SUB",
    system: "SYS",
    upload: "UPL",
    waiter: "WTR",
  };
  return `${prefix[module]}_${String(status).padStart(3, "0")}`;
}

export class AppError extends Error {
  readonly code: string;
  readonly context?: AppErrorContext;
  readonly details?: unknown;
  readonly module: ErrorModule;
  readonly retryable?: boolean;
  readonly severity: ErrorSeverity;
  readonly status: number;

  constructor(
    definition: AppErrorDefinition,
    options?: {
      cause?: unknown;
      context?: AppErrorContext;
      details?: unknown;
    },
  ) {
    super(definition.message, { cause: options?.cause });
    this.name = "AppError";
    this.code = definition.code;
    this.context = options?.context;
    this.details = options?.details;
    this.module = definition.module;
    this.retryable = definition.retryable;
    this.severity = definition.severity;
    this.status = definition.status;
  }
}

export function createAppError(
  definition: AppErrorDefinition,
  options?: ConstructorParameters<typeof AppError>[1],
) {
  return new AppError(definition, options);
}

export function createHttpAppError(input: {
  code?: string;
  context?: AppErrorContext;
  message?: string;
  module: ErrorModule;
  status: number;
}) {
  const fallback = moduleFallbacks[input.module];
  const code =
    input.code && /^[A-Z]{3}_[0-9]{3}$/.test(input.code)
      ? input.code
      : input.code && paymentErrorCodes[input.code]
        ? paymentErrorCodes[input.code]
        : statusCode(input.module, input.status);
  return new AppError(
    {
      code,
      message: input.message || fallback.message,
      module: input.module,
      retryable: statusRetryable(input.status),
      severity: statusSeverity(input.status),
      status: input.status,
    },
    { context: input.context },
  );
}

export function normalizeAppError(
  error: unknown,
  module: ErrorModule = "system",
) {
  if (error instanceof AppError) return error;

  if (error instanceof PaymentProviderError) {
    const mappedCode = paymentErrorCodes[error.code] || "PAY_000";
    const paymentModule = mappedCode.startsWith("SUB_")
      ? "subscription"
      : "payment";
    return new AppError(
      {
        code: mappedCode,
        message: error.message || moduleFallbacks[paymentModule].message,
        module: paymentModule,
        retryable:
          error.code.includes("CONNECTION") ||
          error.code.includes("HTTP") ||
          error.code.includes("IN_PROGRESS"),
        severity: "HIGH",
        status:
          error.code === "ORDER_PAYMENT_UNAVAILABLE" ? 403 : 500,
      },
      { cause: error, details: error.details },
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return new AppError(
      {
        code: "SYS_101",
        message: "Database operation failed.",
        module: "system",
        retryable: error.code === "P2034",
        severity: "CRITICAL",
        status: 500,
      },
      { cause: error, details: { prismaCode: error.code } },
    );
  }

  if (
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientRustPanicError
  ) {
    return new AppError(
      {
        code: "SYS_102",
        message: "Database service is unavailable.",
        module: "system",
        retryable: true,
        severity: "CRITICAL",
        status: 503,
      },
      { cause: error },
    );
  }

  const fallback = moduleFallbacks[module];
  return new AppError(fallback, { cause: error });
}

export function detectErrorModule(pathname: string): ErrorModule {
  const path = pathname.toLowerCase();
  if (path.includes("/payments/subscription")) return "subscription";
  if (path.includes("/payments")) return "payment";
  if (path.includes("/orders")) return "order";
  if (path.includes("/restaurants")) return "restaurant";
  if (path.includes("/waiter-requests")) return "waiter";
  if (path.includes("/uploads")) return "upload";
  if (path.includes("/auth")) return "auth";
  return "system";
}
