import { z } from "zod";

import {
  PaymentProviderError,
  type CreateProviderPaymentInput,
  type PaymentProviderAdapter,
  type VerifyProviderPaymentInput,
} from "@/lib/payments/provider";

const requestResponseSchema = z.object({
  data: z
    .object({
      authority: z.string().min(1).optional(),
      code: z.number(),
      message: z.string().optional(),
    })
    .optional(),
  errors: z.unknown().optional(),
});

const verifyResponseSchema = z.object({
  data: z
    .object({
      code: z.number(),
      message: z.string().optional(),
      ref_id: z.union([z.number(), z.string()]).optional(),
    })
    .optional(),
  errors: z.unknown().optional(),
});

function normalizedBaseUrl(value: string | undefined, fallback: string) {
  return (value?.trim() || fallback).replace(/\/+$/, "");
}

export type ZarinpalProviderMode = "sandbox" | "production";

const ZARINPAL_ENDPOINTS: Record<
  ZarinpalProviderMode,
  { apiBaseUrl: string; gatewayBaseUrl: string }
> = {
  sandbox: {
    apiBaseUrl: "https://sandbox.zarinpal.com/pg/v4/payment",
    gatewayBaseUrl: "https://sandbox.zarinpal.com/pg/StartPay",
  },
  production: {
    apiBaseUrl: "https://api.zarinpal.com/pg/v4/payment",
    gatewayBaseUrl: "https://www.zarinpal.com/pg/StartPay",
  },
};

export function getZarinpalEndpoints(mode: ZarinpalProviderMode) {
  return ZARINPAL_ENDPOINTS[mode];
}

function environmentMode(): ZarinpalProviderMode {
  const configured = process.env.ZARINPAL_MODE?.trim().toLowerCase();
  if (configured === "sandbox" || configured === "production") {
    return configured;
  }
  return process.env.NODE_ENV === "production" ? "production" : "sandbox";
}

async function postJson(url: string, body: unknown) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(url, {
      body: JSON.stringify(body),
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: controller.signal,
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new PaymentProviderError(
        "Zarinpal request failed.",
        "ZARINPAL_HTTP_ERROR",
        { payload, status: response.status },
      );
    }
    return payload;
  } catch (error) {
    if (error instanceof PaymentProviderError) throw error;
    throw new PaymentProviderError(
      "Unable to connect to Zarinpal.",
      "ZARINPAL_CONNECTION_ERROR",
      error,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export class ZarinpalProvider implements PaymentProviderAdapter {
  readonly name = "ZARINPAL" as const;
  private readonly merchantId: string;
  private readonly apiBaseUrl: string;
  private readonly gatewayBaseUrl: string;

  constructor(config?: {
    apiBaseUrl?: string;
    gatewayBaseUrl?: string;
    merchantId?: string;
    mode?: ZarinpalProviderMode;
  }) {
    const mode = config?.mode ?? environmentMode();
    const endpoints = ZARINPAL_ENDPOINTS[mode];
    this.merchantId =
      config?.merchantId?.trim() ||
      process.env.ZARINPAL_MERCHANT_ID?.trim() ||
      "";
    this.apiBaseUrl = normalizedBaseUrl(
      config?.apiBaseUrl,
      endpoints.apiBaseUrl,
    );
    this.gatewayBaseUrl = normalizedBaseUrl(
      config?.gatewayBaseUrl,
      endpoints.gatewayBaseUrl,
    );

    if (!this.merchantId) {
      throw new PaymentProviderError(
        "Zarinpal merchant ID is not configured.",
        "ZARINPAL_NOT_CONFIGURED",
      );
    }
  }

  async createPayment(input: CreateProviderPaymentInput) {
    const payload = await postJson(`${this.apiBaseUrl}/request.json`, {
      amount: input.amount,
      callback_url: input.callbackUrl,
      description: input.description,
      merchant_id: this.merchantId,
      metadata: Object.fromEntries(
        Object.entries(input.metadata).filter(
          ([, value]) => value !== null && value !== undefined,
        ),
      ),
    });
    const parsed = requestResponseSchema.safeParse(payload);
    const authority = parsed.success ? parsed.data.data?.authority : undefined;
    const code = parsed.success ? parsed.data.data?.code : undefined;

    if (!parsed.success || code !== 100 || !authority) {
      throw new PaymentProviderError(
        "Zarinpal did not create the payment.",
        "ZARINPAL_REQUEST_REJECTED",
        payload,
      );
    }

    return {
      authority,
      paymentUrl: `${this.gatewayBaseUrl}/${encodeURIComponent(authority)}`,
    };
  }

  async verifyPayment(input: VerifyProviderPaymentInput) {
    const payload = await postJson(`${this.apiBaseUrl}/verify.json`, {
      amount: input.amount,
      authority: input.authority,
      merchant_id: this.merchantId,
    });
    const parsed = verifyResponseSchema.safeParse(payload);
    if (!parsed.success || !parsed.data.data) {
      throw new PaymentProviderError(
        "Zarinpal returned an invalid verification response.",
        "ZARINPAL_VERIFY_INVALID_RESPONSE",
        payload,
      );
    }

    const { code, ref_id: refId } = parsed.data.data;
    return {
      alreadyVerified: code === 101,
      refId: refId === undefined ? undefined : String(refId),
      success: code === 100 || code === 101,
    };
  }
}
