import type { PaymentProviderAdapter } from "@/lib/payments/provider";
import { PaymentProviderError } from "@/lib/payments/provider";
import { prisma } from "@/lib/prisma";
import { decryptPaymentSetting } from "@/lib/payments/settings-crypto";
import {
  getZarinpalEndpoints,
  ZarinpalProvider,
  type ZarinpalProviderMode,
} from "@/lib/payments/zarinpal";

export type PaymentProviderName = "ZARINPAL";

function appOrigin() {
  return (
    process.env.APP_URL?.trim() ||
    process.env.AUTH_URL?.trim() ||
    "http://127.0.0.1:3101"
  ).replace(/\/+$/, "");
}

function usableMerchantId(value: string | null | undefined) {
  const normalized = value?.trim() || "";
  return normalized.length >= 10 ? normalized : "";
}

export async function paymentProviderIsConfigured(restaurantId?: string) {
  try {
    const configuration = await resolvePaymentConfiguration(restaurantId);
    return Boolean(configuration.merchantId);
  } catch {
    return false;
  }
}

export function getPaymentProvider(
  providerName: PaymentProviderName = "ZARINPAL",
  config?: { merchantId?: string; mode?: ZarinpalProviderMode },
): PaymentProviderAdapter {
  if (providerName === "ZARINPAL") return new ZarinpalProvider(config);

  throw new PaymentProviderError(
    "Unsupported payment provider.",
    "PAYMENT_PROVIDER_UNSUPPORTED",
  );
}

export function resolveZarinpalMode(
  storedMode: "SANDBOX" | "PRODUCTION" | null | undefined,
): ZarinpalProviderMode {
  if (storedMode === "SANDBOX") return "sandbox";
  if (storedMode === "PRODUCTION") return "production";

  const environmentMode = process.env.ZARINPAL_MODE?.trim().toLowerCase();
  if (environmentMode === "sandbox" || environmentMode === "production") {
    return environmentMode;
  }
  return process.env.NODE_ENV === "production" ? "production" : "sandbox";
}

export async function resolvePaymentConfiguration(restaurantId?: string) {
  const [platform, restaurant] = await Promise.all([
    prisma.platformSetting.findUnique({
      where: { key: "platform" },
      select: {
        paymentCallbackUrl: true,
        paymentMerchantId: true,
        zarinpalMode: true,
      },
    }),
    restaurantId
      ? prisma.restaurantPaymentSetting.findUnique({
          where: { restaurantId },
          select: {
            customGatewayEnabled: true,
            customMerchantId: true,
          },
        })
      : null,
  ]);

  const platformMerchantId = usableMerchantId(
    decryptPaymentSetting(platform?.paymentMerchantId) ||
      process.env.ZARINPAL_MERCHANT_ID,
  );
  const customMerchantId =
    restaurant?.customGatewayEnabled
      ? usableMerchantId(
          decryptPaymentSetting(restaurant.customMerchantId),
        )
      : null;
  const paymentMode = resolveZarinpalMode(platform?.zarinpalMode);
  const endpoints = getZarinpalEndpoints(paymentMode);

  return {
    apiBaseUrl: endpoints.apiBaseUrl,
    callbackUrl:
      platform?.paymentCallbackUrl?.trim() ||
      process.env.PAYMENT_CALLBACK_URL?.trim() ||
      `${appOrigin()}/api/payments/webhook`,
    gatewayBaseUrl: endpoints.gatewayBaseUrl,
    gatewaySource: customMerchantId
      ? ("custom" as const)
      : ("platform" as const),
    merchantId: customMerchantId || platformMerchantId,
    mode: paymentMode,
    provider: "zarinpal" as const,
  };
}

export async function resolvePaymentProviderForRestaurant(
  restaurantId: string,
): Promise<PaymentProviderAdapter> {
  return (await resolvePaymentRuntimeForRestaurant(restaurantId)).provider;
}

export async function resolvePaymentRuntimeForRestaurant(
  restaurantId: string,
) {
  const configuration = await resolvePaymentConfiguration(restaurantId);
  return {
    ...configuration,
    provider: getPaymentProvider("ZARINPAL", {
      merchantId: configuration.merchantId,
      mode: configuration.mode,
    }),
  };
}
