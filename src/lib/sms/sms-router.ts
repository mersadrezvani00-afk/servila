import "server-only";

import { createPlatformSmsProvider } from "@/lib/sms/platform-config";
import {
  SmsProviderError,
  type SendPatternSmsInput,
  type SendPatternSmsResult,
} from "@/lib/sms/provider";
import { createRestaurantSmsProvider } from "@/lib/sms/restaurant-config";

export type SmsRoute =
  | {
      restaurantId: string;
      target: "customer" | "restaurant_staff";
    }
  | {
      target: "restaurant_owner" | "system";
    };

export async function sendSMS(
  route: SmsRoute,
  input: SendPatternSmsInput,
): Promise<SendPatternSmsResult> {
  if (route.target === "restaurant_owner" || route.target === "system") {
    const provider = await createPlatformSmsProvider();
    if (!provider) {
      throw new SmsProviderError(
        "Platform SMS provider is disabled or incomplete.",
        "SMS_PLATFORM_PROVIDER_UNAVAILABLE",
      );
    }
    return provider.send(input);
  }

  if (!("restaurantId" in route)) {
    throw new SmsProviderError(
      "Restaurant SMS route is invalid.",
      "SMS_RESTAURANT_ROUTE_INVALID",
    );
  }
  const provider = await createRestaurantSmsProvider(route.restaurantId);
  if (!provider) {
    throw new SmsProviderError(
      "Restaurant SMS provider is disabled or incomplete.",
      "SMS_RESTAURANT_PROVIDER_UNAVAILABLE",
    );
  }
  return provider.send(input);
}
