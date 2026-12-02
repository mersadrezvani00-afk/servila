import { createHash } from "node:crypto";

import { PaymentProviderError } from "@/lib/payments/provider";
import type { AppError } from "@/lib/errors/app-error";

export type RootCauseTag =
  | "NETWORK_ISSUE"
  | "PROVIDER_ISSUE"
  | "VALIDATION_ERROR"
  | "CONFIG_ERROR"
  | "DATABASE_ERROR"
  | "UNKNOWN_ERROR";

function boundedInternalText(error: AppError) {
  const values = [
    error.code,
    error.message,
    error.cause instanceof Error ? error.cause.message : "",
  ];
  try {
    values.push(JSON.stringify(error.details));
  } catch {
    // Classification remains available without serializing internal details.
  }
  return values.join(" ").slice(0, 4_000).toLowerCase();
}

function normalizeMessagePattern(message: string) {
  return message
    .toLowerCase()
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      "{uuid}",
    )
    .replace(/\bcm[a-z0-9]{20,}\b/gi, "{id}")
    .replace(/\b\d+\b/g, "{n}")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function providerCode(error: AppError) {
  const text = boundedInternalText(error);
  const match =
    text.match(/"code"\s*:\s*(-?\d+)/) ??
    text.match(/\bcode\s*[:=]?\s*(-?\d+)/);
  return match?.[1];
}

export function detectErrorProvider(error: AppError) {
  if (
    error.cause instanceof PaymentProviderError &&
    error.cause.code.startsWith("ZARINPAL_")
  ) {
    return "zarinpal";
  }
  if (
    error.code.startsWith("PAY_5") ||
    boundedInternalText(error).includes("zarinpal")
  ) {
    return "zarinpal";
  }
  return undefined;
}

export function detectRootCauseTag(error: AppError): RootCauseTag {
  const text = boundedInternalText(error);
  const rawProviderCode = providerCode(error);

  if (
    error.code === "SYS_101" ||
    error.code === "SYS_102" ||
    /\b(prisma|database|db operation|schema engine)\b/.test(text)
  ) {
    return "DATABASE_ERROR";
  }
  if (
    error.code === "PAY_503" ||
    error.code === "PAY_202" ||
    /\b(invalid.*merchant|merchant[_ ]?id.*(invalid|not configured)|not configured|configuration|config error)\b/.test(
      text,
    )
  ) {
    return "CONFIG_ERROR";
  }
  if (
    error.code === "PAY_501" ||
    /\b(timeout|timed out|network|econn|fetch failed|unable to connect|abort)\b/.test(
      text,
    )
  ) {
    return "NETWORK_ISSUE";
  }
  if (
    rawProviderCode === "-9" ||
    rawProviderCode === "-51" ||
    (detectErrorProvider(error) &&
      (error.code === "PAY_502" || error.code === "PAY_504"))
  ) {
    return "PROVIDER_ISSUE";
  }
  if (
    error.code.endsWith("_400") ||
    error.code.endsWith("_404") ||
    error.code.endsWith("_422") ||
    error.code === "PAY_201" ||
    /\b(invalid input|validation|bad input|required|malformed)\b/.test(text)
  ) {
    return "VALIDATION_ERROR";
  }
  return "UNKNOWN_ERROR";
}

export function createErrorSignature(error: AppError) {
  const provider = detectErrorProvider(error) ?? "internal";
  const rawProviderCode = providerCode(error) ?? "none";
  return [
    error.code,
    provider,
    rawProviderCode,
    normalizeMessagePattern(error.message),
  ].join("|");
}

export function createErrorGroupId(error: AppError) {
  const provider = detectErrorProvider(error);
  const rootCause = detectRootCauseTag(error);
  const rawProviderCode = providerCode(error);

  if (provider === "zarinpal" && rootCause === "NETWORK_ISSUE") {
    return "ZP_TIMEOUT_GROUP";
  }
  if (provider === "zarinpal" && rootCause === "CONFIG_ERROR") {
    return "ZP_CONFIG_GROUP";
  }
  if (provider === "zarinpal" && rawProviderCode) {
    return `ZP_CODE_${rawProviderCode.replace("-", "N")}_GROUP`;
  }
  if (rootCause === "DATABASE_ERROR") {
    return `${error.code}_DATABASE_GROUP`;
  }
  if (rootCause === "VALIDATION_ERROR") {
    return `${error.code}_VALIDATION_GROUP`;
  }

  const hash = createHash("sha256")
    .update(createErrorSignature(error))
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();
  return `${error.code}_${provider?.toUpperCase() ?? "INTERNAL"}_${hash}`;
}
