import "server-only";

import { after } from "next/server";

import { prisma } from "@/lib/prisma";
import { AdminSmsService } from "@/lib/sms/notification-service";

export type PlatformSmsEvent =
  | {
      params: string[];
      restaurantId: string;
      type: "RESTAURANT_CREATED";
    }
  | {
      params: string[];
      restaurantId: string;
      type: "SUBSCRIPTION_PURCHASED";
    }
  | {
      params: string[];
      restaurantId: string;
      type: "SUBSCRIPTION_RENEWED";
    }
  | {
      params: string[];
      restaurantId: string;
      type: "NEWS";
    };

export class PlatformSmsEventService {
  async emit(event: PlatformSmsEvent) {
    const config = await prisma.platformSmsConfig.findUnique({
      where: { key: "platform" },
      select: {
        enabled: true,
        newsEnabled: true,
        newsPatternId: true,
        restaurantCreatedEnabled: true,
        restaurantCreatedPatternId: true,
        subscriptionPurchasedEnabled: true,
        subscriptionPurchasedPatternId: true,
        subscriptionRenewedEnabled: true,
        subscriptionRenewedPatternId: true,
      },
    });
    if (!config?.enabled) return;

    const eventConfig = {
      NEWS: {
        enabled: config.newsEnabled,
        patternId: config.newsPatternId,
      },
      RESTAURANT_CREATED: {
        enabled: config.restaurantCreatedEnabled,
        patternId: config.restaurantCreatedPatternId,
      },
      SUBSCRIPTION_PURCHASED: {
        enabled: config.subscriptionPurchasedEnabled,
        patternId: config.subscriptionPurchasedPatternId,
      },
      SUBSCRIPTION_RENEWED: {
        enabled: config.subscriptionRenewedEnabled,
        patternId: config.subscriptionRenewedPatternId,
      },
    }[event.type];
    if (!eventConfig.enabled || !eventConfig.patternId) return;

    await new AdminSmsService().sendToRestaurantOwner({
      eventType: event.type,
      params: event.params,
      restaurantId: event.restaurantId,
      templateId: eventConfig.patternId,
    });
  }
}

const platformSmsEventService = new PlatformSmsEventService();

export function schedulePlatformSmsEvent(event: PlatformSmsEvent) {
  after(() => platformSmsEventService.emit(event));
}

