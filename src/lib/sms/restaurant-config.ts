import "server-only";

import { prisma } from "@/lib/prisma";
import { MelliPayamakProvider } from "@/lib/sms/mellipayamak";
import { decryptSmsSetting } from "@/lib/sms/settings-crypto";

export type RestaurantSmsRuntimeConfig = {
  baseNumber: string | null;
  configured: boolean;
  enabled: boolean;
  password: string | null;
  username: string | null;
};

export async function getRestaurantSmsRuntimeConfig(
  restaurantId: string,
): Promise<RestaurantSmsRuntimeConfig> {
  const setting = await prisma.restaurantSmsSetting.findUnique({
    where: { restaurantId },
    select: {
      baseNumber: true,
      enabled: true,
      password: true,
      username: true,
    },
  });
  const configured = Boolean(
    setting?.username && setting.password && setting.baseNumber,
  );

  return {
    baseNumber: setting?.baseNumber ?? null,
    configured,
    enabled: setting?.enabled === true,
    password: configured ? decryptSmsSetting(setting?.password) : null,
    username: configured ? decryptSmsSetting(setting?.username) : null,
  };
}

export async function createRestaurantSmsProvider(restaurantId: string) {
  const config = await getRestaurantSmsRuntimeConfig(restaurantId);
  if (!config.enabled || !config.configured) return null;

  return new MelliPayamakProvider({
    baseNumber: config.baseNumber ?? undefined,
    password: config.password ?? undefined,
    username: config.username ?? undefined,
  });
}
