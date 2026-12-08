import type { Prisma, RestaurantPaymentMode } from "@prisma/client";
import { z } from "zod";

export const kioskSettingsSchema = z.object({
  name: z.string().trim().min(2).max(60), enabled: z.boolean(), idleSeconds: z.number().int().min(45).max(600),
  allowCash: z.boolean(), allowOnline: z.boolean(),
}).refine(config => config.allowCash || config.allowOnline);

export const kioskPath = (slug: string, id: string) => `/m/${encodeURIComponent(slug)}/kiosk/${id}`;
export const activeKiosk = (db: Prisma.TransactionClient, restaurantId: string, id: string) => db.restaurantKiosk.findFirst({
  where: { id, restaurantId, enabled: true },
  select: { id: true, name: true, idleSeconds: true, allowCash: true, allowOnline: true },
});

export function kioskPaymentChoices(settings: { allowCash: boolean; allowOnline: boolean }, restaurantMode: RestaurantPaymentMode, gatewayEnabled: boolean) {
  return {
    cash: settings.allowCash && restaurantMode !== "ONLINE_ONLY",
    online: settings.allowOnline && restaurantMode !== "CASH_ONLY" && gatewayEnabled,
  };
}
